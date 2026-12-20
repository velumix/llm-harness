import { Check, CheckCircle2, Copy, ExternalLink, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api";
import { useApp } from "../store";
import { RingProgress, Spinner } from "./ui/motion";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const BUTTON_MOTION_CLASS =
  "transition-[background-color,border-color,color,opacity,transform] duration-[var(--motion-duration-fast)] ease-standard active:duration-100 active:ease-snappy motion-safe:enabled:active:[transform:scale(0.97)] motion-reduce:transition-none";

function trapFocusKeyDown(
  ev: React.KeyboardEvent<HTMLElement>,
  container: HTMLElement | null,
) {
  if (ev.key !== "Tab" || !container) return;
  const focusables = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1);

  if (focusables.length === 0) {
    ev.preventDefault();
    container.focus();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;

  if (ev.shiftKey) {
    if (!active || active === first || !container.contains(active)) {
      ev.preventDefault();
      last.focus();
    }
  } else if (!active || active === last || !container.contains(active)) {
    ev.preventDefault();
    first.focus();
  }
}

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
  const [copiedUrl, setCopiedUrl] = useState(false);

  const submittingRef = useRef(false);
  const lastSubmittedRef = useRef("");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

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
      setCopiedUrl(false);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    }
  }, [authModalOpen]);

  // Body scroll lock, initial focus, and return-focus on close
  useEffect(() => {
    if (!authModalOpen) return;
    const prevFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const raf = window.requestAnimationFrame(() => {
      if (
        dialogRef.current &&
        !dialogRef.current.contains(document.activeElement)
      ) {
        dialogRef.current.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      if (prevFocused && prevFocused.isConnected) {
        prevFocused.focus();
      }
    };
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

  const handleCopyAuthUrl = () => {
    api.copyToClipboard(antigravityAuth.auth_url);
    notify("Copied Google Sign-In URL");
    setCopiedUrl(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedUrl(false);
      copyTimerRef.current = null;
    }, 1500);
  };

  const authPhase = antigravityAuth.signed_in
    ? "signed-in"
    : !showInputView
      ? "auto"
      : isCodeMode
        ? "code"
        : "fallback";

  return createPortal(
    <div
      className="ui-enter-backdrop fixed inset-0 z-50 bg-canvas/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setAuthModalOpen(false)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        aria-describedby="auth-modal-desc"
        tabIndex={-1}
        onKeyDown={(ev) => trapFocusKeyDown(ev, dialogRef.current)}
        className="ui-enter-fade-rise [animation-duration:var(--motion-duration-panel)] w-full max-w-md rounded-lg bg-surface-raised border border-border shadow-2xl overflow-hidden focus:outline-none"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-border bg-surface flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-md bg-sunken border border-border flex items-center justify-center shrink-0">
              <GoogleMark className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="auth-modal-title"
                className="label-display text-sm font-medium text-ink-secondary truncate"
              >
                Google Antigravity Sign-In
              </h2>
              <p
                id="auth-modal-desc"
                className="text-[11px] font-mono text-ink-muted truncate"
              >
                {headerSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            aria-label="Close Google Antigravity Sign-In"
            title="Close (Esc)"
            className={`min-h-8 min-w-8 flex items-center justify-center rounded-md text-ink-secondary hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover cursor-pointer shrink-0 ${BUTTON_MOTION_CLASS}`}
          >
            <X aria-hidden="true" className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {antigravityAuth.signed_in ? (
            <div key={authPhase} className="ui-enter-fade space-y-4">
              <div className="rounded-md bg-success/10 border border-success/30 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-success">
                  <CheckCircle2
                    aria-hidden="true"
                    className="w-4 h-4 shrink-0"
                  />
                  <span className="text-sm font-semibold text-ink">
                    Signed in to Google Antigravity
                  </span>
                </div>
                {antigravityAuth.status_text && (
                  <p className="text-xs font-mono text-ink-secondary break-words">
                    {antigravityAuth.status_text}
                  </p>
                )}
                {antigravityAuth.models.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {antigravityAuth.models.map((model) => (
                      <span
                        key={model}
                        className="px-2 py-0.5 rounded-sm bg-sunken border border-border text-[10px] font-mono text-ink-secondary"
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
                className={`w-full h-9 px-4 rounded-md bg-primary hover:bg-primary/90 focus-visible:bg-primary/90 text-primary-foreground text-xs font-semibold cursor-pointer ${BUTTON_MOTION_CLASS}`}
              >
                Done
              </button>
            </div>
          ) : !showInputView ? (
            /* Pixel 7 Pro Loopback (mode === "auto") */
            <div key={authPhase} className="ui-enter-fade space-y-4">
              <div className="flex flex-col items-center text-center pt-2 pb-1 space-y-3.5">
                {/* Compositor-rotated indeterminate progress ring */}
                <RingProgress
                  value={null}
                  size={56}
                  strokeWidth={2}
                  tone="accent"
                >
                  <div className="w-11 h-11 rounded-full bg-sunken border border-border-bright flex items-center justify-center">
                    <GoogleMark className="w-5 h-5" />
                  </div>
                </RingProgress>

                <div className="space-y-1.5 max-w-sm">
                  <h3 className="text-sm font-semibold text-ink">
                    {authModalBusy
                      ? "Opening Google Sign-In on your Pixel 7 Pro..."
                      : "Google Sign-In opened on your Pixel 7 Pro"}
                  </h3>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    Tap your Google account on the phone — this window will sign
                    in and close automatically.
                  </p>
                </div>

                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sunken border border-accent/40 text-[11px] font-mono text-ink">
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-accent motion-safe:animate-status-pulse"
                  />
                  <span>
                    {antigravityAuth.callback_port > 0
                      ? `Waiting for phone sign-in · :${antigravityAuth.callback_port}`
                      : "Waiting for phone sign-in..."}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-border-subtle space-y-2.5">
                <button
                  type="button"
                  disabled={authModalBusy}
                  aria-busy={authModalBusy || undefined}
                  onClick={() => {
                    setPasteFallback(false);
                    void startGoogleCodeLogin();
                  }}
                  className={`w-full h-9 px-3.5 rounded-md bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover disabled:cursor-not-allowed border border-border hover:border-border-bright focus-visible:border-border-bright inline-flex items-center justify-between gap-2 text-left text-xs font-medium text-ink cursor-pointer ${
                    authModalBusy ? "disabled:opacity-75" : "disabled:opacity-45"
                  } ${BUTTON_MOTION_CLASS}`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    {authModalBusy && (
                      <Spinner size="sm" data-icon="inline-start" />
                    )}
                    <span className="truncate">
                      {authModalBusy
                        ? "Starting browser sign-in..."
                        : "Switch to Remote Browser Code Flow →"}
                    </span>
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={authModalBusy}
                    aria-busy={authModalBusy || undefined}
                    onClick={() => {
                      void startOneClickGoogleLogin();
                    }}
                    className={`inline-flex items-center gap-1.5 text-[11px] text-ink-secondary hover:text-ink focus-visible:text-ink disabled:cursor-not-allowed py-1 rounded-sm cursor-pointer ${
                      authModalBusy
                        ? "disabled:opacity-75"
                        : "disabled:opacity-45"
                    } ${BUTTON_MOTION_CLASS}`}
                  >
                    {authModalBusy && (
                      <Spinner size="xs" data-icon="inline-start" />
                    )}
                    <span>↻ Re-open on Phone</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteFallback(true)}
                    className={`text-[11px] text-ink-muted hover:text-ink focus-visible:text-ink py-1 rounded-sm cursor-pointer ${BUTTON_MOTION_CLASS}`}
                  >
                    Paste Callback URL Fallback
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Remote Browser Code Flow OR Callback URL Fallback */
            <div key={authPhase} className="ui-enter-fade space-y-3.5">
              <div className="space-y-1">
                <h3
                  id="auth-code-heading"
                  className="text-sm font-semibold text-ink"
                >
                  {isCodeMode
                    ? "Paste Google authorization code"
                    : "Paste Callback URL Fallback"}
                </h3>
                <p className="text-xs text-ink-secondary leading-relaxed">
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
                    className={`flex-1 h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-md bg-primary hover:bg-primary/90 focus-visible:bg-primary/90 text-primary-foreground text-xs font-semibold cursor-pointer ${BUTTON_MOTION_CLASS}`}
                  >
                    <span>Open Sign-In Here</span>
                    <ExternalLink
                      data-icon="inline-end"
                      aria-hidden="true"
                      className="w-3.5 h-3.5 shrink-0"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyAuthUrl}
                    className={`h-9 px-2.5 rounded-md bg-transparent hover:bg-surface-hover focus-visible:bg-surface-hover border border-border hover:border-border-bright focus-visible:border-border-bright text-ink text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${BUTTON_MOTION_CLASS}`}
                  >
                    {copiedUrl ? (
                      <Check
                        data-icon="inline-start"
                        aria-hidden="true"
                        className="ui-enter-fade w-3.5 h-3.5 text-success shrink-0"
                      />
                    ) : (
                      <Copy
                        data-icon="inline-start"
                        aria-hidden="true"
                        className="w-3.5 h-3.5 shrink-0"
                      />
                    )}
                    <span>Copy URL</span>
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    id="auth-code-input"
                    ref={inputRef}
                    type="text"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={codeInput}
                    disabled={submitting}
                    aria-labelledby="auth-code-heading"
                    aria-invalid={Boolean(authModalError) || undefined}
                    aria-describedby={
                      authModalError ? "auth-modal-error" : undefined
                    }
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
                    className={`flex-1 min-w-0 h-9 bg-sunken border rounded-md px-3 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35 disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,border-color,color] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none ${
                      authModalError ? "border-error/60" : "border-border"
                    }`}
                  />
                  <button
                    type="button"
                    disabled={submitting || !codeInput.trim()}
                    aria-busy={submitting || undefined}
                    onClick={() => {
                      void submitCode(codeInput);
                    }}
                    className={`h-9 px-3.5 rounded-md bg-primary hover:bg-primary/90 focus-visible:bg-primary/90 disabled:cursor-not-allowed text-primary-foreground text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 ${
                      submitting ? "disabled:opacity-75" : "disabled:opacity-45"
                    } ${BUTTON_MOTION_CLASS}`}
                  >
                    {submitting && (
                      <Spinner size="sm" data-icon="inline-start" />
                    )}
                    <span>{submitting ? "Verifying..." : "Verify"}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11px] text-ink-muted">
                  <span>Auto-submits on paste</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPasteFallback(false);
                      void startOneClickGoogleLogin();
                    }}
                    className={`text-ink-secondary hover:text-ink focus-visible:text-ink underline underline-offset-2 rounded-sm cursor-pointer ${BUTTON_MOTION_CLASS}`}
                  >
                    ← Back to Pixel 7 Pro auto sign-in
                  </button>
                </div>
              </div>
            </div>
          )}

          {authModalError && (
            <div
              id="auth-modal-error"
              role="alert"
              className="ui-enter-notice rounded-md bg-error/10 border border-error/35 px-3 py-2 text-[11px] font-mono text-error break-words"
            >
              {authModalError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border bg-surface flex items-center justify-between gap-3">
          <span className="text-[11px] font-mono text-ink-muted truncate">
            {antigravityAuth.version
              ? `agy ${antigravityAuth.version}`
              : "Google Antigravity OAuth"}
          </span>

          <button
            type="button"
            onClick={() => {
              void cancelGoogleLogin();
            }}
            className={`h-8 px-3 rounded-md bg-transparent hover:bg-surface-hover focus-visible:bg-surface-hover border border-border hover:border-border-bright focus-visible:border-border-bright text-xs font-medium text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer ${BUTTON_MOTION_CLASS}`}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
