import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../store";
import { AuthModal, isAutoSubmittableAuthInput } from "./AuthModal";
import { TopBar } from "./TopBar";

function jsonResponse(data: unknown, status = 200): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(data),
  } as Response;
}

describe("isAutoSubmittableAuthInput", () => {
  it("accepts localhost and 127.0.0.1 callback URLs containing code=", () => {
    expect(
      isAutoSubmittableAuthInput("http://localhost:43210/callback?code=4/0AfJohX123"),
    ).toBe(true);
    expect(
      isAutoSubmittableAuthInput("http://127.0.0.1:8085/?state=abc&code=xyz"),
    ).toBe(true);
    expect(
      isAutoSubmittableAuthInput("https://antigravity.google/oauth-callback?code=abc"),
    ).toBe(true);
  });

  it("rejects callback URLs missing code= or containing whitespace", () => {
    expect(isAutoSubmittableAuthInput("http://localhost:43210/callback")).toBe(false);
    expect(
      isAutoSubmittableAuthInput("http://localhost:43210/callback?code=abc def"),
    ).toBe(false);
    expect(isAutoSubmittableAuthInput("   ")).toBe(false);
  });

  it("accepts Google 4/... auth codes (>= 12 chars) and long tokens (>= 20 chars)", () => {
    expect(isAutoSubmittableAuthInput("4/0AfJohXabcde")).toBe(true);
    expect(isAutoSubmittableAuthInput("12345678901234567890")).toBe(true);
  });

  it("rejects short strings and codes with whitespace", () => {
    expect(isAutoSubmittableAuthInput("4/short")).toBe(false);
    expect(isAutoSubmittableAuthInput("short-code")).toBe(false);
    expect(isAutoSubmittableAuthInput("4/0AfJohX abcdef")).toBe(false);
  });
});

