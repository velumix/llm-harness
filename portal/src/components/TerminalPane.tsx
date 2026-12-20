import {
  ArrowDown,
  Check,
  Copy,
  Play,
  Square,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { copyToClipboard } from "../api";
import { useApp } from "../store";
import { formatDuration, shortTime } from "../types";
import { Spinner } from "./ui/motion";

type StreamFilter = "all" | "stdout" | "stderr" | "system";

const STREAM_FILTERS: { id: StreamFilter; label: string }[] = [
  { id: "all", label: "all" },
  { id: "stdout", label: "stdout" },
  { id: "stderr", label: "stderr" },
  { id: "system", label: "system" },
];

const PRESS_TRANSITION =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

function socketCue(status: string): { symbol: string; cls: string } {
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

export function TerminalPane() {
  const {
    view,
    selectedRun,
    isSelectedActive,
    wsStatus,
    wsDurationMs,
    terminalLines,
    clearTerminalLines,
    terminalCmd,
    setTerminalCmd,
    launchShell,
    cancelSelected,
    notify,
  } = useApp();

  const [streamFilter, setStreamFilter] = useState<StreamFilter>("all");
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [draftBeforeHistory, setDraftBeforeHistory] = useState<string>("");
  const [showJumpBottom, setShowJumpBottom] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [paneFocused, setPaneFocused] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const counts = useMemo(() => {
    let stdout = 0;
    let stderr = 0;
    let system = 0;
    for (const line of terminalLines) {
      if (line.stream === "stderr") stderr += 1;
      else if (line.stream === "system") system += 1;
      else stdout += 1;
    }
    return {
      all: terminalLines.length,
      stdout,
      stderr,
      system,
    };
  }, [terminalLines]);

  const visibleLines = useMemo(() => {
    if (streamFilter === "all") return terminalLines;
    return terminalLines.filter((l) => l.stream === streamFilter);
  }, [streamFilter, terminalLines]);

  const scrollToBottom = () => {
    const el = viewportRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    isAtBottomRef.current = true;
    setShowJumpBottom(false);
  };

  useEffect(() => {
    if (isAtBottomRef.current) {
      scrollToBottom();
    }
  }, [visibleLines.length]);

  const handleViewportScroll = () => {
    const el = viewportRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= 24;
    isAtBottomRef.current = atBottom;
    setShowJumpBottom(!atBottom && visibleLines.length > 0);
  };

  const runTerminalCmd = async () => {
    const trimmed = terminalCmd.trim();
    if (!trimmed || executing) return;
    setCmdHistory((prev) =>
      prev[prev.length - 1] === trimmed ? prev : [...prev, trimmed],
    );
    setHistoryIdx(-1);
    setDraftBeforeHistory("");
    setTerminalCmd("");
    isAtBottomRef.current = true;
    setExecuting(true);
    try {
      await launchShell(trimmed);
    } finally {
      setExecuting(false);
    }
  };

  const handleHistoryKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      void runTerminalCmd();
      return;
    }
    if (ev.key === "ArrowUp") {
      if (cmdHistory.length === 0) return;
      ev.preventDefault();
      if (historyIdx === -1) {
        setDraftBeforeHistory(terminalCmd);
        const nextIdx = cmdHistory.length - 1;
        setHistoryIdx(nextIdx);
        setTerminalCmd(cmdHistory[nextIdx]);
      } else if (historyIdx > 0) {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setTerminalCmd(cmdHistory[nextIdx]);
      }
      return;
    }
    if (ev.key === "ArrowDown") {
      if (historyIdx === -1) return;
      ev.preventDefault();
      if (historyIdx < cmdHistory.length - 1) {
        const nextIdx = historyIdx + 1;
        setHistoryIdx(nextIdx);
        setTerminalCmd(cmdHistory[nextIdx]);
      } else {
        setHistoryIdx(-1);
        setTerminalCmd(draftBeforeHistory);
      }
    }
  };

  const handleCopyOutput = () => {
    const joined = visibleLines.map((l) => l.text).join("\n");
    if (!joined) return;
    copyToClipboard(joined);
    notify("Copied terminal output");
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 1500);
  };

  const dur = formatDuration(wsDurationMs);
  const wsLabel = dur ? `${wsStatus} · ${dur}` : wsStatus;
  const wsCue = socketCue(wsStatus);
  const defaultSource = selectedRun?.provider || selectedRun?.mode || "shell";
  const ownsPrimaryAction = view === "terminal_only" || paneFocused;

  return (
    <section
      aria-label="Termux Console"
      onFocus={() => setPaneFocused(true)}
      onBlur={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
          setPaneFocused(false);
        }
      }}
      className="flex-1 min-h-0 grid grid-rows-[auto_minmax(0,1fr)_auto] bg-terminal relative"
    >
      {/* Terminal Header + Underlined Stream Filter Row */}
      <header className="bg-surface border-b border-border px-3 sm:px-4">
        <div className="min-h-12 py-1 flex flex-wrap items-center justify-between gap-2">
          <div
            className={`min-w-0 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-l-[3px] pl-2.5 ${
              selectedRun ? "border-l-accent" : "border-l-transparent"
            }`}
          >
            <span className="text-section text-ink shrink-0">
              Termux Console
            </span>

            {selectedRun && (
              <span
                title={selectedRun.created_at || undefined}
                className="hidden sm:inline font-mono text-meta text-ink-muted tabular-nums truncate"
              >
                {shortTime(selectedRun.created_at)} · {defaultSource}
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1 font-mono text-meta font-semibold tabular-nums shrink-0 ${wsCue.cls}`}
            >
              {wsCue.symbol && <span aria-hidden="true">{wsCue.symbol}</span>}
              <span>{wsLabel}</span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isSelectedActive && (
              <button
                type="button"
                onClick={() => void cancelSelected()}
                aria-label="Send Ctrl+C abort signal"
                title="Abort active run (Ctrl+C)"
                className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active border border-error font-mono text-action text-error inline-flex items-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
              >
                <Square
                  className="w-[18px] h-[18px] shrink-0"
                  aria-hidden="true"
                />
                <span>Ctrl+C</span>
              </button>
            )}

            <button
              type="button"
              disabled={visibleLines.length === 0}
              onClick={handleCopyOutput}
              aria-label="Copy terminal output"
              title="Copy terminal output"
              className={`min-h-11 min-w-11 px-2.5 sm:px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed border border-border-bright text-action text-ink inline-flex items-center justify-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
            >
              {copied ? (
                <Check
                  className="w-[18px] h-[18px] text-success shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <Copy
                  className="w-[18px] h-[18px] shrink-0"
                  aria-hidden="true"
                />
              )}
              <span className="hidden sm:inline">
                {copied ? "Copied" : "Copy"}
              </span>
            </button>

            <button
              type="button"
              disabled={terminalLines.length === 0}
              onClick={clearTerminalLines}
              aria-label="Clear terminal output"
              title="Clear terminal output"
              className={`min-h-11 min-w-11 px-2.5 sm:px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed border border-border-bright text-action text-ink-secondary hover:text-ink inline-flex items-center justify-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
            >
              <Trash2
                className="w-[18px] h-[18px] shrink-0"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </div>
        </div>

        {/* Single responsive stream filter strip — active filter uses 2px copper underline */}
        <div
          role="group"
          aria-label="Filter terminal streams"
          className="flex items-center gap-1 overflow-x-auto border-t border-border -mx-3 sm:-mx-4 px-3 sm:px-4"
        >
          {STREAM_FILTERS.map((f) => {
            const active = streamFilter === f.id;
            const count = counts[f.id];
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setStreamFilter(f.id)}
                className={`min-h-11 px-2.5 rounded-none border-b-2 font-mono text-meta tabular-nums inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${PRESS_TRANSITION} ${
                  active
                    ? "border-accent text-ink font-semibold"
                    : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active"
                }`}
              >
                <span>{f.label}</span>
                <span className="text-ink-muted">{count}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Log Output Viewport — continuous 20px baseline, no per-event borders */}
      <div className="relative min-h-0 flex flex-col">
        <div
          ref={viewportRef}
          onScroll={handleViewportScroll}
          className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-2 bg-terminal text-terminal-foreground"
        >
          {visibleLines.length === 0 ? (
            <div className="font-mono text-log leading-5 text-ink-muted py-2">
              {terminalLines.length === 0
                ? "Ready. Enter a shell command below or select a run from the queue."
                : `No ${streamFilter} lines in this run.`}
            </div>
          ) : (
            <div>
              {visibleLines.map((line) => {
                const isCommandEcho =
                  line.stream === "command" ||
                  (line.stream === "system" && line.text.startsWith("$ "));
                const isErr = line.stream === "stderr";
                const isSys = !isCommandEcho && line.stream === "system";

                const tagLabel = isCommandEcho
                  ? "CMD"
                  : isErr
                    ? "ERR"
                    : isSys
                      ? "SYS"
                      : "OUT";

                const tagCls = isErr
                  ? "text-error"
                  : isCommandEcho
                    ? "text-ink"
                    : isSys
                      ? "text-ink-muted"
                      : "text-ink-secondary";

                const sourceLabel = isSys
                  ? "daemon"
                  : isCommandEcho
                    ? "shell"
                    : defaultSource;

                const textCls = isSys ? "text-ink-secondary" : "text-ink";

                const tsLabel =
                  line.ts.length >= 19
                    ? shortTime(line.ts)
                    : line.ts || "--:--:--";

                return (
                  <div
                    key={line.uid}
                    className="grid grid-cols-[auto_1fr] min-[24rem]:grid-cols-[auto_auto_minmax(0,1fr)] md:grid-cols-[auto_auto_auto_minmax(0,1fr)] items-baseline gap-x-2"
                  >
                    <span className="w-[8ch] font-mono text-meta leading-5 text-ink-muted tabular-nums select-none">
                      {tsLabel}
                    </span>
                    <span
                      className={`w-[3ch] font-mono text-meta font-semibold leading-5 select-none ${tagCls}`}
                    >
                      {tagLabel}
                    </span>
                    <span
                      title={sourceLabel}
                      className="hidden md:block w-[8ch] truncate font-mono text-meta leading-5 text-ink-muted select-none"
                    >
                      {sourceLabel}
                    </span>
                    <span
                      className={`col-span-2 min-[24rem]:col-span-1 min-w-0 font-mono text-log leading-5 whitespace-pre-wrap break-words ${textCls}`}
                    >
                      {line.text}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {showJumpBottom && (
          <div className="pointer-events-none absolute right-3 sm:right-4 bottom-3 z-10">
            <button
              type="button"
              onClick={scrollToBottom}
              aria-label="Jump to latest terminal output"
              className={`pointer-events-auto min-h-11 px-3 rounded-sm bg-surface hover:bg-surface-hover active:bg-surface-active border border-border-bright text-action text-ink inline-flex items-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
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

      {/* Bottom Shell Command Field */}
      <div className="shrink-0 px-3 sm:px-4 py-2 bg-surface border-t border-border flex items-center gap-2">
        <span
          aria-hidden="true"
          className="font-mono text-entry font-semibold text-ink-secondary select-none shrink-0"
        >
          $
        </span>
        <input
          type="text"
          aria-label="Termux shell command"
          value={terminalCmd}
          onChange={(e) => {
            setHistoryIdx(-1);
            setTerminalCmd(e.target.value);
          }}
          onKeyDown={handleHistoryKeyDown}
          placeholder="Enter command"
          className="flex-1 min-w-0 min-h-11 bg-canvas border border-input rounded-sm px-3 font-mono text-entry text-ink placeholder:text-ink-muted"
        />
        <button
          type="button"
          onClick={() => {
            void runTerminalCmd();
          }}
          disabled={!terminalCmd.trim() || executing}
          aria-busy={executing}
          aria-label="Execute shell command"
          className={`min-h-11 min-w-11 px-4 rounded-sm text-action inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer disabled:bg-surface disabled:text-ink-muted disabled:border disabled:border-border disabled:cursor-not-allowed ${PRESS_TRANSITION} ${
            ownsPrimaryAction
              ? "bg-primary text-primary-foreground border border-primary active:bg-surface-active active:text-ink active:border-border-bright"
              : "bg-canvas text-ink border border-border-bright hover:bg-surface-hover active:bg-surface-active"
          }`}
        >
          {executing ? (
            <Spinner data-icon="inline-start" size="xs" />
          ) : (
            <Play
              data-icon="inline-start"
              className="w-[18px] h-[18px] shrink-0"
              aria-hidden="true"
            />
          )}
          <span>{executing ? "Running..." : "Run"}</span>
        </button>
      </div>
    </section>
  );
}
