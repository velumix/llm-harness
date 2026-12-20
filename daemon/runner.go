package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

// nobodyUID/GID is the fail-closed identity used for child processes
// when the daemon runs as root but HARNESS_RUN_UID is unset/invalid:
// user-supplied shell/plugin code must never execute as uid 0 just
// because the daemon does (e.g. the Magisk root service on the phone).
const (
	nobodyUID = 65534
	nobodyGID = 65534
)

// resolveRunIdentity decides which uid/gid child processes should run
// under. Non-root daemons keep their own identity (ok=false). A root
// daemon drops children to HARNESS_RUN_UID/HARNESS_RUN_GID when set
// (on the phone: the Termux app uid, so runs keep access to the Termux
// home), otherwise to nobody.
func resolveRunIdentity(euid int, uidEnv, gidEnv string) (uid, gid int, ok bool) {
	if euid != 0 {
		return 0, 0, false
	}
	uid, err := strconv.Atoi(strings.TrimSpace(uidEnv))
	if err != nil || uid <= 0 {
		uid = nobodyUID
	}
	gid = uid
	if v, err := strconv.Atoi(strings.TrimSpace(gidEnv)); err == nil && v > 0 {
		gid = v
	}
	if uid == nobodyUID && strings.TrimSpace(gidEnv) == "" {
		gid = nobodyGID
	}
	return uid, gid, true
}

func (a *App) executeRun(ctx context.Context, run Run) {
	defer a.unregisterActive(run.ID)

	started := time.Now()
	a.setStatus(run.ID, "running", "")

	var outBuf strings.Builder
	emitToken := func(tok string) {
		if tok == "" {
			return
		}
		outBuf.WriteString(tok)
		a.emitLog(run.ID, "token", tok)
	}

	var runErr error
	switch {
	case run.Mode == "shell" || strings.HasPrefix(run.Prompt, "/sh "):
		cmdStr := run.Prompt
		if strings.HasPrefix(cmdStr, "/sh ") {
			cmdStr = strings.TrimSpace(strings.TrimPrefix(cmdStr, "/sh "))
		}
		runErr = a.runShellCommand(ctx, run.ID, cmdStr, &outBuf)

	default:
		cfg, err := a.store.GetSettings()
		if err != nil {
			runErr = fmt.Errorf("load settings: %w", err)
			break
		}
		provider := run.Provider
		if provider == "" {
			provider = cfg.DefaultProvider
		}
		model := run.Model
		if model == "" {
			model = defaultModelForProvider(provider, cfg.DefaultModel)
		}

		a.emitLog(run.ID, "system", fmt.Sprintf("Dispatching to %s (%s) on %s", provider, model, a.hostname))

		switch provider {
		case "antigravity":
			runErr = streamAntigravity(ctx, model, run.Prompt, emitToken, func(stream, line string) {
				a.emitLog(run.ID, stream, line)
			})
		case "anthropic":
			if cfg.AnthropicKey == "" {
				runErr = errors.New("anthropic_api_key not configured — open Settings to add your key (or switch mode to Shell / Echo)")
			} else {
				runErr = streamAnthropic(ctx, cfg.AnthropicKey, model, cfg.SystemPrompt, run.Prompt, emitToken)
			}
		case "openai":
			if cfg.OpenAIKey == "" && strings.Contains(cfg.OpenAIBaseURL, "api.openai.com") {
				runErr = errors.New("openai_api_key not configured — open Settings to add your key (or point OpenAI Base URL to a local/Ollama endpoint)")
			} else {
				runErr = streamOpenAI(ctx, cfg.OpenAIBaseURL, cfg.OpenAIKey, model, cfg.SystemPrompt, run.Prompt, emitToken)
			}
		case "muse":
			runErr = streamMuse(ctx, model, run.Prompt, emitToken, func(stream, line string) {
				a.emitLog(run.ID, stream, line)
			})
		case "chatgpt":
			runErr = streamCodex(ctx, model, run.Prompt, emitToken, func(stream, line string) {
				a.emitLog(run.ID, stream, line)
			})
		case "gemini":
			if cfg.GeminiKey == "" {
				runErr = errors.New("gemini_api_key not configured — open Settings to add your key")
			} else {
				runErr = streamGemini(ctx, cfg.GeminiKey, model, cfg.SystemPrompt, run.Prompt, emitToken)
			}
		case "echo":
			runErr = streamEchoDemo(ctx, a.hostname, run.Prompt, emitToken)
		default:
			runErr = fmt.Errorf("unsupported provider %q", provider)
		}
	}

	durMs := time.Since(started).Milliseconds()
	if errors.Is(ctx.Err(), context.Canceled) {
		a.emitLog(run.ID, "system", fmt.Sprintf("Run cancelled after %dms", durMs))
		a.finishRun(run.ID, "cancelled", outBuf.String(), "cancelled by user", durMs)
		return
	}
	if runErr != nil {
		a.emitLog(run.ID, "stderr", runErr.Error())
		a.finishRun(run.ID, "failed", outBuf.String(), runErr.Error(), durMs)
		return
	}

	a.emitLog(run.ID, "system", fmt.Sprintf("Completed in %dms", durMs))
	a.finishRun(run.ID, "done", outBuf.String(), "", durMs)
}

