import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { AppProvider } from "../store";
import type { Run } from "../types";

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

interface MockDaemonOptions {
  initialRuns?: Run[];
  onCreateRun?: (body: unknown) => Promise<Response> | Response;
  onCancelRun?: (id: string) => Promise<Response> | Response;
}

function setupMockDaemon(options: MockDaemonOptions = {}) {
  const runs: Run[] = [...(options.initialRuns ?? [])];
  const createRequests: Array<{
    prompt: string;
    mode?: string;
    provider?: string;
    model?: string;
  }> = [];
  const cancelRequests: string[] = [];
  let seq = 1;

  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const parsed = new URL(urlStr);
    const method = init?.method ?? "GET";
    const path = parsed.pathname;
    const body =
      typeof init?.body === "string" ? JSON.parse(init.body) : undefined;

    if (path === "/api/health") {
      return jsonResponse({
        ok: true,
        user: "tester@example.com",
        service: "harness-phone",
        db_ok: true,
        run_count: runs.length,
        active_runs: runs.filter(
          (r) => r.status === "running" || r.status === "queued",
        ).length,
      });
    }
    if (path === "/api/system") {
      return jsonResponse({
        service: "harness-phone",
        arch: "arm64",
        os: "android",
        kernel: "6.1.75",
        daemon_uptime_secs: 600,
        mem_total_mb: 11400,
        mem_available_mb: 7000,
        mem_used_pct: 38,
        disk_summary: "40% (100G/256G)",
        db_size_kb: 256,
        run_count: runs.length,
        active_runs: 0,
        goroutines: 16,
        go_heap_mb: 14.2,
      });
    }
    if (path === "/api/runs" && method === "GET") {
      return jsonResponse([...runs]);
    }
    if (path === "/api/runs" && method === "POST") {
      const payload = body as {
        prompt: string;
        mode?: string;
        provider?: string;
        model?: string;
      };
      createRequests.push(payload);
      if (options.onCreateRun) {
        return options.onCreateRun(payload);
      }
      const created: Run = {
        id: `run-new-${seq++}`,
        mode: payload.mode ?? "llm",
        provider: payload.provider ?? "echo",
        model: payload.model ?? "",
        status: "running",
        prompt: payload.prompt,
        duration_ms: 0,
        created_at: "2026-12-20T12:00:00Z",
      };
      runs.unshift(created);
      return jsonResponse(created, 202);
    }
    const cancelMatch = /^\/api\/runs\/([^/]+)\/cancel$/.exec(path);
    if (cancelMatch && method === "POST") {
      const id = decodeURIComponent(cancelMatch[1]);
      cancelRequests.push(id);
      if (options.onCancelRun) {
        return options.onCancelRun(id);
      }
      return jsonResponse({ cancelled: true });
    }
    if (path === "/api/settings") {
      return jsonResponse({
        default_provider: "echo",
        default_model: "local-echo",
        system_prompt: "",
        openai_base_url: "",
        has_anthropic_key: true,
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
    if (path === "/api/models") {
      const provider = parsed.searchParams.get("provider") ?? "echo";
      if (provider === "anthropic") {
        return jsonResponse({
          provider: "anthropic",
          default: "claude-sonnet-4-5-20250929",
          models: [
            {
              id: "claude-sonnet-4-5-20250929",
              label: "claude-sonnet-4-5-20250929",
              default: true,
            },
          ],
        });
      }
      return jsonResponse({ provider, default: "", models: [] });
    }
    return jsonResponse({ error: `unexpected ${method} ${path}` }, 404);
  });

  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, createRequests, cancelRequests, runs };
}

