package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"tailscale.com/client/local"
	"tailscale.com/tsnet"
)

type ctxKey string

const (
	defaultAllowedOrigin = "https://velumix.github.io"
	defaultHostname      = "harness-phone"
	userCtxKey           = ctxKey("user")
)

type StreamEvent struct {
	Type       string    `json:"type"` // "log" | "status"
	RunID      string    `json:"run_id"`
	Seq        int64     `json:"seq,omitempty"`
	TS         time.Time `json:"ts"`
	Stream     string    `json:"stream,omitempty"`
	Line       string    `json:"line,omitempty"`
	Status     string    `json:"status,omitempty"`
	Error      string    `json:"error,omitempty"`
	DurationMs int64     `json:"duration_ms,omitempty"`
}

type LogBroker struct {
	mu   sync.RWMutex
	subs map[string]map[chan StreamEvent]struct{}
}

func NewLogBroker() *LogBroker {
	return &LogBroker{subs: make(map[string]map[chan StreamEvent]struct{})}
}

func (b *LogBroker) Subscribe(runID string) (chan StreamEvent, func()) {
	ch := make(chan StreamEvent, 256)
	b.mu.Lock()
	if b.subs[runID] == nil {
		b.subs[runID] = make(map[chan StreamEvent]struct{})
	}
	b.subs[runID][ch] = struct{}{}
	b.mu.Unlock()

	cancel := func() {
		b.mu.Lock()
		if set, ok := b.subs[runID]; ok {
			delete(set, ch)
			if len(set) == 0 {
				delete(b.subs, runID)
			}
		}
		b.mu.Unlock()
	}
	return ch, cancel
}

func (b *LogBroker) Publish(ev StreamEvent) {
	b.mu.RLock()
	defer b.mu.RUnlock()
	for ch := range b.subs[ev.RunID] {
		select {
		case ch <- ev:
		default:
		}
	}
}

type App struct {
	store          *Store
	broker         *LogBroker
	antigravity    *AntigravityAuthManager
	plugins        *PluginManager
	hostname       string
	startedAt      time.Time
	allowedOrigins map[string]bool
	originPatterns []string

	activeMu sync.Mutex
	active   map[string]context.CancelFunc
}

func (a *App) registerActive(runID string, cancel context.CancelFunc) {
	a.activeMu.Lock()
	a.active[runID] = cancel
	a.activeMu.Unlock()
}

func (a *App) unregisterActive(runID string) {
	a.activeMu.Lock()
	delete(a.active, runID)
	a.activeMu.Unlock()
}

func (a *App) cancelActive(runID string) bool {
	a.activeMu.Lock()
	cancel, ok := a.active[runID]
	a.activeMu.Unlock()
	if ok && cancel != nil {
		cancel()
		return true
	}
	return false
}

func (a *App) activeCount() int {
	a.activeMu.Lock()
	defer a.activeMu.Unlock()
	return len(a.active)
}

func (a *App) emitLog(runID, stream, line string) {
	entry, err := a.store.AppendLog(runID, stream, line)
	if err != nil {
		log.Printf("append log error (%s): %v", runID, err)
		return
	}
	a.broker.Publish(StreamEvent{
		Type:   "log",
		RunID:  runID,
		Seq:    entry.Seq,
		TS:     entry.TS,
		Stream: entry.Stream,
		Line:   entry.Line,
	})
}

func (a *App) setStatus(runID, status, errMsg string) {
	if err := a.store.UpdateRunStatus(runID, status, errMsg); err != nil {
		log.Printf("update status error (%s): %v", runID, err)
	}
	a.broker.Publish(StreamEvent{
		Type:   "status",
		RunID:  runID,
		TS:     time.Now().UTC(),
		Status: status,
		Error:  errMsg,
	})
}

func (a *App) finishRun(runID, status, output, errMsg string, durationMs int64) {
	if err := a.store.FinishRun(runID, status, output, errMsg, durationMs); err != nil {
		log.Printf("finish run error (%s): %v", runID, err)
	}
	a.broker.Publish(StreamEvent{
		Type:       "status",
		RunID:      runID,
		TS:         time.Now().UTC(),
		Status:     status,
		Error:      errMsg,
		DurationMs: durationMs,
	})
}

