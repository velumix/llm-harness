import {
  Activity,
  AlertTriangle,
  Cpu,
  Database,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Server,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import { useApp } from "../store";
import { formatUptime } from "../types";
import { ProgressBar, RingProgress, Skeleton, Spinner } from "./ui/motion";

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

const BTN_MOTION =
  "transition-[background-color,border-color,color,opacity,transform,scale] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none motion-safe:active:scale-[0.98] disabled:active:scale-100";

const DIAG_CARD_MOTION =
  "transition-[background-color,border-color,color,opacity,transform,scale] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none motion-safe:active:scale-[0.99]";

function StatusBadge({
  tone,
  label,
  pulse = false,
}: {
  tone: "success" | "warning" | "error" | "muted";
  label: string;
  pulse?: boolean;
}) {
  const toneCls =
    tone === "success"
      ? "border-success/30 bg-success/10 text-success"
      : tone === "warning"
        ? "border-warning/35 bg-warning/10 text-warning"
        : tone === "error"
          ? "border-error/35 bg-error/10 text-error"
          : "border-border-subtle bg-sunken text-ink-muted";

  const dotCls =
    tone === "success"
      ? "bg-success"
      : tone === "warning"
        ? "bg-warning"
        : tone === "error"
          ? "bg-error"
          : "bg-ink-muted";

  return (
    <span
      data-slot="badge"
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-mono leading-tight whitespace-nowrap ${toneCls}`}
    >
      <span
        aria-hidden="true"
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls} ${
          pulse ? "motion-safe:animate-status-pulse" : ""
        }`}
      />
      <span>{label}</span>
    </span>
  );
}

function parseDiskPct(diskSummary: string): number {
  const match = diskSummary.match(/(\d+(?:\.\d+)?)%/);
  if (!match) return 0;
  const val = Number(match[1]);
  return Number.isFinite(val) ? val : 0;
}

