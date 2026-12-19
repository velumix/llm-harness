import {
  Activity,
  Cpu,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  Terminal,
} from "lucide-react";
import { useApp } from "../store";
import { formatUptime } from "../types";

interface DiagnosticItem {
  label: string;
  description: string;
  cmd: string;
}

const DIAGNOSTICS: DiagnosticItem[] = [
  {
    label: "System & Kernel Summary",
    description: "Android kernel, uptime, and RAM breakdown",
    cmd: "uname -a && uptime && free -h",
  },
  {
    label: "Running Termux Processes",
    description: "Top 25 active Termux & daemon processes",
    cmd: "ps -ef | head -n 25",
  },
  {
    label: "Disk & SQLite State",
    description: "Partition usage on /data and ~/harness files",
    cmd: "df -h /data && ls -lh ~/harness",
  },
  {
    label: "Recent Daemon Logs",
    description: "Last 30 lines from harness-daemon log",
    cmd: "tail -n 30 ~/.local/state/harness-daemon/daemon.log",
  },
];

const SEGMENT_COUNT = 16;

function SegmentedBar({
  pct,
  activeClass,
}: {
  pct: number;
  activeClass: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const lit = Math.round((clamped / 100) * SEGMENT_COUNT);
  return (
    <div
      className="grid grid-cols-16 gap-1"
      aria-hidden="true"
      title={`${clamped.toFixed(1)}%`}
    >
      {Array.from({ length: SEGMENT_COUNT }, (_, idx) => (
        <span
          key={idx}
          className={`h-1.5 rounded-[2px] transition-colors duration-300 ${
            idx < lit ? activeClass : "bg-[#1a2230]"
          }`}
        />
      ))}
    </div>
  );
}

function parseDiskPct(diskSummary: string): number {
  const match = diskSummary.match(/(\d+(?:\.\d+)?)%/);
  if (!match) return 0;
  const val = Number(match[1]);
  return Number.isFinite(val) ? val : 0;
}

export function TelemetryPane() {
  const { stats, refreshTelemetry, refreshHealth, launchShell, setView, notify } =
    useApp();

  const memPct = Math.max(0, Math.min(100, stats.mem_used_pct || 0));
  const diskPct = parseDiskPct(stats.disk_summary || "");
  const heapPct = Math.min(100, ((stats.go_heap_mb || 0) / 128) * 100);
  const uptimePct = stats.daemon_uptime_secs > 0 ? 100 : 0;

  return (
    <section className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 bg-[#090c12]">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-100 truncate">
                Pixel 7 Pro · Termux + Go tsnet
              </h2>
              <p className="text-xs font-mono text-slate-500 truncate">
                {stats.service || "harness-phone"} · {stats.os || "--"}/
                {stats.arch || "--"} · {stats.kernel || "--"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void refreshTelemetry();
              void refreshHealth();
              notify("Telemetry refreshed");
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#141b26] hover:bg-[#1c2636] border border-[#243042] text-xs text-slate-200 cursor-pointer transition shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {/* 4 Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* 1. Memory */}
          <div className="p-4 rounded-xl bg-[#0e141e] border border-[#1d2635] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] uppercase tracking-wider text-slate-500">
                Memory (12GB LPDDR5)
              </span>
              <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            </div>
            <div className="text-2xl font-mono font-semibold text-slate-100 tabular-nums">
              {memPct.toFixed(1)}%
            </div>
            <SegmentedBar
              pct={memPct}
              activeClass="bg-gradient-to-r from-sky-500 to-indigo-400"
            />
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              {stats.mem_available_mb} MB avail / {stats.mem_total_mb} MB total
            </div>
          </div>

          {/* 2. Storage & SQLite */}
          <div className="p-4 rounded-xl bg-[#0e141e] border border-[#1d2635] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] uppercase tracking-wider text-slate-500">
                Storage &amp; SQLite
              </span>
              <HardDrive className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            </div>
            <div className="text-xl font-mono font-semibold text-slate-100 tabular-nums truncate">
              {stats.disk_summary || "--"}
            </div>
            <SegmentedBar pct={diskPct} activeClass="bg-violet-400" />
            <div className="text-[11px] font-mono text-slate-400 tabular-nums flex items-center gap-1.5">
              <Database className="w-3 h-3 text-slate-500 shrink-0" />
              <span>
                {stats.db_size_kb} KB DB · {stats.run_count} runs
              </span>
            </div>
          </div>

          {/* 3. Go tsnet Runtime */}
          <div className="p-4 rounded-xl bg-[#0e141e] border border-[#1d2635] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] uppercase tracking-wider text-slate-500">
                Go tsnet Runtime
              </span>
              <Server className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            </div>
            <div className="text-2xl font-mono font-semibold text-emerald-400 tabular-nums">
              {(stats.go_heap_mb || 0).toFixed(1)} MB
            </div>
            <SegmentedBar pct={heapPct} activeClass="bg-emerald-400" />
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              {stats.goroutines} goroutines · {stats.active_runs} active
            </div>
          </div>

          {/* 4. System & Uptime */}
          <div className="p-4 rounded-xl bg-[#0e141e] border border-[#1d2635] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] uppercase tracking-wider text-slate-500">
                System &amp; Uptime
              </span>
              <Activity className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            </div>
            <div className="text-2xl font-mono font-semibold text-slate-100 tabular-nums">
              {formatUptime(stats.daemon_uptime_secs)}
            </div>
            <SegmentedBar pct={uptimePct} activeClass="bg-amber-400" />
            <div className="text-[11px] font-mono text-slate-400 truncate">
              {stats.service || "harness-phone"} · {stats.os || "--"}/
              {stats.arch || "--"} · {stats.kernel || "--"}
            </div>
          </div>
        </div>

        {/* One-Click Phone Diagnostics */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            One-Click Phone Diagnostics
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {DIAGNOSTICS.map((diag) => (
              <button
                key={diag.cmd}
                type="button"
                onClick={() => {
                  void launchShell(diag.cmd);
                  setView("mission_control");
                  notify(`Running: ${diag.label}`);
                }}
                className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-lg bg-[#0d121a] hover:bg-[#131b28] border border-[#1f2937] hover:border-sky-500/40 text-left cursor-pointer transition"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-200">
                    {diag.label}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                    {diag.cmd}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {diag.description}
                  </div>
                </div>
                <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
