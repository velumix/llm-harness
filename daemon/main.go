package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"tailscale.com/client/local"
	_ "tailscale.com/feature/androidbin"
	"tailscale.com/tsnet"
)

type ctxKey string

const (
	defaultAllowedOrigin = "https://velumix.github.io"
	defaultHostname      = "harness-phone"
	userCtxKey           = ctxKey("user")
)

type StreamEvent struct {
	Type   string    `json:"type"` // "log" | "status"
	RunID  string    `json:"run_id"`
	Seq    int64     `json:"seq,omitempty"`
	TS     time.Time `json:"ts"`
	Stream string    `json:"stream,omitempty"`
	Line   string    `json:"line,omitempty"`
	Status string    `json:"status,omitempty"`
	Error  string    `json:"error,omitempty"`
}

type LogBroker struct {
	mu   sync.RWMutex
	subs map[string]map[chan StreamEvent]struct{}
}

func NewLogBroker() *LogBroker {
	return &LogBroker{subs: make(map[string]map[chan StreamEvent]struct{})}
}

func (b *LogBroker) Subscribe(runID string) (chan StreamEvent, func()) {
	ch := make(chan StreamEvent, 128)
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
			// Slow consumer: drop oldest behavior avoided; client can re-sync from SQLite
		}
	}
}

type App struct {
	store          *Store
	broker         *LogBroker
	hostname       string
	allowedOrigins map[string]bool
	originPatterns []string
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

func (a *App) executeRun(run Run) {
	a.setStatus(run.ID, "running", "")
	a.emitLog(run.ID, "system", fmt.Sprintf("Run %s started on %s", run.ID, a.hostname))

	if strings.HasPrefix(run.Prompt, "/sh ") {
		cmdStr := strings.TrimSpace(strings.TrimPrefix(run.Prompt, "/sh "))
		a.runShellCommand(run.ID, cmdStr)
		return
	}

	// Default harness workflow placeholder (ready to plug in LLM API / agent CLI)
	steps := []string{
		fmt.Sprintf("Received prompt (%d chars): %q", len(run.Prompt), truncate(run.Prompt, 120)),
		"Loaded SQLite run context on Pixel 7 Pro ARM64 daemon",
		"Streaming live tokens over Tailscale WSS...",
		"Tip: prefix a prompt with `/sh <command>` to stream live shell output from the phone",
		"Run completed cleanly.",
	}
	for _, line := range steps {
		time.Sleep(220 * time.Millisecond)
		a.emitLog(run.ID, "stdout", line)
	}
	a.setStatus(run.ID, "done", "")
}

func (a *App) runShellCommand(runID, cmdStr string) {
	if cmdStr == "" {
		a.emitLog(runID, "stderr", "empty shell command")
		a.setStatus(runID, "failed", "empty shell command")
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	shell := "/data/data/com.termux/files/usr/bin/bash"
	if _, err := os.Stat(shell); err != nil {
		shell = "sh"
	}
	a.emitLog(runID, "system", fmt.Sprintf("$ %s", cmdStr))

	cmd := exec.CommandContext(ctx, shell, "-c", cmdStr)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		a.emitLog(runID, "stderr", err.Error())
		a.setStatus(runID, "failed", err.Error())
		return
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		a.emitLog(runID, "stderr", err.Error())
		a.setStatus(runID, "failed", err.Error())
		return
	}

	if err := cmd.Start(); err != nil {
		a.emitLog(runID, "stderr", err.Error())
		a.setStatus(runID, "failed", err.Error())
		return
	}

	var wg sync.WaitGroup
	streamPipe := func(streamName string, r io.Reader) {
		defer wg.Done()
		sc := bufio.NewScanner(r)
		sc.Buffer(make([]byte, 0, 64*1024), 512*1024)
		for sc.Scan() {
			a.emitLog(runID, streamName, sc.Text())
		}
	}
	wg.Add(2)
	go streamPipe("stdout", stdout)
	go streamPipe("stderr", stderr)
	wg.Wait()

	if err := cmd.Wait(); err != nil {
		msg := err.Error()
		a.emitLog(runID, "system", fmt.Sprintf("Command exited with error: %s", msg))
		a.setStatus(runID, "failed", msg)
		return
	}
	a.emitLog(runID, "system", "Command exited with code 0")
	a.setStatus(runID, "done", "")
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "..."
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

	allowedOrigins, originPatterns := buildAllowedOrigins(os.Getenv("ALLOWED_ORIGIN"))
	app := &App{
		store:          store,
		broker:         NewLogBroker(),
		hostname:       hostname,
		allowedOrigins: allowedOrigins,
		originPatterns: originPatterns,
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
			"service":   hostname,
			"user":      user,
			"endpoints": []string{"GET /api/health", "GET /api/runs", "POST /api/runs", "GET /api/runs/{id}", "DELETE /api/runs/{id}", "GET /api/runs/{id}/ws"},
		})
	})

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		user, _ := r.Context().Value(userCtxKey).(string)
		count, err := app.store.CountRuns()
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        err == nil,
			"user":      user,
			"service":   hostname,
			"db_ok":     err == nil,
			"run_count": count,
		})
	})

	mux.HandleFunc("GET /api/runs", func(w http.ResponseWriter, r *http.Request) {
		list, err := app.store.ListRuns(100)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, list)
	})

	mux.HandleFunc("POST /api/runs", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Prompt string `json:"prompt"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Prompt) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "prompt is required"})
			return
		}

		now := time.Now().UTC()
		run := Run{
			ID:        now.Format("20060102T150405.000Z"),
			Status:    "queued",
			Prompt:    strings.TrimSpace(body.Prompt),
			CreatedAt: now,
			UpdatedAt: now,
		}
		if err := app.store.CreateRun(run); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}

		go app.executeRun(run)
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

	mux.HandleFunc("DELETE /api/runs/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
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

	// Subscribe BEFORE replaying SQLite logs so no lines are missed in the gap.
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

	// 1. Replay persisted history from SQLite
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

	// Re-check current status after history replay
	if cur, err := a.store.GetRun(id); err == nil && cur != nil {
		if err := wsjson.Write(ctx, conn, StreamEvent{
			Type:   "status",
			RunID:  cur.ID,
			TS:     cur.UpdatedAt,
			Status: cur.Status,
			Error:  cur.Error,
		}); err != nil {
			return
		}
		if cur.Status == "done" || cur.Status == "failed" {
			_ = conn.Close(websocket.StatusNormalClosure, "run finished")
			return
		}
	}

	// 2. Stream live events until finished or client disconnects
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
			if ev.Type == "status" && (ev.Status == "done" || ev.Status == "failed") {
				_ = conn.Close(websocket.StatusNormalClosure, "run finished")
				return
			}
		}
	}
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
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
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
