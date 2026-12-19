package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"
)

var googleOAuthURLRe = regexp.MustCompile(`https://accounts\.google\.com/[^\s]+`)

type AntigravityAuthStatus struct {
	Installed    bool     `json:"installed"`
	Version      string   `json:"version,omitempty"`
	SignedIn     bool     `json:"signed_in"`
	StatusText   string   `json:"status_text,omitempty"`
	LoginPending bool     `json:"login_pending"`
	AuthURL      string   `json:"auth_url,omitempty"`
	Models       []string `json:"models,omitempty"`
}

type pendingAgyLogin struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	cancel context.CancelFunc
	url    string
	done   chan error
	output *strings.Builder
	outMu  sync.Mutex
}

type AntigravityAuthManager struct {
	mu      sync.Mutex
	pending *pendingAgyLogin
}

func NewAntigravityAuthManager() *AntigravityAuthManager {
	return &AntigravityAuthManager{}
}

func resolveAgyBinary() string {
	home, _ := os.UserHomeDir()
	candidates := []string{
		filepath.Join(home, ".local", "bin", "agy"),
		"/data/data/com.termux/files/home/.local/bin/agy",
		"/data/data/com.termux/files/usr/bin/agy",
	}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c
		}
	}
	if p, err := exec.LookPath("agy"); err == nil {
		return p
	}
	return ""
}

func cleanAgyOutput(raw string) string {
	var kept []string
	for _, line := range strings.Split(raw, "\n") {
		t := strings.TrimSpace(line)
		if t == "" {
			continue
		}
		if strings.Contains(t, "logging before google.Init") || strings.Contains(t, "server_zerog.go") {
			continue
		}
		kept = append(kept, t)
	}
	return strings.Join(kept, "\n")
}

func (m *AntigravityAuthManager) Status(ctx context.Context) AntigravityAuthStatus {
	bin := resolveAgyBinary()
	if bin == "" {
		return AntigravityAuthStatus{
			Installed:  false,
			StatusText: "agy CLI is not installed on this device",
		}
	}

	st := AntigravityAuthStatus{Installed: true}

	vCtx, vCancel := context.WithTimeout(ctx, 8*time.Second)
	defer vCancel()
	if out, err := exec.CommandContext(vCtx, bin, "--version").CombinedOutput(); err == nil {
		st.Version = cleanAgyOutput(string(out))
	}

	sCtx, sCancel := context.WithTimeout(ctx, 10*time.Second)
	defer sCancel()
	out, err := exec.CommandContext(sCtx, bin, "login", "--status").CombinedOutput()
	cleaned := cleanAgyOutput(string(out))
	if err == nil {
		st.SignedIn = true
		if cleaned == "" {
			cleaned = "Signed in to Google Antigravity"
		}
		st.StatusText = cleaned
	} else {
		st.SignedIn = false
		if cleaned == "" {
			cleaned = "Not signed in"
		}
		st.StatusText = cleaned
	}

	m.mu.Lock()
	if m.pending != nil {
		select {
		case <-m.pending.done:
			m.pending = nil
		default:
			st.LoginPending = true
			st.AuthURL = m.pending.url
		}
	}
	m.mu.Unlock()

	if st.SignedIn {
		mCtx, mCancel := context.WithTimeout(ctx, 10*time.Second)
		defer mCancel()
		if mOut, mErr := exec.CommandContext(mCtx, bin, "models").CombinedOutput(); mErr == nil {
			for _, line := range strings.Split(cleanAgyOutput(string(mOut)), "\n") {
				t := strings.TrimSpace(line)
				if t != "" && !strings.HasPrefix(t, "Available") && !strings.HasPrefix(t, "---") {
					st.Models = append(st.Models, t)
				}
			}
		}
	}

	return st
}

func (m *AntigravityAuthManager) cancelPendingLocked() {
	if m.pending != nil {
		m.pending.cancel()
		if m.pending.stdin != nil {
			_ = m.pending.stdin.Close()
		}
		if m.pending.cmd != nil && m.pending.cmd.Process != nil {
			_ = syscall.Kill(-m.pending.cmd.Process.Pid, syscall.SIGKILL)
		}
		m.pending = nil
	}
}

