import { ArrowDown, Copy, Play, Square, Terminal, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { copyToClipboard } from "../api";
import { useApp } from "../store";
import { formatDuration, shortTime } from "../types";

type StreamFilter = "all" | "stdout" | "stderr" | "system";

const STREAM_FILTERS: { id: StreamFilter; label: string }[] = [
  { id: "all", label: "all" },
  { id: "stdout", label: "stdout" },
  { id: "stderr", label: "stderr" },
  { id: "system", label: "system" },
];

export function TerminalPane() {
  const {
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

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);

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

  const runTerminalCmd = () => {
    const trimmed = terminalCmd.trim();
    if (!trimmed) return;
    setCmdHistory((prev) =>
      prev[prev.length - 1] === trimmed ? prev : [...prev, trimmed],
    );
    setHistoryIdx(-1);
    setDraftBeforeHistory("");
    setTerminalCmd("");
    isAtBottomRef.current = true;
    void launchShell(trimmed);
  };

  const handleHistoryKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      runTerminalCmd();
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

  const dur = formatDuration(wsDurationMs);
  const wsBadge = dur ? `${wsStatus} · ${dur}` : wsStatus;
  const wsTone =
    wsStatus === "streaming" || wsStatus === "connecting"
      ? "border-accent/30 bg-accent/10 text-accent/90"
      : wsStatus === "error"
        ? "border-error/35 bg-error/10 text-error"
        : "border-border-subtle bg-sunken text-ink-muted";

  return (
    <section
      aria-label="Termux Console"
      className="flex-1 min-h-0 flex flex-col bg-terminal relative"
    >
      {/* Terminal Header */}
      <div className="h-9 shrink-0 px-3 bg-surface border-b border-border flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
          <span className="label-display text-[11px] font-medium text-ink-secondary truncate">
            Termux Console
          </span>

          <span
            className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-mono tabular-nums shrink-0 ${wsTone}`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                wsStatus === "streaming" || wsStatus === "connecting"
                  ? "bg-accent/80 motion-safe:animate-pulse"
                  : wsStatus === "error"
                    ? "bg-error"
                    : "bg-ink-muted"
              }`}
            />
            <span>{wsBadge}</span>
          </span>

          <div
            role="group"
            aria-label="Filter terminal streams"
            className="hidden md:flex items-center gap-0.5 ml-1"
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
                  className={`px-2 py-0.5 rounded-sm text-[10px] font-mono cursor-pointer transition-colors flex items-center gap-1 tabular-nums ${
                    active
                      ? "bg-surface-active text-ink border border-border-bright"
                      : "text-ink-muted hover:text-ink-secondary border border-transparent hover:bg-surface-hover"
                  }`}
                >
                  <span>{f.label}</span>
                  <span className="text-[9px] text-ink-muted">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!isSelectedActive}
            onClick={() => void cancelSelected()}
            aria-label="Send Ctrl+C abort signal"
            title="Abort active run (Ctrl+C)"
            className={`flex items-center gap-1 px-2 py-0.5 rounded-sm border text-[10px] font-mono transition-colors ${
              isSelectedActive
                ? "bg-error/10 hover:bg-error/20 border-error/30 text-error cursor-pointer"
                : "hidden"
            }`}
          >
            <Square className="w-2.5 h-2.5" />
            <span>Ctrl+C</span>
          </button>

          <button
            type="button"
            disabled={visibleLines.length === 0}
            onClick={() => {
              const joined = visibleLines.map((l) => l.text).join("\n");
              if (joined) {
                copyToClipboard(joined);
                notify("Copied terminal output");
              }
            }}
            aria-label="Copy terminal output"
            className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-raised hover:bg-surface-hover disabled:opacity-40 disabled:pointer-events-none border border-border hover:border-border-bright text-[10px] font-mono text-ink-secondary hover:text-ink cursor-pointer transition-colors"
          >
            <Copy className="w-2.5 h-2.5" />
            <span>Copy</span>
          </button>

          <button
            type="button"
            disabled={terminalLines.length === 0}
            onClick={clearTerminalLines}
            aria-label="Clear terminal output"
            className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-raised hover:bg-surface-hover disabled:opacity-40 disabled:pointer-events-none border border-border hover:border-border-bright text-[10px] font-mono text-ink-muted hover:text-ink cursor-pointer transition-colors"
          >
            <Trash2 className="w-2.5 h-2.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Streaming Monospace Lines — Pure Black (#000000), fg #f0e6d2 hierarchy, 13px JetBrains Mono */}
      <div
        ref={viewportRef}
        onScroll={handleViewportScroll}
        className="flex-1 overflow-y-auto px-3.5 py-2.5 font-mono text-[13px] leading-relaxed bg-terminal text-terminal-foreground"
      >
        {visibleLines.length === 0 ? (
          <div className="text-terminal-foreground/45 py-2.5">
            $ Ready. Type a Termux command below or select a run from the Job Queue.
          </div>
        ) : (
          visibleLines.map((line) => {
            const isCommandEcho =
              line.stream === "command" ||
              (line.stream === "system" && line.text.startsWith("$ "));
            const textCls =
              line.stream === "stderr"
                ? "text-error"
                : isCommandEcho
                  ? "text-terminal-foreground font-medium"
                  : line.stream === "system"
                    ? "text-terminal-foreground/45"
                    : "text-terminal-foreground/80";
            const tsLabel =
              line.ts.length >= 19 ? shortTime(line.ts) : line.ts || "--:--:--";

            return (
              <div
                key={line.uid}
                className="flex gap-3 hover:bg-terminal-foreground/[0.05] px-1 rounded-sm"
              >
                <span className="text-terminal-foreground/35 select-none shrink-0 tabular-nums">
                  {tsLabel}
                </span>
                <span className={`whitespace-pre-wrap break-all ${textCls}`}>
                  {line.text}
                </span>
              </div>
            );
          })
        )}
      </div>

      {showJumpBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Jump to bottom of terminal output"
          className="absolute right-4 bottom-12 z-10 flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-raised/95 hover:bg-surface-hover border border-border-bright text-[11px] font-mono text-ink cursor-pointer transition-colors"
        >
          <ArrowDown className="w-3 h-3" />
          <span>Jump to bottom</span>
        </button>
      )}

      {/* Direct Termux Shell Command Bar */}
      <div className="shrink-0 px-3.5 py-2 bg-terminal border-t border-border focus-within:border-t-accent/60 flex items-center gap-2 font-mono transition-colors">
        <span className="text-terminal-foreground text-[13px] font-medium select-none shrink-0">
          u0_a329@pixel7pro:~$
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
          onClick={runTerminalCmd}
          disabled={!terminalCmd.trim()}
          aria-label="Execute shell command"
          className="px-2.5 py-1 rounded-sm bg-primary hover:bg-primary/90 text-primary-foreground disabled:bg-surface-raised disabled:text-ink-muted disabled:border disabled:border-border-subtle disabled:pointer-events-none text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors shrink-0"
        >
          <Play className="w-2.5 h-2.5 fill-current" />
          <span>Exec</span>
        </button>
      </div>
    </section>
  );
}
