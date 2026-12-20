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
      className="w-12 shrink-0 bg-sunken border-r border-border flex flex-col items-center justify-between py-2.5 select-none"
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
              className={`group relative w-9 h-9 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                active
                  ? "bg-midground/10 text-ink"
                  : "text-ink-secondary hover:text-ink hover:bg-midground/5"
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute -left-1.5 top-1.5 bottom-1.5 w-[2px] rounded-r-sm bg-accent"
                />
              )}
              <Icon className="w-4 h-4" />
            </button>
          );
        })}

        <div className="w-6 h-px bg-border-subtle my-1" aria-hidden="true" />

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
          className={`w-9 h-9 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
            sidebarOpen
              ? "text-ink bg-midground/[0.07] hover:bg-midground/10"
              : "text-ink-secondary hover:text-ink hover:bg-midground/5"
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
          className="w-9 h-9 rounded-md flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-midground/5 cursor-pointer transition-colors"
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
          className="w-9 h-9 rounded-md flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-midground/5 cursor-pointer transition-colors"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
}
