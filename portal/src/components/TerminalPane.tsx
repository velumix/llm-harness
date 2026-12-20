import {
  ArrowDown,
  Check,
  Copy,
  Play,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { copyToClipboard } from "../api";
import { useApp } from "../store";
import { formatDuration, shortTime } from "../types";
import { ProgressBar, Spinner } from "./ui/motion";

type StreamFilter = "all" | "stdout" | "stderr" | "system";

const STREAM_FILTERS: { id: StreamFilter; label: string }[] = [
  { id: "all", label: "all" },
  { id: "stdout", label: "stdout" },
  { id: "stderr", label: "stderr" },
  { id: "system", label: "system" },
];

const BTN_MOTION =
  "transition-[background-color,border-color,color,opacity,transform,scale] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none motion-safe:active:scale-[0.98] disabled:active:scale-100";

export function TerminalPane() {
  const {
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
  const wsBadge = dur ? `${wsStatus} · ${dur}` : wsStatus;
  const wsTone =
    wsStatus === "streaming" || wsStatus === "connecting"
      ? "border-accent/30 bg-accent/10 text-accent/90"
      : wsStatus === "error"
        ? "border-error/35 bg-error/10 text-error"
        : "border-border-subtle bg-sunken text-ink-muted";
  const wsDotClass =
    wsStatus === "streaming" || wsStatus === "connecting"
      ? "bg-accent/80 motion-safe:animate-status-pulse"
      : wsStatus === "error"
        ? "bg-error"
        : "bg-ink-muted";

  const defaultSource =
    selectedRun?.provider || selectedRun?.mode || "shell";

  return (
    <section
      aria-label="Termux Console"
      className="flex-1 min-h-0 flex flex-col bg-terminal relative"
    >
      {/* Terminal Header — wraps stream filter strip cleanly onto a second hairline row on <md */}
      <div className="min-h-9 md:h-9 py-1.5 md:py-0 shrink-0 px-3 bg-surface border-b border-border flex flex-wrap md:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
          <span className="label-display text-[11px] font-medium text-ink-secondary truncate">
            Termux Console
          </span>

          {/* Compact mobile WS status indicator */}
          <span
            className="inline-flex sm:hidden items-center"
            title={wsBadge}
            aria-label={`Console status: ${wsBadge}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${wsDotClass}`} />
          </span>

          <span
            data-slot="badge"
            className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-mono tabular-nums shrink-0 ${wsTone}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${wsDotClass}`} />
            <span>{wsBadge}</span>
          </span>
        </div>

        {/* Single responsive stream filter group (inline on md+, hairline strip on <md) */}
        <div
          role="group"
          aria-label="Filter terminal streams"
          className="flex items-center gap-0.5 overflow-x-auto w-full md:w-auto order-last md:order-none md:mr-auto md:ml-1 pt-1.5 md:pt-0 border-t border-border-subtle md:border-t-0"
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
                className={`px-2 py-0.5 rounded-sm text-[10px] font-mono cursor-pointer flex items-center gap-1 tabular-nums shrink-0 ${BTN_MOTION} ${
                  active
                    ? "bg-surface-active text-ink border border-border-bright"
                    : "text-ink-muted hover:text-ink-secondary focus-visible:text-ink-secondary border border-transparent hover:bg-surface-hover focus-visible:bg-surface-hover"
                }`}
              >
                <span>{f.label}</span>
                <span className="text-[9px] text-ink-muted">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!isSelectedActive}
            onClick={() => void cancelSelected()}
            aria-label="Send Ctrl+C abort signal"
            title="Abort active run (Ctrl+C)"
            className={`flex items-center gap-1 px-2 py-0.5 rounded-sm border text-[10px] font-mono ${BTN_MOTION} ${
              isSelectedActive
                ? "bg-error/10 hover:bg-error/20 focus-visible:bg-error/20 border-error/30 text-error cursor-pointer"
                : "hidden"
            }`}
          >
            <Square className="w-2.5 h-2.5" />
            <span>Ctrl+C</span>
          </button>

          <button
            type="button"
            disabled={visibleLines.length === 0}
            onClick={handleCopyOutput}
            aria-label="Copy terminal output"
            className={`flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-40 disabled:pointer-events-none border border-border hover:border-border-bright focus-visible:border-border-bright text-[10px] font-mono text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer ${BTN_MOTION}`}
          >
            {copied ? (
              <Check key="copied" className="w-2.5 h-2.5 text-success ui-enter-fade" />
            ) : (
              <Copy key="copy" className="w-2.5 h-2.5 ui-enter-fade" />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>

          <button
            type="button"
            disabled={terminalLines.length === 0}
            onClick={clearTerminalLines}
            aria-label="Clear terminal output"
            className={`flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-40 disabled:pointer-events-none border border-border hover:border-border-bright focus-visible:border-border-bright text-[10px] font-mono text-ink-muted hover:text-ink focus-visible:text-ink cursor-pointer ${BTN_MOTION}`}
          >
            <Trash2 className="w-2.5 h-2.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Streaming Monospace Lines — Pure Black (#000000), fg #f0e6d2 hierarchy, canonical log anatomy */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {(isSelectedActive || executing) && (
          <ProgressBar
            value={null}
            tone="accent"
            size="xs"
            label="Terminal command running"
            className="pointer-events-none absolute top-0 inset-x-0 z-10 rounded-none"
          />
        )}
        <div
          ref={viewportRef}
          onScroll={handleViewportScroll}
          className="flex-1 overflow-y-auto px-2.5 sm:px-3.5 py-2 font-mono text-[13px] leading-relaxed bg-terminal text-terminal-foreground"
        >
        {visibleLines.length === 0 ? (
          <div className="text-terminal-foreground/45 py-2.5 px-1">
            $ Ready. Type a Termux command below or select a run from the Job Queue.
          </div>
        ) : (
          <div className="divide-y divide-terminal-foreground/[0.06]">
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

              const tagCls = isCommandEcho
                ? "text-accent bg-accent/10 border border-accent/25"
                : isErr
                  ? "text-error bg-error/15 border border-error/30"
                  : isSys
                    ? "text-terminal-foreground/50 bg-terminal-foreground/[0.04] border border-terminal-foreground/10"
                    : "text-terminal-foreground/65 bg-terminal-foreground/[0.06] border border-terminal-foreground/10";

              const sourceLabel = isSys
                ? "daemon"
                : isCommandEcho
                  ? "shell"
                  : defaultSource;

              const textCls = isCommandEcho
                ? "text-terminal-foreground font-medium"
                : isErr
                  ? "text-terminal-foreground/95"
                  : isSys
                    ? "text-terminal-foreground/55"
                    : "text-terminal-foreground/85";

              const rowWash = isErr
                ? "bg-error/[0.06] hover:bg-error/[0.1]"
                : "hover:bg-terminal-foreground/[0.04]";

              const tsLabel =
                line.ts.length >= 19
                  ? shortTime(line.ts)
                  : line.ts || "--:--:--";

              return (
                <div
                  key={line.uid}
                  className={`flex items-baseline gap-2 sm:gap-2.5 py-1 px-1.5 transition-colors duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none ${
                    isCommandEcho ? "ui-enter-fade" : ""
                  } ${rowWash}`}
                >
                  <span className="w-[4.5rem] shrink-0 text-[11px] text-terminal-foreground/40 select-none tabular-nums">
                    {tsLabel}
                  </span>
                  <span
                    className={`inline-flex items-center justify-center w-9 shrink-0 px-1 py-px rounded-[3px] text-[10px] font-semibold tracking-wider leading-tight select-none ${tagCls}`}
                  >
                    {tagLabel}
                  </span>
                  <span
                    title={sourceLabel}
                    className="hidden sm:inline-block w-14 shrink-0 truncate text-[11px] text-terminal-foreground/45 border-r border-terminal-foreground/10 pr-2 select-none"
                  >
                    {sourceLabel}
                  </span>
                  <span
                    className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${textCls}`}
                  >
                    {line.text}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>

      {showJumpBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Jump to bottom of terminal output"
          className={`ui-enter-toast absolute right-4 bottom-12 z-10 flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-raised/95 hover:bg-surface-hover focus-visible:bg-surface-hover border border-border-bright text-[11px] font-mono text-ink cursor-pointer ${BTN_MOTION}`}
        >
          <ArrowDown className="w-3 h-3" />
          <span>Jump to bottom</span>
        </button>
      )}

      {/* Direct Termux Shell Command Bar */}
      <div className="shrink-0 px-3 sm:px-3.5 py-2 bg-terminal border-t border-border focus-within:border-t-accent/60 flex items-center gap-2 font-mono transition-colors duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none">
        <span className="text-terminal-foreground text-[13px] font-medium select-none shrink-0">
          <span className="hidden sm:inline">u0_a329@pixel7pro:~</span>
          <span className="text-accent">$</span>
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
          placeholder="Run live command on Pixel 7 Pro (e.g. ps -ef, df -h /data, uname -a)..."
          className="flex-1 min-w-0 bg-transparent border-0 focus:outline-none focus-visible:shadow-none text-[13px] text-terminal-foreground placeholder:text-terminal-foreground/40"
        />
        <button
          type="button"
          onClick={() => {
            void runTerminalCmd();
          }}
          disabled={!terminalCmd.trim() || executing}
          aria-busy={executing}
          aria-label="Execute shell command"
          className={`min-h-8 sm:min-h-0 px-2.5 py-1 rounded-sm bg-primary hover:bg-primary/90 focus-visible:bg-primary/90 text-primary-foreground disabled:bg-surface-raised disabled:text-ink-muted disabled:border disabled:border-border-subtle disabled:pointer-events-none text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 ${BTN_MOTION}`}
        >
          {executing ? (
            <Spinner data-icon="inline-start" size="xs" />
          ) : (
            <Play data-icon="inline-start" className="w-2.5 h-2.5 fill-current" />
          )}
          <span>Exec</span>
        </button>
      </div>
    </section>
  );
}
