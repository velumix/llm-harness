import {
  Check,
  ChevronDown,
  Copy,
  Play,
  RotateCcw,
  Settings,
  Square,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { copyToClipboard, getProviderModels } from "../api";
import { renderMarkdownSafe } from "../markdown";
import { useApp } from "../store";
import {
  formatDuration,
  shortTime,
  type ProviderModelInfo,
  type ProviderModelsResponse,
} from "../types";
import { Skeleton, Spinner } from "./ui/motion";

interface StarterAction {
  label: string;
  provider: string;
  prompt: string;
}

const STARTER_ACTIONS: StarterAction[] = [
  {
    label: "Test Echo",
    provider: "echo",
    prompt:
      "Summarize this Pixel 7 Pro Tailscale architecture and verify Markdown streaming.",
  },
  {
    label: "Phone Sysinfo",
    provider: "shell",
    prompt: "uname -a && uptime && df -h /data",
  },
  {
    label: "Storage & Memory",
    provider: "shell",
    prompt: "df -h /data && free -h",
  },
];

const AUTH_ERROR_RE = /key|auth|sign.?in|401/i;

const CUSTOM_MODEL_VALUE = "__custom__";

// Offline picker lists mirroring the daemon's curated catalog (daemon/models.go).
// Used until GET /api/models answers, or when the daemon is unreachable; the
// Custom option covers any model missing here.
const FALLBACK_MODELS: Record<string, string[]> = {
  anthropic: [
    "claude-sonnet-4-20250514",
    "claude-opus-4-1-20250805",
    "claude-sonnet-4-5-20250929",
    "claude-haiku-4-5-20251001",
  ],
  openai: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "o4-mini"],
  gemini: [
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
  ],
  muse: [
    "muse-ember-1.1",
    "muse-wonder-1.0",
    "muse-wonder-full-1.0",
    "muse-ember-1.0",
    "muse-spark-1.3",
    "muse-spark-1.2",
  ],
  chatgpt: [
    "gpt-6.3-astra",
    "gpt-6.2-astra",
    "gpt-6.2-sol",
    "gpt-6.1-terra",
    "gpt-6.1-sol",
    "gpt-6-astra",
    "gpt-6-sol",
    "gpt-6-luna",
    "gpt-5.6-luna",
  ],
  echo: ["local-echo"],
  shell: ["termux-bash"],
};

const PRESS_TRANSITION =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

function stateCue(status: string): { symbol: string; cls: string } {
  switch (status) {
    case "queued":
    case "connecting":
      return { symbol: "□", cls: "text-ink-secondary" };
    case "running":
    case "streaming":
      return { symbol: "▸", cls: "text-ink" };
    case "done":
      return { symbol: "✓", cls: "text-success" };
    case "cancelled":
      return { symbol: "/", cls: "text-ink-secondary" };
    case "failed":
    case "error":
      return { symbol: "×", cls: "text-error" };
    default:
      return { symbol: "", cls: "text-ink-muted" };
  }
}

