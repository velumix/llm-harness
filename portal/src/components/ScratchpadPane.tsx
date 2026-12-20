import {
  ArrowDown,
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
import { getProviderModels } from "../api";
import { renderMarkdownSafe } from "../markdown";
import { useApp } from "../store";
import {
  formatDuration,
  formatUptime,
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
const FOLLOW_BOTTOM_THRESHOLD_PX = 24;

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

const TURN_ACTION =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-sm px-2.5 text-action text-ink-secondary hover:bg-surface-hover hover:text-ink active:bg-surface-active cursor-pointer disabled:cursor-not-allowed disabled:text-ink-muted";

type CopyState = "Copying…" | "Copied" | "Copy failed";

// Each exchange owns its pending writes. A late clipboard result must never
// update feedback for the next selection, even if it has the same code blocks.
function useTurnCopy() {
  const [feedback, setFeedback] = useState<Partial<Record<string, CopyState>>>({});
  const timers = useRef(new Map<string, number | null>());

  useLayoutEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((timer) => {
        if (timer !== null) window.clearTimeout(timer);
      });
      pending.clear();
    };
  }, []);

  const copy = async (key: string, text: string) => {
    const pending = timers.current;
    const timer = pending.get(key);
    if (timer === null) return;
    window.clearTimeout(timer);
    pending.set(key, null);
    setFeedback((prev) => ({ ...prev, [key]: "Copying…" }));
    let result: CopyState;
    try {
      await navigator.clipboard.writeText(text);
      result = "Copied";
    } catch {
      result = "Copy failed";
    }
    if (!pending.has(key)) return;
    setFeedback((prev) => ({ ...prev, [key]: result }));
    const reset = window.setTimeout(() => {
      pending.delete(key);
      setFeedback((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 1500);
    pending.set(key, reset);
  };

  return { copy, feedback };
}

function TurnCopy({ label, text }: { label: string; text: string }) {
  const { copy, feedback } = useTurnCopy();
  const state = feedback[label];
  const pending = state === "Copying…";
  return (
    <button
      type="button"
      aria-label={label}
      aria-busy={pending}
      disabled={!text || pending}
      onClick={() => void copy(label, text)}
      className={TURN_ACTION}
    >
      {pending ? (
        <Spinner size="xs" />
      ) : state === "Copied" ? (
        <Check className="size-4 text-success" aria-hidden="true" />
      ) : (
        <Copy className="size-4" aria-hidden="true" />
      )}
      <span className={state === "Copy failed" ? "text-error" : undefined}>
        {state || "Copy"}
      </span>
    </button>
  );
}

const CODE_BUTTON = 'button.md-copy-btn[data-copy-code="1"]';

function MarkdownOutput({ raw, streaming }: { raw: string; streaming: boolean }) {
  const html = useMemo(
    () => ({ __html: renderMarkdownSafe(raw, { streaming }) }),
    [raw, streaming],
  );
  const prose = useRef<HTMLDivElement>(null);
  const { copy, feedback } = useTurnCopy();

  // Markdown is replaced as tokens arrive. Reapply feedback by fence position
  // so a write in progress survives a repaint without retaining detached nodes.
  useLayoutEffect(() => {
    const entries = Object.entries(feedback);
    if (!entries.length) return;
    const buttons = prose.current?.querySelectorAll<HTMLButtonElement>(CODE_BUTTON);
    for (const [index, state] of entries) {
      const btn = buttons?.[Number(index)];
      if (!btn || !state) continue;
      btn.textContent = state;
      btn.disabled = state === "Copying…";
      btn.setAttribute("aria-busy", String(btn.disabled));
      if (state === "Copied") btn.dataset.copied = "true";
    }
    return () => {
      for (const [index] of entries) {
        const btn = buttons?.[Number(index)];
        if (!btn) continue;
        btn.textContent = "Copy";
        btn.disabled = false;
        btn.removeAttribute("aria-busy");
        delete btn.dataset.copied;
      }
    };
  }, [feedback, html]);

  const handleProseClick = (ev: MouseEvent<HTMLDivElement>) => {
    const btn = (ev.target as Element).closest<HTMLButtonElement>(CODE_BUTTON);
    const code = btn?.closest(".md-code-block")?.querySelector("pre code");
    if (!btn || !code?.textContent) return;
    const buttons = ev.currentTarget.querySelectorAll(CODE_BUTTON);
    const index = Array.from(buttons).indexOf(btn);
    void copy(String(index), code.textContent);
  };

  return (
    <div
      ref={prose}
      className="md-prose"
      onClick={handleProseClick}
      dangerouslySetInnerHTML={html}
    />
  );
}

export function ScratchpadPane() {
  const {
    view,
    healthErr,
    initialRunsPending,
    runsErr,
    refreshRuns,
    selectedRunId,
    selectedRun,
    openRunStream,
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
  const [terminalFocused, setTerminalFocused] = useState(false);
  const [compactPane, setCompactPane] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [elapsedSecs, setElapsedSecs] = useState(0);
  const paneRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const submittingRef = useRef(false);
  const stoppingRef = useRef(false);
  const isComposingRef = useRef(false);
  const lastFocusInScratchpadRef = useRef(false);
  const isFollowingRef = useRef(false);
  const userPausedRef = useRef(false);
  const programmaticScrollTopRef = useRef<number | null>(null);
  const lastViewportMetricsRef = useRef({
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
  });
  const scrollRunIdRef = useRef<string | null>(null);
  const prevActiveRef = useRef<{ runId: string | null; active: boolean }>({
    runId: null,
    active: false,
  });
  const lastObservedSizeRef = useRef<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const composerHintId = useId();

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

  const opening = wsStatus === "connecting" || wsStatus === "streaming";
  const disconnected = wsStatus === "closed" || wsStatus === "error";
  const status = opening || disconnected
    ? selectedRun?.status || (opening ? "connecting" : wsStatus)
    : wsStatus;
  const replaying = opening && ["done", "failed", "cancelled"].includes(status);
  const knownDurationMs = wsDurationMs || selectedRun?.duration_ms || 0;
  const duration = formatDuration(knownDurationMs);
  const statusText = duration ? `${status} · ${duration}` : status;
  const cue = stateCue(status);
  const isShellRun = selectedRun?.mode === "shell";
  const streaming =
    isSelectedActive && !disconnected && !isShellRun && Boolean(streamOutput);
  const waiting =
    !disconnected && (isSelectedActive || opening) && status !== "failed";
  const isBusyOutput = !isShellRun && (waiting || streaming);
  const trackLiveElapsed = Boolean(
    selectedRunId && isSelectedActive && !disconnected && knownDurationMs <= 0,
  );
  const errorMessage =
    selectedRun?.error?.trim() ||
    "Run failed without a detailed error message. Check Termux Console for stderr.";

  useEffect(() => {
    setElapsedSecs(0);
    if (!trackLiveElapsed) return;
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      setElapsedSecs(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [selectedRunId, trackLiveElapsed]);

  const measureDistanceFromBottom = (el: HTMLDivElement) =>
    el.scrollHeight - el.clientHeight - el.scrollTop;

  const alignViewportToBottom = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const targetScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    programmaticScrollTopRef.current = targetScrollTop;
    el.scrollTop = targetScrollTop;
    lastViewportMetricsRef.current = {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
    setShowJumpToLatest(false);
  }, []);

  const syncJumpVisibility = useCallback(() => {
    const el = viewportRef.current;
    if (!el || !selectedRunId) {
      setShowJumpToLatest(false);
      return;
    }
    const distance = measureDistanceFromBottom(el);
    setShowJumpToLatest(
      !isFollowingRef.current && distance > FOLLOW_BOTTOM_THRESHOLD_PX,
    );
  }, [selectedRunId]);

  // Follow newly launched or selected live runs; open completed history at the prompt.
  useLayoutEffect(() => {
    const runChanged = scrollRunIdRef.current !== selectedRunId;
    if (runChanged) {
      scrollRunIdRef.current = selectedRunId;
      userPausedRef.current = false;
      isFollowingRef.current = Boolean(selectedRunId && isSelectedActive);
      programmaticScrollTopRef.current = null;
      const el = viewportRef.current;
      if (el) {
        if (isFollowingRef.current) {
          alignViewportToBottom();
        } else {
          el.scrollTop = 0;
          lastViewportMetricsRef.current = {
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
          };
          syncJumpVisibility();
        }
      } else {
        setShowJumpToLatest(false);
      }
      return;
    }

    if (
      selectedRunId &&
      isSelectedActive &&
      !userPausedRef.current &&
      !isFollowingRef.current
    ) {
      isFollowingRef.current = true;
      alignViewportToBottom();
    }
  }, [alignViewportToBottom, isSelectedActive, selectedRunId, syncJumpVisibility]);

  // Align Scratchpad viewport to bottom on paint when following; preserve reading position when paused.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || !selectedRunId) {
      setShowJumpToLatest(false);
      return;
    }
    if (isFollowingRef.current) {
      alignViewportToBottom();
    } else {
      lastViewportMetricsRef.current = {
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      };
      syncJumpVisibility();
    }
  }, [
    alignViewportToBottom,
    disconnected,
    replaying,
    selectedRunId,
    status,
    streamOutput,
    streaming,
    syncJumpVisibility,
  ]);

  // Keep follow alignment through composer growth, Split resize, and settled highlighting.
  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !selectedRunId || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => {
      if (isFollowingRef.current) {
        alignViewportToBottom();
      } else {
        lastViewportMetricsRef.current = {
          scrollTop: viewport.scrollTop,
          scrollHeight: viewport.scrollHeight,
          clientHeight: viewport.clientHeight,
        };
        syncJumpVisibility();
      }
    });
    observer.observe(viewport);
    if (content) observer.observe(content);
    return () => observer.disconnect();
  }, [alignViewportToBottom, selectedRunId, syncJumpVisibility]);

  const handleViewportScroll = () => {
    const el = viewportRef.current;
    if (!el || !selectedRunId) return;

    const prev = lastViewportMetricsRef.current;
    const currentTop = el.scrollTop;
    const currentHeight = el.scrollHeight;
    const currentClient = el.clientHeight;
    const distance = measureDistanceFromBottom(el);

    if (
      programmaticScrollTopRef.current !== null &&
      Math.abs(currentTop - programmaticScrollTopRef.current) <= 1
    ) {
      programmaticScrollTopRef.current = null;
      if (isFollowingRef.current && distance > FOLLOW_BOTTOM_THRESHOLD_PX) {
        alignViewportToBottom();
      } else {
        lastViewportMetricsRef.current = {
          scrollTop: currentTop,
          scrollHeight: currentHeight,
          clientHeight: currentClient,
        };
      }
      return;
    }
    programmaticScrollTopRef.current = null;

    // Ignore programmatic layout shifts (composer growth, split resize) when scrollTop did not move.
    const layoutOnlyShift =
      prev.clientHeight > 0 &&
      currentTop === prev.scrollTop &&
      (currentClient !== prev.clientHeight || currentHeight !== prev.scrollHeight);

    if (layoutOnlyShift) {
      if (isFollowingRef.current) {
        alignViewportToBottom();
      } else {
        lastViewportMetricsRef.current = {
          scrollTop: currentTop,
          scrollHeight: currentHeight,
          clientHeight: currentClient,
        };
        syncJumpVisibility();
      }
      return;
    }

    lastViewportMetricsRef.current = {
      scrollTop: currentTop,
      scrollHeight: currentHeight,
      clientHeight: currentClient,
    };

    if (distance <= FOLLOW_BOTTOM_THRESHOLD_PX) {
      isFollowingRef.current = true;
      userPausedRef.current = false;
      setShowJumpToLatest(false);
    } else {
      isFollowingRef.current = false;
      userPausedRef.current = true;
      setShowJumpToLatest(true);
    }
  };

  const handleJumpToLatest = (ev: MouseEvent<HTMLButtonElement>) => {
    const keyboardActivated =
      ev.detail === 0 && document.activeElement === ev.currentTarget;
    isFollowingRef.current = true;
    userPausedRef.current = false;
    alignViewportToBottom();
    if (keyboardActivated) {
      viewportRef.current?.focus({ preventScroll: true });
    }
  };

  const ownsPrimaryAction = view !== "mission_control" || !terminalFocused;

  const applyStarter = (item: StarterAction) => {
    setComposerProvider(item.provider);
    setComposerModel("");
    setModelCustom(false);
    setComposerPrompt(item.prompt);
    focusComposer({ scrollIntoView: true });
  };

  const reloadSelectedIntoComposer = () => {
    if (!selectedRun) return;
    setComposerProvider(
      selectedRun.mode === "shell" ? "shell" : selectedRun.provider || "echo",
    );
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
      className="flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] bg-canvas"
    >
      <header className="min-h-11 px-3 sm:px-4 py-2 bg-surface border-b border-border flex items-center">
        {selectedRunId ? (
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-l-[3px] border-l-accent pl-3 font-mono text-meta tabular-nums">
            <time
              dateTime={selectedRun?.created_at}
              title={selectedRun?.created_at}
              className="text-ink-muted"
            >
              {shortTime(selectedRun?.created_at)}
            </time>
            <span className="text-ink wrap-anywhere">
              {selectedRun?.provider || selectedRun?.mode || "Loading run"}
            </span>
            {selectedRun?.model && (
              <span className="text-ink-secondary truncate" title={selectedRun.model}>
                {selectedRun.model}
              </span>
            )}
            <span
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={`inline-flex items-center gap-1 font-semibold ${cue.cls}`}
            >
              <span aria-hidden="true">{cue.symbol}</span>
              <span>{statusText}</span>
              {disconnected && <span className="text-error">· Stream disconnected</span>}
              {replaying && <span className="text-ink-muted">· Replaying</span>}
              {streaming && (
                <span
                  aria-label="Streaming response in progress"
                  className="inline-flex items-center gap-1 text-ink-secondary"
                >
                  <span aria-hidden="true">·</span>
                  <Spinner size="xs" />
                  <span>Streaming</span>
                </span>
              )}
            </span>
            {trackLiveElapsed && (
              <span
                aria-label={`Elapsed ${formatUptime(elapsedSecs)}`}
                className="text-ink-muted tabular-nums"
              >
                · {formatUptime(elapsedSecs)}
              </span>
            )}
          </div>
        ) : (
          <h1 className="text-section text-ink">LLM Scratchpad</h1>
        )}
      </header>

      {/* Scrollable transcript viewport with floating Jump to latest control */}
      <div className="relative min-h-0 min-w-0 flex flex-col">
        {/* Remount only on selection so history starts at its prompt. */}
        <div
          key={selectedRunId}
          ref={viewportRef}
          tabIndex={-1}
          onScroll={handleViewportScroll}
          className="flex-1 min-h-0 min-w-0 overflow-y-auto px-3 sm:px-4 py-3 bg-canvas focus:outline-none"
        >
          {!selectedRunId ? (
            initialRunsPending && !healthErr ? (
              <div
                aria-busy="true"
                aria-label="Loading recent chats"
                className="max-w-[68ch] space-y-3"
              >
                <p className="inline-flex items-center gap-2 font-mono text-meta text-ink-secondary">
                  <Spinner size="xs" />
                  <span>Loading recent chats</span>
                </p>
                <Skeleton variant="text" lines={3} className="max-w-[48ch]" />
              </div>
            ) : (
              <div className="max-w-[68ch] space-y-4">
                <div className="space-y-1">
                  <h2 className="text-section text-ink">No run selected</h2>
                  <p className="text-reading text-ink-secondary">
                    Select a run from the queue or prefill a starter prompt below.
                  </p>
                </div>

                {runsErr && !healthErr && (
                  <div
                    role="alert"
                    className="border-l-[3px] border-l-warning bg-surface px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <p className="font-mono text-meta text-ink-secondary wrap-anywhere">
                      Could not load runs: {runsErr}
                    </p>
                    <button
                      type="button"
                      onClick={() => void refreshRuns()}
                      className={`${TURN_ACTION} border border-border-bright`}
                    >
                      <RotateCcw className="size-4" aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                )}

                <div className="space-y-1.5">
                  <p className="font-mono text-meta text-ink-muted">
                    Starter prompts · prefills editor without running
                  </p>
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
              </div>
            )
          ) : (
            <div ref={contentRef} className="max-w-[68ch] min-w-0 pb-14">
              <section aria-label="You" className="border-b border-border pb-4 mb-3">
                <div className="flex flex-wrap items-center gap-x-2 mb-1">
                  <h2 className="mr-auto text-ink">You</h2>
                  <TurnCopy label="Copy prompt" text={selectedRun?.prompt || ""} />
                  <button
                    type="button"
                    disabled={!selectedRun}
                    onClick={reloadSelectedIntoComposer}
                    aria-label="Reload prompt into composer"
                    className={TURN_ACTION}
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    Reload
                  </button>
                </div>
                <p className="text-reading text-ink whitespace-pre-wrap wrap-anywhere">
                  {selectedRun?.prompt ?? "Loading run"}
                </p>
              </section>

              <article aria-label="Assistant" className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <h2 className="text-ink">Assistant</h2>
                  <TurnCopy label="Copy Markdown output" text={streamOutput} />
                </div>
                <div
                  aria-busy={isBusyOutput ? "true" : undefined}
                  className="min-w-0 space-y-2"
                >
                  {streamOutput ? (
                    <>
                      <MarkdownOutput raw={streamOutput} streaming={streaming} />
                      {streaming && (
                        <div
                          aria-hidden="true"
                          className="flex items-center gap-2 pt-1 font-mono text-meta text-ink-secondary select-none"
                        >
                          <Spinner size="xs" />
                          <span>Streaming response…</span>
                        </div>
                      )}
                      {!disconnected && status === "cancelled" && (
                        <p className="font-mono text-meta text-ink-secondary">
                          Run cancelled — partial output preserved.
                        </p>
                      )}
                    </>
                  ) : isShellRun ? (
                    <p className="text-reading text-ink-secondary">
                      Shell output appears in Termux Console.
                    </p>
                  ) : waiting ? (
                    <div className="space-y-3">
                      <p className="inline-flex items-center gap-2 font-mono text-meta text-ink-secondary">
                        <Spinner size="xs" />
                        <span>
                          {replaying
                            ? "Loading saved output"
                            : status === "queued"
                              ? "Queued on daemon"
                              : wsStatus === "connecting"
                                ? "Connecting to run stream"
                                : "Waiting for streamed output"}
                        </span>
                      </p>
                      <Skeleton variant="text" lines={3} className="max-w-[48ch]" />
                    </div>
                  ) : !disconnected && status === "done" ? (
                    <p className="text-reading text-ink-secondary">
                      No Markdown output recorded for this run.
                    </p>
                  ) : !disconnected && status === "cancelled" ? (
                    <p className="text-reading text-ink-secondary">
                      Cancelled before any output was recorded.
                    </p>
                  ) : null}
                </div>

                {disconnected && (
                  <button
                    type="button"
                    className={`${TURN_ACTION} border border-border-bright`}
                    onClick={() => openRunStream(selectedRunId)}
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    Reconnect
                  </button>
                )}

                {status === "failed" && (
                  <div
                    role="alert"
                    className="border-l-[3px] border-l-error bg-surface px-3 py-3 space-y-2"
                  >
                    <div className="font-mono text-meta font-semibold text-error">
                      <span aria-hidden="true">× </span>
                      Failed
                    </div>
                    <p className="font-mono text-log text-ink whitespace-pre-wrap wrap-anywhere">
                      {errorMessage}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={reloadSelectedIntoComposer}
                        className={`${TURN_ACTION} border border-border-bright`}
                      >
                        <RotateCcw className="size-4" aria-hidden="true" />
                        Reload into Composer
                      </button>
                      {AUTH_ERROR_RE.test(errorMessage) && (
                        <button
                          type="button"
                          onClick={() => setSettingsOpen(true)}
                          className={`${TURN_ACTION} border border-border-bright`}
                        >
                          <Settings className="size-4" aria-hidden="true" />
                          Open Settings
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            </div>
          )}
        </div>

        {selectedRunId && showJumpToLatest && (
          <div className="pointer-events-none absolute right-3 sm:right-4 bottom-3 z-10">
            <button
              type="button"
              onClick={handleJumpToLatest}
              aria-label="Jump to latest response"
              className={`ui-enter-toast pointer-events-auto min-h-11 px-3.5 rounded-sm bg-surface hover:bg-surface-hover active:bg-surface-active active:scale-[0.98] motion-reduce:active:scale-100 border border-border-bright text-action text-ink inline-flex items-center gap-1.5 cursor-pointer ${ACTION_TRANSITION}`}
            >
              <ArrowDown
                className="w-[18px] h-[18px] shrink-0"
                aria-hidden="true"
              />
              <span>Jump to latest</span>
            </button>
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
              id="scratchpad-prompt"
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