func defaultModelForProvider(provider, fallback string) string {
	switch provider {
	case "antigravity":
		return "default"
	case "anthropic":
		if strings.HasPrefix(fallback, "claude") {
			return fallback
		}
		return "claude-sonnet-4-20250514"
	case "openai":
		if strings.HasPrefix(fallback, "gpt") || strings.HasPrefix(fallback, "o1") || strings.HasPrefix(fallback, "o3") {
			return fallback
		}
		return "gpt-4o-mini"
	case "gemini":
		if strings.HasPrefix(fallback, "gemini") {
			return fallback
		}
		return "gemini-2.5-flash"
	case "chatgpt":
		if strings.HasPrefix(fallback, "gpt-") {
			return fallback
		}
		return "gpt-6.3-astra"
	case "muse":
		if strings.HasPrefix(fallback, "muse-") {
			return fallback
		}
		return "muse-ember-1.1"
	case "echo":
		return "local-echo"
	default:
		return fallback
	}
}

func (a *App) runShellCommand(ctx context.Context, runID, cmdStr string, outBuf *strings.Builder) error {
	if strings.TrimSpace(cmdStr) == "" {
		return errors.New("empty shell command")
	}
	runCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	shell := "/data/data/com.termux/files/usr/bin/bash"
	if _, err := os.Stat(shell); err != nil {
		shell = "sh"
	}
	a.emitLog(runID, "system", fmt.Sprintf("$ %s", cmdStr))

	cmd := exec.Command(shell, "-c", cmdStr)
	// Put child in its own process group so cancelling kills pipelines (e.g. sleep/subshells) cleanly.
	prepareChild(cmd)

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}

	doneWatch := make(chan struct{})
	go func() {
		select {
		case <-runCtx.Done():
			if cmd.Process != nil {
				killProcessGroup(cmd.Process)
			}
		case <-doneWatch:
		}
	}()

	var bufMu sync.Mutex
	var wg sync.WaitGroup
	streamPipe := func(streamName string, r io.Reader) {
		defer wg.Done()
		sc := bufio.NewScanner(r)
		sc.Buffer(make([]byte, 0, 64*1024), 1024*1024)
		for sc.Scan() {
			line := sc.Text()
			bufMu.Lock()
			if outBuf.Len() > 0 {
				outBuf.WriteByte('\n')
			}
			outBuf.WriteString(line)
			bufMu.Unlock()
			a.emitLog(runID, streamName, line)
		}
	}
	wg.Add(2)
	go streamPipe("stdout", stdout)
	go streamPipe("stderr", stderr)
	wg.Wait()

	err = cmd.Wait()
	close(doneWatch)
	if runCtx.Err() != nil {
		return runCtx.Err()
	}
	return err
}

