import {
  Check,
  ChevronDown,
  Copy,
  Play,
  RotateCcw,
  Settings,
  Square,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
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

const MIN_COMPOSER_HEIGHT_PX = 44;
const MAX_COMPOSER_HEIGHT_PX = 160;
const SHORT_SPLIT_PANE_HEIGHT_PX = 300;

const PRESS_TRANSITION =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

const ACTION_TRANSITION =
  "transition-[opacity,transform] duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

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
    settingsOpen,
    setSettingsOpen,
    paletteOpen,
    authModalOpen,
    launchRun,
    cancelSelected,
    notify,
  } = useApp();

  const [submitting, setSubmitting] = useState(false);
  const [stoppingRunId, setStoppingRunId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [terminalFocused, setTerminalFocused] = useState(false);
  const [compactPane, setCompactPane] = useState(false);
  const paneRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const submittingRef = useRef(false);
  const stoppingRef = useRef(false);
  const isComposingRef = useRef(false);
  const lastFocusInScratchpadRef = useRef(false);
  const prevActiveRef = useRef<{ runId: string | null; active: boolean }>({
    runId: null,
    active: false,
  });
  const lastObservedSizeRef = useRef<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const copyTimerRef = useRef<number | null>(null);
  const codeCopyTimersRef = useRef<Set<number>>(new Set());
  const composerHintId = useId();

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

  // Track focus ownership for Split primary action and post-run focus return.
  useEffect(() => {
    const syncFocusOwner = () => {
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body) {
        lastFocusInScratchpadRef.current = Boolean(
          paneRef.current?.contains(active),
        );
      }
      if (view === "mission_control") {
        setTerminalFocused(
          Boolean(active?.closest('[aria-label="Termux Console"]')),
        );
      } else {
        setTerminalFocused(false);
      }
    };
    syncFocusOwner();
    document.addEventListener("focusin", syncFocusOwner);
    document.addEventListener("focusout", syncFocusOwner);
    return () => {
      document.removeEventListener("focusin", syncFocusOwner);
      document.removeEventListener("focusout", syncFocusOwner);
    };
  }, [view]);

  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    const viewportHeight =
      typeof window !== "undefined" && window.innerHeight > 0
        ? window.innerHeight
        : 768;
    const viewportCap = Math.max(
      MIN_COMPOSER_HEIGHT_PX,
      Math.min(MAX_COMPOSER_HEIGHT_PX, Math.floor(viewportHeight * 0.25)),
    );
    const paneHeight = paneRef.current?.clientHeight ?? 0;
    const maxHeight =
      paneHeight > 0
        ? Math.max(
            MIN_COMPOSER_HEIGHT_PX,
            Math.min(viewportCap, Math.floor(paneHeight * 0.35)),
          )
        : viewportCap;

    el.style.height = "auto";
    const computed =
      typeof window !== "undefined" ? window.getComputedStyle(el) : null;
    const borderY = computed
      ? (Number.parseFloat(computed.borderTopWidth) || 0) +
        (Number.parseFloat(computed.borderBottomWidth) || 0)
      : 0;
    const naturalHeight = el.scrollHeight + borderY;
    const clampedHeight = Math.max(
      MIN_COMPOSER_HEIGHT_PX,
      Math.min(maxHeight, naturalHeight),
    );
    el.style.height = `${clampedHeight}px`;
    el.style.overflowY = naturalHeight > maxHeight ? "auto" : "hidden";
  }, []);

  useLayoutEffect(() => {
    syncTextareaHeight();
  }, [composerPrompt, compactPane, syncTextareaHeight]);

  useEffect(() => {
    const syncLayoutMetrics = () => {
      const paneEl = paneRef.current;
      const paneHeight = paneEl?.clientHeight ?? 0;
      const paneWidth = paneEl?.clientWidth ?? 0;
      setCompactPane(
        view === "mission_control" &&
          paneHeight > 0 &&
          paneHeight < SHORT_SPLIT_PANE_HEIGHT_PX,
      );
      if (
        paneWidth !== lastObservedSizeRef.current.width ||
        paneHeight !== lastObservedSizeRef.current.height
      ) {
        lastObservedSizeRef.current = { width: paneWidth, height: paneHeight };
        syncTextareaHeight();
      }
    };

    syncLayoutMetrics();
    const handleWindowResize = () => {
      syncLayoutMetrics();
      syncTextareaHeight();
    };
    window.addEventListener("resize", handleWindowResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && paneRef.current) {
      observer = new ResizeObserver(() => {
        syncLayoutMetrics();
      });
      observer.observe(paneRef.current);
    }

    return () => {
      window.removeEventListener("resize", handleWindowResize);
      observer?.disconnect();
    };
  }, [syncTextareaHeight, view]);

  const focusComposer = useCallback(
    (options?: { scrollIntoView?: boolean; onlyIfInScratchpad?: boolean }) => {
      if (settingsOpen || paletteOpen || authModalOpen) return;
      const el = textareaRef.current;
      if (!el) return;
      if (options?.onlyIfInScratchpad) {
        const active = document.activeElement;
        const inScratchpad = Boolean(
          active && paneRef.current?.contains(active),
        );
        const droppedToBodyFromScratchpad =
          (!active || active === document.body) &&
          lastFocusInScratchpadRef.current;
        if (!inScratchpad && !droppedToBodyFromScratchpad) return;
      }
      if (options?.scrollIntoView) {
        el.scrollIntoView?.({ block: "nearest" });
      }
      lastFocusInScratchpadRef.current = true;
      if (document.activeElement !== el) {
        el.focus();
      }
    },
    [authModalOpen, paletteOpen, settingsOpen],
  );

  // Return focus to the composer after an active stream completes or Stop disappears,
  // without stealing focus from other panes or open overlays.
  useEffect(() => {
    const prev = prevActiveRef.current;
    const sameRunCompleted =
      prev.active &&
      !isSelectedActive &&
      prev.runId !== null &&
      prev.runId === selectedRunId;
    prevActiveRef.current = {
      runId: selectedRunId,
      active: isSelectedActive,
    };

    if (!isSelectedActive) {
      setStoppingRunId(null);
      stoppingRef.current = false;
    }

    if (sameRunCompleted) {
      focusComposer({ onlyIfInScratchpad: true });
    }
  }, [focusComposer, isSelectedActive, selectedRunId]);

  const isShellMode =
    composerProvider === "shell" || composerPrompt.trim().startsWith("/sh ");

  const isStopping =
    stoppingRunId !== null && stoppingRunId === selectedRunId && isSelectedActive;

  const submitAction = async () => {
    if (submittingRef.current || isSelectedActive) return;
    const prompt = composerPrompt;
    if (!prompt.trim()) return;
    const isShell =
      composerProvider === "shell" || prompt.trim().startsWith("/sh ");
    const mode = isShell ? "shell" : "llm";
    const provider = isShell ? "shell" : composerProvider;
    const model = composerModel;

    submittingRef.current = true;
    lastFocusInScratchpadRef.current = true;
    setSubmitting(true);
    try {
      const accepted = await launchRun(mode, provider, model, prompt);
      if (accepted) {
        setComposerPrompt((current) => (current === prompt ? "" : current));
      }
      focusComposer({ onlyIfInScratchpad: true });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleStop = async () => {
    if (!selectedRunId || stoppingRef.current || !isSelectedActive) return;
    const targetId = selectedRunId;
    stoppingRef.current = true;
    lastFocusInScratchpadRef.current = true;
    setStoppingRunId(targetId);
    try {
      await cancelSelected();
    } finally {
      stoppingRef.current = false;
      setStoppingRunId((current) => (current === targetId ? null : current));
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter") return;

    if (
      isComposingRef.current ||
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      e.nativeEvent.keyCode === 229
    ) {
      return;
    }

    if (e.altKey) return;

    const isModifiedSubmit = e.ctrlKey || e.metaKey;
    const isPlainEnter = !e.shiftKey && !e.ctrlKey && !e.metaKey;

    // Shift+Enter always adds a newline.
    if (e.shiftKey && !isModifiedSubmit) return;

    // While a run is active or launching, allow multiline drafting and block shortcuts.
    if (isSelectedActive || submittingRef.current) {
      if (isModifiedSubmit) {
        e.preventDefault();
      }
      return;
    }

    // Shell exception: plain Enter inserts a newline; require Ctrl/Cmd+Enter or Run shell.
    if (isShellMode) {
      if (!isModifiedSubmit) return;
      e.preventDefault();
      if (e.repeat) return;
      void submitAction();
      return;
    }

    // LLM mode: plain Enter or Ctrl/Cmd+Enter sends.
    if (isPlainEnter || isModifiedSubmit) {
      e.preventDefault();
      if (e.repeat) return;
      void submitAction();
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
    setComposerModel("");
    setModelCustom(false);
    setComposerPrompt(item.prompt);
    focusComposer({ scrollIntoView: true });
  };

  const reloadSelectedIntoComposer = () => {
    if (!selectedRun) return;
    if (selectedRun.provider) {
      setComposerProvider(selectedRun.provider);
    }
    setComposerModel(selectedRun.model || "");
    setModelCustom(false);
    setComposerPrompt(selectedRun.prompt || "");
    notify("Loaded prompt into composer");
    focusComposer({ scrollIntoView: true });
  };

  const composerHintText = isSelectedActive
    ? "Run active · Enter adds a line · Each run starts fresh."
    : isShellMode
      ? "Ctrl/Cmd+Enter runs shell · Enter adds a line · Each run starts fresh."
      : "Enter sends · Shift+Enter adds a line · Each run starts fresh.";

  return (
    <section
      ref={paneRef}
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
          </div>

          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              aria-label="Prompt input"
              aria-describedby={composerHintId}
              value={composerPrompt}
              onChange={(e) => setComposerPrompt(e.target.value)}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
              }}
              onKeyDown={handleComposerKeyDown}
              placeholder={
                isSelectedActive
                  ? "Draft next prompt while run is active..."
                  : isShellMode
                    ? "Enter a shell command... (Ctrl/Cmd+Enter to run)"
                    : "Enter a prompt or /sh command... (Enter to send)"
              }
              className="flex-1 min-w-0 min-h-11 max-h-[max(44px,min(10rem,25dvh))] bg-canvas border border-input rounded-sm px-3 py-2 text-entry font-sans text-ink placeholder:text-ink-muted resize-none"
            />

            {isSelectedActive ? (
              <button
                key="composer-stop"
                type="button"
                onClick={() => {
                  void handleStop();
                }}
                disabled={isStopping}
                aria-busy={isStopping}
                aria-label="Stop active run"
                className={`ui-enter-fade min-h-11 min-w-11 px-4 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active active:scale-[0.98] motion-reduce:active:scale-100 disabled:active:scale-100 disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed border border-error text-action text-error inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer ${ACTION_TRANSITION}`}
              >
                {isStopping ? (
                  <Spinner data-icon="inline-start" size="xs" />
                ) : (
                  <Square
                    data-icon="inline-start"
                    className="w-[18px] h-[18px] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span>{isStopping ? "Stopping..." : "Stop"}</span>
              </button>
            ) : (
              <button
                key="composer-run"
                type="button"
                onClick={() => {
                  void submitAction();
                }}
                disabled={!composerPrompt.trim() || submitting}
                aria-busy={submitting}
                aria-label={isShellMode ? "Run shell" : "Run prompt"}
                className={`ui-enter-fade min-h-11 min-w-11 px-4 rounded-sm text-action inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100 disabled:active:scale-100 disabled:bg-surface disabled:text-ink-muted disabled:border disabled:border-border disabled:cursor-not-allowed ${ACTION_TRANSITION} ${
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
            )}
          </div>

          <p
            id={composerHintId}
            className={
              compactPane
                ? "sr-only"
                : "font-mono text-meta text-ink-muted select-none"
            }
          >
            {composerHintText}
          </p>
        </div>
      </div>
    </section>
  );
}
