import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelAntigravityLogin,
  cancelRun,
  completeAntigravityLogin,
  createRun,
  deletePlugin,
  deleteRun,
  getAntigravityStatus,
  getHealth,
  getPlugin,
  getProviderModels,
  normalizeProviderModels,
  getRuns,
  listPlugins,
  loadSavedBaseUrl,
  logoutAntigravity,
  putSettings,
  saveBaseUrl,
  savePlugin,
  startAntigravityLogin,
  wsUrlForRun,
} from "./api";
import { DEFAULT_BASE_URL, STORAGE_KEY_URL } from "./types";

function makeResponse(status: number, body: string): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => body,
  } as Response;
}

describe("api base URL helpers", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("falls back to DEFAULT_BASE_URL when localStorage is empty or whitespace", () => {
    expect(loadSavedBaseUrl()).toBe(DEFAULT_BASE_URL);
    window.localStorage.setItem(STORAGE_KEY_URL, "   ");
    expect(loadSavedBaseUrl()).toBe(DEFAULT_BASE_URL);
  });

  it("loads saved base URL trimmed of whitespace and trailing slashes", () => {
    window.localStorage.setItem(STORAGE_KEY_URL, "  https://custom.tail.ts.net///  ");
    expect(loadSavedBaseUrl()).toBe("https://custom.tail.ts.net");
  });

  it("saveBaseUrl trims trailing slashes and falls back to DEFAULT_BASE_URL on blank", () => {
    expect(saveBaseUrl("  http://127.0.0.1:9000/  ")).toBe("http://127.0.0.1:9000");
    expect(window.localStorage.getItem(STORAGE_KEY_URL)).toBe("http://127.0.0.1:9000");

    expect(saveBaseUrl("   ")).toBe(DEFAULT_BASE_URL);
    expect(window.localStorage.getItem(STORAGE_KEY_URL)).toBe(DEFAULT_BASE_URL);
  });

  it("derives WebSocket URLs for https, http, and encodes runId", () => {
    expect(wsUrlForRun("https://harness-phone.tail956e36.ts.net/", "run-1")).toBe(
      "wss://harness-phone.tail956e36.ts.net/api/runs/run-1/ws",
    );
    expect(wsUrlForRun("http://localhost:8080///", "run/with space?x=1")).toBe(
      "ws://localhost:8080/api/runs/run%2Fwith%20space%3Fx%3D1/ws",
    );
  });
});

describe("provider models", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes daemon model objects, declared default wins", () => {
    const out = normalizeProviderModels(
      {
        provider: "openai",
        default: "gpt-4o",
        models: [
          { id: " gpt-4o ", label: "", default: false },
          { id: "gpt-4o-mini", label: "GPT-4o mini", default: true },
          { id: "  " },
          "gpt-4.1",
          42,
        ],
      },
      "openai",
    );
    expect(out.provider).toBe("openai");
    expect(out.defaultModel).toBe("gpt-4o");
    expect(out.models).toEqual([
      { id: "gpt-4o", label: "gpt-4o", default: false },
      { id: "gpt-4o-mini", label: "GPT-4o mini", default: true },
      { id: "gpt-4.1", label: "gpt-4.1", default: false },
    ]);
  });

  it("falls back to flagged default then first model, and tolerates junk", () => {
    expect(
      normalizeProviderModels(
        { models: [{ id: "a" }, { id: "b", default: true }] },
        "echo",
      ).defaultModel,
    ).toBe("b");
    expect(normalizeProviderModels({ models: [{ id: "a" }] }, "echo").defaultModel).toBe("a");
    expect(normalizeProviderModels(null, "echo")).toEqual({
      provider: "echo",
      defaultModel: "",
      models: [],
    });
  });

  it("getProviderModels hits /api/models with encoded provider", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeResponse(
          200,
          JSON.stringify({
            provider: "anthropic",
            default: "claude-sonnet-4-20250514",
            models: [{ id: "claude-sonnet-4-20250514", default: true }],
          }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const out = await getProviderModels("https://phone.ts.net/", "anthropic");
    expect(out.defaultModel).toBe("claude-sonnet-4-20250514");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://phone.ts.net/api/models?provider=anthropic",
    );
  });
});

