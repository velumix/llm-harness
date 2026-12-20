import {
  Activity,
  Command,
  FileText,
  LayoutPanelTop,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  Settings,
  Terminal,
} from "lucide-react";
import { useApp } from "../store";
import type { WorkspaceView } from "../types";

interface NavItem {
  id: WorkspaceView;
  label: string;
  mobileLabel?: string;
  mobileOrderCls: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect?: () => void;
}

const PRESS_FILL =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

export function ActivityRail() {
  const {
    view,
    setView,
    sidebarOpen,
    setSidebarOpen,
    stats,
    healthErr,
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
      mobileLabel: "Split",
      mobileOrderCls: "max-md:order-4",
      icon: LayoutPanelTop,
    },
    {
      id: "scratchpad_only",
      label: "LLM Scratchpad Focus",
      mobileLabel: "Pad",
      mobileOrderCls: "max-md:order-2",
      icon: FileText,
    },
    {
      id: "terminal_only",
      label: "Live Termux Terminal Focus",
      mobileLabel: "Logs",
      mobileOrderCls: "max-md:order-3",
      icon: Terminal,
    },
    {
      id: "plugins",
      label: "Python Plugins Studio",
      mobileOrderCls: "max-md:hidden",
      icon: Puzzle,
      onSelect: () => {
        void refreshPlugins();
      },
    },
    {
      id: "telemetry",
      label: "Pixel 7 Pro Telemetry & Health",
      mobileOrderCls: "max-md:hidden",
      icon: Activity,
      onSelect: () => {
        void refreshTelemetry();
      },
    },
  ];

  const telemetryAlert = Boolean(healthErr) || (stats.mem_used_pct || 0) >= 85;
  const activeIndex = items.findIndex((item) => item.id === view);

  return (
    <nav
      aria-label="Workspace navigation"
      className="max-md:order-last md:order-first shrink-0 bg-surface border-t border-border md:border-t-0 md:border-r md:border-border max-md:w-full max-md:min-h-[calc(3.25rem+env(safe-area-inset-bottom))] max-md:pb-[env(safe-area-inset-bottom)] max-md:grid max-md:grid-cols-5 md:w-14 md:h-full md:flex md:flex-col md:items-center md:justify-between md:py-2 md:overflow-y-auto md:overflow-x-hidden select-none"
    >
      <div className="max-md:contents md:flex md:flex-col md:items-center md:gap-2 md:w-full">
        <div
          role="group"
          aria-label="Workspaces"
          className="max-md:contents md:relative md:flex md:flex-col md:items-center md:gap-1"
        >
          <span
            aria-hidden="true"
            data-slot="rail-active-indicator"
            className="max-md:hidden ui-enter-fade pointer-events-none absolute -left-1.5 top-2.5 h-6 w-[2px] bg-accent transition-[transform,opacity] duration-[var(--motion-duration-fast)] ease-out-expo motion-reduce:transition-none"
            style={{
              opacity: activeIndex >= 0 ? 1 : 0,
              transform: `translateY(calc(${Math.max(0, activeIndex)} * var(--spacing) * 12))`,
            }}
          />
          {items.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            const showActiveRunMark =
              item.id === "mission_control" && stats.active_runs > 0;
            const showTelemetryMark = item.id === "telemetry" && telemetryAlert;

            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                title={item.label}
                onClick={() => {
                  const isMobile =
                    typeof window !== "undefined" && window.innerWidth < 768;
                  if (item.id === "mission_control" && view === "mission_control") {
                    if (isMobile) {
                      setSidebarOpen(false);
                    } else {
                      setSidebarOpen((v) => !v);
                    }
                    return;
                  }
                  item.onSelect?.();
                  setView(item.id);
                  if (isMobile) {
                    setSidebarOpen(false);
                  }
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 max-md:min-h-[52px] max-md:rounded-none md:w-11 md:h-11 md:rounded-sm border-b-2 cursor-pointer ${PRESS_FILL} ${item.mobileOrderCls} ${
                  active
                    ? "border-b-accent bg-surface-active text-ink"
                    : "border-b-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active"
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                {item.mobileLabel && (
                  <span aria-hidden="true" className="md:hidden text-nav leading-none">
                    {item.mobileLabel}
                  </span>
                )}
                {showActiveRunMark && (
                  <span
                    aria-hidden="true"
                    className="hidden md:block absolute top-1 right-1 font-mono text-[9px] leading-none text-accent"
                  >
                    ▶
                  </span>
                )}
                {showTelemetryMark && (
                  <span
                    aria-hidden="true"
                    className={`hidden md:block absolute top-1 right-1 font-mono text-[9px] leading-none ${
                      healthErr ? "text-warning" : "text-error"
                    }`}
                  >
                    ▲
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="hidden md:block w-7 h-px bg-border" aria-hidden="true" />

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
          className={`max-md:order-1 relative flex flex-col items-center justify-center gap-0.5 max-md:min-h-[52px] max-md:rounded-none md:w-11 md:h-11 md:rounded-sm border-b-2 cursor-pointer ${PRESS_FILL} ${
            sidebarOpen
              ? "border-b-accent bg-surface-active text-ink"
              : "border-b-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active"
          }`}
        >
          {sidebarOpen ? (
            <PanelLeftClose className="w-[18px] h-[18px]" aria-hidden="true" />
          ) : (
            <PanelLeftOpen className="w-[18px] h-[18px]" aria-hidden="true" />
          )}
          <span aria-hidden="true" className="md:hidden text-nav leading-none">
            Runs
          </span>
        </button>
      </div>

      <div
        role="group"
        aria-label="Utilities"
        className="max-md:contents md:flex md:flex-col md:items-center md:gap-1 md:pt-2 md:border-t md:border-border md:w-full"
      >
        <button
          type="button"
          aria-label="Command Palette"
          title="Command Palette (Ctrl+K)"
          onClick={() => setPaletteOpen(true)}
          className={`max-md:order-5 flex flex-col items-center justify-center gap-0.5 max-md:min-h-[52px] max-md:rounded-none md:w-11 md:h-11 md:rounded-sm border-b-2 border-b-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
        >
          <Command className="w-[18px] h-[18px]" aria-hidden="true" />
          <span aria-hidden="true" className="md:hidden text-nav leading-none">
            More
          </span>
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
          className={`max-md:hidden w-11 h-11 rounded-sm flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
        >
          <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
