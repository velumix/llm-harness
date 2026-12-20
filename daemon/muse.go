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
	"strings"
	"sync"
)

// resolveMuseBinary finds the standalone Muse CLI binary.
func resolveMuseBinary() string {
	home, _ := os.UserHomeDir()
	candidates := []string{
		filepath.Join(home, ".local", "bin", "muse"),
		"/data/data/com.termux/files/home/.local/bin/muse",
	}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c
		}
	}
	if p, err := exec.LookPath("muse"); err == nil {
		return p
	}
	return ""
}

func resolveProotBinary() string {
	candidates := []string{
		"/data/data/com.termux/files/usr/bin/proot",
	}
	if home, err := os.UserHomeDir(); err == nil {
		candidates = append(candidates, filepath.Join(home, ".local", "bin", "proot"))
	}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c
		}
	}
	if p, err := exec.LookPath("proot"); err == nil {
		return p
	}
	return ""
}

// copyTreeContents copies srcDir's entries into dstDir (best effort,
// symlinks preserved). Used to stage the fake rootfs /etc.
func copyTreeContents(srcDir, dstDir string) {
	entries, err := os.ReadDir(srcDir)
	if err != nil {
		return
	}
	for _, e := range entries {
		src := filepath.Join(srcDir, e.Name())
		dst := filepath.Join(dstDir, e.Name())
		info, err := os.Lstat(src)
		if err != nil {
			continue
		}
		switch {
		case info.Mode()&os.ModeSymlink != 0:
			target, err := os.Readlink(src)
			if err == nil {
				_ = os.Symlink(target, dst)
			}
		case e.IsDir():
			if err := os.MkdirAll(dst, 0755); err == nil {
				copyTreeContents(src, dst)
			}
		case info.Mode().IsRegular():
			copyFileContents(src, dst, info.Mode().Perm())
		}
	}
}

func copyFileContents(src, dst string, perm os.FileMode) {
	in, err := os.Open(src)
	if err != nil {
		return
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, perm)
	if err != nil {
		return
	}
	defer out.Close()
	_, _ = io.Copy(out, in)
}

// ensureMuseRootfs builds (once) the proot fake rootfs under
// $HOME/.local/share/muse/rootfs. Muse's held-path walker rejects the
// Android /etc symlink and the restricted host /tmp, so it runs inside a
// proot fake root whose /etc is a real directory populated from
// /system/etc plus a resolv.conf for its musl resolver.
func ensureMuseRootfs(home string) (string, error) {
	rootfs := filepath.Join(home, ".local", "share", "muse", "rootfs")
	for _, d := range []string{"etc", "tmp", "bin", "lib", "lib64"} {
		if err := os.MkdirAll(filepath.Join(rootfs, d), 0755); err != nil {
			return "", err
		}
	}
	etcDir := filepath.Join(rootfs, "etc")
	resolv := filepath.Join(etcDir, "resolv.conf")
	if _, err := os.Stat(resolv); os.IsNotExist(err) {
		copyTreeContents("/system/etc", etcDir)
		_ = os.WriteFile(resolv, []byte("nameserver 8.8.8.8\nnameserver 8.8.4.4\n"), 0644)
	}
	return rootfs, nil
}

// museDeltaText extracts streaming text from a `muse exec --json` event.
func museDeltaText(line string) (string, bool) {
	var ev struct {
		PayloadType string `json:"payload_type"`
		Payload     struct {
			Text string `json:"text"`
			Kind string `json:"kind"`
		} `json:"payload"`
	}
	if err := json.Unmarshal([]byte(line), &ev); err != nil {
		return "", false
	}
	if ev.PayloadType != "run.output.delta" || ev.Payload.Text == "" {
		return "", false
	}
	if ev.Payload.Kind != "" && ev.Payload.Kind != "run_output_delta" {
		return "", false
	}
	return ev.Payload.Text, true
}

// streamMuse runs Muse via proot (see ensureMuseRootfs) and streams
// run.output.delta text as tokens.
func streamMuse(
	ctx context.Context,
	model string,
	prompt string,
	onToken func(string),
	onLog func(stream, line string),
) error {
	bin := resolveMuseBinary()
	if bin == "" {
		return errors.New("muse CLI is not installed on phone")
	}
	proot := resolveProotBinary()
	if proot == "" {
		return errors.New("proot is not installed on phone (needed to run Muse under a fake rootfs)")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return fmt.Errorf("home dir: %w", err)
	}
	rootfs, err := ensureMuseRootfs(home)
	if err != nil {
		return fmt.Errorf("prepare muse rootfs: %w", err)
	}
	tmpDir := filepath.Join(home, ".local", "share", "muse", "tmp")
	if err := os.MkdirAll(tmpDir, 0755); err != nil {
		return fmt.Errorf("prepare muse tmp: %w", err)
	}

	args := []string{
		"-r", rootfs,
		"-b", "/data",
		"-b", "/proc",
		"-b", "/dev",
		"-b", "/system",
		"-b", "/apex",
		"-b", "/linkerconfig",
		"-b", "/system/bin:/bin",
		"-b", "/system/lib:/lib",
		"-b", "/system/lib64:/lib64",
		bin,
		"exec",
		"--json",
		"--workspace", home,
	}
	if strings.TrimSpace(model) != "" {
		args = append(args, "--model", strings.TrimSpace(model))
	}
	args = append(args, prompt)

	cmd := exec.CommandContext(ctx, proot, args...)
	prepareChild(cmd)
	cmd.Dir = home
	env := append(os.Environ(), "TMPDIR="+tmpDir)
	if _, err := os.Stat(filepath.Join(home, ".codex", "cacerts.pem")); err == nil && os.Getenv("SSL_CERT_FILE") == "" {
		env = append(env, "SSL_CERT_FILE="+filepath.Join(home, ".codex", "cacerts.pem"))
	}
	cmd.Env = env

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("spawn muse (proot): %w", err)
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
			if text, ok := museDeltaText(line); ok {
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
			return fmt.Errorf("muse exec failed: %w: %s", waitErr, strings.Join(tail, " | "))
		}
		return fmt.Errorf("muse exec failed: %w", waitErr)
	}
	if !emittedTokens {
		return errors.New("muse exec completed without output text")
	}
	return nil
}
