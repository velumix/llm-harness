package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
)

var pluginSlugRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,47}$`)

type PluginArg struct {
	Name        string `json:"name"`
	Label       string `json:"label"`
	Type        string `json:"type"` // "text" | "url" | "number" | "textarea"
	Required    bool   `json:"required,omitempty"`
	Default     string `json:"default,omitempty"`
	Placeholder string `json:"placeholder,omitempty"`
}

type PluginManifest struct {
	Name        string      `json:"name"`
	Title       string      `json:"title"`
	Description string      `json:"description"`
	Category    string      `json:"category,omitempty"`
	Entrypoint  string      `json:"entrypoint,omitempty"`
	OutputMode  string      `json:"output_mode,omitempty"` // "markdown" | "terminal"
	Args        []PluginArg `json:"args,omitempty"`
	HasVenv     bool        `json:"has_venv,omitempty"`
}

type PluginDetail struct {
	Manifest PluginManifest `json:"manifest"`
	Code     string         `json:"code"`
}

type PluginsListResponse struct {
	PythonInstalled bool             `json:"python_installed"`
	PythonVersion   string           `json:"python_version,omitempty"`
	PluginsDir      string           `json:"plugins_dir"`
	Plugins         []PluginManifest `json:"plugins"`
}

type PluginManager struct {
	dir string
}

func NewPluginManager(dir string) *PluginManager {
	_ = os.MkdirAll(dir, 0o755)
	pm := &PluginManager{dir: dir}
	pm.seedStarterPlugins()
	return pm
}

func resolvePythonBinary(pluginDir string) string {
	// Prefer a plugin-local virtualenv if present
	if pluginDir != "" {
		venvPy := filepath.Join(pluginDir, ".venv", "bin", "python")
		if st, err := os.Stat(venvPy); err == nil && !st.IsDir() {
			return venvPy
		}
	}
	candidates := []string{
		"/data/data/com.termux/files/usr/bin/python3",
		"/data/data/com.termux/files/usr/bin/python",
	}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c
		}
	}
	if p, err := exec.LookPath("python3"); err == nil {
		return p
	}
	if p, err := exec.LookPath("python"); err == nil {
		return p
	}
	return ""
}

func (pm *PluginManager) pythonInfo(ctx context.Context) (bool, string) {
	bin := resolvePythonBinary("")
	if bin == "" {
		return false, ""
	}
	c, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(c, bin, "--version").CombinedOutput()
	if err != nil {
		return true, "python3"
	}
	return true, strings.TrimSpace(string(out))
}

func (pm *PluginManager) List(ctx context.Context) (PluginsListResponse, error) {
	installed, ver := pm.pythonInfo(ctx)
	resp := PluginsListResponse{
		PythonInstalled: installed,
		PythonVersion:   ver,
		PluginsDir:      pm.dir,
		Plugins:         make([]PluginManifest, 0),
	}

	entries, err := os.ReadDir(pm.dir)
	if err != nil {
		if os.IsNotExist(err) {
			return resp, nil
		}
		return resp, err
	}

	for _, e := range entries {
		if !e.IsDir() || !pluginSlugRe.MatchString(e.Name()) {
			continue
		}
		m, err := pm.readManifest(e.Name())
		if err != nil {
			continue
		}
		resp.Plugins = append(resp.Plugins, m)
	}
	sort.Slice(resp.Plugins, func(i, j int) bool {
		return resp.Plugins[i].Name < resp.Plugins[j].Name
	})
	return resp, nil
}

func (pm *PluginManager) readManifest(name string) (PluginManifest, error) {
	if !pluginSlugRe.MatchString(name) {
		return PluginManifest{}, errors.New("invalid plugin name")
	}
	pDir := filepath.Join(pm.dir, name)
	raw, err := os.ReadFile(filepath.Join(pDir, "plugin.json"))
	if err != nil {
		return PluginManifest{}, err
	}
	var m PluginManifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return PluginManifest{}, err
	}
	m.Name = name
	if m.Title == "" {
		m.Title = name
	}
	if m.Entrypoint == "" {
		m.Entrypoint = "main.py"
	}
	if m.OutputMode == "" {
		m.OutputMode = "markdown"
	}
	if m.Category == "" {
		m.Category = "utility"
	}
	if st, err := os.Stat(filepath.Join(pDir, ".venv", "bin", "python")); err == nil && !st.IsDir() {
		m.HasVenv = true
	}
	return m, nil
}

func (pm *PluginManager) Get(name string) (PluginDetail, error) {
	m, err := pm.readManifest(name)
	if err != nil {
		return PluginDetail{}, err
	}
	entryPath := filepath.Join(pm.dir, name, filepath.Base(m.Entrypoint))
	codeBytes, err := os.ReadFile(entryPath)
	if err != nil && !os.IsNotExist(err) {
		return PluginDetail{}, err
	}
	return PluginDetail{
		Manifest: m,
		Code:     string(codeBytes),
	}, nil
}

func (pm *PluginManager) Save(name string, detail PluginDetail) (PluginDetail, error) {
	if !pluginSlugRe.MatchString(name) {
		return PluginDetail{}, errors.New("plugin name must match ^[a-z0-9][a-z0-9_-]{0,47}$")
	}
	m := detail.Manifest
	m.Name = name
	if strings.TrimSpace(m.Title) == "" {
		m.Title = name
	}
	if strings.TrimSpace(m.Entrypoint) == "" {
		m.Entrypoint = "main.py"
	}
	m.Entrypoint = filepath.Base(m.Entrypoint)
	if m.OutputMode != "terminal" && m.OutputMode != "markdown" {
		m.OutputMode = "markdown"
	}
	if strings.TrimSpace(m.Category) == "" {
		m.Category = "custom"
	}
	m.HasVenv = false

	pDir := filepath.Join(pm.dir, name)
	if err := os.MkdirAll(pDir, 0o755); err != nil {
		return PluginDetail{}, err
	}
	manifestBytes, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return PluginDetail{}, err
	}
	if err := os.WriteFile(filepath.Join(pDir, "plugin.json"), append(manifestBytes, '\n'), 0o644); err != nil {
		return PluginDetail{}, err
	}
	if err := os.WriteFile(filepath.Join(pDir, m.Entrypoint), []byte(detail.Code), 0o755); err != nil {
		return PluginDetail{}, err
	}
	return pm.Get(name)
}

func (pm *PluginManager) Delete(name string) (bool, error) {
	if !pluginSlugRe.MatchString(name) {
		return false, errors.New("invalid plugin name")
	}
	pDir := filepath.Join(pm.dir, name)
	if _, err := os.Stat(pDir); os.IsNotExist(err) {
		return false, nil
	}
	if err := os.RemoveAll(pDir); err != nil {
		return false, err
	}
	return true, nil
}

func (a *App) executePluginRun(ctx context.Context, run Run, pluginName string, args map[string]any) {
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

	runErr := a.runPythonPlugin(ctx, run.ID, pluginName, args, emitToken, &outBuf)
	durMs := time.Since(started).Milliseconds()

	if errors.Is(ctx.Err(), context.Canceled) {
		a.emitLog(run.ID, "system", fmt.Sprintf("Plugin cancelled after %dms", durMs))
		a.finishRun(run.ID, "cancelled", outBuf.String(), "cancelled by user", durMs)
		return
	}
	if runErr != nil {
		a.emitLog(run.ID, "stderr", runErr.Error())
		a.finishRun(run.ID, "failed", outBuf.String(), runErr.Error(), durMs)
		return
	}
	a.emitLog(run.ID, "system", fmt.Sprintf("Plugin %q completed in %dms", pluginName, durMs))
	a.finishRun(run.ID, "done", outBuf.String(), "", durMs)
}

func (a *App) runPythonPlugin(
	ctx context.Context,
	runID string,
	pluginName string,
	args map[string]any,
	emitToken func(string),
	outBuf *strings.Builder,
) error {
	m, err := a.plugins.readManifest(pluginName)
	if err != nil {
		return fmt.Errorf("load plugin %q: %w", pluginName, err)
	}
	pDir := filepath.Join(a.plugins.dir, pluginName)
	pyBin := resolvePythonBinary(pDir)
	if pyBin == "" {
		return errors.New("python3 is not installed on the phone (run `pkg install python` in Termux)")
	}
	entryPath := filepath.Join(pDir, filepath.Base(m.Entrypoint))
	if _, err := os.Stat(entryPath); err != nil {
		return fmt.Errorf("plugin entrypoint missing: %s", entryPath)
	}

	runCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	a.emitLog(runID, "system", fmt.Sprintf("Running Python plugin %s (%s)", m.Title, filepath.Base(pyBin)))

	if args == nil {
		args = map[string]any{}
	}
	stdinBytes, _ := json.Marshal(args)

	cmd := exec.Command(pyBin, "-u", entryPath)
	cmd.Dir = pDir
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Stdin = bytes.NewReader(stdinBytes)
	cmd.Env = append(os.Environ(),
		"PYTHONUNBUFFERED=1",
		"HARNESS_RUN_ID="+runID,
		"HARNESS_PLUGIN_NAME="+pluginName,
		"HARNESS_PLUGIN_DIR="+pDir,
	)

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
				_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
			}
		case <-doneWatch:
		}
	}()

	var wg sync.WaitGroup
	var bufMu sync.Mutex
	wg.Add(2)

	go func() {
		defer wg.Done()
		sc := bufio.NewScanner(stdout)
		sc.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
		for sc.Scan() {
			line := sc.Text()
			if strings.HasPrefix(line, "@@LOG:") {
				a.emitLog(runID, "system", strings.TrimSpace(strings.TrimPrefix(line, "@@LOG:")))
				continue
			}
			if strings.HasPrefix(line, "@@TOKEN:") {
				tok := strings.TrimPrefix(line, "@@TOKEN:")
				bufMu.Lock()
				emitToken(tok + "\n")
				bufMu.Unlock()
				continue
			}
			if m.OutputMode == "markdown" {
				bufMu.Lock()
				emitToken(line + "\n")
				bufMu.Unlock()
			} else {
				bufMu.Lock()
				if outBuf.Len() > 0 {
					outBuf.WriteByte('\n')
				}
				outBuf.WriteString(line)
				bufMu.Unlock()
				a.emitLog(runID, "stdout", line)
			}
		}
	}()

	go func() {
		defer wg.Done()
		sc := bufio.NewScanner(stderr)
		sc.Buffer(make([]byte, 0, 16*1024), 512*1024)
		for sc.Scan() {
			a.emitLog(runID, "stderr", sc.Text())
		}
	}()

	wg.Wait()
	err = cmd.Wait()
	close(doneWatch)
	if runCtx.Err() != nil {
		return runCtx.Err()
	}
	return err
}

func (pm *PluginManager) seedStarterPlugins() {
	entries, err := os.ReadDir(pm.dir)
	if err == nil && len(entries) > 0 {
		return
	}

	starters := []PluginDetail{
		{
			Manifest: PluginManifest{
				Name:        "sys-audit",
				Title:       "Pixel 7 Pro Health Report",
				Description: "Generates a rich Markdown hardware, Python, storage, and CLI tool audit from your phone.",
				Category:    "system",
				Entrypoint:  "main.py",
				OutputMode:  "markdown",
				Args:        []PluginArg{},
			},
			Code: `import json, os, platform, shutil, subprocess, sys, time

