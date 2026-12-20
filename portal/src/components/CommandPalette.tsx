import { Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../store";

type CommandGroupName =
  | "Navigation"
  | "Run Plugins"
  | "Run Diagnostics"
  | "Switch Provider"
  | "Account & Sync";

const GROUP_ORDER: readonly CommandGroupName[] = [
  "Navigation",
  "Run Plugins",
  "Run Diagnostics",
  "Switch Provider",
  "Account & Sync",
];

interface PaletteAction {
  id: string;
  title: string;
  subtitle: string;
  tag: string;
  group: CommandGroupName;
  pluginName?: string;
  isCommand?: boolean;
}

const STATIC_ACTIONS: PaletteAction[] = [
  {
    id: "view:plugins",
    title: "Python Plugins Studio",
    subtitle: "Run, edit, and create Python 3 plugins on Pixel 7 Pro",
    tag: "Plugins",
    group: "Navigation",
  },
  {
    id: "view:telemetry",
    title: "Pixel 7 Pro Telemetry",
    subtitle: "Inspect RAM, /data disk, SQLite DB, and Go heap",
    tag: "View",
    group: "Navigation",
  },
  {
    id: "open:settings",
    title: "Open Daemon Settings & API Keys",
    subtitle:
      "Configure Google Antigravity, Anthropic, OpenAI, Gemini, and default model",
    tag: "Settings",
    group: "Navigation",
  },
  {
    id: "view:mission",
    title: "Mission Control (Split View)",
    subtitle: "LLM Scratchpad + Termux Console + Job Queue",
    tag: "View",
    group: "Navigation",
  },
  {
    id: "view:scratchpad",
    title: "LLM Scratchpad Focus",
    subtitle: "Maximize prompt composer and Markdown output",
    tag: "View",
    group: "Navigation",
  },
  {
    id: "view:terminal",
    title: "Live Termux Terminal Focus",
    subtitle: "Maximize live WSS console and shell bar",
    tag: "View",
    group: "Navigation",
  },
  {
    id: "toggle:sidebar",
    title: "Toggle Job Queue Sidebar",
    subtitle: "Show or hide persisted SQLite run history",
    tag: "Layout",
    group: "Navigation",
  },
  {
    id: "plugin:sys-audit",
    title: "Run Plugin → Pixel 7 Pro Health Report (sys-audit)",
    subtitle: "Execute Python sys-audit plugin live",
    tag: "Plugins",
    group: "Run Plugins",
  },
  {
    id: "diag:sys",
    title: "Run Phone System Check",
    subtitle: "uname -a && uptime && free -h",
    tag: "Shell",
    group: "Run Diagnostics",
    isCommand: true,
  },
  {
    id: "diag:disk",
    title: "Inspect Disk & SQLite State",
    subtitle: "df -h /data && ls -lh ~/harness",
    tag: "Shell",
    group: "Run Diagnostics",
    isCommand: true,
  },
  {
    id: "diag:ps",
    title: "Inspect Running Processes",
    subtitle: "ps -ef | head -n 25",
    tag: "Shell",
    group: "Run Diagnostics",
    isCommand: true,
  },
  {
    id: "diag:logs",
    title: "Tail Harness Daemon Logs",
    subtitle: "tail -n 30 ~/.local/state/harness-daemon/daemon.log",
    tag: "Shell",
    group: "Run Diagnostics",
    isCommand: true,
  },
  {
    id: "prov:antigravity",
    title: "Switch Provider → Google Antigravity (OAuth)",
    subtitle: "Use Google Antigravity via agy CLI on Pixel 7 Pro",
    tag: "Provider",
    group: "Switch Provider",
  },
  {
    id: "prov:anthropic",
    title: "Switch Provider → Anthropic (Claude)",
    subtitle: "Use Anthropic Messages SSE streaming",
    tag: "Provider",
    group: "Switch Provider",
  },
  {
    id: "prov:openai",
    title: "Switch Provider → OpenAI / Compatible",
    subtitle: "Use OpenAI / OpenRouter / Ollama SSE",
    tag: "Provider",
    group: "Switch Provider",
  },
  {
    id: "prov:gemini",
    title: "Switch Provider → Google Gemini",
    subtitle: "Use Google Gemini SSE streaming",
    tag: "Provider",
    group: "Switch Provider",
  },
  {
    id: "prov:echo",
    title: "Switch Provider → Echo (Local Test)",
    subtitle: "Test Markdown token streaming with zero API key",
    tag: "Provider",
    group: "Switch Provider",
  },
  {
    id: "auth:antigravity",
    title: "Sign in to Google Antigravity (OAuth)",
    subtitle: "One-click Google sign-in via Pixel 7 Pro or remote browser code",
    tag: "Auth",
    group: "Account & Sync",
  },
  {
    id: "sync:all",
    title: "Sync Daemon Now",
    subtitle: "Refresh health, telemetry, runs, plugins, and settings",
    tag: "Action",
    group: "Account & Sync",
  },
];

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const PRESS_TRANSITION_CLASS =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

function optionDomId(id: string): string {
  return `cmd-opt-${id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

function groupDomId(group: CommandGroupName): string {
  return `cmd-group-${group.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

function trapFocusKeyDown(
  ev: React.KeyboardEvent<HTMLElement>,
  container: HTMLElement | null,
) {
  if (ev.key !== "Tab" || !container) return;
  const focusables = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1);

  if (focusables.length === 0) {
    ev.preventDefault();
    container.focus();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;

  if (ev.shiftKey) {
    if (!active || active === first || !container.contains(active)) {
      ev.preventDefault();
      last.focus();
    }
  } else if (!active || active === last || !container.contains(active)) {
    ev.preventDefault();
    first.focus();
  }
}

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
    pluginsInfo,
    launchPlugin,
    launchShell,
    startOneClickGoogleLogin,
    notify,
  } = useApp();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  // Body scroll lock, initial input focus, and return-focus on close
  useEffect(() => {
    if (!paletteOpen) return;
    setQuery("");
    setActiveIndex(0);

    const prevFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
      if (prevFocused && prevFocused.isConnected) {
        prevFocused.focus();
      }
    };
  }, [paletteOpen]);

  const allActions = useMemo<PaletteAction[]>(() => {
    const dynamicPlugins: PaletteAction[] = pluginsInfo.plugins
      .filter((p) => p.name && p.name !== "sys-audit")
      .map((p) => ({
        id: `plugin-dyn:${p.name}`,
        title: `Run Plugin → ${p.title || p.name} (${p.name})`,
        subtitle: p.description || `Execute Python ${p.name} plugin live`,
        tag: "Plugins",
        group: "Run Plugins" as const,
        pluginName: p.name,
      }));
    return [...STATIC_ACTIONS, ...dynamicPlugins];
  }, [pluginsInfo.plugins]);

  const { groupedMatches, flatMatches } = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matched =
      tokens.length === 0
        ? allActions
        : allActions.filter((a) => {
            const haystack =
              `${a.title} ${a.subtitle} ${a.tag} ${a.group} ${a.id}`.toLowerCase();
            return tokens.every((t) => haystack.includes(t));
          });

    const groups: {
      name: CommandGroupName;
      items: { action: PaletteAction; flatIndex: number }[];
    }[] = [];
    const flat: PaletteAction[] = [];

    for (const groupName of GROUP_ORDER) {
      const itemsInGroup = matched.filter((a) => a.group === groupName);
      if (itemsInGroup.length === 0) continue;
      groups.push({
        name: groupName,
        items: itemsInGroup.map((action) => {
          const flatIndex = flat.length;
          flat.push(action);
          return { action, flatIndex };
        }),
      });
    }

    return { groupedMatches: groups, flatMatches: flat };
  }, [allActions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const clampedIndex =
    flatMatches.length === 0
      ? 0
      : Math.min(activeIndex, flatMatches.length - 1);
  const activeAction = flatMatches[clampedIndex] ?? null;

  useEffect(() => {
    if (!paletteOpen || !activeAction) return;
    const el = optionRefs.current.get(activeAction.id);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [paletteOpen, activeAction]);

  const runAction = useCallback(
    (action: PaletteAction) => {
      setPaletteOpen(false);
      setQuery("");

      if (action.pluginName) {
        void launchPlugin(action.pluginName, {});
        return;
      }

      switch (action.id) {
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

  return createPortal(
    <div
      className="ui-enter-backdrop fixed inset-0 z-50 bg-canvas/72 flex items-end sm:items-start justify-center p-0 sm:pt-20 sm:px-4"
      onClick={() => setPaletteOpen(false)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-palette-title"
        tabIndex={-1}
        onKeyDown={(ev) => trapFocusKeyDown(ev, dialogRef.current)}
        className="ui-enter-dialog w-full sm:max-w-[32rem] max-h-[85dvh] sm:max-h-[75dvh] bg-surface border-t border-border-bright sm:border sm:border-border-bright flex flex-col pb-[env(safe-area-inset-bottom)] sm:pb-0 focus-visible:-outline-offset-2"
        onClick={(ev) => ev.stopPropagation()}
      >
        <h2 id="command-palette-title" className="sr-only">
          Command Palette
        </h2>

        {/* Search header — always first so it remains visible above mobile keyboard */}
        <div className="shrink-0 px-3 sm:px-4 py-2.5 border-b border-border bg-surface flex items-center gap-2">
          <Search
            aria-hidden="true"
            className="w-[18px] h-[18px] text-ink-muted shrink-0"
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-autocomplete="list"
            aria-activedescendant={
              activeAction ? optionDomId(activeAction.id) : undefined
            }
            autoFocus
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === "ArrowDown") {
                ev.preventDefault();
                if (flatMatches.length > 0) {
                  setActiveIndex((i) => (i + 1) % flatMatches.length);
                }
              } else if (ev.key === "ArrowUp") {
                ev.preventDefault();
                if (flatMatches.length > 0) {
                  setActiveIndex(
                    (i) => (i - 1 + flatMatches.length) % flatMatches.length,
                  );
                }
              } else if (ev.key === "Enter") {
                ev.preventDefault();
                const target = flatMatches[clampedIndex] ?? flatMatches[0];
                if (target) {
                  runAction(target);
                }
              } else if (ev.key === "Escape") {
                ev.preventDefault();
                setPaletteOpen(false);
              }
            }}
            placeholder="Search views, commands, or diagnostics..."
            aria-label="Search commands"
            className={`flex-1 min-w-0 min-h-11 bg-canvas border border-input rounded-sm px-3 py-2 text-entry text-ink placeholder:text-ink-muted focus:border-accent ${PRESS_TRANSITION_CLASS}`}
          />
          <button
            type="button"
            onClick={() => setPaletteOpen(false)}
            aria-label="Close Command Palette"
            className={`min-h-11 px-3 rounded-sm bg-canvas border border-border-bright font-mono text-meta text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer shrink-0 ${PRESS_TRANSITION_CLASS}`}
          >
            Esc
          </button>
        </div>

        {/* Grouped listbox */}
        <div
          id="command-palette-list"
          role="listbox"
          aria-label="Commands"
          className="flex-1 min-h-0 overflow-y-auto py-1"
        >
          {flatMatches.length === 0 ? (
            <div className="ui-enter-fade px-3 sm:px-4 py-6 text-left">
              <p className="text-reading text-ink-secondary">
                No matching commands for &ldquo;{query}&rdquo;.
              </p>
            </div>
          ) : (
            groupedMatches.map((group, groupIdx) => {
              const headingId = groupDomId(group.name);
              return (
                <div
                  key={group.name}
                  role="group"
                  aria-labelledby={headingId}
                  className={groupIdx > 0 ? "border-t border-border" : undefined}
                >
                  <div
                    id={headingId}
                    className="px-3 sm:px-4 pt-3 pb-1.5 font-mono text-meta font-semibold text-ink-muted select-none flex items-center justify-between gap-2"
                  >
                    <span>{group.name}</span>
                    <span
                      aria-hidden="true"
                      className="font-mono text-meta text-ink-muted tabular-nums"
                    >
                      {group.items.length}
                    </span>
                  </div>
                  {group.items.map(({ action: act, flatIndex }) => {
                    const isActive = flatIndex === clampedIndex;
                    return (
                      <button
                        key={act.id}
                        id={optionDomId(act.id)}
                        ref={(el) => {
                          if (el) {
                            optionRefs.current.set(act.id, el);
                          } else {
                            optionRefs.current.delete(act.id);
                          }
                        }}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={() => runAction(act)}
                        className={`w-full min-h-12 px-3 sm:px-4 py-2 rounded-none flex items-center justify-between gap-3 text-left cursor-pointer border-l-[3px] focus-visible:-outline-offset-2 ${PRESS_TRANSITION_CLASS} ${
                          isActive
                            ? "border-l-accent bg-surface-active text-ink"
                            : "border-l-transparent bg-transparent text-ink-secondary hover:bg-surface-hover hover:text-ink"
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-action text-ink truncate">
                            {act.title}
                          </div>
                          <div
                            className={
                              act.isCommand
                                ? "font-mono text-log text-ink-secondary truncate"
                                : "font-mono text-meta text-ink-muted truncate"
                            }
                          >
                            {act.subtitle}
                          </div>
                        </div>
                        <span
                          aria-hidden="true"
                          className={`font-mono text-meta shrink-0 ${
                            isActive ? "text-accent font-semibold" : "text-ink-muted"
                          }`}
                        >
                          {isActive ? "Enter" : act.tag}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {/* Footer with plain shortcut text */}
        <div className="shrink-0 px-3 sm:px-4 py-2.5 border-t border-border bg-surface flex items-center justify-between gap-3 font-mono text-meta text-ink-muted select-none">
          <span>↑/↓ Navigate · Enter Run · Esc Close</span>
          <span className="tabular-nums shrink-0">
            {flatMatches.length}{" "}
            {flatMatches.length === 1 ? "command" : "commands"}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
