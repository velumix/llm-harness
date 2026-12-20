import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { AppProvider } from "./store";
import type { PluginDetail, PublicSettings, Run } from "./types";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent<string>) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  emitOpen() {
    this.onopen?.(new Event("open"));
  }

  emitFrame(payload: unknown) {
    this.onmessage?.(
      new MessageEvent("message", { data: JSON.stringify(payload) }),
    );
  }

  emitClose(code = 1000) {
    this.closed = true;
    this.onclose?.({ code } as CloseEvent);
  }

  close() {
    this.emitClose(1000);
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(data),
  } as Response;
}

function createDaemonMock() {
  let settings: PublicSettings = {
    default_provider: "echo",
    default_model: "local-echo",
    system_prompt: "Be concise.",
    openai_base_url: "https://api.openai.com/v1",
    has_anthropic_key: true,
    has_openai_key: false,
    has_gemini_key: false,
  };

  const now = new Date();
  const localDayIso = (daysAgo: number, hour = 0, minute = 5) =>
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - daysAgo,
      hour,
      minute,
      0,
    ).toISOString();

  const runs: Run[] = [
    {
      id: "run-done",
      mode: "llm",
      provider: "echo",
      model: "local-echo",
      status: "done",
      prompt: "Finished echo prompt",
      duration_ms: 420,
      created_at: localDayIso(0, 0, 5),
    },
    {
      id: "run-active",
      mode: "shell",
      provider: "shell",
      model: "termux-bash",
      status: "running",
      prompt: "Active tail logs",
      duration_ms: 0,
      created_at: localDayIso(1, 12, 0),
    },
    {
      id: "run-fail",
      mode: "llm",
      provider: "anthropic",
      model: "claude-sonnet-4",
      status: "failed",
      prompt: "Failed anthropic run",
      error: "missing key",
      duration_ms: 15,
      created_at: localDayIso(3, 12, 0),
    },
    {
      id: "run-older",
      mode: "llm",
      provider: "openai",
      model: "gpt-4o-mini",
      status: "done",
      prompt: "Older archive prompt",
      duration_ms: 90,
      created_at: localDayIso(14, 12, 0),
    },
  ];

  const webFetchDetail: PluginDetail = {
    manifest: {
      name: "web-fetch",
      title: "Web Fetch",
      description: "Fetch webpage text cleanly",
      category: "network",
      entrypoint: "fetch_page.py",
      output_mode: "markdown",
      has_venv: true,
      args: [
        {
          name: "url",
          label: "Target URL",
          type: "url",
          required: true,
          default: "https://example.com",
        },
        {
          name: "max_chars",
          label: "Max Chars",
          type: "number",
          required: false,
          default: "6000",
        },
      ],
    },
    code: "print('# fetched')",
  };

  const sysAuditDetail: PluginDetail = {
    manifest: {
      name: "sys-audit",
      title: "Pixel 7 Pro Health Report",
      description: "Full phone audit",
      category: "system",
      entrypoint: "main.py",
      output_mode: "markdown",
      args: [],
    },
    code: "print('# sys-audit')",
  };

  const recordedRequests: {
    method: string;
    path: string;
    query: string;
    body?: unknown;
  }[] = [];

  let createdSeq = 1;

  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(urlStr);
    const method = init?.method ?? "GET";
    const path = parsedUrl.pathname;
    const body =
      typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    recordedRequests.push({
      method,
      path,
      query: parsedUrl.searchParams.get("q") ?? "",
      body,
    });

    if (path === "/api/health") {
      return jsonResponse({
        ok: true,
        user: "c0deconnoiseur@gmail.com",
        service: "harness-phone",
        db_ok: true,
        run_count: runs.length,
        active_runs: 1,
      });
    }
    if (path === "/api/system") {
      return jsonResponse({
        service: "harness-phone",
        arch: "arm64",
        os: "android",
        kernel: "6.1.75",
        daemon_uptime_secs: 3725,
        mem_total_mb: 11400,
        mem_available_mb: 6840,
        mem_used_pct: 40,
        disk_summary: "48% (120G/256G)",
        db_size_kb: 512,
        run_count: runs.length,
        active_runs: 1,
        goroutines: 24,
        go_heap_mb: 18.5,
      });
    }
    if (path === "/api/runs" && method === "GET") {
      const q = (parsedUrl.searchParams.get("q") ?? "").toLowerCase();
      const filtered = q
        ? runs.filter((r) => r.prompt.toLowerCase().includes(q))
        : runs;
      return jsonResponse([...filtered]);
    }
    if (path === "/api/runs" && method === "POST") {
      const payload = body as {
        prompt: string;
        mode?: string;
        provider?: string;
        model?: string;
      };
      const created: Run = {
        id: `run-created-${createdSeq++}`,
        mode: payload.mode ?? "llm",
        provider: payload.provider ?? "echo",
        model: payload.model ?? "",
        status: "running",
        prompt: payload.prompt,
        duration_ms: 0,
        created_at: "2026-12-19T05:10:00Z",
      };
      runs.unshift(created);
      return jsonResponse(created, 202);
    }
    if (path === "/api/runs/run-fail" && method === "DELETE") {
      return jsonResponse({ error: "sqlite busy" }, 500);
    }
    if (path === "/api/settings" && method === "GET") {
      return jsonResponse(settings);
    }
    if (path === "/api/settings" && method === "PUT") {
      const patch = body as Partial<PublicSettings> & {
        anthropic_api_key?: string;
        openai_api_key?: string;
        gemini_api_key?: string;
      };
      settings = {
        ...settings,
        default_provider: patch.default_provider ?? settings.default_provider,
        default_model: patch.default_model ?? settings.default_model,
        system_prompt: patch.system_prompt ?? settings.system_prompt,
        openai_base_url: patch.openai_base_url ?? settings.openai_base_url,
        has_anthropic_key:
          settings.has_anthropic_key || Boolean(patch.anthropic_api_key),
        has_openai_key:
          settings.has_openai_key || Boolean(patch.openai_api_key),
        has_gemini_key:
          settings.has_gemini_key || Boolean(patch.gemini_api_key),
      };
      return jsonResponse(settings);
    }
    if (path === "/api/auth/antigravity/status") {
      return jsonResponse({
        installed: true,
        version: "1.4.0",
        signed_in: false,
        login_pending: false,
      });
    }
    if (path === "/api/plugins" && method === "GET") {
      return jsonResponse({
        python_installed: true,
        python_version: "3.12.2",
        plugins_dir: "/data/plugins",
        plugins: [webFetchDetail.manifest, sysAuditDetail.manifest],
      });
    }
    if (path === "/api/plugins/web-fetch" && method === "GET") {
      return jsonResponse(webFetchDetail);
    }
    if (path === "/api/plugins/sys-audit" && method === "GET") {
      return jsonResponse(sysAuditDetail);
    }
    if (path === "/api/plugins/web-fetch" && method === "PUT") {
      return jsonResponse(body);
    }
    if (path === "/api/plugins/web-fetch/run" && method === "POST") {
      const run: Run = {
        id: `run-plugin-${createdSeq++}`,
        mode: "plugin",
        provider: "python",
        model: "web-fetch",
        status: "running",
        prompt: "web-fetch",
        duration_ms: 0,
        created_at: "2026-12-19T05:11:00Z",
      };
      runs.unshift(run);
      return jsonResponse(run, 202);
    }
    if (path === "/api/plugins/sys-audit/run" && method === "POST") {
      const run: Run = {
        id: `run-plugin-${createdSeq++}`,
        mode: "plugin",
        provider: "python",
        model: "sys-audit",
        status: "running",
        prompt: "sys-audit",
        duration_ms: 0,
        created_at: "2026-12-19T05:12:00Z",
      };
      runs.unshift(run);
      return jsonResponse(run, 202);
    }
    return jsonResponse({ error: `unexpected ${method} ${path}` }, 404);
  });

  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, recordedRequests };
}

