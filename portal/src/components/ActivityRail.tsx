import {
  Activity,
  Command,
  LayoutPanelTop,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  Settings,
  Sparkles,
  Terminal,
} from "lucide-react";
import { useApp } from "../store";
import type { WorkspaceView } from "../types";

interface NavItem {
  id: WorkspaceView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect?: () => void;
}

export function ActivityRail() {
  const {
    view,
    setView,
    sidebarOpen,
    setSidebarOpen,
    setPaletteOpen,
    setSettingsOpen,
    refreshPlugins,
    refreshTelemetry,
    refreshSettings,
    refreshAntigravityAuth,
  } = useApp();

  const items: NavItem[] = [
    {
      id: "mission_control",
      label: "Mission Control (Split View)",
      icon: LayoutPanelTop,
    },
    {
      id: "scratchpad_only",
      label: "LLM Scratchpad Focus",
      icon: Sparkles,
    },
    {
      id: "terminal_only",
      label: "Live Termux Terminal Focus",
      icon: Terminal,
    },
    {
      id: "plugins",
      label: "Python Plugins Studio",
      icon: Puzzle,
      onSelect: () => {
        void refreshPlugins();
      },
    },
    {
      id: "telemetry",
      label: "Pixel 7 Pro Telemetry & Health",
      icon: Activity,
      onSelect: () => {
        void refreshTelemetry();
      },
    },
  ];

  return (
    <nav
      aria-label="Workspace navigation"
      className="w-12 shrink-0 bg-[#0b0f17] border-r border-[#1c2638] flex flex-col items-center justify-between py-2.5 select-none"
    >
      <div className="flex flex-col items-center gap-1.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              title={item.label}
              onClick={() => {
                if (item.id === "mission_control" && view === "mission_control") {
                  setSidebarOpen((v) => !v);
                  return;
                }
                item.onSelect?.();
                setView(item.id);
              }}
              className={`group relative w-9 h-9 rounded-lg flex items-center justify-center border cursor-pointer transition ${
                active
                  ? "bg-[#141f31] text-sky-400 border-sky-500/45 shadow-sm shadow-sky-500/10"
                  : "text-slate-400 hover:text-slate-100 hover:bg-[#101724] border-transparent hover:border-[#1c2638]"
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute -left-[6px] top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.6)]"
                />
              )}
              <Icon className="w-4 h-4" />
            </button>
          );
        })}

        <div className="w-6 h-px bg-[#1c2638] my-1" aria-hidden="true" />

        <button
          type="button"
          aria-label={sidebarOpen ? "Collapse Job Queue Sidebar" : "Expand Job Queue Sidebar"}
          aria-pressed={sidebarOpen}
          title={
            sidebarOpen
              ? "Hide Job Queue Sidebar (Ctrl+B)"
              : "Show Job Queue Sidebar (Ctrl+B)"
          }
          onClick={() => setSidebarOpen((v) => !v)}
          className={`w-9 h-9 rounded-lg flex items-center justify-center border cursor-pointer transition ${
            sidebarOpen
              ? "text-slate-200 bg-[#101724] border-[#1c2638] hover:border-[#2c3d59]"
              : "text-slate-400 hover:text-slate-100 hover:bg-[#101724] border-transparent"
          }`}
        >
          {sidebarOpen ? (
            <PanelLeftClose className="w-4 h-4" />
          ) : (
            <PanelLeftOpen className="w-4 h-4" />
          )}
        </button>
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          aria-label="Command Palette"
          title="Command Palette (Ctrl+K)"
          onClick={() => setPaletteOpen(true)}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-[#101724] border border-transparent hover:border-[#1c2638] cursor-pointer transition"
        >
          <Command className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Daemon Settings"
          title="Daemon Settings"
          onClick={() => {
            void refreshAntigravityAuth();
            void refreshSettings();
            setSettingsOpen(true);
          }}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-[#101724] border border-transparent hover:border-[#1c2638] cursor-pointer transition"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
}
