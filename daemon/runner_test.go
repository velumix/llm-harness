package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestResolveRunIdentity(t *testing.T) {
	cases := []struct {
		name       string
		euid       int
		uidEnv     string
		gidEnv     string
		wantUID    int
		wantGID    int
		wantOK     bool
	}{
		{"non-root daemon keeps identity", 1000, "10329", "", 0, 0, false},
		{"root without env drops to nobody", 0, "", "", nobodyUID, nobodyGID, true},
		{"root with invalid env drops to nobody", 0, "garbage", "", nobodyUID, nobodyGID, true},
		{"root zero uid env falls back to nobody", 0, "0", "", nobodyUID, nobodyGID, true},
		{"root with Termux uid", 0, "10329", "", 10329, 10329, true},
		{"root with explicit uid and gid", 0, "10329", "1029", 10329, 1029, true},
		{"root with whitespace uid", 0, " 10329 ", "", 10329, 10329, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			uid, gid, ok := resolveRunIdentity(tc.euid, tc.uidEnv, tc.gidEnv)
			if uid != tc.wantUID || gid != tc.wantGID || ok != tc.wantOK {
				t.Fatalf("resolveRunIdentity(%d, %q, %q) = (%d, %d, %v), want (%d, %d, %v)",
					tc.euid, tc.uidEnv, tc.gidEnv, uid, gid, ok, tc.wantUID, tc.wantGID, tc.wantOK)
			}
		})
	}
}

func newTestApp(t *testing.T) *App {
	t.Helper()
	return &App{
		store:     openTestStore(t),
		broker:    NewLogBroker(),
		hostname:  "test-host",
		active:    map[string]context.CancelFunc{},
		startedAt: time.Now(),
	}
}

func mustCreateRun(t *testing.T, s *Store, r Run) {
	t.Helper()
	if r.CreatedAt.IsZero() {
		r.CreatedAt = time.Now()
		r.UpdatedAt = r.CreatedAt
	}
	if err := s.CreateRun(r); err != nil {
		t.Fatalf("CreateRun(%s): %v", r.ID, err)
	}
}

// ensureSh makes a POSIX sh available to runShellCommand, which execs "sh"
// (or the Termux bash path, absent off-device). On Windows dev machines Git
// for Windows ships sh.exe outside PATH, so prepend its bin dir when found.
func ensureSh(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("sh"); err == nil {
		return
	}
	if runtime.GOOS == "windows" {
		for _, cand := range []string{
			filepath.Join(os.Getenv("ProgramFiles"), "Git", "bin"),
			filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "Git", "bin"),
		} {
			if cand != "" && fileExists(filepath.Join(cand, "sh.exe")) {
				t.Setenv("PATH", cand+string(os.PathListSeparator)+os.Getenv("PATH"))
				if _, err := exec.LookPath("sh"); err == nil {
					return
				}
			}
		}
	}
	t.Skip("no POSIX sh available on PATH; skipping shell execution test")
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func TestDefaultModelForProvider(t *testing.T) {
	cases := []struct{ provider, fallback, want string }{
		{"antigravity", "whatever", "default"},
		{"anthropic", "claude-custom", "claude-custom"},
		{"anthropic", "gpt-4o", "claude-sonnet-4-20250514"},
		{"openai", "gpt-5", "gpt-5"},
		{"openai", "o3-mini", "o3-mini"},
		{"openai", "claude-sonnet-4-20250514", "gpt-4o-mini"},
		{"gemini", "gemini-2.5-pro", "gemini-2.5-pro"},
		{"gemini", "gpt-4o", "gemini-2.5-flash"},
		{"echo", "x", "local-echo"},
		{"unknown-provider", "keep-me", "keep-me"},
	}
	for _, tc := range cases {
		if got := defaultModelForProvider(tc.provider, tc.fallback); got != tc.want {
			t.Errorf("defaultModelForProvider(%q,%q) = %q, want %q", tc.provider, tc.fallback, got, tc.want)
		}
	}
}

func TestStreamEchoDemoCancelledContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	err := streamEchoDemo(ctx, "h", "p", func(string) {})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestExecuteRunEchoCancelledViaRegistry(t *testing.T) {
	app := newTestApp(t)
	run := Run{ID: "echo-1", Mode: "llm", Provider: "echo", Status: "queued", Prompt: "hi"}
	mustCreateRun(t, app.store, run)

	ctx, cancel := context.WithCancel(context.Background())
	app.registerActive(run.ID, cancel)
	done := make(chan struct{})
	go func() {
		defer close(done)
		app.executeRun(ctx, run)
	}()
	// Echo emits a chunk every ~110ms; cancel well inside the stream.
	time.Sleep(30 * time.Millisecond)
	if !app.cancelActive(run.ID) {
		t.Fatal("cancelActive should find the registered run")
	}
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("executeRun did not return after cancellation")
	}
	got, err := app.store.GetRun(run.ID)
	if err != nil || got == nil {
		t.Fatalf("GetRun: %+v, %v", got, err)
	}
	if got.Status != "cancelled" {
		t.Fatalf("status = %q, want cancelled (error %q)", got.Status, got.Error)
	}
	if n := app.activeCount(); n != 0 {
		t.Fatalf("active registry not cleaned up: %d entries", n)
	}
}

func TestExecuteRunEchoCompletes(t *testing.T) {
	app := newTestApp(t)
	run := Run{ID: "echo-2", Mode: "llm", Provider: "echo", Status: "queued", Prompt: "ping"}
	mustCreateRun(t, app.store, run)
	app.executeRun(context.Background(), run)

	got, _ := app.store.GetRun(run.ID)
	if got.Status != "done" {
		t.Fatalf("status = %q, want done (error %q)", got.Status, got.Error)
	}
	if !strings.Contains(got.Output, "ping") {
		t.Fatalf("output should echo the prompt, got %q", got.Output)
	}
}

func TestRunShellCommandStreamsOutput(t *testing.T) {
	ensureSh(t)
	app := newTestApp(t)
	mustCreateRun(t, app.store, Run{ID: "sh-1", Mode: "shell", Provider: "shell", Status: "running", Prompt: "echo hello-from-shell"})

	var buf strings.Builder
	if err := app.runShellCommand(context.Background(), "sh-1", "echo hello-from-shell", &buf); err != nil {
		t.Fatalf("runShellCommand: %v", err)
	}
	if !strings.Contains(buf.String(), "hello-from-shell") {
		t.Fatalf("output missing echo text: %q", buf.String())
	}
	logs, err := app.store.ListLogs("sh-1", 0)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, e := range logs {
		if e.Stream == "stdout" && strings.Contains(e.Line, "hello-from-shell") {
			found = true
		}
	}
	if !found {
		t.Fatalf("no stdout log line captured: %+v", logs)
	}
}

func TestRunShellCommandEmptyRejected(t *testing.T) {
	app := newTestApp(t)
	var buf strings.Builder
	if err := app.runShellCommand(context.Background(), "sh-1", "   ", &buf); err == nil {
		t.Fatal("empty shell command should be rejected")
	}
}

// Process-group cancellation is a Unix contract (see proc_unix.go). On
// Windows killProcessGroup only terminates the direct child, and a forked
// grandchild (e.g. sleep under Git's sh) can keep the output pipes open,
// so this test runs on Unix only — which includes the Android target.
func TestRunShellCommandCancelledKillsProcessGroup(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("process-group kill semantics are Unix-only; see proc_windows.go")
	}
	ensureSh(t)
	app := newTestApp(t)
	mustCreateRun(t, app.store, Run{ID: "sh-slow", Mode: "shell", Provider: "shell", Status: "running", Prompt: "sleep 30"})

	ctx, cancel := context.WithCancel(context.Background())
	var buf strings.Builder
	errCh := make(chan error, 1)
	go func() { errCh <- app.runShellCommand(ctx, "sh-slow", "sleep 30", &buf) }()
	time.Sleep(300 * time.Millisecond)
	cancel()
	select {
	case err := <-errCh:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("expected context.Canceled, got %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("runShellCommand did not return promptly after cancel (process group not killed?)")
	}
}
