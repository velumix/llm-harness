import { CheckCircle2, Copy, ExternalLink, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../api";
import { useApp } from "../store";

export function isAutoSubmittableAuthInput(raw: string): boolean {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return false;

  if (
    s.startsWith("http://localhost") ||
    s.startsWith("http://127.0.0.1") ||
    s.startsWith("https://antigravity.google/oauth-callback")
  ) {
    return s.includes("code=");
  }

  if (
    (s.startsWith("http://") || s.startsWith("https://")) &&
    (s.includes("?code=") || s.includes("&code="))
  ) {
    return true;
  }

  if (!s.startsWith("http://") && !s.startsWith("https://")) {
    return s.length >= 20 || (s.startsWith("4/") && s.length >= 12);
  }

  return false;
}

function GoogleMark({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}

export function AuthModal() {
  const {
    baseUrl,
    authModalOpen,
    setAuthModalOpen,
    authModalBusy,
    authModalError,
    setAuthModalError,
    antigravityAuth,
    setAntigravityAuth,
    startOneClickGoogleLogin,
    startGoogleCodeLogin,
    finishGoogleSignIn,
    cancelGoogleLogin,
    notify,
  } = useApp();

  const [codeInput, setCodeInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pasteFallback, setPasteFallback] = useState(false);

  const submittingRef = useRef(false);
  const lastSubmittedRef = useRef("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isCodeMode = antigravityAuth.mode === "code";
  const showInputView = isCodeMode || pasteFallback;

  // Reset local modal fields when closed
  useEffect(() => {
    if (!authModalOpen) {
      setCodeInput("");
      setSubmitting(false);
      submittingRef.current = false;
      lastSubmittedRef.current = "";
      setPasteFallback(false);
    }
  }, [authModalOpen]);

  // Auto-focus code / callback input when entering input view
  useEffect(() => {
    if (authModalOpen && showInputView && !antigravityAuth.signed_in) {
      inputRef.current?.focus();
    }
  }, [authModalOpen, showInputView, antigravityAuth.signed_in]);

  const submitCode = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || submittingRef.current) return;

      submittingRef.current = true;
      lastSubmittedRef.current = trimmed;
      setSubmitting(true);
      setAuthModalError(null);

      try {
        const st = await api.completeAntigravityLogin(baseUrl, trimmed);
        setAntigravityAuth(st);
        if (st.signed_in) {
          setCodeInput("");
          finishGoogleSignIn();
        } else {
          setAuthModalError(
            st.status_text ||
              "Verification did not complete. Check the pasted code or URL and try again.",
          );
        }
      } catch (err) {
        setAuthModalError(err instanceof Error ? err.message : String(err));
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [baseUrl, finishGoogleSignIn, setAntigravityAuth, setAuthModalError],
  );

  if (!authModalOpen) return null;

  const headerSubtitle = antigravityAuth.signed_in
    ? "Connected on Pixel 7 Pro"
    : isCodeMode
      ? "Remote browser verification"
      : antigravityAuth.callback_port > 0
        ? `Pixel 7 Pro loopback · localhost:${antigravityAuth.callback_port}`
        : "One-click Pixel 7 Pro OAuth";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setAuthModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Google Antigravity Sign-In"
        className="w-full max-w-md rounded-2xl bg-[#0d121b] border border-[#233148] shadow-2xl shadow-black/70 overflow-hidden"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Top accent bar */}
        <div className="h-0.5 w-full bg-gradient-to-r from-emerald-400 via-sky-400 to-blue-500" />

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#1b2535] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#141d2b] border border-[#243248] flex items-center justify-center shrink-0">
              <GoogleMark className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-100 tracking-tight truncate">
                Google Antigravity Sign-In
              </h2>
              <p className="text-[11px] font-mono text-slate-500 truncate">
                {headerSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            aria-label="Close Google Antigravity Sign-In"
            title="Close (Esc)"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#182233] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {antigravityAuth.signed_in ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="text-sm font-semibold">
                    Signed in to Google Antigravity
                  </span>
                </div>
                {antigravityAuth.status_text && (
                  <p className="text-xs font-mono text-emerald-200/80 break-words">
                    {antigravityAuth.status_text}
                  </p>
                )}
                {antigravityAuth.models.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {antigravityAuth.models.map((model) => (
                      <span
                        key={model}
                        className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-200"
                      >
                        {model}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={finishGoogleSignIn}
                className="w-full px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition"
              >
                Done
              </button>
            </div>
          ) : !showInputView ? (
            /* Pixel 7 Pro Loopback (mode === "auto") */
            <>
              <div className="flex flex-col items-center text-center pt-2 pb-1 space-y-3.5">
                {/* Pulse ring indicator */}
                <div className="relative w-16 h-16 flex items-center justify-center">
                  <span className="absolute inset-0 rounded-full bg-emerald-400/20 animate-ping" />
                  <span className="absolute inset-1 rounded-full border border-sky-400/40 animate-pulse" />
                  <div className="relative w-12 h-12 rounded-full bg-[#101826] border border-emerald-400/50 shadow-lg shadow-emerald-950/50 flex items-center justify-center">
                    <GoogleMark className="w-6 h-6" />
                  </div>
                </div>

                <div className="space-y-1.5 max-w-sm">
                  <h3 className="text-sm font-semibold text-slate-100">
                    {authModalBusy
                      ? "Opening Google Sign-In on your Pixel 7 Pro..."
                      : "Google Sign-In opened on your Pixel 7 Pro"}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Tap your Google account on the phone — this window will sign
                    in and close automatically.
                  </p>
                </div>

                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>
                    {antigravityAuth.callback_port > 0
                      ? `Waiting for phone sign-in · :${antigravityAuth.callback_port}`
                      : "Waiting for phone sign-in..."}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-[#182233] space-y-2">
                <button
                  type="button"
                  disabled={authModalBusy}
                  onClick={() => {
                    setPasteFallback(false);
                    void startGoogleCodeLogin();
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-50 border border-sky-500/40 flex items-center justify-between gap-2 text-left text-xs font-medium text-sky-200 transition cursor-pointer"
                >
                  <span>
                    {authModalBusy
                      ? "Starting browser sign-in..."
                      : "Switch to Remote Browser Code Flow →"}
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={authModalBusy}
                    onClick={() => {
                      void startOneClickGoogleLogin();
                    }}
                    className="text-[11px] text-slate-400 hover:text-slate-200 py-0.5 cursor-pointer transition"
                  >
                    ↻ Re-open on Phone
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteFallback(true)}
                    className="text-[11px] text-slate-500 hover:text-slate-300 py-0.5 cursor-pointer transition"
                  >
                    Paste Callback URL Fallback
                  </button>
                </div>
              </div>
            </>
          ) : (
            /* Remote Browser Code Flow OR Callback URL Fallback */
            <div className="space-y-3.5">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-100">
                  {isCodeMode
                    ? "Paste Google authorization code"
                    : "Paste Callback URL Fallback"}
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {isCodeMode
                    ? "Complete sign-in in the browser tab that opened, then paste the code or callback URL below — it submits automatically."
                    : "Paste the http://localhost:... redirect URL from your browser address bar — it verifies automatically."}
                </p>
              </div>

              {isCodeMode && antigravityAuth.auth_url && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      window.open(
                        antigravityAuth.auth_url,
                        "_blank",
                        "noopener,noreferrer",
                      );
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 text-xs font-medium cursor-pointer transition"
                  >
                    <span>Open Sign-In Here</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      api.copyToClipboard(antigravityAuth.auth_url);
                      notify("Copied Google Sign-In URL");
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#131c2b] hover:bg-[#1a263a] border border-[#233148] text-slate-300 text-xs flex items-center gap-1.5 cursor-pointer transition shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy URL</span>
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    value={codeInput}
                    disabled={submitting}
                    onChange={(ev) => {
                      const val = ev.target.value;
                      setCodeInput(val);
                      setAuthModalError(null);
                      const trimmed = val.trim();
                      if (
                        isAutoSubmittableAuthInput(trimmed) &&
                        !submittingRef.current &&
                        lastSubmittedRef.current !== trimmed
                      ) {
                        void submitCode(trimmed);
                      }
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter" && !submittingRef.current) {
                        ev.preventDefault();
                        void submitCode(codeInput);
                      }
                    }}
                    placeholder="Paste code or http://localhost:... callback URL"
                    className="flex-1 min-w-0 bg-[#070a10] border border-[#26354d] focus:border-emerald-400/80 focus:outline-none rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    disabled={submitting || !codeInput.trim()}
                    onClick={() => {
                      void submitCode(codeInput);
                    }}
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-semibold cursor-pointer transition shrink-0"
                  >
                    {submitting ? "Verifying..." : "Verify"}
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Auto-submits on paste</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPasteFallback(false);
                      void startOneClickGoogleLogin();
                    }}
                    className="text-sky-400 hover:text-sky-300 cursor-pointer transition"
                  >
                    ← Back to Pixel 7 Pro auto sign-in
                  </button>
                </div>
              </div>
            </div>
          )}

          {authModalError && (
            <div
              role="alert"
              className="rounded-lg bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-[11px] font-mono text-rose-300 break-words"
            >
              {authModalError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#1b2535] bg-[#090d14] flex items-center justify-between gap-3">
          <span className="text-[11px] font-mono text-slate-500 truncate">
            {antigravityAuth.version
              ? `agy ${antigravityAuth.version}`
              : "Google Antigravity OAuth"}
          </span>

          <button
            type="button"
            onClick={() => {
              void cancelGoogleLogin();
            }}
            className="px-3 py-1.5 rounded-lg bg-[#141c28] hover:bg-[#1c2738] border border-[#243247] text-xs font-medium text-slate-300 hover:text-slate-100 cursor-pointer transition"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
