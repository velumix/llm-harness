import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityRail } from "./components/ActivityRail";
import { AuthModal } from "./components/AuthModal";
import { CommandPalette } from "./components/CommandPalette";
import { JobSidebar } from "./components/JobSidebar";
import { PluginsPane } from "./components/PluginsPane";
import { ScratchpadPane } from "./components/ScratchpadPane";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { TelemetryPane } from "./components/TelemetryPane";
import { TerminalPane } from "./components/TerminalPane";
import { TopBar } from "./components/TopBar";
import { useApp } from "./store";

const DEFAULT_TERMINAL_PX = 270;
const MIN_TERMINAL_PX = 140;

function clampTerminalHeight(next: number): number {
  const viewportMax =
    typeof window !== "undefined"
      ? Math.max(MIN_TERMINAL_PX + 40, Math.floor(window.innerHeight * 0.7))
      : 600;
  return Math.max(MIN_TERMINAL_PX, Math.min(viewportMax, Math.round(next)));
}

export function App() {
  const { view, sidebarOpen, setSidebarOpen, toast } = useApp();
  const [terminalHeight, setTerminalHeight] = useState<number>(DEFAULT_TERMINAL_PX);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const dragStartYRef = useRef(0);
  const dragStartHeightRef = useRef(DEFAULT_TERMINAL_PX);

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

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col text-slate-100 relative">
      <TopBar />

      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <ActivityRail />

        {/* Mobile backdrop when JobSidebar overlay is open */}
        {sidebarOpen && (
          <div
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
            className="md:hidden fixed inset-0 top-12 z-30 bg-black/60 backdrop-blur-[1px]"
          />
        )}

        {/* Responsive JobSidebar wrapper: overlay drawer on <md, inline panel on md+ */}
        <div
          className={
            sidebarOpen
              ? "fixed md:static inset-y-0 top-12 md:top-auto left-12 md:left-auto z-40 md:z-auto flex min-h-0 max-w-[calc(100vw-3rem)] md:max-w-none shadow-2xl md:shadow-none"
              : "hidden"
          }
        >
          <JobSidebar />
        </div>

        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#070a10]/60">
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
                onDoubleClick={() => setTerminalHeight(DEFAULT_TERMINAL_PX)}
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
                className={`group h-2 shrink-0 border-y border-[#1c2638] bg-[#0a0f18] hover:bg-[#121c2c] cursor-row-resize flex items-center justify-center transition-colors select-none ${
                  draggingSplit ? "bg-sky-500/20 border-sky-500/50" : ""
                }`}
              >
                <span
                  className={`w-10 h-0.5 rounded-full transition-colors ${
                    draggingSplit
                      ? "bg-sky-400"
                      : "bg-[#2a3952] group-hover:bg-sky-400/70"
                  }`}
                />
              </div>

              <div
                style={{ height: `${terminalHeight}px` }}
                className="shrink-0 min-h-[140px] max-h-[70vh] flex flex-col overflow-hidden"
              >
                <TerminalPane />
              </div>
            </div>
          )}

          {view === "scratchpad_only" && <ScratchpadPane />}
          {view === "terminal_only" && <TerminalPane />}
          {view === "plugins" && <PluginsPane />}
          {view === "telemetry" && <TelemetryPane />}
        </main>
      </div>

      <SettingsDrawer />
      <AuthModal />
      <CommandPalette />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 max-w-sm px-3.5 py-2 rounded-lg bg-[#101724]/95 backdrop-blur-md border border-sky-500/40 shadow-xl shadow-black/50 text-xs font-mono text-slate-100 flex items-center gap-2 pointer-events-none"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
          <span className="truncate">{toast}</span>
        </div>
      )}
    </div>
  );
}
