package main

import (
	"context"
	"encoding/json"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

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

type Run struct {
	ID        string    `json:"id"`
	Status    string    `json:"status"`
	Prompt    string    `json:"prompt"`
	CreatedAt time.Time `json:"created_at"`
}

var (
	runsMu sync.Mutex
	runs   = make([]Run, 0)
)

func configureAndroidDNS() {
	if _, err := os.Stat("/etc/resolv.conf"); err == nil {
		return
	}
	if net.DefaultResolver.Dial != nil {
		return
	}
	dnsServer := strings.TrimSpace(os.Getenv("HARNESS_DNS"))
	if dnsServer == "" {
		dnsServer = "1.1.1.1:53"
	}
	net.DefaultResolver = &net.Resolver{
		PreferGo: true,
		Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			d := net.Dialer{Timeout: 5 * time.Second}
			return d.DialContext(ctx, network, dnsServer)
		},
	}
	log.Printf("No /etc/resolv.conf detected; using fallback DNS %s", dnsServer)
}

func main() {
	configureAndroidDNS()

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

	allowedOrigins := buildAllowedOrigins(os.Getenv("ALLOWED_ORIGIN"))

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

	// ListenTLS provisions valid HTTPS certs for https://<hostname>.<tailnet>.ts.net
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
			"endpoints": []string{"GET /api/health", "GET /api/runs", "POST /api/runs"},
		})
	})

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		user, _ := r.Context().Value(userCtxKey).(string)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":      true,
			"user":    user,
			"service": hostname,
		})
	})

	mux.HandleFunc("GET /api/runs", func(w http.ResponseWriter, r *http.Request) {
		runsMu.Lock()
		snapshot := make([]Run, len(runs))
		copy(snapshot, runs)
		runsMu.Unlock()
		writeJSON(w, http.StatusOK, snapshot)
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
		}

		runsMu.Lock()
		runs = append(runs, run)
		runsMu.Unlock()

		// Dispatch background work here later
		go func(id string) {
			time.Sleep(500 * time.Millisecond)
			runsMu.Lock()
			for i := range runs {
				if runs[i].ID == id {
					runs[i].Status = "done"
					break
				}
			}
			runsMu.Unlock()
		}(run.ID)

		writeJSON(w, http.StatusAccepted, run)
	})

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

	log.Printf("Harness daemon listening over Tailscale HTTPS as %s (allowed_email=%s)", hostname, allowedEmail)
	if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func buildAllowedOrigins(envVal string) map[string]bool {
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
	return origins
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
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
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