describe("api Go omitempty normalization", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes omitted optional fields on AntigravityAuthStatus across auth endpoints", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeResponse(200, JSON.stringify({ installed: true, signed_in: false, login_pending: false })),
      )
      .mockResolvedValueOnce(
        makeResponse(200, JSON.stringify({ installed: true, signed_in: false, login_pending: true })),
      )
      .mockResolvedValueOnce(
        makeResponse(200, JSON.stringify({ installed: true, signed_in: true, login_pending: false })),
      )
      .mockResolvedValueOnce(makeResponse(200, ""))
      .mockResolvedValueOnce(
        makeResponse(200, JSON.stringify({ installed: true, signed_in: false, login_pending: false })),
      );
    vi.stubGlobal("fetch", fetchMock);

    const expectedEmpty = {
      installed: true,
      version: "",
      signed_in: false,
      status_text: "",
      login_pending: false,
      mode: "",
      auth_url: "",
      callback_port: 0,
      models: [],
    };

    expect(await getAntigravityStatus("https://phone.ts.net")).toEqual(expectedEmpty);
    expect(await startAntigravityLogin("https://phone.ts.net", "auto")).toEqual({
      ...expectedEmpty,
      login_pending: true,
    });
    expect(await completeAntigravityLogin("https://phone.ts.net", "4/abc")).toEqual({
      ...expectedEmpty,
      signed_in: true,
    });
    expect(await cancelAntigravityLogin("https://phone.ts.net")).toEqual({
      ...expectedEmpty,
      installed: false,
    });
    expect(await logoutAntigravity("https://phone.ts.net")).toEqual(expectedEmpty);
  });

  it("normalizes omitted plugins and plugin args arrays", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeResponse(
          200,
          JSON.stringify({
            python_installed: true,
            plugins_dir: "/data/plugins",
          }),
        ),
      )
      .mockResolvedValueOnce(
        makeResponse(
          200,
          JSON.stringify({
            python_installed: true,
            python_version: "3.12.1",
            plugins_dir: "/data/plugins",
            plugins: [{ name: "sys-audit" }],
          }),
        ),
      )
      .mockResolvedValueOnce(
        makeResponse(
          200,
          JSON.stringify({
            manifest: { name: "sys-audit" },
            code: "print('ok')",
          }),
        ),
      )
      .mockResolvedValueOnce(
        makeResponse(
          200,
          JSON.stringify({
            manifest: { name: "sys-audit", has_venv: true },
          }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    expect(await listPlugins("https://phone.ts.net")).toEqual({
      python_installed: true,
      python_version: "",
      plugins_dir: "/data/plugins",
      plugins: [],
    });

    const populated = await listPlugins("https://phone.ts.net");
    expect(populated.plugins).toEqual([
      {
        name: "sys-audit",
        title: "sys-audit",
        description: "",
        category: "",
        entrypoint: "",
        output_mode: "markdown",
        args: [],
      },
    ]);

    const detail = await getPlugin("https://phone.ts.net", "sys-audit");
    expect(detail.manifest.args).toEqual([]);
    expect(detail.code).toBe("print('ok')");

    const saved = await savePlugin("https://phone.ts.net", "sys-audit", detail);
    expect(saved.manifest.has_venv).toBe(true);
    expect(saved.manifest.args).toEqual([]);
    expect(saved.code).toBe("");
  });

  it("normalizes null runs response to empty array", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(makeResponse(200, "null")));
    await expect(getRuns("https://phone.ts.net", "")).resolves.toEqual([]);
  });
});

