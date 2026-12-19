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
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
      : wsStatus === "error"
        ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
        : "border-[#1c2638] bg-[#090d14] text-slate-400";

  return (
    <section
      aria-label="Termux Console"
      className="flex-1 min-h-0 flex flex-col bg-[#05070b] relative"
    >
      {/* Terminal Header */}
      <div className="h-9 shrink-0 px-3 bg-[#0c111a] border-b border-[#1c2638] flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 truncate">
            Termux Console
          </span>

          <span
            className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-mono tabular-nums shrink-0 ${wsTone}`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                wsStatus === "streaming" || wsStatus === "connecting"
                  ? "bg-emerald-400 animate-pulse"
                  : wsStatus === "error"
                    ? "bg-rose-400"
                    : "bg-slate-500"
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
                  className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition flex items-center gap-1 tabular-nums ${
                    active
                      ? "bg-[#182336] text-sky-300 border border-sky-500/40"
                      : "text-slate-400 hover:text-slate-200 border border-transparent hover:bg-[#101724]"
                  }`}
                >
                  <span>{f.label}</span>
                  <span className="text-[9px] text-slate-500">{count}</span>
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
            className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono transition ${
              isSelectedActive
                ? "bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/40 text-rose-300 cursor-pointer"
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
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#101724] hover:bg-[#172133] disabled:opacity-45 disabled:pointer-events-none border border-[#1c2638] hover:border-[#2c3d59] text-[10px] font-mono text-slate-300 cursor-pointer transition"
          >
            <Copy className="w-2.5 h-2.5" />
            <span>Copy</span>
          </button>

          <button
            type="button"
            disabled={terminalLines.length === 0}
            onClick={clearTerminalLines}
            aria-label="Clear terminal output"
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#101724] hover:bg-[#172133] disabled:opacity-45 disabled:pointer-events-none border border-[#1c2638] hover:border-[#2c3d59] text-[10px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer transition"
          >
            <Trash2 className="w-2.5 h-2.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Streaming Monospace Lines */}
      <div
        ref={viewportRef}
        onScroll={handleViewportScroll}
        className="flex-1 overflow-y-auto px-3.5 py-2 font-mono text-[12px] leading-relaxed bg-[#05070b]"
      >
        {visibleLines.length === 0 ? (
          <div className="text-slate-500 py-3">
            $ Ready. Type a Termux command below or select a run from the Job Queue.
          </div>
        ) : (
          visibleLines.map((line) => {
            const textCls =
              line.stream === "stderr"
                ? "text-rose-400"
                : line.stream === "system"
                  ? "text-sky-400"
                  : "text-emerald-200/95";
            const tsLabel =
              line.ts.length >= 19 ? shortTime(line.ts) : line.ts || "--:--:--";

            return (
              <div
                key={line.uid}
                className="flex gap-3 hover:bg-[#0c111a]/80 px-1 rounded"
              >
                <span className="text-slate-600 select-none shrink-0 tabular-nums">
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
          className="absolute right-4 bottom-12 z-10 flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#101724]/95 hover:bg-[#172133] border border-sky-500/45 text-[10px] font-mono text-sky-300 shadow-lg shadow-black/50 cursor-pointer transition"
        >
          <ArrowDown className="w-3 h-3" />
          <span>Jump to bottom</span>
        </button>
      )}

      {/* Direct Termux Shell Command Bar */}
      <div className="shrink-0 px-3 py-1.5 bg-[#090d14] border-t border-[#1c2638] flex items-center gap-2 font-mono">
        <span className="text-emerald-400 text-xs font-semibold select-none shrink-0">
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
          className="flex-1 min-w-0 bg-transparent border-0 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
        />
        <button
          type="button"
          onClick={runTerminalCmd}
          disabled={!terminalCmd.trim()}
          aria-label="Execute shell command"
          className="px-2.5 py-1 rounded bg-[#101724] hover:bg-[#172133] disabled:opacity-45 disabled:pointer-events-none border border-sky-500/35 text-sky-300 text-[11px] flex items-center gap-1 cursor-pointer transition shrink-0"
        >
          <Play className="w-2.5 h-2.5" />
          <span>Exec</span>
        </button>
      </div>
    </section>
  );
}
