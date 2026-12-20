package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

// resolveCodexBinary finds the standalone Codex CLI binary, mirroring
// resolveAgyBinary's search order (user-local install first, then the
// Termux prefix, then PATH).
func resolveCodexBinary() string {
	home, _ := os.UserHomeDir()
	candidates := []string{
		filepath.Join(home, ".local", "bin", "codex"),
		"/data/data/com.termux/files/home/.local/bin/codex",
		"/data/data/com.termux/files/usr/bin/codex",
	}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c
		}
	}
	if p, err := exec.LookPath("codex"); err == nil {
		return p
	}
	return ""
}

// codexAgentMessageText extracts the final agent message text from a
// `codex exec --json` event line. ok is false for every other event type.
func codexAgentMessageText(line string) (text string, ok bool) {
	var ev struct {
		Type string `json:"type"`
		Item struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"item"`
	}
	if err := json.Unmarshal([]byte(line), &ev); err != nil {
		return "", false
	}
	if ev.Type != "item.completed" || ev.Item.Type != "agent_message" {
		return "", false
	}
	return ev.Item.Text, true
}

// streamCodex runs `codex exec --json` against the phone's ChatGPT
// (Codex) sign-in and emits each completed agent message. The sandbox is
// danger-full-access because Android has no Landlock/bubblewrap for the
// workspace-write sandbox; exec is non-interactive and the prompt comes
// from the harness user, same trust level as the shell provider.
func streamCodex(
	ctx context.Context,
	model string,
	prompt string,
	onToken func(string),
	onLog func(stream, line string),
) error {
	bin := resolveCodexBinary()
	if bin == "" {
		return errors.New("codex CLI is not installed on phone")
	}

	args := []string{
		"exec",
		"--json",
		"--skip-git-repo-check",
		"--sandbox", "danger-full-access",
	}
	if strings.TrimSpace(model) != "" {
		args = append(args, "--model", strings.TrimSpace(model))
	}
	args = append(args, prompt)

	cmd := exec.CommandContext(ctx, bin, args...)
	prepareChild(cmd)
	// codex exec reads any piped stdin as additional prompt input; with a
	// nil Stdin it inherits /dev/null, matching interactive terminal use.
	if home, err := os.UserHomeDir(); err == nil {
		cmd.Dir = home
		// rustls finds no system root store on Android; point it at the CA
		// bundle staged next to the Codex credentials when present.
		if _, err := os.Stat(filepath.Join(home, ".codex", "cacerts.pem")); err == nil {
			if os.Getenv("SSL_CERT_FILE") == "" {
				cmd.Env = append(os.Environ(), "SSL_CERT_FILE="+filepath.Join(home, ".codex", "cacerts.pem"))
			}
		}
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
		return fmt.Errorf("spawn codex: %w", err)
	}

	doneWatch := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			if cmd.Process != nil {
				killProcessGroup(cmd.Process)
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
			if line == "" {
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
			if text, ok := codexAgentMessageText(line); ok && text != "" {
				onToken(text)
				emittedTokens = true
				continue
			}
			onLog("stdout", line)
		}
	}()

	wg.Wait()
	close(doneWatch)
	waitErr := cmd.Wait()

	if waitErr != nil {
		stderrMu.Lock()
		tail := stderrLines
		if len(tail) > 5 {
			tail = tail[len(tail)-5:]
		}
		stderrMu.Unlock()
		if len(tail) > 0 {
			return fmt.Errorf("codex exec failed: %w: %s", waitErr, strings.Join(tail, " | "))
		}
		return fmt.Errorf("codex exec failed: %w", waitErr)
	}
	if !emittedTokens {
		return errors.New("codex exec completed without an agent message")
	}
	return nil
}