func (m *AntigravityAuthManager) StartLogin() (AntigravityAuthStatus, error) {
	bin := resolveAgyBinary()
	if bin == "" {
		return AntigravityAuthStatus{}, errors.New("agy CLI is not installed on phone")
	}

	m.mu.Lock()
	m.cancelPendingLocked()
	m.mu.Unlock()

	// Hold the headless OAuth flow open for up to 5 minutes waiting for code paste.
	loginCtx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	cmd := exec.CommandContext(loginCtx, bin, "login", "--no-browser")
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}

	stdin, err := cmd.StdinPipe()
	if err != nil {
		cancel()
		return AntigravityAuthStatus{}, err
	}
	pr, pw := io.Pipe()
	cmd.Stdout = pw
	cmd.Stderr = pw

	if err := cmd.Start(); err != nil {
		cancel()
		_ = pw.Close()
		_ = pr.Close()
		return AntigravityAuthStatus{}, fmt.Errorf("start agy login: %w", err)
	}

	p := &pendingAgyLogin{
		cmd:    cmd,
		stdin:  stdin,
		cancel: cancel,
		done:   make(chan error, 1),
		output: &strings.Builder{},
	}

	urlCh := make(chan string, 1)
	go func() {
		sc := bufio.NewScanner(pr)
		sc.Buffer(make([]byte, 0, 16*1024), 256*1024)
		for sc.Scan() {
			line := sc.Text()
			p.outMu.Lock()
			p.output.WriteString(line)
			p.output.WriteByte('\n')
			p.outMu.Unlock()
			if match := googleOAuthURLRe.FindString(line); match != "" {
				select {
				case urlCh <- match:
				default:
				}
			}
		}
	}()

	go func() {
		waitErr := cmd.Wait()
		_ = pw.Close()
		p.done <- waitErr
	}()

	select {
	case authURL := <-urlCh:
		p.url = authURL
		m.mu.Lock()
		m.pending = p
		m.mu.Unlock()
		st := m.Status(context.Background())
		st.LoginPending = true
		st.AuthURL = authURL
		return st, nil

	case waitErr := <-p.done:
		cancel()
		p.outMu.Lock()
		msg := cleanAgyOutput(p.output.String())
		p.outMu.Unlock()
		if waitErr == nil {
			return m.Status(context.Background()), nil
		}
		if msg == "" {
			msg = waitErr.Error()
		}
		return AntigravityAuthStatus{}, fmt.Errorf("agy login exited early: %s", msg)

	case <-time.After(15 * time.Second):
		cancel()
		if cmd.Process != nil {
			_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		}
		p.outMu.Lock()
		msg := cleanAgyOutput(p.output.String())
		p.outMu.Unlock()
		return AntigravityAuthStatus{}, fmt.Errorf("timed out waiting for Google OAuth URL (%s)", msg)
	}
}

func (m *AntigravityAuthManager) CompleteLogin(code string) (AntigravityAuthStatus, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return AntigravityAuthStatus{}, errors.New("authorization code or callback URL is required")
	}

	m.mu.Lock()
	p := m.pending
	m.mu.Unlock()

	if p == nil {
		return AntigravityAuthStatus{}, errors.New("no pending Google Antigravity login session — click 'Sign in with Google' first")
	}

	if _, err := io.WriteString(p.stdin, code+"\n"); err != nil {
		return AntigravityAuthStatus{}, fmt.Errorf("failed to send code to agy: %w", err)
	}
	_ = p.stdin.Close()

	select {
	case waitErr := <-p.done:
		p.cancel()
		m.mu.Lock()
		if m.pending == p {
			m.pending = nil
		}
		m.mu.Unlock()

		p.outMu.Lock()
		outText := cleanAgyOutput(p.output.String())
		p.outMu.Unlock()

		if waitErr != nil {
			if outText == "" {
				outText = waitErr.Error()
			}
			return m.Status(context.Background()), fmt.Errorf("login failed: %s", outText)
		}
		return m.Status(context.Background()), nil

	case <-time.After(30 * time.Second):
		m.mu.Lock()
		m.cancelPendingLocked()
		m.mu.Unlock()
		return m.Status(context.Background()), errors.New("timed out waiting for agy to complete OAuth token exchange")
	}
}

func (m *AntigravityAuthManager) Logout(ctx context.Context) (AntigravityAuthStatus, error) {
	m.mu.Lock()
	m.cancelPendingLocked()
	m.mu.Unlock()

	bin := resolveAgyBinary()
	if bin == "" {
		return AntigravityAuthStatus{}, errors.New("agy CLI not installed")
	}
	lCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if out, err := exec.CommandContext(lCtx, bin, "logout").CombinedOutput(); err != nil {
		return m.Status(ctx), fmt.Errorf("agy logout failed: %s", cleanAgyOutput(string(out)))
	}
	return m.Status(ctx), nil
}

