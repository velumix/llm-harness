import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Code2,
  FolderCode,
  Play,
  Plus,
  Puzzle,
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
import { ProgressBar, Skeleton, Spinner } from "./ui/motion";

const PLUGIN_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

const BTN_MOTION =
  "transition-[background-color,border-color,color,opacity,transform,scale] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none motion-safe:active:scale-[0.98] disabled:active:scale-100";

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

function categoryBadgeTone(category: string): string {
  const normalized = category.trim().toLowerCase();
  if (normalized === "system") {
    return "border-accent/30 bg-accent/10 text-accent";
  }
  if (normalized === "network") {
    return "border-success/30 bg-success/10 text-success";
  }
  return "border-border-subtle bg-sunken text-ink-secondary";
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
      className="ui-enter-backdrop fixed inset-0 z-50 bg-canvas/80 backdrop-blur-[1px] flex items-center justify-center p-4"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-plugin-dialog-title"
        aria-describedby="delete-plugin-dialog-desc"
        data-slot="card"
        className="ui-enter-dialog w-full max-w-md rounded-lg bg-surface-raised border border-border shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-border-subtle flex items-start gap-3">
          <div className="w-8 h-8 rounded-md bg-destructive/10 border border-destructive/30 flex items-center justify-center text-destructive shrink-0 mt-0.5">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <h3
              id="delete-plugin-dialog-title"
              className="label-display text-sm font-medium text-ink"
            >
              Delete plugin?
            </h3>
            <p
              id="delete-plugin-dialog-desc"
              className="text-xs text-ink-secondary leading-relaxed"
            >
              This permanently removes{" "}
              <code className="px-1 py-0.5 rounded-sm bg-sunken border border-border-subtle text-ink">
                plugins/{pluginName}
              </code>{" "}
              from your Pixel 7 Pro. This action cannot be undone.
            </p>
          </div>
        </div>

        <div className="px-5 py-3 bg-surface/60 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={`px-3 py-1.5 rounded-md bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-50 border border-border hover:border-border-bright focus-visible:border-border-bright text-xs font-medium text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer ${BTN_MOTION}`}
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
            className={`px-3.5 py-1.5 rounded-md bg-destructive hover:bg-destructive/90 focus-visible:bg-destructive/90 disabled:opacity-50 text-destructive-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${BTN_MOTION}`}
          >
            {busy ? (
              <Spinner data-icon="inline-start" size="sm" />
            ) : (
              <Trash2 data-icon="inline-start" className="w-3.5 h-3.5" />
            )}
            <span>{busy ? "Deleting..." : "Confirm Delete"}</span>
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
      const haystack = `${p.name} ${p.title} ${p.category} ${p.description} ${p.output_mode}`.toLowerCase();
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
          // Omit blank optional numeric fields so NaN/null are never sent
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

  const inputFocusCls =
    "focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/35 focus-visible:border-accent transition-colors duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none";

  return (
    <section className="flex-1 min-h-0 flex flex-col md:flex-row bg-canvas overflow-hidden">
      {/* Left: Plugin Catalog */}
      <aside
        aria-label="Python Plugins Catalog"
        className={`w-full md:w-84 shrink-0 bg-surface border-b md:border-b-0 md:border-r border-border flex flex-col min-h-0 ${
          mobileCatalogOpen ? "max-h-72 md:max-h-none" : "max-h-none"
        }`}
      >
        <div className="h-10 px-3 border-b border-border flex items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-2 min-w-0">
            <Puzzle className="w-4 h-4 text-ink-secondary shrink-0" />
            <span className="label-display text-xs font-medium text-ink-secondary truncate">
              Python Plugins
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={refreshingCatalog}
              aria-busy={refreshingCatalog}
              onClick={() => {
                void handleRefreshCatalog();
              }}
              aria-label="Refresh plugins"
              title="Refresh plugins from Pixel 7 Pro"
              className={`p-1 rounded-sm bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-50 border border-border hover:border-border-bright focus-visible:border-border-bright text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer ${BTN_MOTION}`}
            >
              {refreshingCatalog ? (
                <Spinner size="xs" />
              ) : (
                <RefreshCw className="w-3 h-3" />
              )}
            </button>
            <button
              type="button"
              onClick={startNewPlugin}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover border border-border hover:border-border-bright focus-visible:border-border-bright text-[11px] font-medium text-ink cursor-pointer ${BTN_MOTION}`}
            >
              <Plus className="w-3 h-3" />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileCatalogOpen((v) => !v)}
              aria-expanded={mobileCatalogOpen}
              aria-label={
                mobileCatalogOpen ? "Collapse plugin catalog" : "Expand plugin catalog"
              }
              className={`md:hidden p-1 rounded-sm bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover border border-border text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer ${BTN_MOTION}`}
            >
              {mobileCatalogOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Python runtime status banner */}
        <div className="px-3 py-2 border-b border-border bg-sunken space-y-1.5 text-[11px] font-mono">
          <div className="flex items-center justify-between gap-2">
            <span
              data-slot="badge"
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] truncate ${
                pluginsInfo.python_installed
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-error/35 bg-error/10 text-error"
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  pluginsInfo.python_installed
                    ? "bg-success motion-safe:animate-status-pulse"
                    : "bg-error"
                }`}
              />
              <span className="truncate">
                {pluginsInfo.python_installed
                  ? pluginsInfo.python_version || "python3"
                  : "python3 not found"}
              </span>
            </span>
            <span className="text-ink-muted tabular-nums shrink-0">
              {pluginsInfo.plugins.length} plugins
            </span>
          </div>
          {pluginsInfo.plugins_dir && (
            <div
              className="text-[10px] text-ink-muted truncate"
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
          {/* Compact catalog filter */}
          {pluginsInfo.plugins.length > 0 && (
            <div className="px-2.5 py-2 border-b border-border-subtle bg-surface">
              <div className="relative flex items-center">
                <Search
                  aria-hidden="true"
                  className="w-3 h-3 text-ink-muted absolute left-2.5 pointer-events-none"
                />
                <input
                  type="text"
                  aria-label="Filter plugins"
                  value={catalogFilter}
                  onChange={(ev) => setCatalogFilter(ev.target.value)}
                  placeholder="Filter plugins..."
                  className={`w-full bg-sunken border border-border rounded-md pl-7 pr-7 py-1 text-xs font-mono text-ink placeholder:text-ink-muted ${inputFocusCls}`}
                />
                {catalogFilter && (
                  <button
                    type="button"
                    aria-label="Clear plugin filter"
                    onClick={() => setCatalogFilter("")}
                    className={`absolute right-2 rounded-sm text-ink-muted hover:text-ink focus-visible:text-ink cursor-pointer ${BTN_MOTION}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Table-like column header */}
          <div
            aria-hidden="true"
            className="px-3 py-1.5 bg-sunken/70 border-b border-border-subtle flex items-center justify-between gap-2 label-display text-[10px] font-medium text-ink-muted select-none"
          >
            <span>Plugin</span>
            <span>Category · Status</span>
          </div>

          {/* Structured hairline-separated table-like rows */}
          <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
            {healthErr && pluginsInfo.plugins.length === 0 ? (
              <div
                role="alert"
                className="ui-enter-notice p-3 m-2.5 rounded-md bg-error/10 border border-error/30 space-y-2 text-xs"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-error shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="label-display text-[10px] font-medium text-error">
                      Catalog Unavailable
                    </div>
                    <p className="text-[11px] font-mono text-ink-secondary break-words mt-0.5">
                      {healthErr}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={refreshingCatalog}
                  aria-busy={refreshingCatalog}
                  onClick={() => {
                    void handleRefreshCatalog();
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-50 border border-border text-[11px] text-ink cursor-pointer ${BTN_MOTION}`}
                >
                  {refreshingCatalog ? (
                    <Spinner data-icon="inline-start" size="xs" />
                  ) : (
                    <RotateCcw className="w-3 h-3" />
                  )}
                  <span>Retry</span>
                </button>
              </div>
            ) : filteredPlugins.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-ink-muted">
                {pluginsInfo.plugins.length === 0 ? (
                  <>
                    No plugins found. Click{" "}
                    <span className="text-ink">+ New</span> to create one.
                  </>
                ) : (
                  <>No plugins matching &ldquo;{catalogFilter}&rdquo;.</>
                )}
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
                    }}
                    className={`w-full text-left px-3 py-2.5 cursor-pointer transition-[background-color,border-color,color] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none space-y-1.5 border-l-2 ${
                      !catalogFilter ? "ui-enter-fade" : ""
                    } ${
                      isSelected
                        ? "border-l-accent bg-surface-active text-ink"
                        : "border-l-transparent bg-transparent hover:bg-surface-hover focus-visible:bg-surface-hover"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink truncate">
                        {p.title || p.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {p.category && (
                          <span
                            data-slot="badge"
                            className={`px-1.5 py-0.5 rounded-sm border text-[10px] font-mono leading-none ${categoryBadgeTone(p.category)}`}
                          >
                            {p.category}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-ink-muted">
                      <span className="truncate">plugins/{p.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          data-slot="badge"
                          className="px-1.5 py-0.5 rounded-sm bg-sunken border border-border-subtle text-ink-secondary leading-none"
                        >
                          {p.output_mode || "markdown"}
                        </span>
                        {p.has_venv && (
                          <span
                            data-slot="badge"
                            title="Plugin has isolated Python .venv"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-success/10 border border-success/30 text-success leading-none"
                          >
                            <span
                              aria-hidden="true"
                              className="w-1 h-1 rounded-full bg-success"
                            />
                            <span>venv</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {p.description && (
                      <p className="text-[11px] text-ink-secondary leading-snug line-clamp-2">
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

      {/* Right: Runner & Inline Python Studio */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {/* Mode Switcher Bar (role="group" + aria-pressed to keep button role intact) */}
        <div className="h-10 shrink-0 px-4 bg-surface border-b border-border flex items-center justify-between gap-3 select-none">
          <div
            role="group"
            aria-label="Plugin studio mode"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-sunken border border-border"
          >
            {!creatingNew && (
              <button
                type="button"
                aria-pressed={activeTab === "run"}
                onClick={() => setActiveTab("run")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-sm text-xs font-medium cursor-pointer border ${BTN_MOTION} ${
                  activeTab === "run"
                    ? "bg-surface-active text-ink border-accent/40"
                    : "text-ink-secondary hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover border-transparent"
                }`}
              >
                <Play className="w-3 h-3" />
                <span>Run Plugin</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={activeTab === "code" || creatingNew}
              onClick={() => setActiveTab("code")}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-sm text-xs font-medium cursor-pointer border ${BTN_MOTION} ${
                activeTab === "code" || creatingNew
                  ? "bg-surface-active text-ink border-accent/40"
                  : "text-ink-secondary hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover border-transparent"
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Edit Python & Manifest</span>
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-ink-muted truncate">
            <FolderCode className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
            <span className="truncate">
              {pluginsInfo.plugins_dir || "~/harness/plugins"}
            </span>
          </div>
        </div>

        {/* Workspace Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
          {activeTab === "run" && !creatingNew ? (
            selectedManifest ? (
              <article
                key={`run-${selectedManifest.name}`}
                data-slot="card"
                className="ui-enter-fade-rise max-w-2xl mx-auto rounded-lg bg-surface-raised border border-border overflow-hidden"
              >
                {runningPlugin && (
                  <ProgressBar
                    value={null}
                    tone="accent"
                    size="xs"
                    label="Launching plugin on Pixel 7 Pro"
                    className="rounded-none"
                  />
                )}
                <div
                  data-slot="card-header"
                  className="px-5 sm:px-6 py-4 sm:py-5 border-b border-border-subtle flex items-start justify-between gap-3 flex-wrap"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2
                        data-slot="card-title"
                        className="font-display text-lg font-medium tracking-wide text-ink"
                      >
                        {selectedManifest.title || selectedManifest.name}
                      </h2>
                      {selectedManifest.category && (
                        <span
                          data-slot="badge"
                          className={`px-2 py-0.5 rounded-sm text-[10px] font-mono border ${categoryBadgeTone(selectedManifest.category)}`}
                        >
                          {selectedManifest.category}
                        </span>
                      )}
                      <span
                        data-slot="badge"
                        className="px-2 py-0.5 rounded-sm text-[10px] font-mono bg-sunken text-ink-secondary border border-border"
                      >
                        {selectedManifest.output_mode || "markdown"}
                      </span>
                      {selectedManifest.has_venv && (
                        <span
                          data-slot="badge"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm text-[10px] font-mono bg-success/10 text-success border border-success/30"
                        >
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-success"
                          />
                          <span>.venv active</span>
                        </span>
                      )}
                    </div>
                    <p
                      data-slot="card-description"
                      className="text-xs text-ink-secondary leading-relaxed"
                    >
                      {selectedManifest.description}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-ink-muted shrink-0 px-2 py-0.5 rounded-sm bg-sunken border border-border-subtle">
                    plugins/{selectedManifest.name}/
                    {selectedManifest.entrypoint || "main.py"}
                  </span>
                </div>

                <div data-slot="card-content" className="p-5 sm:p-6 space-y-5">
                  {selectedManifest.args.length > 0 ? (
                    <div className="space-y-4">
                      {selectedManifest.args.map((arg) => {
                        const fieldId = `plugin-arg-${selectedManifest.name}-${arg.name}`;
                        const value = argValues[arg.name] ?? arg.default ?? "";
                        const label = arg.label?.trim() || arg.name;
                        const argType = arg.type || "text";

                        return (
                          <div key={arg.name} className="space-y-2">
                            <label
                              htmlFor={fieldId}
                              className="text-xs text-ink-secondary flex items-center gap-1.5 flex-wrap"
                            >
                              <span className="font-medium text-ink">
                                {label}
                              </span>
                              <span className="text-[10px] font-mono text-ink-muted">
                                ({arg.name})
                              </span>
                              {arg.required && (
                                <span
                                  data-slot="badge"
                                  className="px-1.5 py-0.5 rounded-sm bg-error/10 border border-error/35 text-[10px] font-mono text-error"
                                >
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
                                className={`w-full bg-sunken border border-border rounded-md px-3 py-2 text-xs font-mono text-ink placeholder:text-ink-muted resize-y ${inputFocusCls}`}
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
                                className={`w-full bg-sunken border border-border rounded-md px-3 py-2 text-xs font-mono text-ink placeholder:text-ink-muted ${inputFocusCls}`}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs font-mono text-ink-muted">
                      This plugin takes no input arguments.
                    </p>
                  )}

                  {runError && (
                    <div
                      role="alert"
                      className="ui-enter-notice rounded-md bg-error/10 border border-error/35 px-3 py-2.5 text-xs font-mono text-error flex items-center gap-2"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{runError}</span>
                    </div>
                  )}
                </div>

                <div
                  data-slot="card-footer"
                  className="px-5 sm:px-6 py-3.5 bg-surface/60 border-t border-border-subtle flex items-center justify-between gap-3 flex-wrap"
                >
                  <span className="text-[11px] font-mono text-ink-muted">
                    Streams live via WSS &amp; persists output to SQLite
                  </span>
                  <button
                    type="button"
                    disabled={runningPlugin}
                    aria-busy={runningPlugin}
                    onClick={() => {
                      void handleRunSelected();
                    }}
                    className={`px-5 py-2 rounded-md bg-primary hover:bg-primary/90 focus-visible:bg-primary/90 disabled:opacity-50 disabled:pointer-events-none text-primary-foreground text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${BTN_MOTION}`}
                  >
                    {runningPlugin ? (
                      <Spinner data-icon="inline-start" size="sm" />
                    ) : (
                      <Play
                        data-icon="inline-start"
                        className="w-3.5 h-3.5"
                      />
                    )}
                    <span>
                      {runningPlugin ? "Launching..." : "Run on Pixel 7 Pro"}
                    </span>
                  </button>
                </div>
              </article>
            ) : (
              <div className="py-16 text-center text-xs text-ink-muted">
                Select a Python plugin from the left list or click + New to
                create one.
              </div>
            )
          ) : (
            /* Edit Python & Manifest Tab */
            <article
              key={`edit-${creatingNew ? "new" : selectedName ?? "none"}`}
              data-slot="card"
              className="ui-enter-fade-rise max-w-4xl mx-auto rounded-lg bg-surface-raised border border-border overflow-hidden"
            >
              {(edBusy || loadingPluginDetail) && (
                <ProgressBar
                  value={null}
                  tone={edBusy ? "primary" : "accent"}
                  size="xs"
                  label={
                    edBusy
                      ? "Saving plugin to Pixel 7 Pro"
                      : "Loading plugin source"
                  }
                  className="rounded-none"
                />
              )}
              <div data-slot="card-content" className="p-5 sm:p-6 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="plugin-ed-slug"
                      className="block text-[11px] text-ink-secondary font-mono"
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
                      className={`w-full bg-sunken disabled:opacity-55 border border-border rounded-md px-2.5 py-1.5 text-xs font-mono text-ink placeholder:text-ink-muted ${inputFocusCls}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="plugin-ed-title"
                      className="block text-[11px] text-ink-secondary font-mono"
                    >
                      Title
                    </label>
                    <input
                      id="plugin-ed-title"
                      type="text"
                      value={edTitle}
                      onChange={(ev) => setEdTitle(ev.target.value)}
                      className={`w-full bg-sunken border border-border rounded-md px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted ${inputFocusCls}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <span
                      id="plugin-ed-output-mode-label"
                      className="block text-[11px] text-ink-secondary font-mono"
                    >
                      Output Mode
                    </span>
                    <div
                      id="plugin-ed-output-mode"
                      role="radiogroup"
                      aria-labelledby="plugin-ed-output-mode-label"
                      className="grid grid-cols-2 gap-0.5 p-0.5 rounded-md bg-sunken border border-border"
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
                            className={`px-2 py-1 rounded-sm text-xs font-mono cursor-pointer border ${BTN_MOTION} ${
                              selected
                                ? "bg-surface-active text-ink border-accent/40"
                                : "bg-transparent text-ink-secondary hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover border-transparent"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div className="md:col-span-2 space-y-1.5">
                    <label
                      htmlFor="plugin-ed-desc"
                      className="block text-[11px] text-ink-secondary font-mono"
                    >
                      Description
                    </label>
                    <input
                      id="plugin-ed-desc"
                      type="text"
                      value={edDesc}
                      onChange={(ev) => setEdDesc(ev.target.value)}
                      className={`w-full bg-sunken border border-border rounded-md px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted ${inputFocusCls}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="plugin-ed-category"
                      className="block text-[11px] text-ink-secondary font-mono"
                    >
                      Category
                    </label>
                    <input
                      id="plugin-ed-category"
                      type="text"
                      value={edCategory}
                      onChange={(ev) => setEdCategory(ev.target.value)}
                      className={`w-full bg-sunken border border-border rounded-md px-2.5 py-1.5 text-xs font-mono text-ink placeholder:text-ink-muted ${inputFocusCls}`}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="plugin-ed-code"
                    className="text-[11px] text-ink-secondary font-mono flex items-center justify-between gap-2 flex-wrap"
                  >
                    <span>
                      {edEntrypoint || "main.py"} (reads JSON args on stdin;
                      print @@LOG:... for console, stdout for Markdown)
                    </span>
                    <span className="text-ink-muted">Tab inserts 4 spaces</span>
                  </label>
                  {loadingPluginDetail && !creatingNew && !edCode ? (
                    <div
                      aria-busy="true"
                      className="rounded-md border border-border bg-sunken p-4 space-y-2.5"
                    >
                      <span className="sr-only">Loading plugin source</span>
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
                      className={`w-full bg-sunken border border-border rounded-md p-3 text-xs font-mono text-ink resize-y leading-relaxed ${inputFocusCls}`}
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="plugin-ed-args"
                    className="block text-[11px] text-ink-secondary font-mono"
                  >
                    Args Schema JSON (plugin.json → args)
                  </label>
                  <textarea
                    id="plugin-ed-args"
                    rows={5}
                    spellCheck={false}
                    value={edArgsJson}
                    onChange={(ev) => setEdArgsJson(ev.target.value)}
                    className={`w-full bg-sunken border border-border rounded-md p-3 text-xs font-mono text-ink-secondary resize-y ${inputFocusCls}`}
                  />
                </div>
              </div>

              <div
                data-slot="card-footer"
                className="px-5 sm:px-6 py-3.5 bg-surface/60 border-t border-border-subtle flex items-center justify-between gap-3 flex-wrap"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                  {!creatingNew && selectedName && (
                    <button
                      type="button"
                      disabled={edBusy}
                      aria-busy={edBusy}
                      onClick={() => setConfirmDeleteOpen(true)}
                      className={`px-3 py-1.5 rounded-md bg-destructive/10 hover:bg-destructive/20 focus-visible:bg-destructive/20 disabled:opacity-50 disabled:pointer-events-none border border-destructive/35 text-xs font-medium text-destructive flex items-center gap-1.5 cursor-pointer ${BTN_MOTION}`}
                    >
                      {edBusy && confirmDeleteOpen ? (
                        <Spinner data-icon="inline-start" size="sm" />
                      ) : (
                        <Trash2
                          data-icon="inline-start"
                          className="w-3.5 h-3.5"
                        />
                      )}
                      <span>Delete Plugin</span>
                    </button>
                  )}
                  {edMsg && (
                    <span
                      role={edMsg.kind === "error" ? "alert" : "status"}
                      className={`ui-enter-notice text-xs font-mono break-words ${
                        edMsg.kind === "error" ? "text-error" : "text-success"
                      }`}
                    >
                      {edMsg.text}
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
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary hover:bg-primary/90 focus-visible:bg-primary/90 disabled:opacity-50 disabled:pointer-events-none text-primary-foreground text-xs font-semibold cursor-pointer ${BTN_MOTION}`}
                >
                  {edBusy ? (
                    <Spinner data-icon="inline-start" size="sm" />
                  ) : (
                    <Save data-icon="inline-start" className="w-3.5 h-3.5" />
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