func main() {
	allowedEmail := strings.TrimSpace(os.Getenv("ALLOWED_EMAIL"))
	if allowedEmail == "" {
		log.Fatal("Set ALLOWED_EMAIL to your Google login email used on Tailscale")
	}

	hostname := strings.TrimSpace(os.Getenv("TS_HOSTNAME"))
	if hostname == "" {
		hostname = defaultHostname
	}

	stateDir := strings.TrimSpace(os.Getenv("TSNET_DIR"))
	if stateDir == "" {
		stateDir = "./tsnet-state"
	}

	dbPath := strings.TrimSpace(os.Getenv("HARNESS_DB"))
	if dbPath == "" {
		dbPath = filepath.Join(filepath.Dir(stateDir), "harness.db")
	}

	store, err := OpenStore(dbPath)
	if err != nil {
		log.Fatalf("OpenStore(%s) error: %v", dbPath, err)
	}
	defer store.Close()

	pluginsDir := strings.TrimSpace(os.Getenv("HARNESS_PLUGINS_DIR"))
	if pluginsDir == "" {
		pluginsDir = filepath.Join(filepath.Dir(stateDir), "plugins")
	}

	allowedOrigins, originPatterns := buildAllowedOrigins(os.Getenv("ALLOWED_ORIGIN"))
	app := &App{
		store:          store,
		broker:         NewLogBroker(),
		antigravity:    NewAntigravityAuthManager(),
		plugins:        NewPluginManager(pluginsDir),
		hostname:       hostname,
		startedAt:      time.Now(),
		allowedOrigins: allowedOrigins,
		originPatterns: originPatterns,
		active:         make(map[string]context.CancelFunc),
	}

	s := &tsnet.Server{
		Hostname: hostname,
		Dir:      stateDir,
	}
	if os.Getenv("HARNESS_VERBOSE") == "1" {
		s.Logf = log.Printf
	}
	defer s.Close()

	lc, err := s.LocalClient()
	if err != nil {
		log.Fatalf("LocalClient error: %v", err)
	}

	ln, err := s.ListenTLS("tcp", ":443")
	if err != nil {
		log.Fatalf("ListenTLS error: %v", err)
	}
	defer ln.Close()

	mux := http.NewServeMux()

	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		user, _ := r.Context().Value(userCtxKey).(string)
		writeJSON(w, http.StatusOK, map[string]any{
			"service": hostname,
			"user":    user,
			"endpoints": []string{
				"GET /api/health",
				"GET /api/system",
			"GET /api/models?provider=<name>",
				"GET /api/auth/antigravity/status",
				"POST /api/auth/antigravity/start",
				"POST /api/auth/antigravity/complete",
				"POST /api/auth/antigravity/cancel",
				"POST /api/auth/antigravity/logout",
				"GET /api/settings",
				"PUT /api/settings",
				"GET /api/runs",
				"POST /api/runs",
				"GET /api/runs/{id}",
				"POST /api/runs/{id}/cancel",
				"DELETE /api/runs/{id}",
				"GET /api/runs/{id}/ws",
			},
		})
	})

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		user, _ := r.Context().Value(userCtxKey).(string)
		count, err := app.store.CountRuns()
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":          err == nil,
			"user":        user,
			"service":     hostname,
			"db_ok":       err == nil,
			"run_count":   count,
			"active_runs": app.activeCount(),
		})
	})

	mux.HandleFunc("GET /api/system", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, app.collectSystemStats())
	})

	mux.HandleFunc("GET /api/models", func(w http.ResponseWriter, r *http.Request) {
		provider := strings.TrimSpace(r.URL.Query().Get("provider"))
		var agyModels []string
		if strings.EqualFold(provider, "antigravity") && app.antigravity != nil {
			agyModels = app.antigravity.FetchModels(r.Context())
		}
		models, defaultID, ok := resolveProviderModels(provider, agyModels)
		if !ok {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "unknown or missing provider"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"provider": strings.ToLower(provider),
			"default":  defaultID,
			"models":   models,
		})
	})

	mux.HandleFunc("GET /api/plugins", func(w http.ResponseWriter, r *http.Request) {
		res, err := app.plugins.List(r.Context())
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/plugins/{name}", func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		detail, err := app.plugins.Get(name)
		if err != nil {
			if os.IsNotExist(err) {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "plugin not found"})
				return
			}
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, detail)
	})

	mux.HandleFunc("PUT /api/plugins/{name}", func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		var detail PluginDetail
		if err := json.NewDecoder(r.Body).Decode(&detail); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		saved, err := app.plugins.Save(name, detail)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, saved)
	})

	mux.HandleFunc("DELETE /api/plugins/{name}", func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		deleted, err := app.plugins.Delete(name)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if !deleted {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "plugin not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "name": name})
	})

	mux.HandleFunc("POST /api/plugins/{name}/run", func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		m, err := app.plugins.readManifest(name)
		if err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "plugin not found"})
			return
		}
		var body struct {
			Args map[string]any `json:"args"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}

		argsSummary, _ := json.Marshal(body.Args)
		prompt := fmt.Sprintf("[plugin:%s] %s", name, string(argsSummary))
		if len(body.Args) == 0 {
			prompt = fmt.Sprintf("[plugin:%s] %s", name, m.Title)
		}

		now := time.Now().UTC()
		run := Run{
			ID:        now.Format("20060102T150405.000Z"),
			Mode:      "plugin",
			Provider:  "python",
			Model:     name,
			Status:    "queued",
			Prompt:    prompt,
			CreatedAt: now,
			UpdatedAt: now,
		}
		if err := app.store.CreateRun(run); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}

		runCtx, cancel := context.WithCancel(context.Background())
		app.registerActive(run.ID, cancel)
		go app.executePluginRun(runCtx, run, name, body.Args)
		writeJSON(w, http.StatusAccepted, run)
	})

	mux.HandleFunc("GET /api/auth/antigravity/status", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, app.antigravity.Status(r.Context()))
	})

	mux.HandleFunc("POST /api/auth/antigravity/start", func(w http.ResponseWriter, r *http.Request) {
		mode := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("mode")))
		var body struct {
			Mode string `json:"mode"`
		}
		if r.Body != nil {
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
				return
			}
		}
		if m := strings.ToLower(strings.TrimSpace(body.Mode)); m != "" {
			mode = m
		}
		if mode == "" {
			mode = "auto"
		}
		if mode != "auto" && mode != "code" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid mode (expected \"auto\" or \"code\")"})
			return
		}
		st, err := app.antigravity.StartLogin(mode)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("POST /api/auth/antigravity/cancel", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, app.antigravity.CancelLogin(r.Context()))
	})

	mux.HandleFunc("POST /api/auth/antigravity/complete", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Code string `json:"code"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Code) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "code is required"})
			return
		}
		st, err := app.antigravity.CompleteLogin(body.Code)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error(), "status": st})
			return
		}
		writeJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("POST /api/auth/antigravity/logout", func(w http.ResponseWriter, r *http.Request) {
		st, err := app.antigravity.Logout(r.Context())
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error(), "status": st})
			return
		}
		writeJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("GET /api/settings", func(w http.ResponseWriter, r *http.Request) {
		pub, err := app.store.GetPublicSettings()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, pub)
	})

	mux.HandleFunc("PUT /api/settings", func(w http.ResponseWriter, r *http.Request) {
		var patch SettingsPatch
		if err := json.NewDecoder(r.Body).Decode(&patch); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		if err := app.store.PatchSettings(patch); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		pub, _ := app.store.GetPublicSettings()
		writeJSON(w, http.StatusOK, pub)
	})

	mux.HandleFunc("GET /api/runs", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query().Get("q")
		list, err := app.store.ListRuns(100, q)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, list)
	})

	mux.HandleFunc("POST /api/runs", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Prompt   string `json:"prompt"`
			Mode     string `json:"mode"`
			Provider string `json:"provider"`
			Model    string `json:"model"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Prompt) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "prompt is required"})
			return
		}

		prompt := strings.TrimSpace(body.Prompt)
		mode := strings.ToLower(strings.TrimSpace(body.Mode))
		provider := strings.ToLower(strings.TrimSpace(body.Provider))
		model := strings.TrimSpace(body.Model)

		if strings.HasPrefix(prompt, "/sh ") {
			mode = "shell"
		}
		if mode == "" {
			mode = "llm"
		}
		if mode == "shell" {
			provider = "shell"
			model = "termux-bash"
		} else {
			cfg, _ := app.store.GetSettings()
			if provider == "" {
				provider = cfg.DefaultProvider
			}
			if model == "" {
				model = defaultModelForProvider(provider, cfg.DefaultModel)
			}
		}

		now := time.Now().UTC()
		run := Run{
			ID:        now.Format("20060102T150405.000Z"),
			Mode:      mode,
			Provider:  provider,
			Model:     model,
			Status:    "queued",
			Prompt:    prompt,
			CreatedAt: now,
			UpdatedAt: now,
		}
		if err := app.store.CreateRun(run); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}

		runCtx, cancel := context.WithCancel(context.Background())
		app.registerActive(run.ID, cancel)
		go app.executeRun(runCtx, run)

		writeJSON(w, http.StatusAccepted, run)
	})

	mux.HandleFunc("GET /api/runs/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		run, err := app.store.GetRun(id)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		if run == nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "run not found"})
			return
		}
		logs, err := app.store.ListLogs(id, 0)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"run":  run,
			"logs": logs,
		})
	})

	mux.HandleFunc("POST /api/runs/{id}/cancel", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		cancelled := app.cancelActive(id)
		writeJSON(w, http.StatusOK, map[string]any{"id": id, "cancelled": cancelled})
	})

	mux.HandleFunc("DELETE /api/runs/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		app.cancelActive(id)
		deleted, err := app.store.DeleteRun(id)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		if !deleted {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "run not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "id": id})
	})

	mux.HandleFunc("GET /api/runs/{id}/ws", app.handleRunWS)

	srv := &http.Server{
		Handler:           withCORS(allowedOrigins, withTailscaleAuth(lc, allowedEmail, mux)),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
		<-sigCh
		log.Println("Shutting down harness-daemon...")
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	log.Printf("Harness daemon listening over Tailscale HTTPS as %s (db=%s, allowed_email=%s)", hostname, dbPath, allowedEmail)
	if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func (a *App) handleRunWS(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	run, err := a.store.GetRun(id)
	if err != nil || run == nil {
		http.Error(w, "run not found", http.StatusNotFound)
		return
	}

	subCh, unsubscribe := a.broker.Subscribe(id)
	defer unsubscribe()

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		OriginPatterns: a.originPatterns,
	})
	if err != nil {
		log.Printf("ws accept error (%s): %v", id, err)
		return
	}
	defer conn.CloseNow()

	ctx := conn.CloseRead(r.Context())

	history, err := a.store.ListLogs(id, 0)
	if err != nil {
		return
	}
	var lastSeq int64
	for _, entry := range history {
		ev := StreamEvent{
			Type:   "log",
			RunID:  entry.RunID,
			Seq:    entry.Seq,
			TS:     entry.TS,
			Stream: entry.Stream,
			Line:   entry.Line,
		}
		if err := wsjson.Write(ctx, conn, ev); err != nil {
			return
		}
		lastSeq = entry.Seq
	}

	if cur, err := a.store.GetRun(id); err == nil && cur != nil {
		if err := wsjson.Write(ctx, conn, StreamEvent{
			Type:       "status",
			RunID:      cur.ID,
			TS:         cur.UpdatedAt,
			Status:     cur.Status,
			Error:      cur.Error,
			DurationMs: cur.DurationMs,
		}); err != nil {
			return
		}
		if isTerminal(cur.Status) {
			_ = conn.Close(websocket.StatusNormalClosure, "run finished")
			return
		}
	}

	pingTicker := time.NewTicker(20 * time.Second)
	defer pingTicker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-pingTicker.C:
			if err := conn.Ping(ctx); err != nil {
				return
			}
		case ev := <-subCh:
			if ev.Type == "log" && ev.Seq <= lastSeq {
				continue
			}
			if ev.Type == "log" {
				lastSeq = ev.Seq
			}
			if err := wsjson.Write(ctx, conn, ev); err != nil {
				return
			}
			if ev.Type == "status" && isTerminal(ev.Status) {
				_ = conn.Close(websocket.StatusNormalClosure, "run finished")
				return
			}
		}
	}
}

func isTerminal(status string) bool {
	return status == "done" || status == "failed" || status == "cancelled"
}

func buildAllowedOrigins(envVal string) (map[string]bool, []string) {
	origins := map[string]bool{
		defaultAllowedOrigin:    true,
		"http://127.0.0.1:8080": true,
		"http://localhost:8080": true,
	}
	for _, part := range strings.Split(envVal, ",") {
		o := strings.TrimSpace(part)
		if o != "" {
			origins[o] = true
		}
	}
	patterns := make([]string, 0, len(origins))
	for o := range origins {
		host := strings.TrimPrefix(strings.TrimPrefix(o, "https://"), "http://")
		patterns = append(patterns, host)
	}
	return origins, patterns
}

func withCORS(allowedOrigins map[string]bool, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if allowedOrigins[origin] {
			w.Header().Set("Access-Control-Allow-Origin", origin)
		} else {
			w.Header().Set("Access-Control-Allow-Origin", defaultAllowedOrigin)
		}
		w.Header().Set("Vary", "Origin")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func withTailscaleAuth(lc *local.Client, allowedEmail string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		who, err := lc.WhoIs(r.Context(), r.RemoteAddr)
		if err != nil || who == nil || who.UserProfile == nil {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		login := who.UserProfile.LoginName
		if !strings.EqualFold(login, allowedEmail) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		ctx := context.WithValue(r.Context(), userCtxKey, login)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
