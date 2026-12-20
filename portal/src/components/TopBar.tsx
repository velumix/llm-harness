import { AlertTriangle, Command, RefreshCw, Settings } from "lucide-react";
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

const PRESS_FILL =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

export function TopBar() {
  const {
    health,
    healthErr,
    stats,
    baseUrl,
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
  const identityText = health ? `${health.service} · ${health.user}` : "";
  const statusAccessibleLabel = connected
    ? `Tailscale status: ${identityText}`
    : healthErr
      ? `Tailscale status: Offline (${healthErr})`
      : "Tailscale status: Connecting";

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
    <header className="min-h-12 shrink-0 bg-surface border-b border-border px-3 md:px-4 flex items-center justify-between gap-2 md:gap-3 select-none overflow-hidden">
      {/* Left: Brand and host reachability on one baseline */}
      <div className="flex items-baseline gap-2 md:gap-3 min-w-0 flex-1 md:flex-initial">
        <span className="text-action sm:text-section font-semibold text-ink shrink-0">
          LLM Harness
        </span>

        <span
          className="self-center h-4 w-px bg-border shrink-0"
          aria-hidden="true"
        />

        <div
          role="status"
          aria-label={statusAccessibleLabel}
          title={healthErr ? `Tailscale unreachable: ${healthErr}` : identityText || "Connecting"}
          className="inline-flex items-center gap-1 font-mono text-meta min-w-0 max-w-full sm:max-w-[260px] lg:max-w-sm"
        >
          {connected ? (
            <>
              <span aria-hidden="true" className="text-success font-semibold shrink-0">
                ✓
              </span>
              <span className="text-ink truncate">{identityText}</span>
            </>
          ) : healthErr ? (
            <>
              <AlertTriangle
                className="w-3.5 h-3.5 text-warning shrink-0"
                aria-hidden="true"
              />
              <span className="text-warning font-semibold shrink-0">Offline</span>
            </>
          ) : (
            <>
              <span aria-hidden="true" className="text-ink-secondary shrink-0">
                □
              </span>
              <span className="text-ink-secondary truncate">Connecting</span>
            </>
          )}
        </div>
      </div>

      {/* Center: Desktop inline telemetry link */}
      <button
        type="button"
        onClick={() => setView("telemetry")}
        aria-label="Open Pixel 7 Pro Telemetry"
        title="Open Pixel 7 Pro Telemetry"
        className={`hidden xl:inline-flex items-center gap-2 min-h-8 px-2 rounded-sm bg-transparent hover:bg-surface-hover active:bg-surface-active font-mono text-meta text-ink-secondary hover:text-ink cursor-pointer shrink-0 tabular-nums ${PRESS_FILL}`}
      >
        <span className="inline-flex items-center gap-1 shrink-0">
          <span>RAM</span>
          <span className="inline-flex w-10 shrink-0">
            <ProgressBar
              value={memPct}
              tone="auto"
              size="xs"
              label="Pixel 7 Pro memory usage"
              trackClassName="rounded-none"
              indicatorClassName="rounded-none"
            />
          </span>
          <span className={`w-8 text-right tabular-nums ${memTextTone}`}>
            {memPct.toFixed(0)}%
          </span>
        </span>
        <span className="h-3 w-px bg-border shrink-0" aria-hidden="true" />
        <span className="inline-flex items-center gap-1 shrink-0">
          <span>Disk</span>
          {diskPct !== null && (
            <span className="inline-flex w-8 shrink-0">
              <ProgressBar
                value={diskPct}
                tone="auto"
                size="xs"
                label="Pixel 7 Pro disk usage"
                trackClassName="rounded-none"
                indicatorClassName="rounded-none"
              />
            </span>
          )}
          <strong className={`font-semibold tabular-nums whitespace-nowrap ${diskTextTone}`}>
            {stats.disk_summary || "--"}
          </strong>
        </span>
        <span className="h-3 w-px bg-border shrink-0" aria-hidden="true" />
        <span>
          Heap{" "}
          <strong className="text-ink font-semibold tabular-nums">
            {(stats.go_heap_mb || 0).toFixed(1)}MB
          </strong>
        </span>
        <span className="h-3 w-px bg-border shrink-0" aria-hidden="true" />
        <span>
          Active{" "}
          <strong
            className={
              stats.active_runs > 0
                ? "text-accent font-semibold tabular-nums"
                : "text-ink font-semibold tabular-nums"
            }
          >
            {stats.active_runs}
          </strong>
        </span>
      </button>

      {/* Right: Desktop URL, Sign-in, Commands + All-viewport Sync & Settings */}
      <div className="flex items-center gap-2 shrink-0">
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
            className={`w-44 xl:w-48 2xl:w-68 h-8 rounded-sm bg-canvas border pl-2 font-mono text-meta text-ink placeholder:text-ink-muted ${PRESS_FILL} ${
              isUrlDirty
                ? "pr-16 border-warning"
                : "pr-2 border-input hover:border-ink-secondary"
            }`}
            placeholder="https://harness-phone.<tailnet>.ts.net"
          />
          {isUrlDirty && (
            <span
              aria-hidden="true"
              className="ui-enter-fade pointer-events-none absolute right-2 font-mono text-meta font-semibold leading-none text-warning"
            >
              Enter ↵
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
              : "Sign in with Google Antigravity"
          }
          className={`hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink cursor-pointer shrink-0 disabled:cursor-not-allowed ${PRESS_FILL}`}
        >
          {authPending ? (
            <Spinner size="sm" data-icon="inline-start" className="text-accent" />
          ) : antigravityAuth.signed_in ? (
            <span aria-hidden="true" className="text-success font-mono text-meta font-semibold">
              ✓
            </span>
          ) : null}
          <span>
            {antigravityAuth.signed_in ? "Antigravity" : "Sign in with Google"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          aria-label="Open Command Palette"
          title="Command Palette (Ctrl+K)"
          className={`hidden md:inline-flex items-center gap-1.5 h-8 px-2 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-ink-secondary hover:text-ink cursor-pointer shrink-0 ${PRESS_FILL}`}
        >
          <Command className="w-4 h-4" aria-hidden="true" />
          <kbd className="font-mono text-meta text-ink-muted leading-none">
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
          className={`min-h-11 min-w-11 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-ink-secondary hover:text-ink cursor-pointer shrink-0 disabled:cursor-not-allowed ${PRESS_FILL}`}
        >
          {syncing ? (
            <Spinner size="sm" data-icon="inline-start" />
          ) : (
            <RefreshCw className="w-[18px] h-[18px] md:w-4 md:h-4" aria-hidden="true" />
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
          className={`min-h-11 min-w-11 md:min-h-8 md:min-w-0 px-2.5 flex items-center justify-center gap-1.5 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink cursor-pointer shrink-0 ${PRESS_FILL}`}
        >
          <Settings
            className="w-[18px] h-[18px] md:w-4 md:h-4 text-ink-secondary"
            aria-hidden="true"
          />
          <span className="hidden sm:inline">Settings</span>
        </button>
      </div>
    </header>
  );
}