describe("App Mission Control integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
    MockWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1440,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("displays TopBar health, isolates draft Daemon URL, groups Chats by date, supports New chat, and surfaces delete errors", async () => {
    const { recordedRequests } = createDaemonMock();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    expect(
      await screen.findByText("harness-phone · c0deconnoiseur@gmail.com"),
    ).toBeInTheDocument();

    const urlInput = screen.getByLabelText("Daemon URL");
    await user.clear(urlInput);
    await user.type(urlInput, "https://draft-only.ts.net");
    expect(window.localStorage.getItem("llm_harness_daemon_url")).toBe(
      "https://harness-phone.tail956e36.ts.net",
    );
    expect(
      recordedRequests.some((r) => String(r.path).includes("draft-only")),
    ).toBe(false);

    // ActivityRail exposes Chats sidebar toggle labels
    const railToggle = screen.getByRole("button", {
      name: "Collapse Chats Sidebar",
    });
    expect(railToggle).toHaveAttribute(
      "title",
      "Hide Chats Sidebar (Ctrl+B)",
    );
    expect(railToggle).toHaveTextContent("Chats");

    const sidebar = screen.getByLabelText("Chats");
    expect(
      within(sidebar).getByRole("heading", { name: "Chats" }),
    ).toBeInTheDocument();

    // Legacy status filter chips are removed in favor of local-time date groups
    expect(
      within(sidebar).queryByRole("button", { name: "All" }),
    ).not.toBeInTheDocument();
    expect(
      within(sidebar).queryByRole("button", { name: "Active" }),
    ).not.toBeInTheDocument();
    expect(
      within(sidebar).queryByRole("button", { name: "Done" }),
    ).not.toBeInTheDocument();
    expect(
      within(sidebar).queryByRole("button", { name: "Failed" }),
    ).not.toBeInTheDocument();

    const todayGroup = within(sidebar).getByRole("region", { name: "Today" });
    const yesterdayGroup = within(sidebar).getByRole("region", {
      name: "Yesterday",
    });
    const prev7Group = within(sidebar).getByRole("region", {
      name: "Previous 7 days",
    });
    const olderGroup = within(sidebar).getByRole("region", { name: "Older" });

    expect(
      within(todayGroup).getByText("Finished echo prompt"),
    ).toBeInTheDocument();
    expect(
      within(yesterdayGroup).getByText("Active tail logs"),
    ).toBeInTheDocument();
    expect(
      within(prev7Group).getByText("Failed anthropic run"),
    ).toBeInTheDocument();
    expect(
      within(olderGroup).getByText("Older archive prompt"),
    ).toBeInTheDocument();

    // New chat deselects current chat, focuses #scratchpad-prompt, and stays deselected on Refresh
    const newChatBtn = within(sidebar).getByRole("button", {
      name: "New chat",
    });
    await user.click(newChatBtn);
    expect(screen.getByLabelText("Prompt input")).toHaveFocus();
    expect(await screen.findByText("No run selected")).toBeInTheDocument();
    expect(
      within(todayGroup).getByRole("button", {
        name: /Select chat echo: Finished echo prompt/,
      }),
    ).not.toHaveAttribute("aria-current", "true");

    await user.click(
      within(sidebar).getByRole("button", { name: "Refresh chats" }),
    );
    expect(screen.getByText("No run selected")).toBeInTheDocument();

    // Delete chat surfaces exact backend failure toast
    const failDeleteBtn = within(prev7Group).getByRole("button", {
      name: "Delete chat",
    });
    await user.click(failDeleteBtn);
    expect(
      await screen.findByText(/Delete failed: HTTP 500: sqlite busy/i),
    ).toBeInTheDocument();

    const searchInput = within(sidebar).getByLabelText("Search chats");
    await user.type(searchInput, "Finished");
    await waitFor(() => {
      expect(
        recordedRequests.some(
          (r) => r.path === "/api/runs" && r.query === "Finished",
        ),
      ).toBe(true);
    });
  });

  it("streams Scratchpad Echo Markdown and executes TerminalPane shell commands with stream filters", async () => {
    const { recordedRequests } = createDaemonMock();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · c0deconnoiseur@gmail.com");

    // Scratchpad Echo launch
    const promptBox = screen.getByLabelText("Prompt input");
    await user.type(promptBox, "Render a status table");
    await user.click(screen.getByRole("button", { name: "Run prompt" }));

    await waitFor(() => {
      expect(
        recordedRequests.some(
          (r) =>
            r.path === "/api/runs" &&
            r.method === "POST" &&
            (r.body as { prompt?: string })?.prompt === "Render a status table",
        ),
      ).toBe(true);
    });

    const echoWs = MockWebSocket.instances.find((w) =>
      w.url.includes("run-created-1"),
    );
    expect(echoWs).toBeDefined();
    act(() => {
      echoWs!.emitOpen();
      echoWs!.emitFrame({
        type: "log",
        stream: "token",
        line: "## Live Stream\n\n| Key | Val |\n| --- | --- |\n| phone | pixel7 |",
      });
      echoWs!.emitFrame({
        type: "status",
        status: "done",
        duration_ms: 88,
      });
    });

    const scratchpad = screen.getByLabelText("LLM Scratchpad");
    expect(
      await within(scratchpad).findByRole("heading", { name: "Live Stream" }),
    ).toBeInTheDocument();
    expect(within(scratchpad).getByText("pixel7")).toBeInTheDocument();

    // TerminalPane shell execution + stream filters
    const terminal = screen.getByLabelText("Termux Console");
    const termInput = within(terminal).getByLabelText("Termux shell command");
    await user.type(termInput, "uname -a{Enter}");

    await waitFor(() => {
      expect(
        recordedRequests.some(
          (r) =>
            r.path === "/api/runs" &&
            r.method === "POST" &&
            (r.body as { mode?: string; prompt?: string })?.mode === "shell" &&
            (r.body as { prompt?: string })?.prompt === "uname -a",
        ),
      ).toBe(true);
    });

    const termWs = MockWebSocket.instances.find((w) =>
      w.url.includes("run-created-2"),
    );
    expect(termWs).toBeDefined();
    act(() => {
      termWs!.emitOpen();
      termWs!.emitFrame({
        type: "log",
        seq: 1,
        ts: "2026-12-19T05:10:01Z",
        stream: "system",
        line: "starting bash",
      });
      termWs!.emitFrame({
        type: "log",
        seq: 2,
        ts: "2026-12-19T05:10:02Z",
        stream: "stdout",
        line: "Linux pixel7pro 6.1.75",
      });
      termWs!.emitFrame({
        type: "log",
        seq: 3,
        ts: "2026-12-19T05:10:03Z",
        stream: "stderr",
        line: "warn: minor notice",
      });
    });

    expect(
      await within(terminal).findByText("Linux pixel7pro 6.1.75"),
    ).toBeInTheDocument();
    expect(within(terminal).getByText("warn: minor notice")).toBeInTheDocument();

    await user.click(within(terminal).getByRole("button", { name: /^stderr/i }));
    expect(within(terminal).getByText("warn: minor notice")).toBeInTheDocument();
    expect(
      within(terminal).queryByText("Linux pixel7pro 6.1.75"),
    ).not.toBeInTheDocument();
    await user.click(within(terminal).getByRole("button", { name: /^all/i }));
    expect(within(terminal).getByText("starting bash")).toBeInTheDocument();
  });

  it("validates & runs PluginsPane args (required + numeric coercion), preserves entrypoint, and launches TelemetryPane diagnostics", async () => {
    const { recordedRequests } = createDaemonMock();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · c0deconnoiseur@gmail.com");

    // PluginsPane: verify editor preserves loaded entrypoint (fetch_page.py)
    await user.click(
      screen.getByRole("button", { name: "Python Plugins Studio" }),
    );
    await screen.findByLabelText(/Target URL/i);

    await user.click(
      screen.getByRole("button", { name: /Edit Python & Manifest/i }),
    );
    await user.click(
      screen.getByRole("button", { name: /Save Plugin to Phone/i }),
    );
    await waitFor(() => {
      const saveReq = recordedRequests.find(
        (r) => r.path === "/api/plugins/web-fetch" && r.method === "PUT",
      );
      expect(saveReq).toBeDefined();
      expect(
        (saveReq?.body as PluginDetail)?.manifest.entrypoint,
      ).toBe("fetch_page.py");
    });

    // Switch to Run Plugin tab -> test required validation + numeric coercion
    await user.click(screen.getByRole("button", { name: /Run Plugin/i }));
    const urlArg = await screen.findByLabelText(/Target URL/i);
    const maxCharsArg = screen.getByLabelText(/Max Chars/i);

    await user.clear(urlArg);
    await user.click(screen.getByRole("button", { name: /Run on Pixel 7 Pro/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      '"Target URL" is required.',
    );

    await user.click(urlArg);
    await user.paste("https://velumix.github.io");
    await user.clear(maxCharsArg);
    await user.type(maxCharsArg, "2500");

    await user.click(screen.getByRole("button", { name: /Run on Pixel 7 Pro/i }));

    await waitFor(() => {
      const runReq = recordedRequests.find(
        (r) => r.path === "/api/plugins/web-fetch/run" && r.method === "POST",
      );
      expect(runReq).toBeDefined();
      expect(runReq?.body).toEqual({
        args: {
          url: "https://velumix.github.io",
          max_chars: 2500,
        },
      });
    });

    // TelemetryPane
    await user.click(
      screen.getByRole("button", { name: "Pixel 7 Pro Telemetry & Health" }),
    );
    expect(
      await screen.findByText(/Pixel 7 Pro · Termux \+ Go tsnet/i),
    ).toBeInTheDocument();
    expect(screen.getByText("40.0%")).toBeInTheDocument();
    expect(screen.getByText("18.5 MB")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /System & Kernel Summary/i }),
    );
    await waitFor(() => {
      expect(
        recordedRequests.some(
          (r) =>
            r.path === "/api/runs" &&
            r.method === "POST" &&
            (r.body as { prompt?: string })?.prompt ===
              "uname -a && uptime && free -h",
        ),
      ).toBe(true);
    });
  });

  it("omits blank API keys in SettingsDrawer PUT and runs actions via Ctrl+K CommandPalette", async () => {
    const { recordedRequests } = createDaemonMock();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · c0deconnoiseur@gmail.com");

    // SettingsDrawer
    await user.click(
      screen.getByRole("button", { name: "Open Daemon Settings" }),
    );
    const settingsDialog = await screen.findByRole("dialog", {
      name: "Settings",
    });
    const defaultModelInput = within(settingsDialog).getByLabelText("Default Model");
    await user.clear(defaultModelInput);
    await user.click(defaultModelInput);
    await user.paste("claude-3-7-sonnet-latest");

    await user.click(
      within(settingsDialog).getByRole("button", { name: /Save to Phone/i }),
    );

    await waitFor(() => {
      const putReq = recordedRequests.find(
        (r) => r.path === "/api/settings" && r.method === "PUT",
      );
      expect(putReq).toBeDefined();
      const patch = putReq?.body as Record<string, unknown>;
      expect(patch.default_model).toBe("claude-3-7-sonnet-latest");
      expect("anthropic_api_key" in patch).toBe(false);
      expect("openai_api_key" in patch).toBe(false);
      expect("gemini_api_key" in patch).toBe(false);
    });

    await user.click(
      within(settingsDialog).getByRole("button", { name: "Close settings" }),
    );

    // Ctrl+K CommandPalette
    await user.keyboard("{Control>}k{/Control}");
    const paletteDialog = await screen.findByRole("dialog", {
      name: "Command Palette",
    });
    expect(
      within(paletteDialog).getByText("Toggle Chats Sidebar"),
    ).toBeInTheDocument();
    expect(
      within(paletteDialog).getByText("LLM Scratchpad + Termux Console + Chats"),
    ).toBeInTheDocument();
    const paletteInput = within(paletteDialog).getByLabelText("Search commands");
    await user.type(paletteInput, "sys-audit");
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(
        recordedRequests.some(
          (r) => r.path === "/api/plugins/sys-audit/run" && r.method === "POST",
        ),
      ).toBe(true);
      expect(
        screen.queryByRole("dialog", { name: "Command Palette" }),
      ).not.toBeInTheDocument();
    });
  });

  it("preserves terminal WS status 'done' when socket immediately closes synchronously with code 1006", async () => {
    createDaemonMock();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · c0deconnoiseur@gmail.com");

    const promptBox = screen.getByLabelText("Prompt input");
    await user.click(promptBox);
    await user.paste("Sync close regression check");
    await user.click(screen.getByRole("button", { name: "Run prompt" }));

    await waitFor(() => {
      expect(
        MockWebSocket.instances.some((w) => w.url.includes("run-created-1")),
      ).toBe(true);
    });

    const ws = MockWebSocket.instances.find((w) =>
      w.url.includes("run-created-1"),
    )!;
    act(() => {
      ws.emitOpen();
      ws.emitFrame({ type: "status", status: "done", duration_ms: 42 });
      ws.emitClose(1006);
    });

    const scratchpad = screen.getByLabelText("LLM Scratchpad");
    expect(
      await within(scratchpad).findByText("done · 42ms"),
    ).toBeInTheDocument();
    expect(within(scratchpad).queryByText("closed")).not.toBeInTheDocument();
  });

  it("renders shell motion states: ProgressBar escalation, dirty URL cue, Sync spinner, rail indicator slide, and JobSidebar loading skeletons + delete spinner", async () => {
    let resolveInitialRuns!: (res: Response) => void;
    let resolveDelete!: (res: Response) => void;
    let runsCallCount = 0;

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const urlStr = typeof input === "string" ? input : input.toString();
      const parsedUrl = new URL(urlStr);
      const method = init?.method ?? "GET";
      const path = parsedUrl.pathname;

      if (path === "/api/health") {
        return jsonResponse({
          ok: true,
          user: "c0deconnoiseur@gmail.com",
          service: "harness-phone",
          db_ok: true,
          run_count: 1,
          active_runs: 1,
        });
      }
      if (path === "/api/system") {
        return jsonResponse({
          service: "harness-phone",
          arch: "arm64",
          os: "android",
          kernel: "6.1.75",
          daemon_uptime_secs: 3725,
          mem_total_mb: 11400,
          mem_available_mb: 912,
          mem_used_pct: 92,
          disk_summary: "80% (204G/256G)",
          db_size_kb: 512,
          run_count: 1,
          active_runs: 1,
          goroutines: 24,
          go_heap_mb: 18.5,
        });
      }
      if (path === "/api/runs" && method === "GET") {
        runsCallCount += 1;
        if (runsCallCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveInitialRuns = resolve;
          });
        }
        return jsonResponse([
          {
            id: "run-live",
            mode: "llm",
            provider: "echo",
            model: "local-echo",
            status: "running",
            prompt: "Streaming prompt",
            duration_ms: 0,
            created_at: "2026-12-19T05:05:00Z",
          },
        ]);
      }
      if (path === "/api/runs/run-live" && method === "DELETE") {
        return new Promise<Response>((resolve) => {
          resolveDelete = resolve;
        });
      }
      if (path === "/api/settings") {
        return jsonResponse({
          default_provider: "echo",
          default_model: "local-echo",
          system_prompt: "",
          openai_base_url: "",
          has_anthropic_key: false,
          has_openai_key: false,
          has_gemini_key: false,
        });
      }
      if (path === "/api/auth/antigravity/status") {
        return jsonResponse({
          installed: true,
          version: "1.4.0",
          signed_in: false,
          login_pending: false,
        });
      }
      if (path === "/api/plugins") {
        return jsonResponse({
          python_installed: true,
          python_version: "3.12.2",
          plugins_dir: "/data/plugins",
          plugins: [],
        });
      }
      return jsonResponse({ error: `unexpected ${method} ${path}` }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    // JobSidebar displays skeleton rows while initial /api/runs fetch is pending
    const sidebar = screen.getByLabelText("Chats");
    const loadingRegion = within(sidebar).getByRole("status", {
      name: "Loading chats",
    });
    expect(loadingRegion).toHaveAttribute("aria-busy", "true");
    expect(
      loadingRegion.querySelectorAll('[data-slot="skeleton"]').length,
    ).toBeGreaterThanOrEqual(3);

    // TopBar RAM (>=90% -> error) and Disk (>=75% -> warning) use compositor scaleX ProgressBar
    const ramBar = await screen.findByRole("progressbar", {
      name: "Pixel 7 Pro memory usage",
    });
    await waitFor(() => {
      expect(ramBar).toHaveAttribute("aria-valuenow", "92");
    });
    const ramIndicator = ramBar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(ramIndicator.style.transform).toBe("scaleX(0.92)");
    expect(ramIndicator.style.width).toBe("");
    expect(ramIndicator.className).toContain("bg-error");

    const diskBar = screen.getByRole("progressbar", {
      name: "Pixel 7 Pro disk usage",
    });
    expect(diskBar).toHaveAttribute("aria-valuenow", "80");
    const diskIndicator = diskBar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(diskIndicator.style.transform).toBe("scaleX(0.8)");
    expect(diskIndicator.className).toContain("bg-warning");

    // Critical pressure notice enters with fade-rise class
    const notice = screen.getByRole("alert");
    expect(notice.className).toContain("ui-enter-fade-rise");

    // Dirty Daemon URL cue + Sync button pending Spinner composition
    const urlInput = screen.getByLabelText("Daemon URL");
    await user.clear(urlInput);
    await user.type(urlInput, "https://alt-phone.ts.net");
    expect(urlInput).toHaveAttribute("data-dirty", "true");
    const syncBtn = screen.getByRole("button", { name: "Sync daemon state" });
    await user.click(syncBtn);
    expect(syncBtn).toHaveAttribute("aria-busy", "true");
    expect(syncBtn.querySelector('[data-slot="spinner"]')).toBeInTheDocument();

    // Toast enters with ui-enter-toast
    const statusToasts = screen.getAllByRole("status");
    const toastEl = statusToasts.find((el) =>
      el.textContent?.includes("Synced with Pixel 7 Pro"),
    );
    expect(toastEl?.className).toContain("ui-enter-toast");

    // ActivityRail sliding indicator translates via compositor transform on view switch
    const nav = screen.getByRole("navigation", { name: "Workspace navigation" });
    const railIndicator = nav.querySelector(
      '[data-slot="rail-active-indicator"]',
    ) as HTMLElement;
    expect(railIndicator.style.transform).toContain("0");
    await user.click(
      within(nav).getByRole("button", { name: "LLM Scratchpad Focus" }),
    );
    expect(railIndicator.style.transform).toContain("1");

    // Resolve initial runs -> skeletons give way to fade-in run row + delete pending Spinner
    act(() => {
      resolveInitialRuns(
        jsonResponse([
          {
            id: "run-live",
            mode: "llm",
            provider: "echo",
            model: "local-echo",
            status: "running",
            prompt: "Streaming prompt",
            duration_ms: 0,
            created_at: "2026-12-19T05:05:00Z",
          },
        ]),
      );
    });

    expect(
      await within(sidebar).findByText("Streaming prompt"),
    ).toBeInTheDocument();
    expect(
      within(sidebar).queryByRole("status", { name: "Loading chats" }),
    ).not.toBeInTheDocument();

    const deleteBtn = within(sidebar).getByRole("button", { name: "Delete chat" });
    await user.click(deleteBtn);
    expect(deleteBtn).toHaveAttribute("aria-busy", "true");
    expect(deleteBtn).toBeDisabled();
    expect(deleteBtn.querySelector('[data-slot="spinner"]')).toBeInTheDocument();

    act(() => {
      resolveDelete(jsonResponse({ ok: true }));
    });
    await waitFor(() => {
      expect(deleteBtn).not.toBeDisabled();
    });
  });
});
