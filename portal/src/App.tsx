import { AlertTriangle, RotateCcw, X } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityRail } from "./components/ActivityRail";
import { JobSidebar } from "./components/JobSidebar";
import { ScratchpadPane } from "./components/ScratchpadPane";
import { TerminalPane } from "./components/TerminalPane";
import { TopBar } from "./components/TopBar";
import { Skeleton } from "./components/ui/motion";
import { useApp } from "./store";

// Heavy panes/overlays load as separate chunks so first paint on the
// phone pays only for the mission-control shell (scratchpad+terminal).
const AuthModal = lazy(() =>
  import("./components/AuthModal").then((m) => ({ default: m.AuthModal })),
);
const CommandPalette = lazy(() =>
  import("./components/CommandPalette").then((m) => ({ default: m.CommandPalette })),
);
const PluginsPane = lazy(() =>
  import("./components/PluginsPane").then((m) => ({ default: m.PluginsPane })),
);
const SettingsDrawer = lazy(() =>
  import("./components/SettingsDrawer").then((m) => ({ default: m.SettingsDrawer })),
);
const TelemetryPane = lazy(() =>
  import("./components/TelemetryPane").then((m) => ({ default: m.TelemetryPane })),
);

const DEFAULT_TERMINAL_PX = 270;
const MOBILE_TERMINAL_PX = 180;
const MIN_TERMINAL_PX = 140;

function getDefaultTerminalHeight(): number {
  if (typeof window !== "undefined" && window.innerWidth < 768) {
    return MOBILE_TERMINAL_PX;
  }
  return DEFAULT_TERMINAL_PX;
}

function clampTerminalHeight(next: number): number {
  const viewportMax =
    typeof window !== "undefined"
      ? Math.max(MIN_TERMINAL_PX + 40, Math.floor(window.innerHeight * 0.7))
      : 600;
  return Math.max(MIN_TERMINAL_PX, Math.min(viewportMax, Math.round(next)));
}

function parseDiskUsedPct(summary: string | undefined): number | null {
  if (!summary) return null;
  const match = /(\d+(?:\.\d+)?)%/.exec(summary);
  if (!match) return null;
  const pct = Number(match[1]);
  return Number.isFinite(pct) ? pct : null;
}

interface ShellNotice {
  key: string;
  severity: "error" | "warning";
  message: string;
  canRetry?: boolean;
}

function PaneLoadingFallback() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading workspace view"
      className="flex-1 min-h-0 p-4 space-y-3 bg-canvas"
    >
      <span className="sr-only">Loading workspace view</span>
      <Skeleton variant="text" className="w-48 h-5" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Skeleton variant="block" className="h-28" />
        <Skeleton variant="block" className="h-28" />
      </div>
      <Skeleton variant="block" className="h-44" />
    </div>
  );
}