export function ScratchpadPane() {
  const {
    view,
    selectedRunId,
    selectedRun,
    isSelectedActive,
    wsStatus,
    wsDurationMs,
    streamOutput,
    antigravityAuth,
    baseUrl,
    composerProvider,
    setComposerProvider,
    composerModel,
    setComposerModel,
    composerPrompt,
    setComposerPrompt,
    setSettingsOpen,
    launchRun,
    cancelSelected,
    notify,
  } = useApp();

  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [terminalFocused, setTerminalFocused] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const codeCopyTimersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const codeCopyTimers = codeCopyTimersRef.current;
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      for (const timer of codeCopyTimers) {
        window.clearTimeout(timer);
      }
      codeCopyTimers.clear();
    };
  }, []);

  // In Split view, give the single solid copper action to whichever pane holds focus,
  // defaulting to Scratchpad when neither pane is focused.
  useEffect(() => {
    if (view !== "mission_control") {
      setTerminalFocused(false);
      return;
    }
    const syncFocusOwner = () => {
      const active = document.activeElement as HTMLElement | null;
      setTerminalFocused(
        Boolean(active?.closest('[aria-label="Termux Console"]')),
      );
    };
    document.addEventListener("focusin", syncFocusOwner);
    document.addEventListener("focusout", syncFocusOwner);
    return () => {
      document.removeEventListener("focusin", syncFocusOwner);
      document.removeEventListener("focusout", syncFocusOwner);
    };
  }, [view]);

  const isShellMode =
    composerProvider === "shell" || composerPrompt.trim().startsWith("/sh ");

  const submitAction = async () => {
    const prompt = composerPrompt;
    if (!prompt.trim() || submitting) return;
    const isShell =
      composerProvider === "shell" || prompt.trim().startsWith("/sh ");
    const mode = isShell ? "shell" : "llm";
    const provider = isShell ? "shell" : composerProvider;
    const model = composerModel;
    setComposerPrompt("");
    setSubmitting(true);
    try {
      await launchRun(mode, provider, model, prompt);
    } finally {
      setSubmitting(false);
    }
  };

  const modelDisabled =
    composerProvider === "shell" || composerProvider === "echo";

  const [fetchedModels, setFetchedModels] = useState<
    Record<string, ProviderModelsResponse>
  >({});
  const [modelCustom, setModelCustom] = useState(false);
  const fetchedProvidersRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const key = `${baseUrl}|${composerProvider}`;
    if (fetchedProvidersRef.current.has(key)) return;
    fetchedProvidersRef.current.add(key);
    let cancelled = false;
    getProviderModels(baseUrl, composerProvider)
      .then((resp) => {
        if (!cancelled && resp.models.length > 0) {
          setFetchedModels((prev) => ({
            ...prev,
            [composerProvider]: resp,
          }));
        }
      })
      .catch(() => {
        fetchedProvidersRef.current.delete(key);
      });
    return () => {
      cancelled = true;
    };
  }, [baseUrl, composerProvider]);

  const fetchedForProvider = fetchedModels[composerProvider];

  const modelOptions: ProviderModelInfo[] = useMemo(() => {
    if (fetchedForProvider && fetchedForProvider.models.length > 0) {
      return fetchedForProvider.models;
    }
    let ids: string[];
    if (composerProvider === "antigravity") {
      ids =
        antigravityAuth.signed_in && antigravityAuth.models.length > 0
          ? antigravityAuth.models
          : ["default"];
    } else {
      ids = FALLBACK_MODELS[composerProvider] ?? [];
    }
    return ids.map((id) => ({ id, label: id, default: false }));
  }, [
    antigravityAuth.models,
    antigravityAuth.signed_in,
    composerProvider,
    fetchedForProvider,
  ]);

  const defaultModelId =
    fetchedForProvider?.defaultModel ||
    modelOptions.find((m) => m.default)?.id ||
    modelOptions[0]?.id ||
    "";

  const modelInOptions = modelOptions.some((m) => m.id === composerModel);
  const effectiveCustom =
    !modelDisabled &&
    (modelCustom || (composerModel !== "" && !modelInOptions));
  const modelSelectValue = effectiveCustom
    ? CUSTOM_MODEL_VALUE
    : modelInOptions
      ? composerModel
      : "";

  const onModelSelect = (value: string) => {
    if (value === CUSTOM_MODEL_VALUE) {
      setModelCustom(true);
      return;
    }
    setModelCustom(false);
    setComposerModel(value);
  };

  const renderedMd = useMemo(
    () => (streamOutput ? renderMarkdownSafe(streamOutput) : ""),
    [streamOutput],
  );

  const dur = formatDuration(wsDurationMs);
  const statusText = dur ? `${wsStatus} · ${dur}` : wsStatus;
  const wsCue = stateCue(wsStatus);
  const savedCue = selectedRun ? stateCue(selectedRun.status) : null;
  const showSeparateSavedStatus =
    Boolean(selectedRun?.status) &&
    (wsStatus === "closed" || wsStatus === "idle") &&
    selectedRun?.status !== wsStatus;

  const recordDuration = formatDuration(
    wsDurationMs > 0 ? wsDurationMs : (selectedRun?.duration_ms ?? 0),
  );
  const recordTime = shortTime(selectedRun?.created_at);
  const recordSource = selectedRun?.provider || selectedRun?.mode || "";

  const hasError =
    Boolean(selectedRun?.error?.trim()) || selectedRun?.status === "failed";
  const errorMessage =
    selectedRun?.error?.trim() ||
    (selectedRun?.status === "failed"
      ? "Run failed without a detailed error message. Check Termux Console for stderr."
      : "");
  const isAuthRelatedError = AUTH_ERROR_RE.test(errorMessage);

  const ownsPrimaryAction = view !== "mission_control" || !terminalFocused;

  const handleCopyMarkdown = () => {
    if (!streamOutput) return;
    copyToClipboard(streamOutput);
    notify("Copied Markdown output");
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 1500);
  };

  const handleProseClick = (ev: MouseEvent<HTMLDivElement>) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>("[data-copy-code]");
    if (!btn) return;
    const code =
      btn.closest(".md-code-block")?.querySelector("pre code")?.textContent ??
      "";
    if (!code) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code);
    } else {
      copyToClipboard(code);
    }
    btn.textContent = "Copied";
    btn.dataset.copied = "true";
    const timer = window.setTimeout(() => {
      btn.textContent = "Copy";
      delete btn.dataset.copied;
      codeCopyTimersRef.current.delete(timer);
    }, 1500);
    codeCopyTimersRef.current.add(timer);
    notify("Copied code block");
  };

  const applyStarter = (item: StarterAction) => {
    setComposerProvider(item.provider);
    setComposerPrompt(item.prompt);
  };

  const reloadSelectedIntoComposer = () => {
    if (!selectedRun) return;
    if (selectedRun.provider) {
      setComposerProvider(selectedRun.provider);
    }
    setComposerModel(selectedRun.model || "");
    setComposerPrompt(selectedRun.prompt || "");
    notify("Loaded prompt into composer");
  };

  return (
    <section
      aria-label="LLM Scratchpad"
      className="flex-1 min-h-0 grid grid-rows-[auto_minmax(0,1fr)_auto] bg-canvas"
    >
      {/* Pane / Selected Record Header */}
      <header className="min-h-12 px-3 sm:px-4 py-1.5 bg-surface border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div
          className={`min-w-0 flex-1 border-l-[3px] pl-3 ${
            selectedRunId ? "border-l-accent" : "border-l-transparent"
          }`}
        >
          {selectedRunId ? (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 font-mono text-meta tabular-nums">
              <span
                title={selectedRun?.created_at || undefined}
                className="text-ink-muted shrink-0"
              >
                {recordTime}
              </span>
              <span className="text-ink shrink-0">
                {recordSource || "Loading run"}
              </span>
              {selectedRun?.model && (
                <span className="hidden sm:inline text-ink-muted truncate max-w-[28ch]">
                  {selectedRun.model}
                </span>
              )}
              {showSeparateSavedStatus && savedCue && selectedRun && (
                <span
                  className={`inline-flex items-center gap-1 font-semibold shrink-0 ${savedCue.cls}`}
                >
                  {savedCue.symbol && (
                    <span aria-hidden="true">{savedCue.symbol}</span>
                  )}
                  <span>{selectedRun.status}</span>
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 font-semibold shrink-0 ${wsCue.cls}`}
              >
                {wsCue.symbol && <span aria-hidden="true">{wsCue.symbol}</span>}
                <span>{statusText}</span>
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-section text-ink">LLM Scratchpad</span>
              <span
                className={`inline-flex items-center gap-1 font-mono text-meta font-semibold tabular-nums ${wsCue.cls}`}
              >
                {wsCue.symbol && <span aria-hidden="true">{wsCue.symbol}</span>}
                <span>{statusText}</span>
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isSelectedActive && (
            <button
              type="button"
              onClick={() => void cancelSelected()}
              aria-label="Stop active run"
              className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active border border-error text-action text-error inline-flex items-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
            >
              <Square className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            disabled={!streamOutput}
            onClick={handleCopyMarkdown}
            aria-label="Copy Markdown output"
            className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed border border-border-bright text-action text-ink inline-flex items-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
          >
            {copied ? (
              <Check
                className="w-[18px] h-[18px] text-success shrink-0"
                aria-hidden="true"
              />
            ) : (
              <Copy className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </header>

      {/* Scrollable Output Column */}
      <div className="min-h-0 overflow-y-auto px-3 sm:px-4 py-4 bg-canvas">
        {!selectedRunId && !renderedMd ? (
          <div className="max-w-[68ch] space-y-4">
            <div className="space-y-1">
              <h2 className="text-section text-ink">No run selected</h2>
              <p className="text-reading text-ink-secondary">
                Select a run from the queue or prefill a starter prompt below.
              </p>
            </div>

            <div className="border-y border-border divide-y divide-border">
              {STARTER_ACTIONS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => applyStarter(item)}
                  className={`min-h-12 w-full py-3 px-2 bg-canvas hover:bg-surface-hover active:bg-surface-active text-left flex items-baseline justify-between gap-3 rounded-none cursor-pointer ${PRESS_TRANSITION}`}
                >
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block text-action text-ink">
                      {item.label}
                    </span>
                    <span className="block font-mono text-meta text-ink-muted truncate">
                      {item.prompt}
                    </span>
                  </span>
                  <span className="font-mono text-meta text-ink-secondary shrink-0">
                    {item.provider}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-[68ch] min-w-0 space-y-6">
            {/* Open Record Heading + Reload / Failure */}
            <div className="border-l-[3px] border-l-accent pl-3 pb-4 border-b border-border space-y-3">
              {selectedRun ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <h1 className="text-title text-ink break-words">
                        {selectedRun.prompt}
                      </h1>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-meta text-ink-muted tabular-nums">
                        <span title={selectedRun.created_at || undefined}>
                          {recordTime}
                        </span>
                        <span className="text-ink-secondary">
                          {recordSource}
                        </span>
                        {selectedRun.model && (
                          <span className="break-all">{selectedRun.model}</span>
                        )}
                        {recordDuration && <span>{recordDuration}</span>}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={reloadSelectedIntoComposer}
                      aria-label="Reload prompt into composer"
                      className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active border border-border-bright text-action text-ink inline-flex items-center gap-1 cursor-pointer shrink-0 ${PRESS_TRANSITION}`}
                    >
                      <RotateCcw
                        className="w-[18px] h-[18px] shrink-0"
                        aria-hidden="true"
                      />
                      <span>Reload</span>
                    </button>
                  </div>

                  {hasError && (
                    <div
                      role="alert"
                      className="border-l-[3px] border-l-error border-y border-r border-border bg-surface px-3 py-3 space-y-2"
                    >
                      <div className="font-mono text-meta font-semibold text-error">
                        <span aria-hidden="true">× </span>
                        <span>Failed</span>
                      </div>
                      <p className="font-mono text-log text-ink break-words">
                        {errorMessage}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={reloadSelectedIntoComposer}
                          className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active border border-border-bright text-action text-ink inline-flex items-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
                        >
                          <RotateCcw
                            className="w-[18px] h-[18px] shrink-0"
                            aria-hidden="true"
                          />
                          <span>Reload into Composer</span>
                        </button>
                        {isAuthRelatedError && (
                          <button
                            type="button"
                            onClick={() => setSettingsOpen(true)}
                            className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active border border-border-bright text-action text-ink inline-flex items-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
                          >
                            <Settings
                              className="w-[18px] h-[18px] shrink-0"
                              aria-hidden="true"
                            />
                            <span>Open Settings</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-section text-ink-secondary">
                  Loading run
                </div>
              )}
            </div>

            {/* Markdown Output or Loading Placeholder */}
            {renderedMd ? (
              <article key={selectedRunId ?? "output"} className="min-w-0">
                <div
                  className="md-prose"
                  onClick={handleProseClick}
                  dangerouslySetInnerHTML={{ __html: renderedMd }}
                />
                {isSelectedActive && (
                  <div
                    aria-label="Streaming response in progress"
                    className="mt-4 pt-3 border-t border-border font-mono text-meta font-semibold text-ink-secondary"
                  >
                    <span aria-hidden="true">▸ </span>
                    <span>Streaming</span>
                  </div>
                )}
              </article>
            ) : isSelectedActive ? (
              <div aria-busy="true" className="space-y-3">
                <p className="font-mono text-meta font-semibold text-ink-secondary">
                  <span aria-hidden="true">▸ </span>
                  <span>
                    {wsStatus === "connecting"
                      ? "Connecting to run stream"
                      : "Waiting for streamed output"}
                  </span>
                </p>
                <Skeleton variant="text" lines={3} className="max-w-[48ch]" />
              </div>
            ) : !hasError ? (
              <p className="text-reading text-ink-secondary">
                {selectedRun?.mode === "shell"
                  ? "Shell output appears in Termux Console."
                  : "No Markdown output recorded for this run."}
              </p>
            ) : null}
          </div>
        )}
      </div>

      {/* Bottom Composer Row (outside scroll area) */}
      <div className="shrink-0 px-3 sm:px-4 py-3 bg-surface border-t border-border">
        <div className="max-w-4xl space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative inline-flex items-center w-full sm:w-auto min-w-0 max-w-full">
              <select
                aria-label="Provider"
                value={composerProvider}
                onChange={(e) => setComposerProvider(e.target.value)}
                className={`min-h-11 w-full sm:w-auto appearance-none bg-canvas hover:bg-surface-hover border border-input rounded-sm pl-3 pr-9 text-entry sm:text-log font-mono text-ink cursor-pointer max-w-full ${PRESS_TRANSITION}`}
              >
                <optgroup
                  label="Cloud & OAuth"
                  className="bg-surface text-ink-muted"
                >
                  <option value="antigravity" className="bg-surface text-ink">
                    Google Antigravity (OAuth)
                  </option>
                  <option value="muse" className="bg-surface text-ink">
                    Muse
                  </option>
                  <option value="chatgpt" className="bg-surface text-ink">
                    ChatGPT (Codex)
                  </option>
                  <option value="anthropic" className="bg-surface text-ink">
                    Anthropic (Claude)
                  </option>
                  <option value="openai" className="bg-surface text-ink">
                    OpenAI / Compatible
                  </option>
                  <option value="gemini" className="bg-surface text-ink">
                    Google Gemini
                  </option>
                </optgroup>
                <optgroup
                  label="Local & Shell"
                  className="bg-surface text-ink-muted"
                >
                  <option value="echo" className="bg-surface text-ink">
                    Echo (Local Stream Test)
                  </option>
                  <option value="shell" className="bg-surface text-ink">
                    Termux Shell
                  </option>
                </optgroup>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="w-[18px] h-[18px] text-ink-secondary pointer-events-none absolute right-2.5"
              />
            </div>

            {effectiveCustom ? (
              <input
                type="text"
                aria-label="Model"
                value={composerModel}
                placeholder={defaultModelId || "model name"}
                onChange={(e) => setComposerModel(e.target.value)}
                className="min-h-11 flex-1 min-w-[12rem] bg-canvas border border-input rounded-sm px-3 text-entry sm:text-log font-mono text-ink placeholder:text-ink-muted"
              />
            ) : (
              <div className="relative inline-flex items-center flex-1 min-w-[12rem] max-w-full">
                <select
                  aria-label="Model"
                  value={modelSelectValue}
                  disabled={modelDisabled}
                  onChange={(e) => onModelSelect(e.target.value)}
                  className={`min-h-11 w-full appearance-none bg-canvas hover:bg-surface-hover border border-input rounded-sm pl-3 pr-9 text-entry sm:text-log font-mono text-ink cursor-pointer disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed ${PRESS_TRANSITION}`}
                >
                  <option value="" className="bg-surface text-ink">
                    {defaultModelId
                      ? `Default (${defaultModelId})`
                      : "Default"}
                  </option>
                  {modelOptions.map((m) => (
                    <option
                      key={m.id}
                      value={m.id}
                      className="bg-surface text-ink"
                    >
                      {m.label}
                    </option>
                  ))}
                  {!modelDisabled && (
                    <option
                      value={CUSTOM_MODEL_VALUE}
                      className="bg-surface text-ink"
                    >
                      Custom model…
                    </option>
                  )}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="w-[18px] h-[18px] text-ink-secondary pointer-events-none absolute right-2.5"
                />
              </div>
            )}

            <span className="hidden md:inline font-mono text-meta text-ink-muted select-none ml-auto">
              Ctrl+Enter
            </span>
          </div>

          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              aria-label="Prompt input"
              value={composerPrompt}
              onChange={(e) => setComposerPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  void submitAction();
                }
              }}
              placeholder={
                isShellMode
                  ? "Enter a shell command... (Ctrl+Enter)"
                  : "Enter a prompt or /sh command... (Ctrl+Enter)"
              }
              className="flex-1 min-w-0 min-h-11 max-h-40 bg-canvas border border-input rounded-sm px-3 py-2 text-entry font-sans text-ink placeholder:text-ink-muted resize-y"
            />

            <button
              type="button"
              onClick={() => {
                void submitAction();
              }}
              disabled={!composerPrompt.trim() || submitting}
              aria-busy={submitting}
              aria-label={isShellMode ? "Run shell" : "Run prompt"}
              className={`min-h-11 min-w-11 px-4 rounded-sm text-action inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer disabled:bg-surface disabled:text-ink-muted disabled:border disabled:border-border disabled:cursor-not-allowed ${PRESS_TRANSITION} ${
                ownsPrimaryAction
                  ? "bg-primary text-primary-foreground border border-primary active:bg-surface-active active:text-ink active:border-border-bright"
                  : "bg-canvas text-ink border border-border-bright hover:bg-surface-hover active:bg-surface-active"
              }`}
            >
              {submitting ? (
                <Spinner data-icon="inline-start" size="xs" />
              ) : (
                <Play
                  data-icon="inline-start"
                  className="w-[18px] h-[18px] shrink-0"
                  aria-hidden="true"
                />
              )}
              <span>
                {submitting
                  ? "Running..."
                  : isShellMode
                    ? "Run shell"
                    : "Run"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