describe("ScratchpadPane composer flow", () => {
  beforeEach(() => {
    window.localStorage.clear();
    MockWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1440,
    });
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 900,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("autosizes textarea from 44px floor up to min(160px, 25dvh), enables internal scroll beyond cap, and shrinks after clear", async () => {
    setupMockDaemon();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    const textarea = (await screen.findByLabelText(
      "Prompt input",
    )) as HTMLTextAreaElement;
    expect(textarea).toHaveAttribute("rows", "1");
    expect(textarea.className).toContain("resize-none");
    expect(textarea.style.height).toBe("44px");
    expect(textarea.style.overflowY).toBe("hidden");

    // Simulate 3 lines of content (below 160px cap; includes 2px top+bottom border)
    let mockedScrollHeight = 96;
    Object.defineProperty(textarea, "scrollHeight", {
      configurable: true,
      get: () => mockedScrollHeight,
    });

    await user.type(textarea, "line one");
    expect(textarea.style.height).toBe("98px");
    expect(textarea.style.overflowY).toBe("hidden");

    // Exceed cap -> clamps at 160px and enables internal scroll
    mockedScrollHeight = 320;
    await user.type(textarea, " more text");
    expect(textarea.style.height).toBe("160px");
    expect(textarea.style.overflowY).toBe("auto");

    // Viewport shrinks to 400px -> 25% cap = 100px
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 400,
    });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(textarea.style.height).toBe("100px");
    expect(textarea.style.overflowY).toBe("auto");

    // Clearing shrinks back to 44px floor with hidden overflow
    mockedScrollHeight = 40;
    await user.clear(textarea);
    expect(textarea.style.height).toBe("44px");
    expect(textarea.style.overflowY).toBe("hidden");
  });

  it("submits LLM prompts on Enter and Ctrl/Cmd+Enter, inserts newline on Shift+Enter, and ignores IME, Alt+Enter, repeat, paste, and whitespace", async () => {
    const { createRequests } = setupMockDaemon();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · tester@example.com");
    const textarea = screen.getByLabelText("Prompt input");

    // Whitespace-only draft never submits
    await user.type(textarea, "   ");
    await user.keyboard("{Enter}");
    expect(createRequests).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Run prompt" })).toBeDisabled();

    // Multiline paste populates editor without dispatching
    await user.clear(textarea);
    await user.click(textarea);
    await user.paste("first line\nsecond line");
    expect(textarea).toHaveValue("first line\nsecond line");
    expect(createRequests).toHaveLength(0);

    // Shift+Enter inserts newline without submitting
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(textarea).toHaveValue("first line\nsecond line\n");
    expect(createRequests).toHaveLength(0);

    // Alt+Enter does not submit
    fireEvent.keyDown(textarea, { key: "Enter", altKey: true });
    expect(createRequests).toHaveLength(0);

    // IME composition and keyCode 229 do not submit
    fireEvent.compositionStart(textarea);
    fireEvent.keyDown(textarea, { key: "Enter" });
    fireEvent.compositionEnd(textarea);
    fireEvent.keyDown(textarea, { key: "Enter", keyCode: 229 });
    expect(createRequests).toHaveLength(0);

    // Repeated Enter keydown does not submit
    fireEvent.keyDown(textarea, { key: "Enter", repeat: true });
    expect(createRequests).toHaveLength(0);

    // Plain Enter in LLM mode submits once
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(createRequests).toHaveLength(1);
    });
    expect(createRequests[0]).toMatchObject({
      mode: "llm",
      provider: "echo",
      prompt: "first line\nsecond line",
    });

    // Complete first run so we can verify Ctrl+Enter parity
    const ws1 = MockWebSocket.instances.find((w) =>
      w.url.includes("run-new-1"),
    )!;
    act(() => {
      ws1.emitOpen();
      ws1.emitFrame({ type: "status", status: "done", duration_ms: 12 });
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Run prompt" }),
      ).toBeInTheDocument();
    });

    await user.type(textarea, "second prompt");
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    await waitFor(() => {
      expect(createRequests).toHaveLength(2);
    });
    expect(createRequests[1]?.prompt).toBe("second prompt");

    // Complete second run and verify Meta/Cmd+Enter parity
    const ws2 = MockWebSocket.instances.find((w) =>
      w.url.includes("run-new-2"),
    )!;
    act(() => {
      ws2.emitOpen();
      ws2.emitFrame({ type: "status", status: "done", duration_ms: 15 });
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Run prompt" }),
      ).toBeInTheDocument();
    });

    await user.type(textarea, "third prompt");
    fireEvent.keyDown(textarea, { key: "Enter", metaKey: true });
    await waitFor(() => {
      expect(createRequests).toHaveLength(3);
    });
    expect(createRequests[2]?.prompt).toBe("third prompt");
  });

  it("enforces shell exception for /sh prefix and shell provider: plain Enter adds newline, Ctrl+Enter executes", async () => {
    const { createRequests } = setupMockDaemon();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · tester@example.com");
    const scratchpad = screen.getByLabelText("LLM Scratchpad");
    const textarea = within(scratchpad).getByLabelText("Prompt input");

    // /sh prefix triggers shell mode even when provider is echo
    await user.type(textarea, "/sh uptime");
    expect(
      within(scratchpad).getByRole("button", { name: "Run shell" }),
    ).toBeInTheDocument();
    expect(
      within(scratchpad).getByText(/Ctrl\/Cmd\+Enter runs shell/i),
    ).toBeInTheDocument();

    // Plain Enter does NOT dispatch in /sh mode
    await user.keyboard("{Enter}");
    expect(createRequests).toHaveLength(0);
    expect(textarea).toHaveValue("/sh uptime\n");

    // Ctrl+Enter executes shell command
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    await waitFor(() => {
      expect(createRequests).toHaveLength(1);
    });
    expect(createRequests[0]).toMatchObject({
      mode: "shell",
      provider: "shell",
      prompt: "/sh uptime",
    });

    // Finish run, switch provider to shell, verify model disabled and plain Enter blocked
    const ws1 = MockWebSocket.instances.find((w) =>
      w.url.includes("run-new-1"),
    )!;
    act(() => {
      ws1.emitOpen();
      ws1.emitFrame({ type: "status", status: "done", duration_ms: 10 });
    });

    const providerSelect = within(scratchpad).getByLabelText("Provider");
    const modelSelect = within(scratchpad).getByLabelText("Model");
    await user.selectOptions(providerSelect, "shell");
    expect(modelSelect).toBeDisabled();

    await user.type(textarea, "uname -a");
    await user.keyboard("{Enter}");
    expect(createRequests).toHaveLength(1);

    await user.click(
      within(scratchpad).getByRole("button", { name: "Run shell" }),
    );
    await waitFor(() => {
      expect(createRequests).toHaveLength(2);
    });
    expect(createRequests[1]).toMatchObject({
      mode: "shell",
      provider: "shell",
      prompt: "uname -a",
    });
  });

  it("morphs Run to Stop while active, prevents duplicate/interrupt shortcuts while drafting, calls cancelSelected, and does not expose Stop on saved history", async () => {
    let resolveCancel!: (res: Response) => void;
    const { createRequests, cancelRequests } = setupMockDaemon({
      initialRuns: [
        {
          id: "run-saved-done",
          mode: "llm",
          provider: "echo",
          model: "local-echo",
          status: "done",
          prompt: "Saved completed run",
          duration_ms: 50,
          created_at: "2026-12-20T11:00:00Z",
        },
      ],
      onCancelRun: () =>
        new Promise<Response>((resolve) => {
          resolveCancel = resolve;
        }),
    });
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · tester@example.com");
    const scratchpad = screen.getByLabelText("LLM Scratchpad");

    // Saved completed run must NOT expose Stop even while WS is connecting/replaying
    expect(
      within(scratchpad).queryByRole("button", { name: "Stop active run" }),
    ).not.toBeInTheDocument();
    expect(
      within(scratchpad).getByRole("button", { name: "Run prompt" }),
    ).toBeInTheDocument();

    // Launch a new run -> Run morphs into single Stop button in composer
    const textarea = within(scratchpad).getByLabelText("Prompt input");
    await user.type(textarea, "long streaming response");
    await user.click(
      within(scratchpad).getByRole("button", { name: "Run prompt" }),
    );

    const stopButtons = await within(scratchpad).findAllByRole("button", {
      name: "Stop active run",
    });
    expect(stopButtons).toHaveLength(1);
    const stopBtn = stopButtons[0];
    expect(stopBtn.className).toContain("ui-enter-fade");
    expect(stopBtn.className).toContain("border-error");
    expect(
      within(scratchpad).queryByRole("button", { name: "Run prompt" }),
    ).not.toBeInTheDocument();

    // Focus returned to composer after send
    expect(textarea).toHaveFocus();

    // Drafting while active: Enter inserts newline, Ctrl+Enter does not interrupt or enqueue
    await user.type(textarea, "draft line 1");
    await user.keyboard("{Enter}");
    await user.type(textarea, "draft line 2");
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(textarea).toHaveValue("draft line 1\ndraft line 2");
    expect(createRequests).toHaveLength(1);
    expect(cancelRequests).toHaveLength(0);

    // Click Stop -> pending spinner + aria-busy + calls cancelSelected
    await user.click(stopBtn);
    expect(cancelRequests).toEqual(["run-new-1"]);
    expect(stopBtn).toBeDisabled();
    expect(stopBtn).toHaveAttribute("aria-busy", "true");
    expect(stopBtn.querySelector('[data-slot="spinner"]')).toBeInTheDocument();

    act(() => {
      resolveCancel(jsonResponse({ cancelled: true }));
    });

    // Stream emits cancelled -> morphs back to Run and returns focus to composer
    const ws = MockWebSocket.instances.find((w) =>
      w.url.includes("run-new-1"),
    )!;
    act(() => {
      ws.emitOpen();
      ws.emitFrame({ type: "status", status: "cancelled", duration_ms: 95 });
    });

    const restoredRun = await within(scratchpad).findByRole("button", {
      name: "Run prompt",
    });
    expect(restoredRun).toBeEnabled();
    expect(textarea).toHaveFocus();
    expect(textarea).toHaveValue("draft line 1\ndraft line 2");
  });

  it("retains draft, provider, model, and focus on failed launch, and preserves edits typed during a delayed acceptance", async () => {
    let resolveDelayedCreate!: (res: Response) => void;
    let callCount = 0;

    const { createRequests } = setupMockDaemon({
      onCreateRun: (body) => {
        callCount += 1;
        if (callCount === 1) {
          return jsonResponse({ error: "daemon busy" }, 500);
        }
        const payload = body as {
          prompt: string;
          mode?: string;
          provider?: string;
          model?: string;
        };
        return new Promise<Response>((resolve) => {
          resolveDelayedCreate = () =>
            resolve(
              jsonResponse(
                {
                  id: "run-delayed-1",
                  mode: payload.mode ?? "llm",
                  provider: payload.provider ?? "anthropic",
                  model: payload.model ?? "",
                  status: "running",
                  prompt: payload.prompt,
                  duration_ms: 0,
                  created_at: "2026-12-20T12:05:00Z",
                },
                202,
              ),
            );
        });
      },
    });
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · tester@example.com");
    const scratchpad = screen.getByLabelText("LLM Scratchpad");
    const providerSelect = within(scratchpad).getByLabelText("Provider");
    const modelSelect = within(scratchpad).getByLabelText("Model");
    const textarea = within(scratchpad).getByLabelText("Prompt input");

    await user.selectOptions(providerSelect, "anthropic");
    await waitFor(() => {
      expect(
        within(modelSelect).getByRole("option", {
          name: "claude-sonnet-4-5-20250929",
        }),
      ).toBeInTheDocument();
    });
    await user.selectOptions(modelSelect, "claude-sonnet-4-5-20250929");
    await user.type(textarea, "keep this draft on failure");

    // First attempt fails -> draft, provider, model, and focus are all preserved
    await user.click(
      within(scratchpad).getByRole("button", { name: "Run prompt" }),
    );
    expect(
      await screen.findByText(/Launch failed: HTTP 500: daemon busy/i),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue("keep this draft on failure");
    expect(providerSelect).toHaveValue("anthropic");
    expect(modelSelect).toHaveValue("claude-sonnet-4-5-20250929");
    expect(textarea).toHaveFocus();

    // Second attempt is delayed -> duplicate Enter/click ignored, extra typing preserved
    const runBtn = within(scratchpad).getByRole("button", {
      name: "Run prompt",
    });
    await user.click(runBtn);
    expect(runBtn).toBeDisabled();
    expect(runBtn).toHaveAttribute("aria-busy", "true");
    expect(runBtn.querySelector('[data-slot="spinner"]')).toBeInTheDocument();

    // Duplicate shortcut while POST is pending must not send another POST
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(createRequests).toHaveLength(2);

    // User types extra text while POST is in flight -> delayed acceptance keeps new draft
    await user.type(textarea, " + follow-up note");
    act(() => {
      resolveDelayedCreate(jsonResponse({}, 202));
    });

    await within(scratchpad).findByRole("button", {
      name: "Stop active run",
    });
    expect(textarea).toHaveValue("keep this draft on failure + follow-up note");
  });

  it("focuses composer on Starter/Reload prefill and does not steal focus from TerminalPane when a stream finishes", async () => {
    setupMockDaemon();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await screen.findByText("harness-phone · tester@example.com");
    const scratchpad = screen.getByLabelText("LLM Scratchpad");
    const textarea = within(scratchpad).getByLabelText("Prompt input");

    // Pick anthropic + model, then click Starter -> resets incompatible model & focuses editor
    await user.selectOptions(
      within(scratchpad).getByLabelText("Provider"),
      "anthropic",
    );
    await user.click(
      within(scratchpad).getByRole("button", { name: /Test Echo/i }),
    );
    expect(within(scratchpad).getByLabelText("Provider")).toHaveValue("echo");
    expect(textarea).toHaveFocus();
    expect(textarea).toHaveValue(
      "Summarize this Pixel 7 Pro Tailscale architecture and verify Markdown streaming.",
    );

    // Send run, then move focus into TerminalPane before stream finishes
    await user.keyboard("{Enter}");
    await within(scratchpad).findByRole("button", {
      name: "Stop active run",
    });

    const terminal = screen.getByLabelText("Termux Console");
    const termInput = within(terminal).getByLabelText("Termux shell command");
    await user.click(termInput);
    expect(termInput).toHaveFocus();

    const ws = MockWebSocket.instances.find((w) =>
      w.url.includes("run-new-1"),
    )!;
    act(() => {
      ws.emitOpen();
      ws.emitFrame({ type: "status", status: "done", duration_ms: 33 });
    });

    await within(scratchpad).findByRole("button", { name: "Run prompt" });
    expect(termInput).toHaveFocus();

    // Reload focuses composer
    await user.click(
      within(scratchpad).getByRole("button", {
        name: "Reload prompt into composer",
      }),
    );
    expect(textarea).toHaveFocus();
  });
});
