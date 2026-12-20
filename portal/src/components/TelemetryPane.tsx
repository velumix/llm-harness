import { RefreshCw, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { useApp } from "../store";
import { formatUptime, shortTime } from "../types";
import { ProgressBar, Skeleton, Spinner } from "./ui/motion";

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

const PRESS_TRANSITION =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

type SubsystemTone = "error" | "warning" | "muted" | "success";

interface SubsystemRow {
  name: string;
  detail: string;
  tone: SubsystemTone;
  status: string;
}

const SEVERITY_ORDER: Record<SubsystemTone, number> = {
  error: 0,
  warning: 1,
  muted: 2,
  success: 3,
};

function subsystemCue(tone: SubsystemTone): { symbol: string; cls: string } {
  switch (tone) {
    case "error":
      return { symbol: "×", cls: "text-error" };
    case "warning":
      return { symbol: "▲", cls: "text-warning" };
    case "success":
      return { symbol: "✓", cls: "text-success" };
    default:
      return { symbol: "□", cls: "text-ink-secondary" };
  }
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

  const hasStats =
    stats.daemon_uptime_secs > 0 ||
    stats.mem_total_mb > 0 ||
    stats.go_heap_mb > 0 ||
    stats.db_size_kb > 0 ||
    Boolean(stats.disk_summary);

  const hasMemory = stats.mem_total_mb > 0 || stats.mem_used_pct > 0;
  const memPct = Math.max(0, Math.min(100, stats.mem_used_pct || 0));
  const isInitialLoading = !hasStats && !healthErr && refreshing;

  const [lastReadingIso, setLastReadingIso] = useState<string | null>(() =>
    hasStats || health?.ok ? new Date().toISOString() : null,
  );

  useEffect(() => {
    if (!healthErr && (hasStats || health?.ok)) {
      setLastReadingIso(new Date().toISOString());
    }
  }, [
    hasStats,
    health?.ok,
    healthErr,
    stats.daemon_uptime_secs,
    stats.go_heap_mb,
    stats.mem_used_pct,
  ]);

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

  const rawSubsystems: SubsystemRow[] = [
    {
      name: "Tailscale Daemon",
      detail: `${health?.service || stats.service || "harness-phone"} · ${
        health?.user || (healthErr ? "unreachable" : "connecting")
      }`,
      tone: health?.ok ? "success" : healthErr ? "error" : "muted",
      status: health?.ok ? "online" : healthErr ? "offline" : "connecting",
    },
    {
      name: "Kernel & Arch",
      detail:
        stats.os || stats.arch || stats.kernel
          ? `${stats.os || "Unavailable"}/${stats.arch || "Unavailable"} · ${
              stats.kernel || "Unavailable"
            }`
          : "Unavailable",
      tone: stats.daemon_uptime_secs > 0 ? "success" : "muted",
      status: stats.daemon_uptime_secs > 0 ? "active" : "unavailable",
    },
    {
      name: "SQLite Store",
      detail: hasStats
        ? `${stats.db_size_kb} KB · ${stats.run_count} runs`
        : "Unavailable",
      tone:
        health?.db_ok === false
          ? "error"
          : hasStats || health?.ok
            ? "success"
            : "muted",
      status:
        health?.db_ok === false
          ? "failed"
          : hasStats || health?.ok
            ? "ready"
            : "unavailable",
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

  const subsystemRows = [...rawSubsystems].sort(
    (a, b) => SEVERITY_ORDER[a.tone] - SEVERITY_ORDER[b.tone],
  );
  const failingSubsystems = subsystemRows.filter(
    (row) => row.tone === "error" || row.tone === "warning",
  );

  const reachability = healthErr
    ? { symbol: "▲", label: "Offline", cls: "text-warning" }
    : health?.ok
      ? { symbol: "✓", label: "Online", cls: "text-success" }
      : { symbol: "□", label: "Connecting", cls: "text-ink-secondary" };

  return (
    <section
      aria-label="System Telemetry"
      className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4 sm:py-6 bg-canvas"
    >
      <div className="max-w-4xl space-y-6">
        {/* Header: Reachability, Last Successful Reading & Refresh */}
        <header className="pb-4 border-b border-border flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="text-title text-ink break-words">
              Pixel 7 Pro · Termux + Go tsnet
            </h2>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono text-meta tabular-nums">
              <span
                className={`inline-flex items-center gap-1 font-semibold ${reachability.cls}`}
              >
                <span aria-hidden="true">{reachability.symbol}</span>
                <span>{reachability.label}</span>
              </span>
              <span className="text-ink-secondary">
                {health?.service || stats.service || "harness-phone"}
              </span>
              {stats.os || stats.arch || stats.kernel ? (
                <span className="text-ink-muted">
                  {stats.os || "Unavailable"}/{stats.arch || "Unavailable"} ·{" "}
                  {stats.kernel || "Unavailable"}
                </span>
              ) : (
                <span className="text-ink-muted">Host info Unavailable</span>
              )}
              {lastReadingIso && (
                <span title={lastReadingIso} className="text-ink-muted">
                  Last reading {shortTime(lastReadingIso)}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={refreshing}
            aria-busy={refreshing}
            onClick={() => {
              void handleRefresh();
            }}
            className={`min-h-11 px-4 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed border border-border-bright text-action text-ink inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${PRESS_TRANSITION}`}
          >
            {refreshing ? (
              <Spinner data-icon="inline-start" size="sm" />
            ) : (
              <RefreshCw
                data-icon="inline-start"
                className="w-[18px] h-[18px] shrink-0"
                aria-hidden="true"
              />
            )}
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </header>

        {/* Persistent Daemon Health Error Notice */}
        {healthErr && (
          <div
            role="alert"
            className="border-l-[3px] border-l-error border-y border-r border-border bg-surface px-3 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-mono text-meta font-semibold text-error">
                <span aria-hidden="true">× </span>
                <span>Daemon telemetry unreachable</span>
              </div>
              <p className="font-mono text-log text-ink break-words">
                {healthErr}
              </p>
            </div>
            <button
              type="button"
              disabled={refreshing}
              aria-busy={refreshing}
              onClick={() => {
                void handleRefresh();
              }}
              className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted border border-border-bright text-action text-ink inline-flex items-center gap-1 cursor-pointer shrink-0 ${PRESS_TRANSITION}`}
            >
              {refreshing ? (
                <Spinner data-icon="inline-start" size="xs" />
              ) : (
                <RotateCcw
                  className="w-[18px] h-[18px] shrink-0"
                  aria-hidden="true"
                />
              )}
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Failing / Degraded Subsystems Surfaced First */}
        {failingSubsystems.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-section text-ink">Subsystems needing attention</h3>
            <div className="border-y border-border divide-y divide-border">
              {failingSubsystems.map((row) => {
                const cue = subsystemCue(row.tone);
                return (
                  <div
                    key={row.name}
                    className={`border-l-[3px] pl-3 py-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 bg-surface pr-3 ${
                      row.tone === "error"
                        ? "border-l-error"
                        : "border-l-warning"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-action text-ink">{row.name}</div>
                      <div className="font-mono text-meta text-ink-secondary break-words">
                        {row.detail}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-meta font-semibold shrink-0 ${cue.cls}`}
                    >
                      <span aria-hidden="true">{cue.symbol}</span>
                      <span>{row.status}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Single Definition List of Readings */}
        <div className="space-y-2" aria-busy={isInitialLoading || undefined}>
          <h3 className="text-section text-ink">Readings</h3>
          <dl className="border-y border-border divide-y divide-border">
            {/* Memory — measured bar + right-aligned percentage & MB */}
            <div className="py-3 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <dt className="text-action text-ink-secondary">Memory</dt>
                <dd className="ml-auto text-right font-mono text-log text-ink tabular-nums">
                  {isInitialLoading ? (
                    <Skeleton variant="text" className="h-5 w-20" />
                  ) : hasMemory ? (
                    <span className="inline-flex flex-wrap items-baseline justify-end gap-x-3">
                      <span className="font-semibold text-ink">
                        {memPct.toFixed(1)}%
                      </span>
                      <span className="text-meta text-ink-muted">
                        {stats.mem_available_mb} MB avail / {stats.mem_total_mb}{" "}
                        MB total
                      </span>
                    </span>
                  ) : (
                    <span className="text-ink-muted">Unavailable</span>
                  )}
                </dd>
              </div>
              {hasMemory && !isInitialLoading && (
                <ProgressBar
                  value={memPct}
                  tone="auto"
                  size="sm"
                  label="System memory usage"
                  className="rounded-none bg-surface-hover"
                  indicatorClassName="rounded-none"
                />
              )}
            </div>

            {/* Disk */}
            <div className="py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <dt className="text-action text-ink-secondary">Disk</dt>
              <dd className="ml-auto text-right font-mono text-log text-ink tabular-nums">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-5 w-28" />
                ) : stats.disk_summary ? (
                  stats.disk_summary
                ) : (
                  <span className="text-ink-muted">Unavailable</span>
                )}
              </dd>
            </div>

            {/* SQLite */}
            <div className="py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <dt className="text-action text-ink-secondary">SQLite</dt>
              <dd className="ml-auto text-right font-mono text-log text-ink tabular-nums">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-5 w-28" />
                ) : hasStats ? (
                  <span>
                    {stats.db_size_kb} KB{" "}
                    <span className="text-meta text-ink-muted">
                      · {stats.run_count} runs
                    </span>
                  </span>
                ) : (
                  <span className="text-ink-muted">Unavailable</span>
                )}
              </dd>
            </div>

            {/* Go Heap */}
            <div className="py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <dt className="text-action text-ink-secondary">Go heap</dt>
              <dd className="ml-auto text-right font-mono text-log text-ink tabular-nums">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-5 w-20" />
                ) : hasStats ? (
                  <span>{(stats.go_heap_mb || 0).toFixed(1)} MB</span>
                ) : (
                  <span className="text-ink-muted">Unavailable</span>
                )}
              </dd>
            </div>

            {/* Goroutines */}
            <div className="py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <dt className="text-action text-ink-secondary">Goroutines</dt>
              <dd className="ml-auto text-right font-mono text-log text-ink tabular-nums">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-5 w-24" />
                ) : hasStats ? (
                  <span>
                    {stats.goroutines} goroutines{" "}
                    <span className="text-meta text-ink-muted">
                      · {stats.active_runs} active
                    </span>
                  </span>
                ) : (
                  <span className="text-ink-muted">Unavailable</span>
                )}
              </dd>
            </div>

            {/* Uptime */}
            <div className="py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <dt className="text-action text-ink-secondary">Uptime</dt>
              <dd className="ml-auto text-right font-mono text-log text-ink tabular-nums">
                {isInitialLoading ? (
                  <Skeleton variant="text" className="h-5 w-20" />
                ) : stats.daemon_uptime_secs > 0 ? (
                  formatUptime(stats.daemon_uptime_secs)
                ) : (
                  <span className="text-ink-muted">Unavailable</span>
                )}
              </dd>
            </div>
          </dl>
        </div>

        {/* Host & Subsystems Table (failing first; detail stacked under name on phones) */}
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-section text-ink">Subsystems</h3>
            <span className="font-mono text-meta text-ink-muted tabular-nums">
              {subsystemRows.length} checks
            </span>
          </div>
          <div className="border-y border-border">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-surface">
                  <th
                    scope="col"
                    className="py-2 pr-3 pl-2 font-mono text-meta font-semibold text-ink-muted"
                  >
                    Subsystem
                  </th>
                  <th
                    scope="col"
                    className="hidden sm:table-cell py-2 px-3 font-mono text-meta font-semibold text-ink-muted"
                  >
                    Detail
                  </th>
                  <th
                    scope="col"
                    className="py-2 pl-3 pr-2 font-mono text-meta font-semibold text-ink-muted text-right"
                  >
                    State
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {subsystemRows.map((row) => {
                  const cue = subsystemCue(row.tone);
                  return (
                    <tr key={row.name}>
                      <td className="py-2.5 pr-3 pl-2 align-top">
                        <div className="text-action text-ink">{row.name}</div>
                        <div className="sm:hidden mt-0.5 font-mono text-meta text-ink-secondary break-words">
                          {row.detail}
                        </div>
                      </td>
                      <td className="hidden sm:table-cell py-2.5 px-3 align-top font-mono text-log text-ink-secondary tabular-nums break-words">
                        {row.detail}
                      </td>
                      <td className="py-2.5 pl-3 pr-2 align-top text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-meta font-semibold ${cue.cls}`}
                        >
                          <span aria-hidden="true">{cue.symbol}</span>
                          <span>{row.status}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Ruled Diagnostic Actions */}
        <div className="space-y-2">
          <h3 className="text-section text-ink">Diagnostics</h3>
          <div className="border-y border-border divide-y divide-border">
            {DIAGNOSTICS.map((diag) => (
              <button
                key={diag.cmd}
                type="button"
                onClick={() => {
                  void launchShell(diag.cmd);
                  setView("mission_control");
                  notify(`Running: ${diag.label}`);
                }}
                className={`min-h-12 w-full py-3 px-2 bg-canvas hover:bg-surface-hover active:bg-surface-active text-left flex items-center justify-between gap-3 rounded-none cursor-pointer ${PRESS_TRANSITION}`}
              >
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-action text-ink">
                    {diag.label}
                  </span>
                  <span className="block font-mono text-log text-ink-secondary break-all sm:break-words">
                    {diag.cmd}
                  </span>
                  <span className="block text-meta text-ink-muted">
                    {diag.description}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="min-h-11 px-3 rounded-sm border border-border-bright bg-surface text-action text-ink inline-flex items-center shrink-0"
                >
                  Run
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
