import { Command, PanelLeft, RefreshCw, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { useApp } from "../store";

export function TopBar() {
  const {
    health,
    healthErr,
    stats,
    baseUrl,
    sidebarOpen,
    setSidebarOpen,
    antigravityAuth,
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

  useEffect(() => {
    setDraftUrl(baseUrl);
  }, [baseUrl]);

  const connected = Boolean(health?.ok);
  const userLabel = health
    ? `${health.service} · ${health.user}`
    : healthErr
      ? "tailscale unreachable"
      : "connecting...";

  const memPct = Math.max(0, Math.min(100, stats.mem_used_pct || 0));

  const handleCommitUrl = () => {
    syncAll(draftUrl);
    notify("Synced with Pixel 7 Pro");
  };

  return (
    <header className="h-12 shrink-0 bg-canvas border-b border-border px-2.5 sm:px-3 flex items-center justify-between gap-2 sm:gap-3 select-none overflow-hidden">
      {/* Left: Mobile Sidebar Toggle + Brand + Tailscale Connection Pill */}
      <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial">
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          aria-label={sidebarOpen ? "Close job queue sidebar" : "Open job queue sidebar"}
          aria-expanded={sidebarOpen}
          title="Toggle Job Queue Sidebar (Ctrl+B)"
          className="md:hidden p-1.5 rounded-md bg-surface hover:bg-surface-hover border border-border hover:border-border-bright text-ink-secondary hover:text-ink cursor-pointer transition-colors shrink-0"
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <div className="w-6 h-6 rounded-sm bg-surface-raised border border-border border-l-2 border-l-accent flex items-center justify-center font-display text-[11px] font-semibold uppercase tracking-[0.06em] text-ink">
            LH
          </div>
          <span className="font-display font-semibold text-sm uppercase tracking-[0.1em] leading-none text-ink hidden sm:inline">
            LLM Harness
          </span>
        </div>

        <div className="h-4 w-px bg-border hidden sm:block shrink-0" aria-hidden="true" />

        <div
          role="status"
          aria-label={`Tailscale status: ${userLabel}`}
          title={healthErr ? `Tailscale unreachable: ${healthErr}` : userLabel}
          className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 rounded-full border text-[11px] font-mono min-w-0 max-w-[135px] sm:max-w-[230px] lg:max-w-xs ${
            connected
              ? "border-border bg-surface text-ink"
              : healthErr
                ? "border-error/40 bg-error/10 text-error"
                : "border-border bg-surface text-ink-secondary"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              connected
                ? "bg-success"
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
        className="hidden xl:flex items-center gap-3 px-3 py-1 rounded-md bg-sunken border border-border hover:border-border-bright hover:bg-surface transition-colors text-[11px] font-mono text-ink-secondary cursor-pointer shrink-0 tabular-nums"
      >
        <div className="flex items-center gap-1.5">
          <span>RAM</span>
          <div className="w-14 h-1.5 bg-midground/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-midground transition-all duration-300"
              style={{ width: `${memPct}%` }}
            />
          </div>
          <span className="text-ink tabular-nums">{memPct.toFixed(0)}%</span>
        </div>
        <span className="text-border-bright" aria-hidden="true">
          |
        </span>
        <span>
          Disk{" "}
          <strong className="text-ink font-medium tabular-nums">
            {stats.disk_summary || "--"}
          </strong>
        </span>
        <span className="text-border-bright" aria-hidden="true">
          |
        </span>
        <span>
          Heap{" "}
          <strong className="text-ink font-medium tabular-nums">
            {(stats.go_heap_mb || 0).toFixed(1)}MB
          </strong>
        </span>
        <span className="text-border-bright" aria-hidden="true">
          |
        </span>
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
        <input
          type="url"
          aria-label="Daemon URL"
          value={draftUrl}
          onChange={(e) => setDraftUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleCommitUrl();
            }
          }}
          className="hidden md:block w-52 lg:w-72 bg-sunken border border-border hover:border-border-bright focus:border-accent focus:outline-none rounded-md px-2.5 py-1 text-[11px] font-mono text-ink placeholder:text-ink-muted transition-colors"
          placeholder="https://harness-phone.<tailnet>.ts.net"
        />

        <button
          type="button"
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
          className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition-colors shrink-0 ${
            antigravityAuth.signed_in
              ? "border-border bg-surface hover:bg-surface-hover hover:border-border-bright text-ink"
              : "border-border-bright bg-surface hover:bg-surface-hover hover:border-accent text-ink"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              antigravityAuth.signed_in ? "bg-success" : "bg-accent"
            }`}
          />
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
          className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-surface hover:bg-surface-hover border border-border hover:border-border-bright text-[11px] text-ink-secondary hover:text-ink cursor-pointer transition-colors shrink-0"
        >
          <Command className="w-3.5 h-3.5 text-ink-secondary" />
          <span className="hidden sm:inline font-mono text-[10px] text-ink-muted">
            Ctrl+K
          </span>
        </button>

        <button
          type="button"
          onClick={handleCommitUrl}
          aria-label="Sync daemon state"
          title="Sync daemon state"
          className="p-1.5 rounded-md bg-surface hover:bg-surface-hover border border-border hover:border-border-bright text-ink-secondary hover:text-ink cursor-pointer transition-colors shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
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
          className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-md bg-surface hover:bg-surface-hover border border-border hover:border-border-bright text-xs text-ink cursor-pointer transition-colors shrink-0"
        >
          <Settings className="w-3.5 h-3.5 text-ink-secondary" />
          <span className="hidden sm:inline">Settings</span>
        </button>
      </div>
    </header>
  );
}
