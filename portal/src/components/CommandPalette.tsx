import { Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../store";

interface PaletteAction {
  id: string;
  title: string;
  subtitle: string;
  tag: string;
}

const ACTIONS: PaletteAction[] = [
  {
    id: "view:mission",
    title: "Mission Control (Split View)",
    subtitle: "LLM Scratchpad + Termux Console + Job Queue",
    tag: "View",
  },
  {
    id: "view:scratchpad",
    title: "LLM Scratchpad Focus",
    subtitle: "Maximize prompt composer and Markdown output",
    tag: "View",
  },
  {
    id: "view:terminal",
    title: "Live Termux Terminal Focus",
    subtitle: "Maximize live WSS console and shell bar",
    tag: "View",
  },
  {
    id: "view:plugins",
    title: "Python Plugins Studio",
    subtitle: "Run, edit, and create Python 3 plugins on Pixel 7 Pro",
    tag: "Plugins",
  },
  {
    id: "plugin:sys-audit",
    title: "Run Plugin → Pixel 7 Pro Health Report (sys-audit)",
    subtitle: "Execute Python sys-audit plugin live",
    tag: "Plugins",
  },
  {
    id: "view:telemetry",
    title: "Pixel 7 Pro Telemetry",
    subtitle: "Inspect RAM, /data disk, SQLite DB, and Go heap",
    tag: "View",
  },
  {
    id: "toggle:sidebar",
    title: "Toggle Job Queue Sidebar",
    subtitle: "Show or hide persisted SQLite run history",
    tag: "Layout",
  },
  {
    id: "auth:antigravity",
    title: "Sign in to Google Antigravity (OAuth)",
    subtitle: "One-click Google sign-in via Pixel 7 Pro or remote browser code",
    tag: "Auth",
  },
  {
    id: "open:settings",
    title: "Open Daemon Settings & API Keys",
    subtitle:
      "Configure Google Antigravity, Anthropic, OpenAI, Gemini, and default model",
    tag: "Settings",
  },
  {
    id: "sync:all",
    title: "Sync Daemon Now",
    subtitle: "Refresh health, telemetry, runs, plugins, and settings",
    tag: "Action",
  },
  {
    id: "diag:sys",
    title: "Run Phone System Check",
    subtitle: "uname -a && uptime && free -h",
    tag: "Shell",
  },
  {
    id: "diag:disk",
    title: "Inspect Disk & SQLite State",
    subtitle: "df -h /data && ls -lh ~/harness",
    tag: "Shell",
  },
  {
    id: "diag:ps",
    title: "Inspect Running Processes",
    subtitle: "ps -ef | head -n 25",
    tag: "Shell",
  },
  {
    id: "diag:logs",
    title: "Tail Harness Daemon Logs",
    subtitle: "tail -n 30 ~/.local/state/harness-daemon/daemon.log",
    tag: "Shell",
  },
  {
    id: "prov:antigravity",
    title: "Switch Provider → Google Antigravity (OAuth)",
    subtitle: "Use Google Antigravity via agy CLI on Pixel 7 Pro",
    tag: "Provider",
  },
  {
    id: "prov:anthropic",
    title: "Switch Provider → Anthropic (Claude)",
    subtitle: "Use Anthropic Messages SSE streaming",
    tag: "Provider",
  },
  {
    id: "prov:openai",
    title: "Switch Provider → OpenAI / Compatible",
    subtitle: "Use OpenAI / OpenRouter / Ollama SSE",
    tag: "Provider",
  },
  {
    id: "prov:gemini",
    title: "Switch Provider → Google Gemini",
    subtitle: "Use Google Gemini SSE streaming",
    tag: "Provider",
  },
  {
    id: "prov:echo",
    title: "Switch Provider → Echo (Local Test)",
    subtitle: "Test Markdown token streaming with zero API key",
    tag: "Provider",
  },
];

export function CommandPalette() {
  const {
    paletteOpen,
    setPaletteOpen,
    setView,
    setSidebarOpen,
    setSettingsOpen,
    setComposerProvider,
    syncAll,
    refreshPlugins,
    refreshTelemetry,
    refreshSettings,
    refreshAntigravityAuth,
    launchPlugin,
    launchShell,
    startOneClickGoogleLogin,
    notify,
  } = useApp();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (paletteOpen) {
      setQuery("");
      setActiveIndex(0);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [paletteOpen]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ACTIONS;
    return ACTIONS.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.subtitle.toLowerCase().includes(q) ||
        a.tag.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q),
    );
  }, [query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runAction = useCallback(
    (id: string) => {
      setPaletteOpen(false);
      setQuery("");

      switch (id) {
        case "view:mission":
          setView("mission_control");
          break;
        case "view:scratchpad":
          setView("scratchpad_only");
          break;
        case "view:terminal":
          setView("terminal_only");
          break;
        case "view:plugins":
          void refreshPlugins();
          setView("plugins");
          break;
        case "plugin:sys-audit":
          void launchPlugin("sys-audit", {});
          break;
        case "view:telemetry":
          void refreshTelemetry();
          setView("telemetry");
          break;
        case "toggle:sidebar":
          setSidebarOpen((v) => !v);
          break;
        case "auth:antigravity":
          void startOneClickGoogleLogin();
          break;
        case "open:settings":
          void refreshAntigravityAuth();
          void refreshSettings();
          setSettingsOpen(true);
          break;
        case "sync:all":
          syncAll();
          notify("Synced with Pixel 7 Pro");
          break;
        case "diag:sys":
          setView("mission_control");
          void launchShell("uname -a && uptime && free -h");
          break;
        case "diag:disk":
          setView("mission_control");
          void launchShell("df -h /data && ls -lh ~/harness");
          break;
        case "diag:ps":
          setView("mission_control");
          void launchShell("ps -ef | head -n 25");
          break;
        case "diag:logs":
          setView("mission_control");
          void launchShell(
            "tail -n 30 ~/.local/state/harness-daemon/daemon.log",
          );
          break;
        case "prov:antigravity":
          setComposerProvider("antigravity");
          notify("Provider switched to Google Antigravity");
          break;
        case "prov:anthropic":
          setComposerProvider("anthropic");
          notify("Provider switched to Anthropic");
          break;
        case "prov:openai":
          setComposerProvider("openai");
          notify("Provider switched to OpenAI");
          break;
        case "prov:gemini":
          setComposerProvider("gemini");
          notify("Provider switched to Google Gemini");
          break;
        case "prov:echo":
          setComposerProvider("echo");
          notify("Provider switched to Echo");
          break;
        default:
          break;
      }
    },
    [
      launchPlugin,
      launchShell,
      notify,
      refreshAntigravityAuth,
      refreshPlugins,
      refreshSettings,
      refreshTelemetry,
      setComposerProvider,
      setPaletteOpen,
      setSettingsOpen,
      setSidebarOpen,
      setView,
      startOneClickGoogleLogin,
      syncAll,
    ],
  );

  if (!paletteOpen) return null;

  const clampedIndex =
    matches.length === 0 ? 0 : Math.min(activeIndex, matches.length - 1);

  return (
    <div
      className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-xs flex items-start justify-center pt-16 sm:pt-20 px-4"
      onClick={() => setPaletteOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        className="w-full max-w-lg rounded-lg bg-surface-raised border border-border-bright shadow-2xl shadow-black/70 overflow-hidden"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="px-3.5 py-2.5 border-b border-border bg-sunken flex items-center gap-2.5">
          <Search className="w-4 h-4 text-ink-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            autoFocus
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === "ArrowDown") {
                ev.preventDefault();
                if (matches.length > 0) {
                  setActiveIndex((i) => (i + 1) % matches.length);
                }
              } else if (ev.key === "ArrowUp") {
                ev.preventDefault();
                if (matches.length > 0) {
                  setActiveIndex(
                    (i) => (i - 1 + matches.length) % matches.length,
                  );
                }
              } else if (ev.key === "Enter") {
                ev.preventDefault();
                const target = matches[clampedIndex] ?? matches[0];
                if (target) {
                  runAction(target.id);
                }
              } else if (ev.key === "Escape") {
                ev.preventDefault();
                setPaletteOpen(false);
              }
            }}
            placeholder="Type a command, view, provider, or diagnostic..."
            aria-label="Search commands"
            className="flex-1 bg-transparent border-0 rounded-sm px-1 py-0.5 focus:outline-none text-sm text-ink placeholder:text-ink-muted"
          />
          <button
            type="button"
            onClick={() => setPaletteOpen(false)}
            className="px-1.5 py-0.5 rounded-sm bg-surface-raised border border-border text-[10px] font-mono text-ink-muted hover:text-ink hover:border-border-bright cursor-pointer transition-colors"
          >
            <kbd className="font-mono">ESC</kbd>
          </button>
        </div>

        <div
          role="listbox"
          aria-label="Commands"
          className="max-h-80 overflow-y-auto p-1.5 space-y-0.5"
        >
          {matches.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-ink-muted">
              No matching commands for &ldquo;{query}&rdquo;
            </div>
          ) : (
            matches.map((act, idx) => {
              const isActive = idx === clampedIndex;
              return (
                <button
                  key={act.id}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runAction(act.id)}
                  className={`w-full px-3 py-2 rounded-md flex items-center justify-between gap-3 text-left cursor-pointer transition-colors border ${
                    isActive
                      ? "bg-surface-active text-ink border-border-bright"
                      : "bg-transparent hover:bg-surface-hover border-transparent"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-ink truncate">
                      {act.title}
                    </div>
                    <div className="text-[11px] font-mono text-ink-muted truncate">
                      {act.subtitle}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-sm text-[10px] font-mono bg-sunken border border-border text-ink-secondary shrink-0">
                    {act.tag}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-border-subtle bg-surface flex items-center justify-between gap-3 text-[10px] font-mono text-ink-muted select-none">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded-sm bg-sunken border border-border text-ink-secondary">
                ↑↓
              </kbd>
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded-sm bg-sunken border border-border text-ink-secondary">
                ↵
              </kbd>
              <span>Run</span>
            </span>
          </div>
          <span className="tabular-nums">
            {matches.length} {matches.length === 1 ? "command" : "commands"}
          </span>
        </div>
      </div>
    </div>
  );
}
