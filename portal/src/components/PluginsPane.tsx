import {
  ChevronDown,
  ChevronUp,
  Code2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api";
import { useApp } from "../store";
import type { PluginArg, PluginDetail, PluginManifest } from "../types";
import { Skeleton, Spinner } from "./ui/motion";

const PLUGIN_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

const PRESS_TRANSITION =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

const NEW_PLUGIN_TEMPLATE = `import json, sys

params = json.loads(sys.stdin.read() or "{}")
message = str(params.get("message", "Hello from Python on Pixel 7 Pro!")).strip()

print("@@LOG:Running custom Python plugin...")
print(f"# Custom Plugin Output\\n\\n> {message}\\n")
print("- Executed natively on Pixel 7 Pro ARM64 Python")
print("- Streamed live over Tailscale WSS & persisted in SQLite")
`;

const NEW_PLUGIN_DEFAULT_ARGS: PluginArg[] = [
  {
    name: "message",
    label: "Message",
    type: "text",
    required: true,
    default: "Hello from Pixel 7 Pro!",
    placeholder: "Type anything...",
  },
];

function buildDefaultArgValues(args: PluginArg[]): Record<string, string> {
  const next: Record<string, string> = {};
  for (const arg of args) {
    next[arg.name] = arg.default ?? "";
  }
  return next;
}

function DeletePluginDialog({
  open,
  pluginName,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  pluginName: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    confirmBtnRef.current?.focus();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !busy) {
        ev.preventDefault();
        ev.stopPropagation();
        onCancel();
        return;
      }
      if (ev.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      prevActive?.focus?.();
    };
  }, [busy, onCancel, open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="ui-enter-backdrop fixed inset-0 z-50 bg-canvas/72 flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-plugin-dialog-title"
        aria-describedby="delete-plugin-dialog-desc"
        className="ui-enter-dialog w-full max-w-md rounded-none bg-surface border border-border-bright"
      >
        <div className="px-4 py-4 border-b border-border space-y-2">
          <h3 id="delete-plugin-dialog-title" className="text-title text-ink">
            Delete {pluginName}?
          </h3>
          <p
            id="delete-plugin-dialog-desc"
            className="text-reading text-ink-secondary"
          >
            This permanently removes{" "}
            <code className="font-mono text-log text-ink">
              plugins/{pluginName}
            </code>{" "}
            from your Pixel 7 Pro. This action cannot be undone.
          </p>
        </div>

        <div className="px-4 py-3 bg-canvas flex flex-wrap items-center justify-end gap-2">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={`min-h-11 px-4 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted border border-border-bright text-action text-ink cursor-pointer ${PRESS_TRANSITION}`}
          >
            Cancel
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            data-confirm="true"
            disabled={busy}
            aria-busy={busy}
            onClick={onConfirm}
            className={`min-h-11 px-4 rounded-sm bg-destructive text-destructive-foreground border border-destructive active:bg-surface-active active:text-ink active:border-border-bright disabled:bg-surface disabled:text-ink-muted disabled:border-border text-action inline-flex items-center gap-1.5 cursor-pointer ${PRESS_TRANSITION}`}
          >
            {busy ? (
              <Spinner data-icon="inline-start" size="sm" />
            ) : (
              <Trash2
                data-icon="inline-start"
                className="w-[18px] h-[18px] shrink-0"
                aria-hidden="true"
              />
            )}
            <span>{busy ? "Deleting..." : `Delete ${pluginName}`}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function PluginsPane() {
  const {
    baseUrl,
    healthErr,
    pluginsInfo,
    refreshPlugins,
    launchPlugin,
    notify,
  } = useApp();

  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [activeTab, setActiveTab] = useState<"run" | "code">("run");
  const [argValues, setArgValues] = useState<Record<string, string>>({});
  const [runError, setRunError] = useState<string | null>(null);
  const [runningPlugin, setRunningPlugin] = useState(false);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [catalogFilter, setCatalogFilter] = useState("");
  const [mobileCatalogOpen, setMobileCatalogOpen] = useState(true);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Editor state
  const [edSlug, setEdSlug] = useState("");
  const [edTitle, setEdTitle] = useState("");
  const [edDesc, setEdDesc] = useState("");
  const [edCategory, setEdCategory] = useState("custom");
  const [edEntrypoint, setEdEntrypoint] = useState("main.py");
  const [edOutputMode, setEdOutputMode] = useState<"markdown" | "terminal">(
    "markdown",
  );
  const [edArgsJson, setEdArgsJson] = useState("[]");
  const [edCode, setEdCode] = useState("");
  const [edBusy, setEdBusy] = useState(false);
  const [loadingPluginDetail, setLoadingPluginDetail] = useState(false);
  const loadSeqRef = useRef(0);
  const [edMsg, setEdMsg] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const loadPluginIntoEditor = useCallback(
    async (name: string) => {
      const reqSeq = ++loadSeqRef.current;
      setCreatingNew(false);
      setSelectedName(name);
      setRunError(null);
      setEdMsg(null);
      setLoadingPluginDetail(true);

      const listed = pluginsInfo.plugins.find((p) => p.name === name);
      if (listed) {
        setArgValues(buildDefaultArgValues(listed.args));
        setEdSlug(listed.name);
        setEdTitle(listed.title);
        setEdDesc(listed.description);
        setEdCategory(listed.category || "custom");
        setEdEntrypoint(listed.entrypoint || "main.py");
        setEdOutputMode(
          listed.output_mode === "terminal" ? "terminal" : "markdown",
        );
        setEdArgsJson(JSON.stringify(listed.args ?? [], null, 2));
      }

      try {
        const detail = await api.getPlugin(baseUrl, name);
        if (loadSeqRef.current !== reqSeq) return;
        setEdSlug(detail.manifest.name);
        setEdTitle(detail.manifest.title);
        setEdDesc(detail.manifest.description);
        setEdCategory(detail.manifest.category || "custom");
        setEdEntrypoint(
          detail.manifest.entrypoint || listed?.entrypoint || "main.py",
        );
        setEdOutputMode(
          detail.manifest.output_mode === "terminal" ? "terminal" : "markdown",
        );
        setEdArgsJson(JSON.stringify(detail.manifest.args ?? [], null, 2));
        setEdCode(detail.code);
        setArgValues(buildDefaultArgValues(detail.manifest.args ?? []));
      } catch (err) {
        if (loadSeqRef.current !== reqSeq) return;
        setEdMsg({
          kind: "error",
          text: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (loadSeqRef.current === reqSeq) {
          setLoadingPluginDetail(false);
        }
      }
    },
    [baseUrl, pluginsInfo.plugins],
  );

  // Auto-select first plugin when catalog loads
  useEffect(() => {
    if (
      !creatingNew &&
      selectedName === null &&
      pluginsInfo.plugins.length > 0
    ) {
      void loadPluginIntoEditor(pluginsInfo.plugins[0].name);
    }
  }, [creatingNew, loadPluginIntoEditor, pluginsInfo.plugins, selectedName]);

  const selectedManifest: PluginManifest | null = useMemo(() => {
    if (!selectedName) return null;
    return pluginsInfo.plugins.find((p) => p.name === selectedName) ?? null;
  }, [pluginsInfo.plugins, selectedName]);

  const filteredPlugins = useMemo(() => {
    const q = catalogFilter.trim().toLowerCase();
    if (!q) return pluginsInfo.plugins;
    return pluginsInfo.plugins.filter((p) => {
      const haystack =
        `${p.name} ${p.title} ${p.category} ${p.description} ${p.output_mode}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [catalogFilter, pluginsInfo.plugins]);

  const handleRefreshCatalog = async () => {
    if (refreshingCatalog) return;
    setRefreshingCatalog(true);
    try {
      await refreshPlugins();
      notify("Refreshed Python plugins");
    } finally {
      setRefreshingCatalog(false);
    }
  };

  const startNewPlugin = () => {
    loadSeqRef.current += 1;
    setLoadingPluginDetail(false);
    setCreatingNew(true);
    setSelectedName(null);
    setActiveTab("code");
    setRunError(null);
    setEdSlug("my-plugin");
    setEdTitle("My Python Plugin");
    setEdDesc("Runs custom Python on your Pixel 7 Pro.");
    setEdCategory("custom");
    setEdEntrypoint("main.py");
    setEdOutputMode("markdown");
    setEdArgsJson(JSON.stringify(NEW_PLUGIN_DEFAULT_ARGS, null, 2));
    setEdCode(NEW_PLUGIN_TEMPLATE);
    setEdMsg(null);
  };

  const handleRunSelected = async () => {
    if (!selectedManifest || runningPlugin) return;
    setRunError(null);

    const parsedArgs: Record<string, string | number | boolean> = {};
    for (const arg of selectedManifest.args) {
      const label = arg.label?.trim() || arg.name;
      const rawVal = argValues[arg.name] ?? arg.default ?? "";
      const trimmed = rawVal.trim();

      if (arg.required && trimmed.length === 0) {
        setRunError(`"${label}" is required.`);
        return;
      }

      if (arg.type === "number") {
        if (trimmed.length === 0) {
          continue;
        }
        const coerced = Number(trimmed);
        if (!Number.isFinite(coerced)) {
          setRunError(`"${label}" must be a valid finite number.`);
          return;
        }
        parsedArgs[arg.name] = coerced;
      } else {
        parsedArgs[arg.name] = rawVal;
      }
    }

    setRunningPlugin(true);
    try {
      await launchPlugin(selectedManifest.name, parsedArgs);
    } finally {
      setRunningPlugin(false);
    }
  };

  const handleSavePlugin = async () => {
    const slug = edSlug.trim().toLowerCase();
    if (!PLUGIN_SLUG_RE.test(slug)) {
      setEdMsg({
        kind: "error",
        text: "Slug must match ^[a-z0-9][a-z0-9_-]{0,47}$ (e.g. my-plugin).",
      });
      return;
    }

    let parsedArgs: PluginArg[];
    try {
      const decoded: unknown = JSON.parse(edArgsJson || "[]");
      if (!Array.isArray(decoded)) {
        setEdMsg({
          kind: "error",
          text: "Args schema JSON must be a JSON array of argument definitions.",
        });
        return;
      }
      for (const item of decoded) {
        if (
          typeof item !== "object" ||
          item === null ||
          typeof (item as PluginArg).name !== "string" ||
          !(item as PluginArg).name.trim()
        ) {
          setEdMsg({
            kind: "error",
            text: "Every arg entry in Args Schema JSON must have a non-empty string 'name'.",
          });
          return;
        }
      }
      parsedArgs = decoded as PluginArg[];
    } catch (err) {
      setEdMsg({
        kind: "error",
        text: `Invalid args JSON: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }

    const preservedEntrypoint = creatingNew
      ? "main.py"
      : edEntrypoint.trim() || selectedManifest?.entrypoint || "main.py";

    setEdBusy(true);
    setEdMsg(null);

    const detail: PluginDetail = {
      manifest: {
        name: slug,
        title: edTitle.trim() || slug,
        description: edDesc.trim(),
        category: edCategory.trim() || "custom",
        entrypoint: preservedEntrypoint,
        output_mode: edOutputMode,
        args: parsedArgs,
      },
      code: edCode,
    };

    try {
      const saved = await api.savePlugin(baseUrl, slug, detail);
      setCreatingNew(false);
      setSelectedName(saved.manifest.name);
      setEdSlug(saved.manifest.name);
      setEdTitle(saved.manifest.title);
      setEdDesc(saved.manifest.description);
      setEdCategory(saved.manifest.category || "custom");
      setEdEntrypoint(saved.manifest.entrypoint || preservedEntrypoint);
      setEdOutputMode(
        saved.manifest.output_mode === "terminal" ? "terminal" : "markdown",
      );
      setEdArgsJson(JSON.stringify(saved.manifest.args ?? [], null, 2));
      setEdCode(saved.code);
      setArgValues(buildDefaultArgValues(saved.manifest.args ?? []));
      await refreshPlugins();
      setEdMsg({
        kind: "ok",
        text: "Saved directly to Pixel 7 Pro!",
      });
      notify(`Saved plugin '${saved.manifest.name}'`);
    } catch (err) {
      setEdMsg({
        kind: "error",
        text: `Save failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setEdBusy(false);
    }
  };

  const handleDeletePlugin = async () => {
    if (!selectedName || edBusy) return;
    const target = selectedName;
    setEdBusy(true);
    setEdMsg(null);
    try {
      await api.deletePlugin(baseUrl, target);
      setConfirmDeleteOpen(false);
      setSelectedName(null);
      setCreatingNew(false);
      await refreshPlugins();
      notify(`Deleted plugin '${target}'`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setConfirmDeleteOpen(false);
      setEdMsg({ kind: "error", text: `Delete failed: ${msg}` });
      notify(`Delete failed: ${msg}`);
    } finally {
      setEdBusy(false);
    }
  };

  const handleCodeKeyDown = (ev: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.key !== "Tab") return;
    ev.preventDefault();
    const el = ev.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const nextValue = `${edCode.slice(0, start)}    ${edCode.slice(end)}`;
    setEdCode(nextValue);
    window.requestAnimationFrame(() => {
      el.selectionStart = start + 4;
      el.selectionEnd = start + 4;
    });
  };

  const pythonSummary = pluginsInfo.python_installed
    ? pluginsInfo.python_version || "python3"
    : "python3 not found";

  return (
    <section className="flex-1 min-h-0 flex flex-col md:flex-row bg-canvas overflow-hidden">
      {/* Searchable Catalog Index (collapsible on phones) */}
      <aside
        aria-label="Python Plugins Catalog"
        className={`w-full md:w-80 shrink-0 bg-surface border-b md:border-b-0 md:border-r border-border flex flex-col min-h-0 ${
          mobileCatalogOpen ? "max-h-80 md:max-h-none" : "max-h-none"
        }`}
      >
        <div className="min-h-12 px-3 py-1 border-b border-border flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-section text-ink truncate">
              Python Plugins
            </span>
            {!mobileCatalogOpen && selectedManifest && (
              <span className="md:hidden block font-mono text-meta text-ink-muted truncate">
                {selectedManifest.title || selectedManifest.name}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={refreshingCatalog}
              aria-busy={refreshingCatalog}
              onClick={() => {
                void handleRefreshCatalog();
              }}
              aria-label="Refresh plugins"
              title="Refresh plugins from Pixel 7 Pro"
              className={`min-h-11 min-w-11 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted border border-border-bright text-ink-secondary hover:text-ink inline-flex items-center justify-center cursor-pointer ${PRESS_TRANSITION}`}
            >
              {refreshingCatalog ? (
                <Spinner size="xs" />
              ) : (
                <RefreshCw
                  className="w-[18px] h-[18px] shrink-0"
                  aria-hidden="true"
                />
              )}
            </button>
            <button
              type="button"
              onClick={startNewPlugin}
              className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active border border-border-bright text-action text-ink inline-flex items-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
            >
              <Plus
                className="w-[18px] h-[18px] shrink-0"
                aria-hidden="true"
              />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileCatalogOpen((v) => !v)}
              aria-expanded={mobileCatalogOpen}
              aria-label={
                mobileCatalogOpen
                  ? "Collapse plugin catalog"
                  : "Expand plugin catalog"
              }
              className={`md:hidden min-h-11 min-w-11 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active border border-border-bright text-ink inline-flex items-center justify-center cursor-pointer ${PRESS_TRANSITION}`}
            >
              {mobileCatalogOpen ? (
                <ChevronUp
                  className="w-[18px] h-[18px] shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <ChevronDown
                  className="w-[18px] h-[18px] shrink-0"
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </div>

        {/* Python version & count as plain text */}
        <div className="px-3 py-2 border-b border-border bg-canvas font-mono text-meta tabular-nums space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <span
              className={
                pluginsInfo.python_installed
                  ? "text-success font-semibold truncate"
                  : "text-error font-semibold truncate"
              }
            >
              <span aria-hidden="true">
                {pluginsInfo.python_installed ? "✓ " : "× "}
              </span>
              <span>{pythonSummary}</span>
            </span>
            <span className="text-ink-muted shrink-0">
              {pluginsInfo.plugins.length} plugins
            </span>
          </div>
          {pluginsInfo.plugins_dir && (
            <div
              className="text-ink-muted truncate"
              title={pluginsInfo.plugins_dir}
            >
              {pluginsInfo.plugins_dir}
            </div>
          )}
        </div>

        <div
          className={`${
            mobileCatalogOpen ? "flex" : "hidden md:flex"
          } flex-1 min-h-0 flex-col`}
        >
          {/* Search filter */}
          {pluginsInfo.plugins.length > 0 && (
            <div className="px-3 py-2 border-b border-border bg-surface">
              <div className="relative flex items-center">
                <Search
                  aria-hidden="true"
                  className="w-[18px] h-[18px] text-ink-muted absolute left-3 pointer-events-none"
                />
                <input
                  type="text"
                  aria-label="Filter plugins"
                  value={catalogFilter}
                  onChange={(ev) => setCatalogFilter(ev.target.value)}
                  placeholder="Filter plugins..."
                  className="w-full min-h-11 bg-canvas border border-input rounded-sm pl-10 pr-11 font-mono text-entry sm:text-log text-ink placeholder:text-ink-muted"
                />
                {catalogFilter && (
                  <button
                    type="button"
                    aria-label="Clear plugin filter"
                    onClick={() => setCatalogFilter("")}
                    className={`absolute right-0 min-h-11 min-w-11 inline-flex items-center justify-center rounded-sm text-ink-secondary hover:text-ink cursor-pointer ${PRESS_TRANSITION}`}
                  >
                    <X
                      className="w-[18px] h-[18px] shrink-0"
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Plugin index rows */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border bg-canvas">
            {healthErr && pluginsInfo.plugins.length === 0 ? (
              <div
                role="alert"
                className="border-l-[3px] border-l-error bg-surface p-3 space-y-2"
              >
                <div className="font-mono text-meta font-semibold text-error">
                  <span aria-hidden="true">× </span>
                  <span>Catalog unavailable</span>
                </div>
                <p className="font-mono text-meta text-ink break-words">
                  {healthErr}
                </p>
                <button
                  type="button"
                  disabled={refreshingCatalog}
                  aria-busy={refreshingCatalog}
                  onClick={() => {
                    void handleRefreshCatalog();
                  }}
                  className={`min-h-11 px-3 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted border border-border-bright text-action text-ink inline-flex items-center gap-1 cursor-pointer ${PRESS_TRANSITION}`}
                >
                  {refreshingCatalog ? (
                    <Spinner data-icon="inline-start" size="xs" />
                  ) : (
                    <RotateCcw
                      className="w-[18px] h-[18px] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span>Retry</span>
                </button>
              </div>
            ) : filteredPlugins.length === 0 ? (
              <div className="px-3 py-6 text-reading text-ink-muted">
                {pluginsInfo.plugins.length === 0
                  ? "No plugins found. Choose New to create one."
                  : `No plugins matching "${catalogFilter}".`}
              </div>
            ) : (
              filteredPlugins.map((p) => {
                const isSelected = !creatingNew && selectedName === p.name;
                return (
                  <button
                    key={p.name}
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => {
                      void loadPluginIntoEditor(p.name);
                      if (
                        typeof window !== "undefined" &&
                        window.innerWidth < 768
                      ) {
                        setMobileCatalogOpen(false);
                      }
                    }}
                    className={`min-h-[60px] w-full text-left px-3 py-2.5 rounded-none border-l-[3px] cursor-pointer space-y-1 ${PRESS_TRANSITION} ${
                      isSelected
                        ? "border-l-accent bg-surface-active text-ink"
                        : "border-l-transparent bg-canvas hover:bg-surface-hover active:bg-surface-active text-ink"
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-action text-ink truncate">
                        {p.title || p.name}
                      </span>
                      {p.category && (
                        <span className="font-mono text-meta text-ink-muted shrink-0">
                          {p.category}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 font-mono text-meta text-ink-muted">
                      <span className="truncate">plugins/{p.name}</span>
                      <span className="text-ink-secondary shrink-0">
                        {p.output_mode || "markdown"}
                        {p.has_venv ? " · .venv" : ""}
                      </span>
                    </div>

                    {p.description && (
                      <p className="text-meta text-ink-secondary line-clamp-2">
                        {p.description}
                      </p>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </aside>

      {/* Right: Single Work Area */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-canvas">
        {/* Underlined Mode Switcher (role="group" + aria-pressed preserves button role) */}
        <div className="min-h-12 shrink-0 px-3 sm:px-4 bg-surface border-b border-border flex items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Plugin studio mode"
            className="flex items-center gap-2 overflow-x-auto"
          >
            {!creatingNew && (
              <button
                type="button"
                aria-pressed={activeTab === "run"}
                onClick={() => setActiveTab("run")}
                className={`min-h-11 px-3 rounded-none border-b-2 text-action inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${PRESS_TRANSITION} ${
                  activeTab === "run"
                    ? "border-accent text-ink"
                    : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active"
                }`}
              >
                <Play
                  className="w-[18px] h-[18px] shrink-0"
                  aria-hidden="true"
                />
                <span>Run Plugin</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={activeTab === "code" || creatingNew}
              onClick={() => setActiveTab("code")}
              className={`min-h-11 px-3 rounded-none border-b-2 text-action inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${PRESS_TRANSITION} ${
                activeTab === "code" || creatingNew
                  ? "border-accent text-ink"
                  : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active"
              }`}
            >
              <Code2
                className="w-[18px] h-[18px] shrink-0"
                aria-hidden="true"
              />
              <span>Edit Python & Manifest</span>
            </button>
          </div>

          <span className="hidden sm:inline font-mono text-meta text-ink-muted truncate">
            {pluginsInfo.plugins_dir || "~/harness/plugins"}
          </span>
        </div>

        {/* Workspace Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4 sm:py-6">
          {activeTab === "run" && !creatingNew ? (
            selectedManifest ? (
              <article
                key={`run-${selectedManifest.name}`}
                className="max-w-3xl space-y-6"
              >
                {/* Selected Plugin Heading + Runtime/Mode Metadata as Plain Text */}
                <header className="border-l-[3px] border-l-accent pl-3 pb-4 border-b border-border space-y-2">
                  <h2 className="text-title text-ink break-words">
                    {selectedManifest.title || selectedManifest.name}
                  </h2>
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono text-meta text-ink-secondary">
                    <span>
                      plugins/{selectedManifest.name}/
                      {selectedManifest.entrypoint || "main.py"}
                    </span>
                    {selectedManifest.category && (
                      <span className="text-ink-muted">
                        category: {selectedManifest.category}
                      </span>
                    )}
                    <span>
                      output: {selectedManifest.output_mode || "markdown"}
                    </span>
                    <span>
                      venv:{" "}
                      {selectedManifest.has_venv ? ".venv active" : "system"}
                    </span>
                    <span>python: {pythonSummary}</span>
                  </div>
                  {selectedManifest.description && (
                    <p className="text-reading text-ink-secondary max-w-[68ch]">
                      {selectedManifest.description}
                    </p>
                  )}
                </header>

                {/* Typed Arguments */}
                <div className="space-y-4 pb-6 border-b border-border">
                  {selectedManifest.args.length > 0 ? (
                    selectedManifest.args.map((arg) => {
                      const fieldId = `plugin-arg-${selectedManifest.name}-${arg.name}`;
                      const value = argValues[arg.name] ?? arg.default ?? "";
                      const label = arg.label?.trim() || arg.name;
                      const argType = arg.type || "text";

                      return (
                        <div key={arg.name} className="space-y-1.5">
                          <label
                            htmlFor={fieldId}
                            className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                          >
                            <span className="text-action text-ink">{label}</span>
                            <span className="font-mono text-meta text-ink-muted">
                              {arg.name}
                            </span>
                            {arg.required && (
                              <span className="font-mono text-meta font-semibold text-error">
                                required
                              </span>
                            )}
                          </label>

                          {argType === "textarea" ? (
                            <textarea
                              id={fieldId}
                              rows={4}
                              required={Boolean(arg.required)}
                              placeholder={arg.placeholder ?? ""}
                              value={value}
                              onChange={(ev) => {
                                setRunError(null);
                                const next = ev.target.value;
                                setArgValues((prev) => ({
                                  ...prev,
                                  [arg.name]: next,
                                }));
                              }}
                              className="w-full min-h-11 bg-canvas border border-input rounded-sm px-3 py-2 font-mono text-entry text-ink placeholder:text-ink-muted resize-y"
                            />
                          ) : (
                            <input
                              id={fieldId}
                              type={
                                argType === "number"
                                  ? "number"
                                  : argType === "url"
                                    ? "url"
                                    : "text"
                              }
                              step={argType === "number" ? "any" : undefined}
                              required={Boolean(arg.required)}
                              placeholder={arg.placeholder ?? ""}
                              value={value}
                              onChange={(ev) => {
                                setRunError(null);
                                const next = ev.target.value;
                                setArgValues((prev) => ({
                                  ...prev,
                                  [arg.name]: next,
                                }));
                              }}
                              className="w-full min-h-11 bg-canvas border border-input rounded-sm px-3 py-2 font-mono text-entry text-ink placeholder:text-ink-muted"
                            />
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <p className="font-mono text-log text-ink-muted">
                      This plugin takes no input arguments.
                    </p>
                  )}

                  {runError && (
                    <div
                      role="alert"
                      className="border-l-[3px] border-l-error border-y border-r border-border bg-surface px-3 py-2.5 font-mono text-log text-ink"
                    >
                      <span aria-hidden="true" className="text-error font-semibold">
                        ×{" "}
                      </span>
                      <span>{runError}</span>
                    </div>
                  )}
                </div>

                {/* Execution Footer (separated from Edit/Save) */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-meta text-ink-muted">
                    Streams live via WSS and persists output to SQLite.
                  </span>
                  <button
                    type="button"
                    disabled={runningPlugin}
                    aria-busy={runningPlugin}
                    onClick={() => {
                      void handleRunSelected();
                    }}
                    className={`min-h-11 px-5 rounded-sm bg-primary text-primary-foreground border border-primary active:bg-surface-active active:text-ink active:border-border-bright disabled:bg-surface disabled:text-ink-muted disabled:border-border disabled:cursor-not-allowed text-action inline-flex items-center gap-1.5 cursor-pointer ${PRESS_TRANSITION}`}
                  >
                    {runningPlugin ? (
                      <Spinner data-icon="inline-start" size="sm" />
                    ) : (
                      <Play
                        data-icon="inline-start"
                        className="w-[18px] h-[18px] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {runningPlugin ? "Launching..." : "Run on Pixel 7 Pro"}
                    </span>
                  </button>
                </div>
              </article>
            ) : (
              <div className="max-w-[68ch] py-4 text-reading text-ink-secondary">
                Select a Python plugin from the index or choose New to create
                one.
              </div>
            )
          ) : (
            /* Edit Python & Manifest Workspace */
            <article
              key={`edit-${creatingNew ? "new" : (selectedName ?? "none")}`}
              className="max-w-4xl space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="plugin-ed-slug"
                    className="block text-action text-ink-secondary"
                  >
                    Slug (folder name)
                  </label>
                  <input
                    id="plugin-ed-slug"
                    type="text"
                    value={edSlug}
                    disabled={!creatingNew}
                    onChange={(ev) => setEdSlug(ev.target.value)}
                    placeholder="my-plugin"
                    className="w-full min-h-11 bg-canvas disabled:bg-surface disabled:border-border disabled:text-ink-muted border border-input rounded-sm px-3 font-mono text-entry sm:text-log text-ink placeholder:text-ink-muted"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="plugin-ed-title"
                    className="block text-action text-ink-secondary"
                  >
                    Title
                  </label>
                  <input
                    id="plugin-ed-title"
                    type="text"
                    value={edTitle}
                    onChange={(ev) => setEdTitle(ev.target.value)}
                    className="w-full min-h-11 bg-canvas border border-input rounded-sm px-3 text-entry text-ink placeholder:text-ink-muted"
                  />
                </div>

                <div className="space-y-1.5">
                  <span
                    id="plugin-ed-output-mode-label"
                    className="block text-action text-ink-secondary"
                  >
                    Output mode
                  </span>
                  <div
                    id="plugin-ed-output-mode"
                    role="radiogroup"
                    aria-labelledby="plugin-ed-output-mode-label"
                    className="grid grid-cols-2 border border-input rounded-sm bg-canvas divide-x divide-border"
                  >
                    {(
                      [
                        {
                          value: "markdown",
                          label: "markdown",
                          title: "markdown (renders in Scratchpad)",
                        },
                        {
                          value: "terminal",
                          label: "terminal",
                          title: "terminal (raw console lines)",
                        },
                      ] as const
                    ).map((opt) => {
                      const selected = edOutputMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          title={opt.title}
                          onClick={() => setEdOutputMode(opt.value)}
                          className={`min-h-11 px-3 rounded-none border-b-2 font-mono text-log cursor-pointer ${PRESS_TRANSITION} ${
                            selected
                              ? "bg-surface-active border-accent text-ink font-semibold"
                              : "bg-canvas border-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2 space-y-1.5">
                  <label
                    htmlFor="plugin-ed-desc"
                    className="block text-action text-ink-secondary"
                  >
                    Description
                  </label>
                  <input
                    id="plugin-ed-desc"
                    type="text"
                    value={edDesc}
                    onChange={(ev) => setEdDesc(ev.target.value)}
                    className="w-full min-h-11 bg-canvas border border-input rounded-sm px-3 text-entry text-ink placeholder:text-ink-muted"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="plugin-ed-category"
                    className="block text-action text-ink-secondary"
                  >
                    Category
                  </label>
                  <input
                    id="plugin-ed-category"
                    type="text"
                    value={edCategory}
                    onChange={(ev) => setEdCategory(ev.target.value)}
                    className="w-full min-h-11 bg-canvas border border-input rounded-sm px-3 font-mono text-entry sm:text-log text-ink placeholder:text-ink-muted"
                  />
                </div>
              </div>

              {/* Python Mono Editor */}
              <div className="space-y-1.5">
                <label
                  htmlFor="plugin-ed-code"
                  className="flex flex-wrap items-baseline justify-between gap-2"
                >
                  <span className="font-mono text-meta text-ink-secondary">
                    {edEntrypoint || "main.py"} — reads JSON args on stdin;
                    print @@LOG:... for console, stdout for Markdown
                  </span>
                  <span className="font-mono text-meta text-ink-muted">
                    Tab inserts 4 spaces
                  </span>
                </label>
                {loadingPluginDetail && !creatingNew && !edCode ? (
                  <div
                    aria-busy="true"
                    className="border border-border bg-surface p-4 space-y-3"
                  >
                    <p className="font-mono text-meta text-ink-secondary">
                      Loading plugin source
                    </p>
                    <Skeleton variant="text" lines={6} />
                  </div>
                ) : (
                  <textarea
                    id="plugin-ed-code"
                    rows={15}
                    spellCheck={false}
                    value={edCode}
                    onChange={(ev) => setEdCode(ev.target.value)}
                    onKeyDown={handleCodeKeyDown}
                    className="w-full bg-canvas border border-input rounded-sm p-3 font-mono text-log leading-5 text-ink resize-y"
                  />
                )}
              </div>

              {/* Manifest Args JSON Mono Editor */}
              <div className="space-y-1.5">
                <label
                  htmlFor="plugin-ed-args"
                  className="block font-mono text-meta text-ink-secondary"
                >
                  Args Schema JSON (plugin.json → args)
                </label>
                <textarea
                  id="plugin-ed-args"
                  rows={5}
                  spellCheck={false}
                  value={edArgsJson}
                  onChange={(ev) => setEdArgsJson(ev.target.value)}
                  className="w-full bg-canvas border border-input rounded-sm p-3 font-mono text-log leading-5 text-ink resize-y"
                />
              </div>

              {/* Separated Save & Delete Bar */}
              <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 min-w-0">
                  {!creatingNew && selectedName && (
                    <button
                      type="button"
                      disabled={edBusy}
                      aria-busy={edBusy && confirmDeleteOpen}
                      onClick={() => setConfirmDeleteOpen(true)}
                      className={`min-h-11 px-4 rounded-sm bg-canvas hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed border border-error text-action text-error inline-flex items-center gap-1.5 cursor-pointer ${PRESS_TRANSITION}`}
                    >
                      {edBusy && confirmDeleteOpen ? (
                        <Spinner data-icon="inline-start" size="sm" />
                      ) : (
                        <Trash2
                          data-icon="inline-start"
                          className="w-[18px] h-[18px] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span>Delete Plugin</span>
                    </button>
                  )}
                  {edMsg && (
                    <span
                      role={edMsg.kind === "error" ? "alert" : "status"}
                      className={`font-mono text-log break-words ${
                        edMsg.kind === "error" ? "text-error" : "text-success"
                      }`}
                    >
                      <span aria-hidden="true">
                        {edMsg.kind === "error" ? "× " : "✓ "}
                      </span>
                      <span>{edMsg.text}</span>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={edBusy}
                  aria-busy={edBusy}
                  onClick={() => {
                    void handleSavePlugin();
                  }}
                  className={`min-h-11 px-5 rounded-sm bg-primary text-primary-foreground border border-primary active:bg-surface-active active:text-ink active:border-border-bright disabled:bg-surface disabled:text-ink-muted disabled:border-border disabled:cursor-not-allowed text-action inline-flex items-center gap-1.5 cursor-pointer ${PRESS_TRANSITION}`}
                >
                  {edBusy ? (
                    <Spinner data-icon="inline-start" size="sm" />
                  ) : (
                    <Save
                      data-icon="inline-start"
                      className="w-[18px] h-[18px] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span>{edBusy ? "Saving..." : "Save Plugin to Phone"}</span>
                </button>
              </div>
            </article>
          )}
        </div>
      </div>

      <DeletePluginDialog
        open={confirmDeleteOpen && Boolean(selectedName)}
        pluginName={selectedName ?? ""}
        busy={edBusy}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          void handleDeletePlugin();
        }}
      />
    </section>
  );
}