_ = json.loads(sys.stdin.read() or "{}")

def run(cmd):
    try:
        return subprocess.check_output(cmd, shell=True, text=True, timeout=5).strip()
    except Exception:
        return "n/a"

print("@@LOG:Collecting Pixel 7 Pro hardware & runtime telemetry...")
mem = {}
try:
    with open("/proc/meminfo") as f:
        for line in f:
            k, v = line.split(":", 1)
            mem[k.strip()] = int(v.strip().split()[0]) // 1024
except Exception:
    pass

total_mb = mem.get("MemTotal", 0)
avail_mb = mem.get("MemAvailable", 0)
used_mb = max(0, total_mb - avail_mb)
disk = shutil.disk_usage("/data")
agy_ver = run("agy --version 2>/dev/null | tail -n 1")

print("# Pixel 7 Pro · Python System Audit")
print()
print("| Metric | Value |")
print("| :--- | :--- |")
print(f"| **Python** | «{platform.python_version()}» ({platform.machine()}) |")
print(f"| **Kernel** | «{platform.release()}» |")
print(f"| **CPU Cores** | «{os.cpu_count()}» |")
print(f"| **Memory** | «{used_mb} MB» used / «{total_mb} MB» total («{avail_mb} MB» free) |")
print(f"| **Storage (/data)** | «{disk.used // (1024**3)} GB» used / «{disk.total // (1024**3)} GB» total («{disk.free // (1024**3)} GB» free) |")
print(f"| **Antigravity CLI** | «{agy_ver}» |")
print(f"| **Timestamp (UTC)** | «{time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime())}» |")
`,
		},
		{
			Manifest: PluginManifest{
				Name:        "web-fetch",
				Title:       "Web Page Reader",
				Description: "Fetches any web page from your phone and extracts clean, readable Markdown text.",
				Category:    "web",
				Entrypoint:  "main.py",
				OutputMode:  "markdown",
				Args: []PluginArg{
					{Name: "url", Label: "Target URL", Type: "url", Required: true, Placeholder: "https://example.com"},
					{Name: "max_chars", Label: "Max Characters", Type: "number", Default: "6000", Placeholder: "6000"},
				},
			},
			Code: `import json, re, sys, urllib.request
