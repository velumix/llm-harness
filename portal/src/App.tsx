import { AlertTriangle, ChevronDown, ChevronUp, RotateCcw, X } from "lucide-react";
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
const SPLIT_STEP_PX = 48;

const PRESS_FILL =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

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
      className="flex-1 min-h-0 p-3 md:p-4 space-y-4 bg-canvas"
    >
      <span className="sr-only">Loading workspace view</span>
      <p className="font-mono text-meta text-ink-secondary">Loading view</p>
      <Skeleton variant="text" className="w-48 h-5 rounded-none border-0" />
      <div className="space-y-3 border-t border-border pt-3">
        <Skeleton variant="block" className="h-12 rounded-none border-0" />
        <Skeleton variant="block" className="h-12 rounded-none border-0" />
        <Skeleton variant="block" className="h-24 rounded-none border-0" />
      </div>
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
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-canvas text-ink relative">
      <TopBar />

      {visibleNotice && (
        <div
          key={visibleNotice.key}
          role="alert"
          className={`ui-enter-fade-rise shrink-0 px-3 md:px-4 py-1.5 bg-surface border-b border-border border-l-[3px] flex items-center justify-between gap-2 font-mono text-meta ${
            visibleNotice.severity === "error"
              ? "border-l-error"
              : "border-l-warning"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                visibleNotice.severity === "error" ? "text-error" : "text-warning"
              }`}
              aria-hidden="true"
            />
            <span className="text-ink truncate tabular-nums">
              {visibleNotice.message}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {visibleNotice.canRetry && (
              <button
                type="button"
                onClick={() => syncAll()}
                className={`inline-flex items-center gap-1 min-h-11 md:min-h-7 px-2.5 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink cursor-pointer ${PRESS_FILL}`}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedNoticeKey(visibleNotice.key)}
              aria-label="Dismiss notice"
              className={`min-h-11 min-w-11 md:min-h-7 md:min-w-7 flex items-center justify-center rounded-sm text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Below 48rem: vertical stack with bottom navigation; 48rem+: 56px left rail + work area */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        <ActivityRail />

        <div className="flex-1 min-w-0 min-h-0 flex relative overflow-hidden">
          {/* Backdrop when Runs queue overlays the work area (<50rem so docked work area stays >=28rem) */}
          {sidebarOpen && (
            <div
              aria-hidden="true"
              onClick={() => setSidebarOpen(false)}
              className="min-[50rem]:hidden ui-enter-backdrop absolute inset-0 z-30 bg-canvas/72"
            />
          )}

          {/* Responsive Runs sheet: full-width overlay on <48rem, 18rem overlay on 48-50rem, docked 18rem on >=50rem */}
          <div
            className={
              sidebarOpen
                ? "max-[50rem]:motion-safe:animate-drawer-left-in max-[50rem]:motion-reduce:animate-fade-in absolute min-[50rem]:static inset-0 md:inset-y-0 md:right-auto z-40 min-[50rem]:z-auto flex min-h-0 w-full md:w-72 bg-canvas"
                : "hidden"
            }
          >
            <JobSidebar />
          </div>

          <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-canvas">
            {view === "mission_control" && (
              <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:overflow-hidden">
                <div className="flex-1 min-h-[200px] md:min-h-0 flex flex-col overflow-hidden">
                  <ScratchpadPane />
                </div>

                <div className="shrink-0 flex items-center bg-surface border-y border-border">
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
                    className={`group relative flex-1 h-8 md:h-4 cursor-row-resize touch-none flex items-center justify-center select-none ${PRESS_FILL} ${
                      draggingSplit
                        ? "bg-surface-active"
                        : "bg-surface hover:bg-surface-hover active:bg-surface-active"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-10 h-0.5 ${
                        draggingSplit
                          ? "bg-accent"
                          : "bg-border-bright group-hover:bg-ink-secondary group-active:bg-accent"
                      }`}
                    />
                  </div>

                  {/* Tap controls to adjust split height without dragging */}
                  <div
                    role="group"
                    aria-label="Adjust split height"
                    className="flex items-center border-l border-border shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setTerminalHeight((h) => clampTerminalHeight(h + SPLIT_STEP_PX))
                      }
                      aria-label="Increase terminal height"
                      title="Expand terminal"
                      className={`h-8 w-9 md:h-5 md:w-7 flex items-center justify-center rounded-none text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
                    >
                      <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTerminalHeight((h) => clampTerminalHeight(h - SPLIT_STEP_PX))
                      }
                      aria-label="Decrease terminal height"
                      title="Expand scratchpad"
                      className={`h-8 w-9 md:h-5 md:w-7 flex items-center justify-center rounded-none border-l border-border text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
                    >
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setTerminalHeight(getDefaultTerminalHeight())}
                      aria-label="Reset split height"
                      title="Reset split"
                      className={`h-8 w-9 md:h-5 md:w-7 flex items-center justify-center rounded-none border-l border-border text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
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
          className={`ui-enter-toast fixed bottom-[calc(3.75rem+env(safe-area-inset-bottom))] md:bottom-4 left-3 right-3 md:left-auto md:right-4 z-50 max-w-md pl-3 pr-2 py-2 rounded-none bg-surface border border-border-bright border-l-[3px] font-mono text-meta text-ink flex items-center gap-2 pointer-events-auto ${
            isErrorToast ? "border-l-error" : "border-l-accent"
          }`}
        >
          <span className="flex-1 min-w-0 line-clamp-2 break-words">{toast}</span>
          <button
            type="button"
            onClick={() => setToastDismissed(true)}
            aria-label="Dismiss notification"
            className={`min-h-11 min-w-11 md:min-h-7 md:min-w-7 flex items-center justify-center rounded-sm text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer shrink-0 ${PRESS_FILL}`}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