describe("AuthModal dual-mode OAuth flows", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupMockFetch(overrides?: {
    startAuto?: () => Response;
    startCode?: () => Response;
    complete?: (body: string) => Response;
  }) {
    const calls: { method: string; path: string; body?: string }[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const path = new URL(url).pathname;
      const bodyStr = typeof init?.body === "string" ? init.body : undefined;
      calls.push({ method, path, body: bodyStr });

      if (path === "/api/health") {
        return jsonResponse({ ok: true, user: "tester@tail", service: "harness-phone" });
      }
      if (path === "/api/system") {
        return jsonResponse({
          service: "harness-phone",
          arch: "arm64",
          os: "android",
          kernel: "6.1",
          daemon_uptime_secs: 100,
          mem_total_mb: 12000,
          mem_available_mb: 6000,
          mem_used_pct: 50,
          disk_summary: "40% used",
          db_size_kb: 128,
          run_count: 0,
          active_runs: 0,
          goroutines: 10,
          go_heap_mb: 12.4,
        });
      }
      if (path === "/api/runs") return jsonResponse([]);
      if (path === "/api/settings") {
        return jsonResponse({
          default_provider: "echo",
          default_model: "",
          system_prompt: "",
          openai_base_url: "",
          has_anthropic_key: false,
          has_openai_key: false,
          has_gemini_key: false,
        });
      }
      if (path === "/api/plugins") {
        return jsonResponse({
          python_installed: true,
          python_version: "3.12.0",
          plugins_dir: "/data/plugins",
          plugins: [],
        });
      }
      if (path === "/api/auth/antigravity/status") {
        return jsonResponse({
          installed: true,
          version: "1.2.3",
          signed_in: false,
          login_pending: false,
        });
      }
      if (path === "/api/auth/antigravity/start") {
        const parsed = bodyStr ? (JSON.parse(bodyStr) as { mode?: string }) : {};
        if (parsed.mode === "code") {
          return (
            overrides?.startCode?.() ??
            jsonResponse({
              installed: true,
              version: "1.2.3",
              signed_in: false,
              login_pending: true,
              mode: "code",
              auth_url: "https://accounts.google.com/o/oauth2/auth?client=test",
            })
          );
        }
        return (
          overrides?.startAuto?.() ??
          jsonResponse({
            installed: true,
            version: "1.2.3",
            signed_in: false,
            login_pending: true,
            mode: "auto",
            auth_url: "http://localhost:43210/auth",
            callback_port: 43210,
          })
        );
      }
      if (path === "/api/auth/antigravity/complete") {
        return (
          overrides?.complete?.(bodyStr ?? "") ??
          jsonResponse({
            installed: true,
            version: "1.2.3",
            signed_in: true,
            login_pending: false,
            status_text: "Signed in as tester@gmail.com",
            models: ["gemini-2.5-pro"],
          })
        );
      }
      if (path === "/api/auth/antigravity/cancel") {
        return jsonResponse({
          installed: true,
          version: "1.2.3",
          signed_in: false,
          login_pending: false,
        });
      }
      return jsonResponse({ error: `unhandled ${method} ${path}` }, 404);
    });

    vi.stubGlobal("fetch", fetchMock);
    return { fetchMock, calls };
  }

  it("renders auto loopback view without calling window.open and supports paste fallback auto-submit", async () => {
    const { calls } = setupMockFetch();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const user = userEvent.setup();

    render(
      <AppProvider>
        <TopBar />
        <AuthModal />
      </AppProvider>,
    );

    const signInBtn = await screen.findByRole("button", {
      name: /sign in with google antigravity/i,
    });
    await user.click(signInBtn);

    const dialog = await screen.findByRole("dialog", {
      name: "Google Antigravity Sign-In",
    });
    expect(dialog).toBeInTheDocument();

    expect(
      await screen.findByText(/Google Sign-In opened on your Pixel 7 Pro/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Waiting for phone sign-in · :43210/i)).toBeInTheDocument();
    expect(openSpy).not.toHaveBeenCalled();

    // Expand collapsible Paste Callback URL Fallback
    await user.click(
      screen.getByRole("button", { name: /Paste Callback URL Fallback/i }),
    );
    const input = await screen.findByPlaceholderText(
      /Paste code or http:\/\/localhost:\.\.\. callback URL/i,
    );

    // Paste callback URL -> auto-submits and completes sign-in
    await user.click(input);
    await user.paste("http://localhost:43210/callback?code=4/0AfJohXabcde");

    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.path === "/api/auth/antigravity/complete" &&
            c.body === JSON.stringify({ code: "http://localhost:43210/callback?code=4/0AfJohXabcde" }),
        ),
      ).toBe(true);
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Google Antigravity Sign-In" }),
      ).not.toBeInTheDocument();
    });
  });

  it("switches to remote browser code mode, opens auth_url, and cancels cleanly", async () => {
    const { calls } = setupMockFetch();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const user = userEvent.setup();

    render(
      <AppProvider>
        <TopBar />
        <AuthModal />
      </AppProvider>,
    );

    await user.click(
      await screen.findByRole("button", {
        name: /sign in with google antigravity/i,
      }),
    );

    const switchBtn = await screen.findByRole("button", {
      name: /Switch to Remote Browser Code Flow/i,
    });
    await user.click(switchBtn);

    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(
        "https://accounts.google.com/o/oauth2/auth?client=test",
        "_blank",
        "noopener,noreferrer",
      );
    });

    expect(
      await screen.findByText(/Paste Google authorization code/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Open Sign-In Here/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy URL/i })).toBeInTheDocument();

    // Cancel closes dialog and calls /api/auth/antigravity/cancel
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(
        calls.some((c) => c.path === "/api/auth/antigravity/cancel"),
      ).toBe(true);
      expect(
        screen.queryByRole("dialog", { name: "Google Antigravity Sign-In" }),
      ).not.toBeInTheDocument();
    });
  });
});