from html.parser import HTMLParser

params = json.loads(sys.stdin.read() or "{}")
url = str(params.get("url", "")).strip()
max_chars = int(params.get("max_chars") or 6000)

if not url:
    print("Error: 'url' parameter is required.", file=sys.stderr)
    sys.exit(1)

print(f"@@LOG:Fetching {url}...")
req = urllib.request.Request(url, headers={"User-Agent": "llm-harness-pixel/1.0"})
with urllib.request.urlopen(req, timeout=20) as resp:
    status = resp.status
    ctype = resp.headers.get("Content-Type", "")
    raw = resp.read(1_000_000).decode("utf-8", errors="replace")

class TextExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self.skip = False
        self.in_title = False
        self.title = ""
        self.chunks = []
        self.links = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "svg"):
            self.skip = True
        elif tag == "title":
            self.in_title = True
        elif tag == "a":
            self.links += 1
        elif tag in ("p", "div", "br", "li", "h1", "h2", "h3", "tr"):
            self.chunks.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "svg"):
            self.skip = False
        elif tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        elif not self.skip:
            t = data.strip()
            if t:
                self.chunks.append(t + " ")

p = TextExtractor()
p.feed(raw)
text = re.sub(r"\n{3,}", "\n\n", "".join(p.chunks)).strip()
if len(text) > max_chars:
    text = text[:max_chars] + "\n\n… *(truncated)*"