export function TelemetryPane() {
  const {
    health,
    healthErr,
    stats,
    pluginsInfo,
    antigravityAuth,
    refreshTelemetry,
    refreshHealth,
    launchShell,
    setView,
    notify,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);

  const memPct = Math.max(0, Math.min(100, stats.mem_used_pct || 0));
  const hasMemorySplit = (stats.mem_total_mb || 0) > 0;
  const diskPct = parseDiskPct(stats.disk_summary || "");
  const heapPct = Math.min(100, ((stats.go_heap_mb || 0) / 128) * 100);
  const uptimePct = stats.daemon_uptime_secs > 0 ? 100 : 0;

  const heapTone =
    heapPct >= 90 ? "error" : heapPct >= 75 ? "warning" : "success";
  const isInitialLoading =
    stats.daemon_uptime_secs === 0 && !healthErr && refreshing;

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([refreshTelemetry(), refreshHealth()]);
      notify("Telemetry refreshed");
    } finally {
      setRefreshing(false);
    }
  };

  const subsystemRows: {
    name: string;
    detail: string;
    tone: "success" | "warning" | "error" | "muted";
    status: string;
    pulse?: boolean;
  }[] = [
    {
      name: "Tailscale Daemon",
      detail: `${health?.service || stats.service || "harness-phone"} · ${
        health?.user || (healthErr ? "unreachable" : "connecting")
      }`,
      tone: health?.ok ? "success" : healthErr ? "error" : "muted",
      status: health?.ok ? "online" : healthErr ? "error" : "connecting",
      pulse: Boolean(health?.ok),
    },
    {
      name: "Kernel & Arch",
      detail: `${stats.os || "--"}/${stats.arch || "--"} · ${stats.kernel || "--"}`,
      tone: uptimePct > 0 ? "success" : "muted",
      status: uptimePct > 0 ? "active" : "idle",
    },
    {
      name: "SQLite Store",
      detail: `${stats.db_size_kb} KB · ${stats.run_count} runs`,
      tone: health?.db_ok === false ? "error" : "success",
      status: health?.db_ok === false ? "error" : "ready",
    },
    {
      name: "Python Plugins",
      detail: `${
        pluginsInfo.python_installed
          ? pluginsInfo.python_version || "python3"
          : "python3 missing"
      } · ${pluginsInfo.plugins.length} plugins`,
      tone: pluginsInfo.python_installed ? "success" : "warning",
      status: pluginsInfo.python_installed ? "ready" : "missing",
    },
    {
      name: "Google Antigravity",
      detail: `${antigravityAuth.version ? `v${antigravityAuth.version}` : "cli"} · ${
        antigravityAuth.signed_in
          ? "signed in"
          : antigravityAuth.installed
            ? "signed out"
            : "not installed"
      }`,
      tone: antigravityAuth.signed_in
        ? "success"
        : antigravityAuth.installed
          ? "muted"
          : "warning",
      status: antigravityAuth.signed_in
        ? "connected"
        : antigravityAuth.installed
          ? "standby"
          : "unavailable",
    },
  ];

  return (
    <section
      aria-label="System Telemetry"
      className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 bg-canvas"
    >
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-surface-raised border border-border flex items-center justify-center text-ink shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="label-display text-lg font-medium text-ink truncate">
                Pixel 7 Pro · Termux + Go tsnet
              </h2>
              <p className="text-xs font-mono text-ink-muted truncate">
                {stats.service || "harness-phone"} · {stats.os || "--"}/
                {stats.arch || "--"} · {stats.kernel || "--"}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={refreshing}
            aria-busy={refreshing}
            onClick={() => {
              void handleRefresh();
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-55 disabled:pointer-events-none border border-border hover:border-border-bright focus-visible:border-border-bright text-xs text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer shrink-0 ${BTN_MOTION}`}
          >
            {refreshing ? (
              <Spinner data-icon="inline-start" size="sm" />
            ) : (
              <RefreshCw data-icon="inline-start" className="w-3.5 h-3.5" />
            )}
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>

        {/* Persistent Daemon Health Error Notice */}
        {healthErr && (
          <div
            role="alert"
            data-slot="card"
            className="ui-enter-notice rounded-lg bg-error/10 border border-error/35 px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-error shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <div className="label-display text-[11px] font-medium text-error">
                  Daemon Telemetry Unreachable
                </div>
                <p className="text-xs font-mono text-ink-secondary break-words">
                  {healthErr}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={refreshing}
              aria-busy={refreshing}
              onClick={() => {
                void handleRefresh();
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-55 disabled:pointer-events-none border border-border hover:border-border-bright focus-visible:border-border-bright text-xs text-ink cursor-pointer shrink-0 ${BTN_MOTION}`}
            >
              {refreshing ? (
                <Spinner data-icon="inline-start" size="xs" />
              ) : (
                <RotateCcw className="w-3 h-3" />
              )}
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* 4 Metric Stat Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* 1. System Memory — compositor ProgressBar + RingProgress with >=75 warning / >=90 error */}
          <article
            data-slot="card"
            className="ui-enter-fade rounded-lg bg-surface border border-border flex flex-col justify-between overflow-hidden"
          >
            <div data-slot="card-header" className="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
              <span
                data-slot="card-title"
                className="label-display text-[11px] font-medium text-ink-muted"
              >
                System Memory
              </span>
              <Cpu className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
            </div>
            <div
              data-slot="card-content"
              aria-busy={isInitialLoading || undefined}
              className="px-4 py-2 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-7 w-20" />
                ) : (
                  <div className="text-2xl font-mono font-semibold text-ink tabular-nums min-w-[6ch]">
                    {memPct.toFixed(1)}%
                  </div>
                )}
                <RingProgress
                  value={isInitialLoading ? null : memPct}
                  size={40}
                  strokeWidth={3.5}
                  tone="auto"
                />
              </div>
              <ProgressBar
                value={isInitialLoading ? null : memPct}
                tone="auto"
                size="sm"
                label="System memory usage"
                trackClassName={
                  hasMemorySplit ? "bg-series-output/35" : undefined
                }
              />
            </div>
            <div
              data-slot="card-footer"
              className="px-4 py-2.5 border-t border-border-subtle bg-sunken/40 text-[11px] font-mono text-ink-secondary tabular-nums"
            >
              <span className={hasMemorySplit ? "text-series-output" : undefined}>
                {stats.mem_available_mb} MB avail
              </span>{" "}
              / {stats.mem_total_mb} MB total
            </div>
          </article>

          {/* 2. Storage & SQLite — auto escalation >=75 warning / >=90 error */}
          <article
            data-slot="card"
            className="ui-enter-fade rounded-lg bg-surface border border-border flex flex-col justify-between overflow-hidden"
          >
            <div data-slot="card-header" className="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
              <span
                data-slot="card-title"
                className="label-display text-[11px] font-medium text-ink-muted"
              >
                Storage &amp; SQLite
              </span>
              <HardDrive className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
            </div>
            <div
              data-slot="card-content"
              aria-busy={isInitialLoading || undefined}
              className="px-4 py-2 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-7 w-24" />
                ) : (
                  <div className="text-xl font-mono font-semibold text-ink tabular-nums min-w-0 flex-1 truncate">
                    {stats.disk_summary || "--"}
                  </div>
                )}
                <RingProgress
                  value={isInitialLoading ? null : diskPct}
                  size={40}
                  strokeWidth={3.5}
                  tone="auto"
                />
              </div>
              <ProgressBar
                value={isInitialLoading ? null : diskPct}
                tone="auto"
                size="sm"
                label="Storage utilization"
              />
            </div>
            <div
              data-slot="card-footer"
              className="px-4 py-2.5 border-t border-border-subtle bg-sunken/40 text-[11px] font-mono text-ink-secondary tabular-nums flex items-center gap-1.5"
            >
              <Database className="w-3 h-3 text-ink-muted shrink-0" />
              <span className="truncate">
                {stats.db_size_kb} KB DB · {stats.run_count} runs
              </span>
            </div>
          </article>

          {/* 3. Go tsnet Runtime — emerald default with >=75 warning / >=90 error escalation */}
          <article
            data-slot="card"
            className="ui-enter-fade rounded-lg bg-surface border border-border flex flex-col justify-between overflow-hidden"
          >
            <div data-slot="card-header" className="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
              <span
                data-slot="card-title"
                className="label-display text-[11px] font-medium text-ink-muted"
              >
                Go tsnet Runtime
              </span>
              <Server className="w-3.5 h-3.5 text-series-output shrink-0" />
            </div>
            <div
              data-slot="card-content"
              aria-busy={isInitialLoading || undefined}
              className="px-4 py-2 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-7 w-20" />
                ) : (
                  <div className="text-2xl font-mono font-semibold text-ink tabular-nums min-w-[7ch]">
                    {(stats.go_heap_mb || 0).toFixed(1)} MB
                  </div>
                )}
                <RingProgress
                  value={isInitialLoading ? null : heapPct}
                  size={40}
                  strokeWidth={3.5}
                  tone={heapTone}
                />
              </div>
              <ProgressBar
                value={isInitialLoading ? null : heapPct}
                tone={heapTone}
                size="sm"
                label="Go runtime heap usage"
              />
            </div>
            <div
              data-slot="card-footer"
              className="px-4 py-2.5 border-t border-border-subtle bg-sunken/40 text-[11px] font-mono text-ink-secondary tabular-nums"
            >
              <span className="inline-block min-w-[2ch]">{stats.goroutines}</span> goroutines ·{" "}
              <span
                className={
                  stats.active_runs > 0 ? "text-series-output" : undefined
                }
              >
                {stats.active_runs} active
              </span>
            </div>
          </article>

          {/* 4. System & Uptime — emerald positive/online indicator */}
          <article
            data-slot="card"
            className="ui-enter-fade rounded-lg bg-surface border border-border flex flex-col justify-between overflow-hidden"
          >
            <div data-slot="card-header" className="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
              <span
                data-slot="card-title"
                className="label-display text-[11px] font-medium text-ink-muted"
              >
                System &amp; Uptime
              </span>
              <Activity
                className={`w-3.5 h-3.5 shrink-0 ${
                  uptimePct > 0 ? "text-series-output" : "text-ink-muted"
                }`}
              />
            </div>
            <div
              data-slot="card-content"
              aria-busy={isInitialLoading || undefined}
              className="px-4 py-2 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-7 w-20" />
                ) : (
                  <div className="text-2xl font-mono font-semibold text-ink tabular-nums min-w-[6ch]">
                    {formatUptime(stats.daemon_uptime_secs)}
                  </div>
                )}
                <RingProgress
                  value={isInitialLoading ? null : uptimePct}
                  size={40}
                  strokeWidth={3.5}
                  tone="success"
                />
              </div>
              <ProgressBar
                value={isInitialLoading ? null : uptimePct}
                tone="success"
                size="sm"
                label="Daemon uptime availability"
              />
            </div>
            <div
              data-slot="card-footer"
              className="px-4 py-2.5 border-t border-border-subtle bg-sunken/40 text-[11px] font-mono text-ink-secondary truncate"
            >
              {stats.service || "harness-phone"} · {stats.os || "--"}/
              {stats.arch || "--"} · {stats.kernel || "--"}
            </div>
          </article>
        </div>

        {/* Host & Subsystems Structured Table Card */}
        <div
          data-slot="card"
          className="ui-enter-fade rounded-lg bg-surface border border-border overflow-hidden"
        >
          <div
            data-slot="card-header"
            className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-2"
          >
            <h3
              data-slot="card-title"
              className="label-display text-xs font-medium text-ink-secondary"
            >
              Host &amp; Subsystems
            </h3>
            <span className="text-[11px] font-mono text-ink-muted tabular-nums">
              {subsystemRows.length} checks
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border-subtle bg-sunken/50">
                  <th
                    scope="col"
                    className="label-display px-4 py-2 text-[10px] font-medium text-ink-muted"
                  >
                    Subsystem
                  </th>
                  <th
                    scope="col"
                    className="label-display px-4 py-2 text-[10px] font-medium text-ink-muted"
                  >
                    Live Detail
                  </th>
                  <th
                    scope="col"
                    className="label-display px-4 py-2 text-[10px] font-medium text-ink-muted text-right"
                  >
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {subsystemRows.map((row) => (
                  <tr
                    key={row.name}
                    className="hover:bg-surface-hover/50 transition-colors duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none"
                  >
                    <td className="px-4 py-2.5 text-xs font-medium text-ink whitespace-nowrap">
                      {row.name}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-mono text-ink-secondary tabular-nums max-w-md truncate">
                      {row.detail}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <StatusBadge
                        tone={row.tone}
                        label={row.status}
                        pulse={row.pulse}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* One-Click Phone Diagnostics */}
        <div className="space-y-2.5">
          <h3 className="label-display text-xs font-medium text-ink-muted">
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
                className={`group flex items-center justify-between gap-3 px-3.5 py-3 rounded-lg bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover border border-border hover:border-border-bright focus-visible:border-border-bright text-left cursor-pointer ${DIAG_CARD_MOTION}`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-medium text-ink">
                    {diag.label}
                  </div>
                  <div className="inline-block max-w-full truncate px-1.5 py-0.5 rounded-sm bg-sunken border border-border-subtle text-[11px] font-mono text-ink-secondary">
                    {diag.cmd}
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    {diag.description}
                  </div>
                </div>
                <Terminal className="w-3.5 h-3.5 text-ink-muted group-hover:text-series-output group-focus-visible:text-series-output shrink-0 transition-colors duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