func streamAntigravity(
	ctx context.Context,
	model string,
	prompt string,
	onToken func(string),
	onLog func(stream, line string),
) error {
	bin := resolveAgyBinary()
	if bin == "" {
		return errors.New("agy CLI is not installed on phone")
	}

	args := []string{
		"-p", prompt,
		"--output-format", "stream-json",
		"--disable-slash-commands",
	}
	if strings.TrimSpace(model) != "" && model != "default" {
		args = append(args, "--model", strings.TrimSpace(model))
	}

	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if home, err := os.UserHomeDir(); err == nil {
		cmd.Dir = home
	}

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return err
	}

	if err := cmd.Start(); err != nil {
		return fmt.Errorf("spawn agy: %w", err)
	}

	doneWatch := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			if cmd.Process != nil {
				_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
			}
		case <-doneWatch:
		}
	}()

	var wg sync.WaitGroup
	var emittedTokens bool
	var stderrLines []string
	var stderrMu sync.Mutex

	wg.Add(2)
	go func() {
		defer wg.Done()
		sc := bufio.NewScanner(stderr)
		sc.Buffer(make([]byte, 0, 16*1024), 256*1024)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if line == "" || strings.Contains(line, "logging before google.Init") || strings.Contains(line, "server_zerog.go") {
				continue
			}
			stderrMu.Lock()
			stderrLines = append(stderrLines, line)
			stderrMu.Unlock()
			onLog("stderr", line)
		}
	}()

	go func() {
		defer wg.Done()
		sc := bufio.NewScanner(stdout)
		sc.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if line == "" {
				continue
			}
			var ev struct {
				Event      string `json:"event"`
				StepUpdate *struct {
					StepIndex int    `json:"step_index"`
					State     string `json:"state"`
					StepType  string `json:"step_type"`
					TextDelta string `json:"text_delta"`
				} `json:"step_update"`
				Result *struct {
					Status          string  `json:"status"`
					Response        string  `json:"response"`
					Error           string  `json:"error"`
					DurationSeconds float64 `json:"duration_seconds"`
					Usage           *struct {
						InputTokens    int `json:"input_tokens"`
						OutputTokens   int `json:"output_tokens"`
						ThinkingTokens int `json:"thinking_tokens"`
						TotalTokens    int `json:"total_tokens"`
					} `json:"usage"`
				} `json:"result"`
			}
			if err := json.Unmarshal([]byte(line), &ev); err != nil {
				onLog("stdout", line)
				continue
			}

			switch ev.Event {
			case "init":
				onLog("system", "Antigravity session initialized")
			case "step_update":
				if ev.StepUpdate != nil {
					if ev.StepUpdate.TextDelta != "" {
						emittedTokens = true
						onToken(ev.StepUpdate.TextDelta)
					} else if ev.StepUpdate.StepType != "" && ev.StepUpdate.StepType != "user_input" && ev.StepUpdate.StepType != "agent_response" {
						onLog("system", fmt.Sprintf("[step %d] %s (%s)", ev.StepUpdate.StepIndex, ev.StepUpdate.StepType, ev.StepUpdate.State))
					}
				}
			case "result":
				if ev.Result != nil {
					if !emittedTokens && ev.Result.Response != "" {
						emittedTokens = true
						onToken(ev.Result.Response)
					}
					if ev.Result.Usage != nil {
						onLog("system", fmt.Sprintf(
							"Antigravity %s · %.1fs · in=%d out=%d think=%d total=%d tokens",
							ev.Result.Status,
							ev.Result.DurationSeconds,
							ev.Result.Usage.InputTokens,
							ev.Result.Usage.OutputTokens,
							ev.Result.Usage.ThinkingTokens,
							ev.Result.Usage.TotalTokens,
						))
					}
				}
			}
		}
	}()

	wg.Wait()
	err = cmd.Wait()
	close(doneWatch)

	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		stderrMu.Lock()
		detail := strings.Join(stderrLines, " | ")
		stderrMu.Unlock()
		if detail != "" {
			return fmt.Errorf("antigravity error: %s", detail)
		}
		return fmt.Errorf("antigravity exited: %w", err)
	}
	return nil
}