print(f"@@LOG:HTTP {status} · {len(raw)} bytes · {p.links} links")
print(f"# {p.title.strip() or url}")
print(f"> **Source:** {url} · **HTTP {status}** · «{ctype}» · «{p.links}» links\n")
print(text)
`,
		},
		{
			Manifest: PluginManifest{
				Name:        "http-probe",
				Title:       "HTTP Latency Probe",
				Description: "Benchmarks any HTTPS endpoint from your Pixel 7 Pro and produces a Markdown latency table.",
				Category:    "network",
				Entrypoint:  "main.py",
				OutputMode:  "markdown",
				Args: []PluginArg{
					{Name: "url", Label: "Endpoint URL", Type: "url", Required: true, Default: "https://velumix.github.io/llm-harness/", Placeholder: "https://example.com"},
					{Name: "count", Label: "Samples", Type: "number", Default: "5", Placeholder: "5"},
				},
			},
			Code: `import json, sys, time, urllib.request

params = json.loads(sys.stdin.read() or "{}")
url = str(params.get("url", "https://velumix.github.io/llm-harness/")).strip()
count = max(1, min(20, int(params.get("count") or 5)))

print(f"@@LOG:Probing {url} ({count} samples)...")
results = []
for i in range(1, count + 1):
    t0 = time.perf_counter()
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "llm-harness-probe/1.0"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            ms = (time.perf_counter() - t0) * 1000.0
            results.append((i, resp.status, ms, "ok"))
            print(f"@@LOG:[{i}/{count}] HTTP {resp.status} in {ms:.1f} ms")
    except Exception as e:
        ms = (time.perf_counter() - t0) * 1000.0
        results.append((i, 0, ms, str(e)))
        print(f"@@LOG:[{i}/{count}] ERROR in {ms:.1f} ms: {e}")
    if i < count:
        time.sleep(0.25)

ok_ms = [r[2] for r in results if r[1] > 0]
print(f"# HTTP Probe · «{url}»\n")
if ok_ms:
    print(f"- **Success:** «{len(ok_ms)}/{count}» · **Min:** «{min(ok_ms):.1f} ms» · **Avg:** «{sum(ok_ms)/len(ok_ms):.1f} ms» · **Max:** «{max(ok_ms):.1f} ms»\n")
print("| # | Status | Latency | Result |")
print("| :---: | :---: | :---: | :--- |")
for i, code, ms, note in results:
    print(f"| {i} | «{code or 'ERR'}» | «{ms:.1f} ms» | {note} |")
`,
		},
	}

	for _, st := range starters {
		st.Code = strings.ReplaceAll(strings.ReplaceAll(st.Code, "«", "`"), "»", "`")
		_, _ = pm.Save(st.Manifest.Name, st)
	}
}
