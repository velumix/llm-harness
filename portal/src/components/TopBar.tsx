import { Command, PanelLeft, RefreshCw, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useApp } from "../store";
import { ProgressBar, Spinner } from "./ui/motion";

function parseDiskUsedPct(summary: string | undefined): number | null {
  if (!summary) return null;
  const match = /(\d+(?:\.\d+)?)%/.exec(summary);
  if (!match) return null;
  const pct = Number(match[1]);
  return Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null;
}

const TOPBAR_BTN_MOTION =
  "transition-[background-color,border-color,color,opacity,transform,scale] duration-150 active:duration-100 ease-standard enabled:motion-safe:active:scale-[0.97] motion-reduce:transition-none";

export function TopBar() {
  const {
    health,
    healthErr,
    stats,
    baseUrl,
    sidebarOpen,
    setSidebarOpen,
    antigravityAuth,
    authModalBusy,
    setView,
    setPaletteOpen,
    setSettingsOpen,
    syncAll,
    refreshAntigravityAuth,
    refreshSettings,
    startOneClickGoogleLogin,
    notify,
  } = useApp();

  const [draftUrl, setDraftUrl] = useState(baseUrl);
  const [syncing, setSyncing] = useState(false);
  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraftUrl(baseUrl);
  }, [baseUrl]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  const connected = Boolean(health?.ok);
  const userLabel = health
    ? `${health.service} · ${health.user}`
    : healthErr
      ? "tailscale unreachable"
      : "connecting...";

  const memPct = Math.max(0, Math.min(100, stats.mem_used_pct || 0));
  const memTextTone =
    memPct >= 90 ? "text-error" : memPct >= 75 ? "text-warning" : "text-ink";
  const diskPct = parseDiskUsedPct(stats.disk_summary);
  const diskTextTone =
    diskPct !== null && diskPct >= 90
      ? "text-error"
      : diskPct !== null && diskPct >= 75
        ? "text-warning"
        : "text-ink";
  const isUrlDirty = draftUrl.trim() !== baseUrl.trim();
  const authPending = !antigravityAuth.signed_in && authModalBusy;

  const handleCommitUrl = () => {
    setSyncing(true);
    syncAll(draftUrl);
    notify("Synced with Pixel 7 Pro");
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      setSyncing(false);
      syncTimerRef.current = null;
    }, 350);
  };

  return (
    <header className="h-12 shrink-0 bg-canvas border-b border-border px-2.5 sm:px-3 flex items-center justify-between gap-2 sm:gap-3 select-none overflow-hidden">
      {/* Left: Mobile Sidebar Toggle + Brand + Tailscale Connection Badge */}
      <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial">
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          aria-label={sidebarOpen ? "Close job queue sidebar" : "Open job queue sidebar"}
          aria-expanded={sidebarOpen}
          title="Toggle Job Queue Sidebar (Ctrl+B)"
          className={`md:hidden h-8 w-8 flex items-center justify-center rounded-md bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active border border-border hover:border-border-bright focus-visible:border-border-bright text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer shrink-0 ${TOPBAR_BTN_MOTION}`}
        >
          <PanelLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <div className="w-6 h-6 rounded-sm bg-surface-raised border border-border border-l-2 border-l-accent flex items-center justify-center font-display text-[11px] font-semibold uppercase tracking-[0.06em] text-ink">
            LH
          </div>
          <span className="font-display font-semibold text-sm uppercase tracking-[0.1em] leading-none text-ink hidden sm:inline">
            LLM Harness
          </span>
        </div>

        <div className="h-4 w-px bg-border-subtle hidden sm:block shrink-0" aria-hidden="true" />

        <div
          role="status"
          aria-label={`Tailscale status: ${userLabel}`}
          title={healthErr ? `Tailscale unreachable: ${healthErr}` : userLabel}
          className={`inline-flex items-center gap-1.5 h-6 px-2 sm:px-2.5 rounded-full border text-[11px] font-mono min-w-0 max-w-[135px] sm:max-w-[230px] lg:max-w-xs transition-colors duration-150 motion-reduce:transition-none ${
            connected
              ? "border-success/30 bg-surface-raised text-ink"
              : healthErr
                ? "border-error/40 bg-error/10 text-error"
                : "border-border bg-surface text-ink-secondary"
          }`}
        >
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              connected
                ? "bg-success motion-safe:animate-status-pulse"
                : healthErr
                  ? "bg-error"
                  : "bg-ink-muted"
            }`}
          />
          <span className="truncate">{userLabel}</span>
        </div>
      </div>

      {/* Center: Live Pixel 7 Pro Telemetry Strip */}
      <button
        type="button"
        onClick={() => setView("telemetry")}
        aria-label="Open Pixel 7 Pro Telemetry"
        title="Open Pixel 7 Pro Telemetry"
        className={`hidden xl:flex items-center gap-2.5 h-7 px-2.5 rounded-md bg-sunken border border-border hover:border-border-bright focus-visible:border-border-bright hover:bg-surface focus-visible:bg-surface active:bg-surface-active text-[11px] font-mono text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer shrink-0 tabular-nums ${TOPBAR_BTN_MOTION}`}
      >
        <div className="flex items-center gap-1.5">
          <span>RAM</span>
          <ProgressBar
            value={memPct}
            tone="auto"
            size="sm"
            label="Pixel 7 Pro memory usage"
            className="w-14"
          />
          <span className={`w-8 text-right tabular-nums ${memTextTone}`}>
            {memPct.toFixed(0)}%
          </span>
        </div>
        <span className="h-3 w-px bg-border-subtle shrink-0" aria-hidden="true" />
        <div className="flex items-center gap-1.5 shrink-0">
          <span>Disk</span>
          {diskPct !== null && (
            <ProgressBar
              value={diskPct}
              tone="auto"
              size="sm"
              label="Pixel 7 Pro disk usage"
              className="w-10"
            />
          )}
          <strong className={`font-medium tabular-nums whitespace-nowrap shrink-0 ${diskTextTone}`}>
            {stats.disk_summary || "--"}
          </strong>
        </div>
        <span className="h-3 w-px bg-border-subtle shrink-0" aria-hidden="true" />
        <span>
          Heap{" "}
          <strong className="text-ink font-medium tabular-nums">
            {(stats.go_heap_mb || 0).toFixed(1)}MB
          </strong>
        </span>
        <span className="h-3 w-px bg-border-subtle shrink-0" aria-hidden="true" />
        <span>
          Active{" "}
          <strong
            className={
              stats.active_runs > 0
                ? "text-accent font-semibold tabular-nums"
                : "text-ink font-medium tabular-nums"
            }
          >
            {stats.active_runs}
          </strong>
        </span>
      </button>

      {/* Right: Daemon URL + Google OAuth + Palette + Sync + Settings */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="hidden md:flex relative items-center">
          <input
            type="url"
            aria-label="Daemon URL"
            data-dirty={isUrlDirty ? "true" : undefined}
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleCommitUrl();
              }
            }}
            className={`w-52 lg:w-72 h-7 border focus:border-accent focus:outline-none rounded-md pl-2.5 text-[11px] font-mono text-ink placeholder:text-ink-muted transition-[background-color,border-color,color] duration-150 ease-standard motion-reduce:transition-none ${
              isUrlDirty
                ? "pr-16 bg-warning/[0.06] border-warning/70 hover:border-warning focus-visible:border-warning"
                : "pr-2.5 bg-sunken border-border hover:border-border-bright focus-visible:border-border-bright"
            }`}
            placeholder="https://harness-phone.<tailnet>.ts.net"
          />
          {isUrlDirty && (
            <span
              aria-hidden="true"
              className="ui-enter-fade-rise pointer-events-none absolute right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-surface-raised border border-warning/45 text-[9px] font-mono leading-none text-warning"
            >
              <span className="w-1 h-1 rounded-full bg-warning" />
              <span>Enter ↵</span>
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={authPending}
          aria-busy={authPending || undefined}
          onClick={() => {
            if (antigravityAuth.signed_in) {
              void refreshAntigravityAuth();
              void refreshSettings();
              setSettingsOpen(true);
            } else {
              void startOneClickGoogleLogin();
            }
          }}
          aria-label={
            antigravityAuth.signed_in
              ? "Signed in to Google Antigravity, open Settings"
              : "Sign in with Google Antigravity"
          }
          title={
            antigravityAuth.signed_in
              ? "Signed in to Google Antigravity — open Settings"
              : "One-click Sign in with Google Antigravity"
          }
          className={`flex items-center gap-1.5 h-8 sm:h-7 px-2 sm:px-2.5 rounded-md border text-[11px] font-medium cursor-pointer shrink-0 disabled:opacity-75 disabled:cursor-not-allowed ${TOPBAR_BTN_MOTION} ${
            antigravityAuth.signed_in
              ? "border-border bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active hover:border-border-bright focus-visible:border-border-bright text-ink"
              : "border-border-bright bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active hover:border-accent/70 focus-visible:border-accent/70 text-ink"
          }`}
        >
          {authPending ? (
            <Spinner size="sm" data-icon="inline-start" className="text-accent" />
          ) : (
            <span
              aria-hidden="true"
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                antigravityAuth.signed_in ? "bg-success" : "bg-accent"
              }`}
            />
          )}
          <span className="sm:hidden">
            {antigravityAuth.signed_in ? "Antigravity ✓" : "Sign in"}
          </span>
          <span className="hidden sm:inline">
            {antigravityAuth.signed_in ? "Antigravity ✓" : "Sign in with Google"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          aria-label="Open Command Palette"
          title="Command Palette (Ctrl+K)"
          className={`flex items-center gap-1.5 h-8 sm:h-7 px-2 rounded-md bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active border border-border hover:border-border-bright focus-visible:border-border-bright text-[11px] text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer shrink-0 ${TOPBAR_BTN_MOTION}`}
        >
          <Command className="w-3.5 h-3.5 text-ink-secondary" aria-hidden="true" />
          <kbd className="hidden sm:inline-flex items-center px-1 py-0.5 rounded-sm bg-sunken border border-border-subtle font-mono text-[10px] leading-none text-ink-muted">
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          onClick={handleCommitUrl}
          disabled={syncing}
          aria-busy={syncing || undefined}
          aria-label="Sync daemon state"
          title="Sync daemon state"
          className={`h-8 w-8 sm:h-7 sm:w-7 flex items-center justify-center rounded-md bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active border border-border hover:border-border-bright focus-visible:border-border-bright text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer shrink-0 disabled:opacity-75 disabled:cursor-not-allowed ${TOPBAR_BTN_MOTION}`}
        >
          {syncing ? (
            <Spinner size="sm" data-icon="inline-start" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            void refreshAntigravityAuth();
            void refreshSettings();
            setSettingsOpen(true);
          }}
          aria-label="Open Daemon Settings"
          title="Daemon Settings & API Keys"
          className={`flex items-center gap-1.5 h-8 sm:h-7 px-2 sm:px-2.5 rounded-md bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active border border-border hover:border-border-bright focus-visible:border-border-bright text-xs text-ink cursor-pointer shrink-0 ${TOPBAR_BTN_MOTION}`}
        >
          <Settings className="w-3.5 h-3.5 text-ink-secondary" aria-hidden="true" />
          <span className="hidden sm:inline">Settings</span>
        </button>
      </div>
    </header>
  );
}
