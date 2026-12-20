import { Check, Copy, ExternalLink, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api";
import { useApp } from "../store";
import { Spinner } from "./ui/motion";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const PRESS_TRANSITION_CLASS =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

const PRIMARY_BUTTON_CLASS =
  `min-h-11 px-4 rounded-sm bg-accent text-accent-foreground border border-accent hover:border-ink active:bg-surface-active active:text-ink disabled:bg-surface-active disabled:border-border-bright disabled:text-ink-muted disabled:cursor-not-allowed text-action inline-flex items-center justify-center gap-2 cursor-pointer ${PRESS_TRANSITION_CLASS}`;

const SECONDARY_BUTTON_CLASS =
  `min-h-11 px-3 rounded-sm bg-canvas border border-border-bright text-action text-ink hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 cursor-pointer ${PRESS_TRANSITION_CLASS}`;

const TEXT_ACTION_CLASS =
  `min-h-11 px-2 rounded-sm bg-transparent text-action text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active disabled:text-ink-muted disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer ${PRESS_TRANSITION_CLASS}`;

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
      className="ui-enter-backdrop fixed inset-0 z-50 bg-canvas/72 flex items-center justify-center p-3 sm:p-4"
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
        className="ui-enter-dialog w-full max-w-[28rem] max-h-[calc(100dvh-1.5rem)] bg-surface border border-border-bright flex flex-col focus-visible:-outline-offset-2"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="px-3 sm:px-4 py-3 border-b border-border bg-surface flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <GoogleMark className="w-5 h-5 mt-0.5 shrink-0" />
            <div className="min-w-0 space-y-0.5">
              <h2
                id="auth-modal-title"
                className="text-title text-ink"
              >
                Google Antigravity Sign-In
              </h2>
              <p
                id="auth-modal-desc"
                className="font-mono text-meta text-ink-muted truncate"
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
            className={`min-h-11 min-w-11 inline-flex items-center justify-center rounded-sm bg-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer shrink-0 ${PRESS_TRANSITION_CLASS}`}
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4 space-y-4">
          {antigravityAuth.signed_in ? (
            <div key={authPhase} className="ui-enter-fade space-y-4">
              <div className="space-y-2">
                <p
                  role="status"
                  className="font-mono text-meta font-semibold text-success flex items-center gap-2 border-y border-border py-2.5"
                >
                  <span aria-hidden="true">✓</span>
                  <span>Signed in to Google Antigravity</span>
                </p>

                {antigravityAuth.status_text && (
                  <p className="text-reading text-ink-secondary break-words">
                    {antigravityAuth.status_text}
                  </p>
                )}

                {antigravityAuth.models.length > 0 && (
                  <p className="font-mono text-meta text-ink-muted break-words">
                    Models: {antigravityAuth.models.join(" · ")}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={finishGoogleSignIn}
                className={`w-full ${PRIMARY_BUTTON_CLASS}`}
              >
                Done
              </button>
            </div>
          ) : !showInputView ? (
            /* Pixel 7 Pro Loopback (mode === "auto") */
            <div key={authPhase} className="ui-enter-fade space-y-4">
              <div className="space-y-1.5 text-left">
                <h3 className="text-section text-ink">
                  {authModalBusy
                    ? "Opening Google Sign-In on your Pixel 7 Pro..."
                    : "Choose an account on your phone"}
                </h3>
                <p className="text-reading text-ink-secondary max-w-[68ch]">
                  Google Sign-In opened on your Pixel 7 Pro. Tap your Google
                  account on the phone — this window will sign in and close
                  automatically.
                </p>
              </div>

              <div
                role="status"
                className="flex items-center gap-2 border-y border-border py-2.5 font-mono text-meta text-ink"
              >
                {authModalBusy ? (
                  <Spinner size="xs" data-icon="inline-start" />
                ) : (
                  <span aria-hidden="true" className="text-ink-secondary">
                    □
                  </span>
                )}
                <span>
                  {antigravityAuth.callback_port > 0
                    ? `Waiting for phone sign-in · :${antigravityAuth.callback_port}`
                    : "Waiting for phone sign-in..."}
                </span>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={authModalBusy}
                  aria-busy={authModalBusy || undefined}
                  onClick={() => {
                    setPasteFallback(false);
                    void startGoogleCodeLogin();
                  }}
                  className={`w-full justify-between ${SECONDARY_BUTTON_CLASS}`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    {authModalBusy && (
                      <Spinner size="sm" data-icon="inline-start" />
                    )}
                    <span className="truncate">
                      {authModalBusy
                        ? "Starting browser sign-in..."
                        : "Switch to Remote Browser Code Flow"}
                    </span>
                  </span>
                  <span aria-hidden="true" className="font-mono text-meta text-ink-muted shrink-0">
                    →
                  </span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={authModalBusy}
                    aria-busy={authModalBusy || undefined}
                    onClick={() => {
                      void startOneClickGoogleLogin();
                    }}
                    className={TEXT_ACTION_CLASS}
                  >
                    {authModalBusy && (
                      <Spinner size="xs" data-icon="inline-start" />
                    )}
                    <span>↻ Re-open on Phone</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteFallback(true)}
                    className={TEXT_ACTION_CLASS}
                  >
                    Paste Callback URL Fallback
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Remote Browser Code Flow OR Callback URL Fallback */
            <div key={authPhase} className="ui-enter-fade space-y-4">
              <div className="space-y-1.5 text-left">
                <h3
                  id="auth-code-heading"
                  className="text-section text-ink"
                >
                  {isCodeMode
                    ? "Paste Google authorization code"
                    : "Paste Callback URL Fallback"}
                </h3>
                <p className="text-reading text-ink-secondary max-w-[68ch]">
                  {isCodeMode
                    ? "Complete sign-in in the browser tab that opened, then paste the code or callback URL below — it submits automatically."
                    : "Paste the http://localhost:... redirect URL from your browser address bar — it verifies automatically."}
                </p>
              </div>

              {isCodeMode && antigravityAuth.auth_url && (
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      window.open(
                        antigravityAuth.auth_url,
                        "_blank",
                        "noopener,noreferrer",
                      );
                    }}
                    className={`flex-1 ${SECONDARY_BUTTON_CLASS}`}
                  >
                    <span>Open Sign-In Here</span>
                    <ExternalLink
                      data-icon="inline-end"
                      aria-hidden="true"
                      className="w-[18px] h-[18px] shrink-0"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyAuthUrl}
                    className={`${SECONDARY_BUTTON_CLASS} shrink-0`}
                  >
                    {copiedUrl ? (
                      <Check
                        data-icon="inline-start"
                        aria-hidden="true"
                        className="ui-enter-fade w-[18px] h-[18px] text-success shrink-0"
                      />
                    ) : (
                      <Copy
                        data-icon="inline-start"
                        aria-hidden="true"
                        className="w-[18px] h-[18px] shrink-0"
                      />
                    )}
                    <span>Copy URL</span>
                  </button>
                </div>
              )}

              <div className="space-y-3">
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
                    className={`flex-1 min-w-0 min-h-11 bg-canvas border rounded-sm px-3 py-2 text-entry font-mono text-ink placeholder:text-ink-muted focus:border-accent disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed ${PRESS_TRANSITION_CLASS} ${
                      authModalError ? "border-error" : "border-input"
                    }`}
                  />
                  <button
                    type="button"
                    disabled={submitting || !codeInput.trim()}
                    aria-busy={submitting || undefined}
                    onClick={() => {
                      void submitCode(codeInput);
                    }}
                    className={`${PRIMARY_BUTTON_CLASS} ${submitting ? "disabled:text-ink" : ""} shrink-0`}
                  >
                    {submitting && (
                      <Spinner size="sm" data-icon="inline-start" />
                    )}
                    <span>{submitting ? "Verifying..." : "Verify"}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-meta text-ink-muted">
                  <span>Auto-submits on paste</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPasteFallback(false);
                      void startOneClickGoogleLogin();
                    }}
                    className={`min-h-11 px-2 rounded-sm text-action text-accent underline underline-offset-2 hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_TRANSITION_CLASS}`}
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
              className="ui-enter-notice flex items-start gap-2 border-y border-error py-2.5 font-mono text-meta text-error break-words"
            >
              <span aria-hidden="true" className="shrink-0">
                ×
              </span>
              <span>{authModalError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 sm:px-4 py-3 border-t border-border bg-surface flex items-center justify-between gap-3 shrink-0">
          <span className="font-mono text-meta text-ink-muted truncate">
            {antigravityAuth.version
              ? `agy ${antigravityAuth.version}`
              : "Google Antigravity OAuth"}
          </span>

          <button
            type="button"
            onClick={() => {
              void cancelGoogleLogin();
            }}
            className={SECONDARY_BUTTON_CLASS}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
