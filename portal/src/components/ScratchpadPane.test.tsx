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
  onGetRuns?: () => Promise<Response> | Response;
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
      if (options.onGetRuns) {
        return options.onGetRuns();
      }
      const query = parsed.searchParams.get("q") || "";
      return jsonResponse(runs.filter((run) => run.prompt.includes(query)));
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

describe("ScratchpadPane", () => {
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const saved: Run = {
    id: "history",
    mode: "llm",
    provider: "anthropic",
    model: "claude-sonnet-4-5-20250929",
    prompt: "# Literal heading\n  <b>literal markup</b>",
    created_at: "2026-12-20T12:34:56Z",
    duration_ms: 42,
    status: "done",
  };

  async function openPad(...initialRuns: Run[]) {
    const daemon = setupMockDaemon({ initialRuns });
    render(<AppProvider><App /></AppProvider>);
    await screen.findByText("harness-phone · tester@example.com");
    const pad = within(screen.getByLabelText("LLM Scratchpad"));
    return { ...daemon, pad, ws: MockWebSocket.instances[0] };
  }

  it("shows one literal prompt and a stable assistant article during replay, then an empty success", async () => {
    const { pad, ws } = await openPad(saved);
    const prompt = pad.getByRole("region", { name: "You" });
    expect(prompt.querySelector("p")?.textContent).toBe(saved.prompt);
    expect(prompt.querySelector("b, h1")).toBeNull();
    expect(pad.getByText(saved.model)).toBeVisible();
    expect(pad.getByText("12:34:56")).toBeVisible();
    expect(pad.getByText("anthropic")).toBeVisible();
    const status = pad.getByRole("status");
    expect(status).toHaveTextContent("done · 42ms");
    expect(status).toHaveTextContent("Replaying");
    const article = pad.getByRole("article", { name: "Assistant" });
    expect(within(article).getByLabelText("Copy Markdown output")).toBeDisabled();
    expect(pad.queryByText(/No Markdown output/)).toBeNull();
    await act(async () => {
      ws.emitOpen();
      ws.emitFrame({ type: "status", status: "done" });
    });
    expect(pad.getByRole("article")).toBe(article);
    expect(status).not.toHaveTextContent("Replaying");
    expect(article).toHaveTextContent("No Markdown output recorded for this run.");
  });

  it("copies prompt, raw partial Markdown and individual code blocks with scoped, timed feedback", async () => {
    const { pad, ws } = await openPad({ ...saved, status: "running", duration_ms: 0 });
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const article = pad.getByRole("article");
    expect(article.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
    const raw = "**Answer**\n\n```ts\nconst a = 1;\n```\n\n```sh\necho hi\n```";
    act(() => {
      ws.emitOpen();
      ws.emitFrame({ type: "log", stream: "token", line: raw });
    });
    expect(pad.getByRole("article")).toBe(article);
    expect(pad.getByLabelText("Streaming response in progress")).toBeVisible();
    expect(article.closest("[aria-live]")).toBeNull();
    const prompt = pad.getByLabelText("Copy prompt");
    const output = pad.getByLabelText("Copy Markdown output");
    const blocks = () => within(article).getAllByLabelText("Copy code");
    let accept!: () => void;
    write.mockImplementationOnce(() => new Promise<void>((resolve) => { accept = resolve; }));
    vi.useFakeTimers();
    fireEvent.click(prompt);
    expect(prompt).not.toHaveTextContent("Copied");
    expect(prompt).toHaveAttribute("aria-busy", "true");
    await act(async () => {
      accept();
      fireEvent.click(output);
      fireEvent.click(blocks()[1]);
    });
    expect(write.mock.calls).toEqual([[saved.prompt], [raw], ["echo hi"]]);
    expect(prompt).toHaveTextContent("Copied");
    expect(output).toHaveTextContent("Copied");
    act(() => ws.emitFrame({ type: "log", stream: "token", line: "\n\nMore" }));
    expect(blocks()[0]).toHaveTextContent(/^Copy$/);
    expect(blocks()[1]).toHaveTextContent("Copied");
    act(() => vi.advanceTimersByTime(1500));
    for (const button of [prompt, output, ...blocks()]) {
      expect(button).toHaveTextContent(/^Copy$/);
    }
    write.mockRejectedValueOnce(new Error("denied"));
    await act(async () => { fireEvent.click(blocks()[0]); });
    expect(blocks()[0]).toHaveTextContent("Copy failed");
    expect(blocks()[1]).toHaveTextContent(/^Copy$/);
  });

  it("reports unavailable clipboard support and ignores late writes on selection", async () => {
    const other = { ...saved, id: "other", prompt: "Another exchange" };
    const { pad, ws } = await openPad(saved, other);
    let accept!: () => void;
    const write = vi.spyOn(navigator.clipboard, "writeText")
      .mockImplementationOnce(() => new Promise<void>((resolve) => { accept = resolve; }));
    fireEvent.click(pad.getByLabelText("Copy prompt"));
    const article = pad.getByRole("article");
    fireEvent.click(screen.getByLabelText(/Select chat anthropic: Another/));
    await act(async () => {
      ws.emitFrame({ type: "log", stream: "token", line: "Old text" });
      accept();
    });
    expect(article).not.toBeInTheDocument();
    expect(pad.queryByText("Old text")).toBeNull();
    expect(pad.queryByText("Copied")).toBeNull();
    write.mockRestore();
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")!;
    try {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      await act(async () => { fireEvent.click(pad.getByLabelText("Copy prompt")); });
      expect(pad.getByLabelText("Copy prompt")).toHaveTextContent("Copy failed");
    } finally {
      Object.defineProperty(navigator, "clipboard", clipboard);
    }
  });

  it("keeps a filtered-out run's partial answer and recovers a live authentication failure", async () => {
    const { pad, ws, createRequests } = await openPad({ ...saved, status: "running" });
    fireEvent.change(screen.getByLabelText("Search chats"), { target: { value: "zzz" } });
    await screen.findByText("No matching chats");
    await act(async () => {
      ws.emitOpen();
      ws.emitFrame({ type: "log", stream: "token", line: "Partial answer" });
      ws.emitFrame({ type: "status", status: "failed", error: "401 missing key" });
      ws.onerror?.(new Event("error"));
    });
    const article = within(pad.getByRole("article"));
    expect(article.getByText("Partial answer")).toBeVisible();
    const alert = article.getByRole("alert");
    expect(alert).toHaveTextContent("401 missing key");
    fireEvent.click(within(alert).getByRole("button", { name: "Reload into Composer" }));
    expect(pad.getByLabelText("Prompt input")).toHaveValue(saved.prompt);
    expect(pad.getByLabelText("Prompt input")).toHaveFocus();
    expect(pad.getByLabelText("Provider")).toHaveValue(saved.provider);
    expect(pad.getByLabelText("Model")).toHaveValue(saved.model);
    expect(createRequests).toHaveLength(0);
    fireEvent.click(within(alert).getByRole("button", { name: "Open Settings" }));
    expect(await screen.findByRole("dialog", { name: "Settings" })).toBeVisible();
  });

  it("reconnects a disconnected exchange without re-posting or duplicating replayed text", async () => {
    const { pad, ws, createRequests } = await openPad({ ...saved, status: "running" });
    const token = { type: "log", stream: "token", line: "Partial" };
    await act(async () => {
      ws.emitOpen();
      ws.emitFrame({ type: "status", status: "running" });
      ws.emitFrame(token);
      ws.emitFrame({ type: "status" });
      ws.emitClose(1006);
    });
    expect(pad.getByRole("status")).toHaveTextContent("Stream disconnected");
    expect(pad.getByText("Partial")).toBeVisible();
    expect(pad.getByLabelText("Stop active run")).toBeEnabled();
    fireEvent.click(pad.getByRole("button", { name: "Reconnect" }));
    const replay = MockWebSocket.instances[1];
    expect(replay.url).toBe(ws.url);
    await act(async () => {
      replay.emitOpen();
      replay.emitFrame(token);
      replay.emitFrame({ type: "status", status: "done" });
    });
    expect(pad.getByText("Partial")).toBeVisible();
    expect(pad.queryByText("Reconnect")).toBeNull();
    expect(createRequests).toHaveLength(0);
  });

  it("detaches old output when switching daemons even if run IDs match", async () => {
    const { pad, ws, runs } = await openPad(saved);
    act(() => {
      ws.emitFrame({ type: "log", stream: "token", line: "First daemon" });
    });
    runs[0] = { ...saved, prompt: "Second daemon" };
    fireEvent.change(screen.getByLabelText("Daemon URL"), {
      target: { value: "https://second.example.test" },
    });
    fireEvent.click(screen.getByLabelText("Sync daemon state"));
    expect(await pad.findByText("Second daemon")).toBeVisible();
    expect(ws.closed).toBe(true);
    expect(pad.queryByText("First daemon")).toBeNull();
    expect(MockWebSocket.instances[1].url).toContain("second.example.test");
  });

  it("keeps cancelled partial output without a failure alert, including saved cancellation errors", async () => {
    const { pad, ws } = await openPad({ ...saved, status: "cancelled", error: "cancelled by user" });
    expect(pad.queryByRole("alert")).toBeNull();
    await act(async () => {
      ws.emitOpen();
      ws.emitFrame({ type: "log", stream: "token", line: "Partial" });
      ws.emitFrame({ type: "status", status: "cancelled", error: "cancelled by user" });
    });
    expect(pad.getByRole("status")).toHaveTextContent("cancelled");
    expect(pad.getByText("Partial")).toBeVisible();
    expect(pad.queryByRole("alert")).toBeNull();
    expect(pad.queryByText(/No Markdown output/)).toBeNull();
  });

  it("routes active and empty shell output to Termux and offers only Reload for ordinary failures", async () => {
    const { pad, ws } = await openPad({ ...saved, mode: "shell", provider: "shell", status: "running" });
    expect(pad.getByText(/Shell output appears in Termux Console/)).toBeVisible();
    expect(pad.queryByText(/Waiting for streamed/)).toBeNull();
    await act(async () => {
      ws.emitFrame({ type: "status", status: "failed", error: "exit code 2" });
    });
    const alert = pad.getByRole("alert");
    expect(alert).toHaveTextContent("exit code 2");
    expect(within(alert).queryByText("Open Settings")).toBeNull();
    fireEvent.click(within(alert).getByText("Reload into Composer"));
    expect(pad.getByLabelText("Provider")).toHaveValue("shell");
  });

  it("closes the Chats overlay for selection, Load, and New chat, preserving drafts until explicit prefill", async () => {
    const media = vi.spyOn(window, "matchMedia").mockImplementation((query) =>
      ({ matches: query === "(width < 50rem)" } as MediaQueryList));
    const { pad, createRequests } = await openPad({ ...saved, id: "first", prompt: "First" }, saved);
    const editor = pad.getByLabelText("Prompt input");
    fireEvent.change(editor, { target: { value: "Draft" } });
    const row = screen.getByLabelText(/Select chat anthropic: # Literal/);
    fireEvent.click(row);
    expect(media).toHaveBeenCalledWith("(width < 50rem)");
    expect(screen.queryByLabelText("Chats")).toBeNull();
    expect(editor).toHaveValue("Draft");
    expect(editor).not.toHaveFocus();
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    const selected = screen.getByLabelText(/Select chat anthropic: # Literal/);
    expect(selected).toHaveAttribute("aria-current", "true");
    fireEvent.click(within(selected.closest("li")!).getByLabelText("Load chat into composer"));
    expect(screen.queryByLabelText("Chats")).toBeNull();
    expect(editor).toHaveFocus();
    expect(editor).toHaveValue(saved.prompt);
    expect(pad.getByLabelText("Provider")).toHaveValue(saved.provider);
    expect(pad.getByLabelText("Model")).toHaveValue(saved.model);
    expect(createRequests).toHaveLength(0);

    // Reopen mobile Chats overlay and activate New chat -> deselects, focuses composer, closes overlay
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    fireEvent.click(within(screen.getByLabelText("Chats")).getByRole("button", { name: "New chat" }));
    expect(screen.queryByLabelText("Chats")).toBeNull();
    expect(editor).toHaveFocus();
    expect(pad.getByText("No run selected")).toBeVisible();
  });

  it.each([
    ["Test Echo", "echo", "Summarize this Pixel 7 Pro Tailscale architecture and verify Markdown streaming."],
    ["Phone Sysinfo", "shell", "uname -a && uptime && df -h /data"],
    ["Storage & Memory", "shell", "df -h /data && free -h"],
  ])("prefills %s without sending", async (label, provider, prompt) => {
    const { pad, createRequests } = await openPad();
    fireEvent.click(pad.getByText(label));
    expect(pad.getByLabelText("Provider")).toHaveValue(provider);
    expect(pad.getByLabelText("Prompt input")).toHaveValue(prompt);
    expect(pad.getByLabelText("Prompt input")).toHaveFocus();
    expect(createRequests).toHaveLength(0);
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

  it("coalesces burst tokens across split fences and tables via rAF, drains synchronously on completion, highlights settled code, and cancels stale frames on switch", async () => {
    const rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextRafId = 1;
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        const id = nextRafId++;
        rafQueue.push({ id, cb });
        return id;
      });
    const cancelRafSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation((id) => {
        const idx = rafQueue.findIndex((item) => item.id === id);
        if (idx >= 0) rafQueue.splice(idx, 1);
      });

    const other: Run = { ...saved, id: "other-run", prompt: "Second exchange" };
    const { pad, ws } = await openPad(
      { ...saved, status: "running", duration_ms: 0 },
      other,
    );

    const article = pad.getByRole("article", { name: "Assistant" });

    // Burst split fence + table tokens in one tick: first token paints immediately, rest buffer.
    act(() => {
      ws.emitOpen();
      ws.emitFrame({ type: "log", stream: "token", line: "| Host | State |\n" });
      ws.emitFrame({ type: "log", stream: "token", line: "| --- | --- |\n| pixel7 | ok |\n\n" });
      ws.emitFrame({ type: "log", stream: "token", line: "```ts\nconst answer: " });
      ws.emitFrame({ type: "log", stream: "token", line: "number = 42;\n```" });
    });

    // Only one animation frame scheduled for the whole burst.
    expect(rafQueue).toHaveLength(1);
    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(article).not.toHaveTextContent("const answer");

    // Flush the single animation frame -> streaming Markdown renders escaped code (no hljs yet).
    act(() => {
      const next = rafQueue.shift()!;
      next.cb(16);
    });
    const liveCode = article.querySelector("pre > code");
    expect(liveCode).not.toBeNull();
    expect(liveCode?.classList.contains("hljs")).toBe(false);
    expect(liveCode?.textContent).toBe("const answer: number = 42;");
    expect(
      article.querySelector('button.md-copy-btn[data-copy-code="1"]'),
    ).not.toBeNull();
    expect(within(article).getByText("pixel7")).toBeVisible();

    // Send another burst + finish in the same tick -> drains synchronously without waiting for rAF.
    act(() => {
      ws.emitFrame({ type: "log", stream: "token", line: "\n\nFinal " });
      ws.emitFrame({ type: "log", stream: "token", line: "summary<script>bad()</script>" });
      ws.emitFrame({ type: "status", status: "done", duration_ms: 55 });
    });
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(article).toHaveTextContent("Final summary");
    expect(article.querySelector("script")).toBeNull();
    const settledCode = article.querySelector("pre > code");
    expect(settledCode?.classList.contains("hljs")).toBe(true);
    expect(settledCode?.classList.contains("language-ts")).toBe(true);

    // Switch runs while a rAF frame is pending -> stale frame is cancelled and never leaks.
    const liveRun2: Run = { ...saved, id: "live-2", status: "running", duration_ms: 0 };
    fireEvent.click(screen.getByLabelText(/Select chat anthropic: Second/));
    const wsOther = MockWebSocket.instances[1];
    act(() => {
      wsOther.emitOpen();
      wsOther.emitFrame({ type: "log", stream: "token", line: "First chunk" });
      wsOther.emitFrame({ type: "log", stream: "token", line: " STALE_LEAK" });
    });
    expect(rafQueue.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByLabelText(/Select chat anthropic: # Literal/));
    expect(rafQueue).toHaveLength(0);
    expect(pad.queryByText(/STALE_LEAK/)).toBeNull();
    expect(liveRun2.id).toBe("live-2");
  });

  it("follows live output at 24px, pauses at 25px, preserves position through appends/resize, opens history at top, and resumes on Jump to latest", async () => {
    const resizeCallbacks: ResizeObserverCallback[] = [];
    class ControllableResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
        resizeCallbacks.push(cb);
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      trigger() {
        this.cb([], this as unknown as ResizeObserver);
      }
    }
    const origRO = window.ResizeObserver;
    vi.stubGlobal("ResizeObserver", ControllableResizeObserver);

    try {
      const historyRun: Run = {
        ...saved,
        id: "history-long",
        prompt: "Long history prompt",
        status: "done",
        duration_ms: 80,
      };
      const liveRun: Run = {
        ...saved,
        id: "live-long",
        prompt: "Long live prompt",
        status: "running",
        duration_ms: 0,
      };

      const { pad, ws } = await openPad(historyRun, liveRun);
      const getViewport = () =>
        screen
          .getByLabelText("LLM Scratchpad")
          .querySelector<HTMLDivElement>(".overflow-y-auto")!;

      const mockMetrics = (
        el: HTMLDivElement,
        metrics: { scrollHeight: number; clientHeight: number },
      ) => {
        Object.defineProperty(el, "scrollHeight", {
          configurable: true,
          get: () => metrics.scrollHeight,
        });
        Object.defineProperty(el, "clientHeight", {
          configurable: true,
          get: () => metrics.clientHeight,
        });
      };

      // 1. Completed history opens at scrollTop=0 even across multi-frame replays.
      const histMetrics = { scrollHeight: 1200, clientHeight: 400 };
      const histViewport = getViewport();
      mockMetrics(histViewport, histMetrics);
      act(() => {
        ws.emitOpen();
        ws.emitFrame({ type: "log", stream: "token", line: "Paragraph 1\n\n" });
        ws.emitFrame({ type: "status", status: "done", duration_ms: 80 });
      });
      expect(histViewport.scrollTop).toBe(0);
      expect(
        pad.getByRole("button", { name: "Jump to latest response" }),
      ).toBeVisible();

      // 2. Switching to a live run starts following at the bottom.
      fireEvent.click(screen.getByLabelText(/Select chat anthropic: Long live/));
      const liveWs = MockWebSocket.instances[1];
      const liveViewport = getViewport();
      const liveMetrics = { scrollHeight: 1000, clientHeight: 400 };
      mockMetrics(liveViewport, liveMetrics);

      act(() => {
        liveWs.emitOpen();
        liveWs.emitFrame({ type: "log", stream: "token", line: "Line 1\n" });
      });
      expect(liveViewport.scrollTop).toBe(600);
      expect(
        pad.queryByRole("button", { name: "Jump to latest response" }),
      ).toBeNull();

      // 3. Programmatic layout shrink (e.g. composer growth) while following re-aligns without pausing.
      liveMetrics.clientHeight = 340;
      act(() => {
        fireEvent.scroll(liveViewport);
      });
      expect(liveViewport.scrollTop).toBe(660);
      expect(
        pad.queryByRole("button", { name: "Jump to latest response" }),
      ).toBeNull();

      // 4. Scrolling up 24px stays within threshold -> still following.
      liveMetrics.clientHeight = 400;
      liveMetrics.scrollHeight = 1000;
      liveViewport.scrollTop = 576; // 1000 - 400 - 576 = 24
      fireEvent.scroll(liveViewport);
      expect(
        pad.queryByRole("button", { name: "Jump to latest response" }),
      ).toBeNull();

      // New token while within 24px snaps back to bottom.
      liveMetrics.scrollHeight = 1100;
      act(() => {
        liveWs.emitFrame({ type: "log", stream: "token", line: "Line 2\n" });
      });
      await waitFor(() => {
        expect(liveViewport.scrollTop).toBe(700);
      });

      // 5. Scrolling up 25px pauses following and reveals transform/opacity Jump to latest pill.
      liveViewport.scrollTop = 675; // 1100 - 400 - 675 = 25 > 24
      fireEvent.scroll(liveViewport);
      const jumpBtn = pad.getByRole("button", {
        name: "Jump to latest response",
      });
      expect(jumpBtn).toBeVisible();
      expect(jumpBtn.className).toContain("ui-enter-toast");
      expect(jumpBtn.className).toContain("motion-reduce:transition-none");

      // Further tokens and viewport resize preserve reading position at 675.
      liveMetrics.scrollHeight = 1400;
      act(() => {
        liveWs.emitFrame({ type: "log", stream: "token", line: "Line 3\n" });
      });
      liveMetrics.clientHeight = 350;
      act(() => {
        resizeCallbacks.forEach((cb) => cb([], {} as ResizeObserver));
      });
      expect(liveViewport.scrollTop).toBe(675);
      expect(
        pad.getByRole("button", { name: "Jump to latest response" }),
      ).toBeVisible();

      // 6. Activating Jump to latest snaps to bottom, hides pill, and resumes following.
      fireEvent.click(jumpBtn);
      expect(liveViewport.scrollTop).toBe(1050);
      expect(
        pad.queryByRole("button", { name: "Jump to latest response" }),
      ).toBeNull();

      liveMetrics.scrollHeight = 1600;
      act(() => {
        liveWs.emitFrame({ type: "status", status: "done", duration_ms: 90 });
      });
      expect(liveViewport.scrollTop).toBe(1250);
    } finally {
      vi.stubGlobal("ResizeObserver", origRO);
    }
  });

  it("shows refined queued/connecting/waiting/streaming/done states, ticks elapsed outside aria-live, and polishes loading/empty/list-error states", async () => {
    let resolveRuns!: (res: Response) => void;
    let runsCalls = 0;
    setupMockDaemon({
      onGetRuns: () => {
        runsCalls += 1;
        if (runsCalls === 1) {
          return new Promise<Response>((resolve) => {
            resolveRuns = resolve;
          });
        }
        if (runsCalls === 2) {
          return jsonResponse({ error: "runs query failed" }, 500);
        }
        return jsonResponse([]);
      },
    });

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    const scratchpad = screen.getByLabelText("LLM Scratchpad");
    const pad = within(scratchpad);

    // 1. Initial load pending -> loading indicator + 3 skeletons, composer remains usable.
    const loadingBox = pad.getByLabelText("Loading recent chats");
    expect(loadingBox).toHaveAttribute("aria-busy", "true");
    expect(loadingBox.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
    expect(pad.getByLabelText("Prompt input")).toBeEnabled();

    // Resolve initial load with empty list -> polished empty state with starters retained.
    act(() => {
      resolveRuns(jsonResponse([]));
    });
    expect(await pad.findByText("No run selected")).toBeVisible();
    expect(
      within(screen.getByLabelText("Chats")).getByText("No chats yet"),
    ).toBeVisible();
    expect(pad.getByText("Test Echo")).toBeVisible();
    expect(pad.getByText("Phone Sysinfo")).toBeVisible();
    expect(pad.getByText("Storage & Memory")).toBeVisible();

    // 2. Refresh failure while health is OK -> surfaces Retry alert in both Scratchpad and JobSidebar instead of blank success.
    fireEvent.click(screen.getByRole("button", { name: "Refresh chats" }));
    const errAlert = await pad.findByRole("alert");
    expect(errAlert).toHaveTextContent(/runs query failed/i);
    const sidebar = within(screen.getByLabelText("Chats"));
    const sidebarAlert = sidebar.getByRole("alert");
    expect(sidebarAlert).toHaveTextContent(/Could not load chats/i);
    expect(sidebarAlert).toHaveTextContent(/runs query failed/i);
    fireEvent.click(within(errAlert).getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(pad.queryByRole("alert")).toBeNull();
      expect(sidebar.queryByRole("alert")).toBeNull();
    });
  });

  it("ticks active elapsed time outside aria-live, distinguishes queued/waiting/streaming cues, and announces completion without per-token live-region spam", async () => {
    vi.useFakeTimers();
    setupMockDaemon({
      initialRuns: [{ ...saved, status: "queued", duration_ms: 0 }],
    });

    render(
      <AppProvider>
        <App />
      </AppProvider>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const scratchpad = screen.getByLabelText("LLM Scratchpad");
    const pad = within(scratchpad);
    const ws = MockWebSocket.instances[0];
    const statusEl = pad.getByRole("status");
    const article = pad.getByRole("article", { name: "Assistant" });

    // Queued state + aria-busy + ticking elapsed outside role="status"
    expect(statusEl).toHaveTextContent("queued");
    expect(statusEl).toHaveAttribute("aria-live", "polite");
    expect(article).toHaveTextContent("Queued on daemon");
    expect(article.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(pad.getByLabelText("Elapsed 0s")).toHaveTextContent("0s");
    expect(statusEl).not.toHaveTextContent("0s");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(pad.getByLabelText("Elapsed 2s")).toHaveTextContent("2s");
    expect(statusEl).not.toHaveTextContent("2s");

    // Transition to running (waiting for first token)
    act(() => {
      ws.emitOpen();
      ws.emitFrame({ type: "status", status: "running" });
    });
    expect(statusEl).toHaveTextContent("running");
    expect(article).toHaveTextContent("Waiting for streamed output");

    // First token enters streaming -> status shows single Streaming cue, subsequent tokens do not mutate status text.
    act(() => {
      ws.emitFrame({ type: "log", stream: "token", line: "Hello " });
    });
    const streamingStatusText = statusEl.textContent;
    expect(pad.getByLabelText("Streaming response in progress")).toBeVisible();
    expect(article.querySelector('[aria-busy="true"]')).not.toBeNull();

    act(() => {
      ws.emitFrame({ type: "log", stream: "token", line: "world!" });
      vi.advanceTimersByTime(1000);
    });
    expect(statusEl.textContent).toBe(streamingStatusText);
    expect(pad.getByLabelText("Elapsed 3s")).toBeVisible();

    // Completion clears aria-busy, stops live elapsed, and announces final done + duration once.
    act(() => {
      ws.emitFrame({ type: "status", status: "done", duration_ms: 3120 });
    });
    expect(statusEl).toHaveTextContent("done · 3.1s");
    expect(article.querySelector('[aria-busy="true"]')).toBeNull();
    expect(pad.queryByLabelText(/^Elapsed /)).toBeNull();
  });
});