export function App() {
  const { view, sidebarOpen, setSidebarOpen, toast, healthErr, stats, syncAll } =
    useApp();
  const [terminalHeight, setTerminalHeight] = useState<number>(() =>
    getDefaultTerminalHeight(),
  );
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [dismissedNoticeKey, setDismissedNoticeKey] = useState<string | null>(
    null,
  );
  const [toastDismissed, setToastDismissed] = useState(false);
  const dragStartYRef = useRef(0);
  const dragStartHeightRef = useRef(DEFAULT_TERMINAL_PX);

  useEffect(() => {
    setToastDismissed(false);
  }, [toast]);

  const activeNotice = useMemo<ShellNotice | null>(() => {
    if (healthErr) {
      return {
        key: `offline:${healthErr}`,
        severity: "error",
        message: `Tailscale daemon unreachable: ${healthErr}`,
        canRetry: true,
      };
    }

    const memPct = Math.max(0, Math.min(100, stats.mem_used_pct || 0));
    const diskPct = parseDiskUsedPct(stats.disk_summary) ?? 0;

    if (diskPct >= 92 || memPct >= 92) {
      const parts: string[] = [];
      if (diskPct >= 92) parts.push(`Disk ${diskPct.toFixed(0)}%`);
      if (memPct >= 92) parts.push(`RAM ${memPct.toFixed(0)}%`);
      return {
        key: "pressure:critical",
        severity: "error",
        message: `Pixel 7 Pro critical resource pressure (${parts.join(" · ")})`,
      };
    }

    if (diskPct >= 85 || memPct >= 85) {
      const parts: string[] = [];
      if (diskPct >= 85) parts.push(`Disk ${diskPct.toFixed(0)}%`);
      if (memPct >= 85) parts.push(`RAM ${memPct.toFixed(0)}%`);
      return {
        key: "pressure:warning",
        severity: "warning",
        message: `Pixel 7 Pro elevated resource usage (${parts.join(" · ")})`,
      };
    }

    return null;
  }, [healthErr, stats.disk_summary, stats.mem_used_pct]);

  useEffect(() => {
    if (!activeNotice) {
      setDismissedNoticeKey(null);
    }
  }, [activeNotice]);

  const handleSplitPointerDown = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      ev.preventDefault();
      setDraggingSplit(true);
      dragStartYRef.current = ev.clientY;
      dragStartHeightRef.current = terminalHeight;
    },
    [terminalHeight],
  );

  useEffect(() => {
    if (!draggingSplit) return;

    const onPointerMove = (ev: PointerEvent) => {
      const deltaY = dragStartYRef.current - ev.clientY;
      setTerminalHeight(clampTerminalHeight(dragStartHeightRef.current + deltaY));
    };

    const onPointerUp = () => {
      setDraggingSplit(false);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [draggingSplit]);

  const maxTerminalPx =
    typeof window !== "undefined"
      ? Math.max(MIN_TERMINAL_PX + 40, Math.floor(window.innerHeight * 0.7))
      : 600;

  const visibleNotice =
    activeNotice && dismissedNoticeKey !== activeNotice.key ? activeNotice : null;
  const isErrorToast = Boolean(toast && /(?:^|\s)failed:/i.test(toast));

  return (
    <div className="h-dvh w-screen overflow-hidden flex flex-col bg-canvas text-ink relative">
      <TopBar />

      {visibleNotice && (
        <div
          key={visibleNotice.key}
          role="alert"
          className={`ui-enter-fade-rise shrink-0 px-3 py-1.5 border-b text-xs font-mono flex items-center justify-between gap-2.5 ${
            visibleNotice.severity === "error"
              ? "border-error/40 bg-error/10 text-error"
              : "border-warning/40 bg-warning/10 text-warning"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate tabular-nums">{visibleNotice.message}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {visibleNotice.canRetry && (
              <button
                type="button"
                onClick={() => syncAll()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border border-current/35 bg-surface-raised/60 hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active text-[11px] font-medium cursor-pointer transition-[background-color,border-color,color,opacity,transform,scale] duration-150 active:duration-100 ease-standard enabled:motion-safe:active:scale-[0.97] motion-reduce:transition-none"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedNoticeKey(visibleNotice.key)}
              aria-label="Dismiss notice"
              className="p-0.5 rounded-sm hover:bg-surface-hover/60 focus-visible:bg-surface-hover/60 active:bg-surface-active cursor-pointer transition-[background-color,color,opacity,transform,scale] duration-150 active:duration-100 ease-standard enabled:motion-safe:active:scale-[0.97] motion-reduce:transition-none"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <ActivityRail />

        {/* Mobile backdrop when JobSidebar overlay is open */}
        {sidebarOpen && (
          <div
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
            className="md:hidden ui-enter-backdrop absolute inset-0 z-30 bg-canvas/80 backdrop-blur-[1px]"
          />
        )}

        {/* Responsive JobSidebar wrapper: overlay drawer on <md, inline panel on md+ */}
        <div
          className={
            sidebarOpen
              ? "max-md:ui-enter-drawer-left absolute md:static inset-y-0 left-11 sm:left-12 md:left-auto z-40 md:z-auto flex min-h-0 max-w-[calc(100vw-2.75rem)] sm:max-w-[calc(100vw-3rem)] md:max-w-none bg-sunken shadow-lg md:shadow-none"
              : "hidden"
          }
        >
          <JobSidebar />
        </div>

        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-canvas">
          {view === "mission_control" && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <ScratchpadPane />
              </div>

              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize scratchpad and terminal panes"
                aria-valuenow={terminalHeight}
                aria-valuemin={MIN_TERMINAL_PX}
                aria-valuemax={maxTerminalPx}
                tabIndex={0}
                onPointerDown={handleSplitPointerDown}
                onDoubleClick={() => setTerminalHeight(getDefaultTerminalHeight())}
                onKeyDown={(ev) => {
                  if (ev.key === "ArrowUp") {
                    ev.preventDefault();
                    setTerminalHeight((h) => clampTerminalHeight(h + 24));
                  } else if (ev.key === "ArrowDown") {
                    ev.preventDefault();
                    setTerminalHeight((h) => clampTerminalHeight(h - 24));
                  }
                }}
                title="Drag to resize · Double-click to reset"
                className={`group relative h-2.5 shrink-0 border-y cursor-row-resize touch-none flex items-center justify-center transition-[background-color,border-color,opacity] duration-150 ease-standard motion-reduce:transition-none select-none before:content-[''] before:absolute before:-inset-y-2 before:inset-x-0 ${
                  draggingSplit
                    ? "bg-surface-active border-accent/60"
                    : "border-border bg-sunken hover:bg-surface-hover hover:border-border-bright focus-visible:bg-surface-hover focus-visible:border-border-bright active:bg-surface-active active:border-accent/60"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-10 h-0.5 rounded-full transition-[background-color,opacity,transform,scale] duration-150 active:duration-100 ease-standard motion-reduce:transition-none ${
                    draggingSplit
                      ? "bg-accent opacity-100 motion-safe:scale-x-150"
                      : "bg-border-bright opacity-80 group-hover:bg-ink-secondary group-hover:opacity-100 motion-safe:group-hover:scale-x-125 group-focus-visible:bg-ink-secondary group-focus-visible:opacity-100 motion-safe:group-focus-visible:scale-x-125 group-active:bg-accent group-active:opacity-100 motion-safe:group-active:scale-x-150"
                  }`}
                />
              </div>

              <div
                style={{ height: `${terminalHeight}px` }}
                className="shrink-0 min-h-[140px] max-h-[70dvh] flex flex-col overflow-hidden"
              >
                <TerminalPane />
              </div>
            </div>
          )}

          {view === "scratchpad_only" && <ScratchpadPane />}
          {view === "terminal_only" && <TerminalPane />}
          {view === "plugins" && (
            <Suspense fallback={<PaneLoadingFallback />}>
              <PluginsPane />
            </Suspense>
          )}
          {view === "telemetry" && (
            <Suspense fallback={<PaneLoadingFallback />}>
              <TelemetryPane />
            </Suspense>
          )}
        </main>
      </div>

      <Suspense fallback={null}>
        <SettingsDrawer />
      </Suspense>
      <Suspense fallback={null}>
        <AuthModal />
      </Suspense>
      <Suspense fallback={null}>
        <CommandPalette />
      </Suspense>

      {toast && !toastDismissed && (
        <div
          key={toast}
          role="status"
          aria-live="polite"
          className={`ui-enter-toast fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 sm:left-auto sm:right-4 z-50 max-w-md pl-3.5 pr-2 py-2 rounded-md bg-surface-raised border shadow-lg backdrop-blur-xs text-xs font-mono text-ink flex items-center gap-2.5 pointer-events-auto transition-[border-color,background-color] duration-150 ease-standard motion-reduce:transition-none ${
            isErrorToast ? "border-error/45" : "border-border-bright"
          }`}
        >
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isErrorToast ? "bg-error" : "bg-accent"
            }`}
          />
          <span className="flex-1 min-w-0 line-clamp-2 break-words">{toast}</span>
          <button
            type="button"
            onClick={() => setToastDismissed(true)}
            aria-label="Dismiss notification"
            className="p-1 rounded-sm text-ink-muted hover:text-ink hover:bg-surface-hover focus-visible:text-ink focus-visible:bg-surface-hover active:bg-surface-active transition-[background-color,color,opacity,transform,scale] duration-150 active:duration-100 ease-standard enabled:motion-safe:active:scale-[0.97] motion-reduce:transition-none cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