describe("api CORS contract & HTTP error propagation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses mode: 'cors', omits credentials: 'include', and only sets Content-Type for JSON bodies", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeResponse(200, "[]"))
      .mockResolvedValueOnce(
        makeResponse(
          202,
          JSON.stringify({
            id: "r1",
            mode: "llm",
            provider: "echo",
            model: "",
            status: "queued",
            prompt: "hi",
            duration_ms: 0,
            created_at: "2026-01-01T00:00:00Z",
          }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await getRuns("https://phone.ts.net", "echo test");
    const [getUrl, getInit] = fetchMock.mock.calls[0];
    expect(getUrl).toBe("https://phone.ts.net/api/runs?q=echo%20test");
    expect(getInit?.mode).toBe("cors");
    expect(getInit?.credentials).toBeUndefined();
    expect(getInit?.headers).toBeUndefined();

    await createRun("https://phone.ts.net", {
      prompt: "hi",
      mode: "llm",
      provider: "echo",
      model: "",
    });
    const [postUrl, postInit] = fetchMock.mock.calls[1];
    expect(postUrl).toBe("https://phone.ts.net/api/runs");
    expect(postInit?.mode).toBe("cors");
    expect(postInit?.credentials).toBeUndefined();
    expect(postInit?.headers).toEqual({ "Content-Type": "application/json" });
  });

  it("throws formatted HTTP errors on non-2xx responses across mutating endpoints", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeResponse(404, JSON.stringify({ error: "run not found" })))
      .mockResolvedValueOnce(makeResponse(500, JSON.stringify({ error: "sqlite locked" })))
      .mockResolvedValueOnce(makeResponse(403, "forbidden plugin delete"))
      .mockResolvedValueOnce(makeResponse(400, JSON.stringify({ error: "prompt required" })))
      .mockResolvedValueOnce(makeResponse(502, ""));
    vi.stubGlobal("fetch", fetchMock);

    await expect(cancelRun("https://phone.ts.net", "missing")).rejects.toThrow(
      "HTTP 404: run not found",
    );
    await expect(deleteRun("https://phone.ts.net", "r-1")).rejects.toThrow(
      "HTTP 500: sqlite locked",
    );
    await expect(deletePlugin("https://phone.ts.net", "sys-audit")).rejects.toThrow(
      "HTTP 403: forbidden plugin delete",
    );
    await expect(
      createRun("https://phone.ts.net", {
        prompt: "",
        mode: "llm",
        provider: "echo",
        model: "",
      }),
    ).rejects.toThrow("HTTP 400: prompt required");
    await expect(
      putSettings("https://phone.ts.net", { default_provider: "echo" }),
    ).rejects.toThrow("HTTP 502");
  });

  it("surfaces a clear Tailscale unreachable error when fetch rejects", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("Failed to fetch")));
    await expect(cancelRun("https://phone.ts.net", "r-1")).rejects.toThrow(
      "Tailscale daemon unreachable (check Tailscale VPN)",
    );
  });

  it("strips trailing slashes on REST endpoints so base URLs never produce //api/...", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeResponse(200, JSON.stringify({ ok: true, user: "u", service: "s" })),
      )
      .mockResolvedValueOnce(
        makeResponse(
          202,
          JSON.stringify({
            id: "r1",
            mode: "llm",
            provider: "echo",
            model: "",
            status: "queued",
            prompt: "hi",
            duration_ms: 0,
            created_at: "2026-01-01T00:00:00Z",
          }),
        ),
      )
      .mockResolvedValueOnce(makeResponse(200, JSON.stringify({ deleted: true, id: "r1" })));
    vi.stubGlobal("fetch", fetchMock);

    await getHealth("https://phone.ts.net///");
    await createRun("https://phone.ts.net///", {
      prompt: "hi",
      mode: "llm",
      provider: "echo",
      model: "",
    });
    await deleteRun("https://phone.ts.net///", "r1");

    expect(fetchMock.mock.calls[0][0]).toBe("https://phone.ts.net/api/health");
    expect(fetchMock.mock.calls[1][0]).toBe("https://phone.ts.net/api/runs");
    expect(fetchMock.mock.calls[2][0]).toBe("https://phone.ts.net/api/runs/r1");
  });
});