func streamEchoDemo(ctx context.Context, hostname, prompt string, onToken func(string)) error {
	chunks := []string{
		fmt.Sprintf("Echo harness ready on `%s`.\n\n", hostname),
		fmt.Sprintf("**Prompt received:** %s\n\n", prompt),
		"To stream live responses from real models, click **⚙ Settings** in the top bar and save an ",
		"**Anthropic**, **OpenAI** (or OpenAI-compatible/Ollama), or **Gemini** API key directly onto your phone's SQLite database. ",
		"API keys stay strictly on your Pixel 7 Pro over Tailscale HTTPS and are never stored in the browser.\n",
	}
	for _, c := range chunks {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(110 * time.Millisecond):
			onToken(c)
		}
	}
	return nil
}

func streamAnthropic(ctx context.Context, apiKey, model, systemPrompt, prompt string, onToken func(string)) error {
	body := map[string]any{
		"model":      model,
		"max_tokens": 4096,
		"stream":     true,
		"messages": []map[string]string{
			{"role": "user", "content": prompt},
		},
	}
	if strings.TrimSpace(systemPrompt) != "" {
		body["system"] = systemPrompt
	}
	raw, _ := json.Marshal(body)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.anthropic.com/v1/messages", bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", apiKey)
	req.Header.Set("anthropic-version", "2023-06-01")

	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("anthropic HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(msg)))
	}

	return readSSE(resp.Body, func(data string) error {
		var ev struct {
			Type  string `json:"type"`
			Delta struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"delta"`
			Error *struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if err := json.Unmarshal([]byte(data), &ev); err != nil {
			return nil
		}
		if ev.Error != nil && ev.Error.Message != "" {
			return errors.New(ev.Error.Message)
		}
		if ev.Type == "content_block_delta" && ev.Delta.Text != "" {
			onToken(ev.Delta.Text)
		}
		return nil
	})
}

func streamOpenAI(ctx context.Context, baseURL, apiKey, model, systemPrompt, prompt string, onToken func(string)) error {
	base := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if base == "" {
		base = "https://api.openai.com/v1"
	}
	msgs := make([]map[string]string, 0, 2)
	if strings.TrimSpace(systemPrompt) != "" {
		msgs = append(msgs, map[string]string{"role": "system", "content": systemPrompt})
	}
	msgs = append(msgs, map[string]string{"role": "user", "content": prompt})

	raw, _ := json.Marshal(map[string]any{
		"model":    model,
		"stream":   true,
		"messages": msgs,
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/chat/completions", bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+apiKey)
	}

	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("openai HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(msg)))
	}

	return readSSE(resp.Body, func(data string) error {
		if data == "[DONE]" {
			return nil
		}
		var ev struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(data), &ev); err != nil {
			return nil
		}
		for _, c := range ev.Choices {
			if c.Delta.Content != "" {
				onToken(c.Delta.Content)
			}
		}
		return nil
	})
}

func streamGemini(ctx context.Context, apiKey, model, systemPrompt, prompt string, onToken func(string)) error {
	endpoint := fmt.Sprintf(
		"https://generativelanguage.googleapis.com/v1beta/models/%s:streamGenerateContent?alt=sse&key=%s",
		url.PathEscape(model),
		url.QueryEscape(apiKey),
	)
	body := map[string]any{
		"contents": []map[string]any{
			{
				"role":  "user",
				"parts": []map[string]string{{"text": prompt}},
			},
		},
	}
	if strings.TrimSpace(systemPrompt) != "" {
		body["systemInstruction"] = map[string]any{
			"parts": []map[string]string{{"text": systemPrompt}},
		}
	}
	raw, _ := json.Marshal(body)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("gemini HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(msg)))
	}

	return readSSE(resp.Body, func(data string) error {
		var ev struct {
			Candidates []struct {
				Content struct {
					Parts []struct {
						Text string `json:"text"`
					} `json:"parts"`
				} `json:"content"`
			} `json:"candidates"`
		}
		if err := json.Unmarshal([]byte(data), &ev); err != nil {
			return nil
		}
		for _, c := range ev.Candidates {
			for _, p := range c.Content.Parts {
				if p.Text != "" {
					onToken(p.Text)
				}
			}
		}
		return nil
	})
}

func readSSE(r io.Reader, onData func(string) error) error {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
	for sc.Scan() {
		line := sc.Text()
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		payload := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if payload == "" {
			continue
		}
		if err := onData(payload); err != nil {
			return err
		}
	}
	return sc.Err()
}
