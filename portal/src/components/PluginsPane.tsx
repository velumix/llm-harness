import {
  Code2,
  FolderCode,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../api";
import { useApp } from "../store";
import type { PluginArg, PluginDetail, PluginManifest } from "../types";

const PLUGIN_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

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

export function PluginsPane() {
  const { baseUrl, pluginsInfo, refreshPlugins, launchPlugin, notify } =
    useApp();

  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [activeTab, setActiveTab] = useState<"run" | "code">("run");
  const [argValues, setArgValues] = useState<Record<string, string>>({});
  const [runError, setRunError] = useState<string | null>(null);
  const [runningPlugin, setRunningPlugin] = useState(false);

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
  const [edMsg, setEdMsg] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const loadPluginIntoEditor = useCallback(
    async (name: string) => {
      setCreatingNew(false);
      setSelectedName(name);
      setRunError(null);
      setEdMsg(null);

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
        setEdMsg({
          kind: "error",
          text: err instanceof Error ? err.message : String(err),
        });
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

  const startNewPlugin = () => {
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
      setSelectedName(null);
      setCreatingNew(false);
      await refreshPlugins();
      notify(`Deleted plugin '${target}'`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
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

  return (
    <section className="flex-1 min-h-0 flex flex-col md:flex-row bg-canvas overflow-hidden">
      {/* Left: Plugin Catalog */}
      <aside className="w-full md:w-80 max-h-64 md:max-h-none shrink-0 bg-surface border-b md:border-b-0 md:border-r border-border flex flex-col min-h-0">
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
              onClick={() => {
                void refreshPlugins();
                notify("Refreshed Python plugins");
              }}
              aria-label="Refresh plugins"
              title="Refresh plugins from Pixel 7 Pro"
              className="p-1 rounded-sm bg-surface-raised hover:bg-surface-hover border border-border hover:border-border-bright text-ink-secondary hover:text-ink cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={startNewPlugin}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-surface-raised hover:bg-surface-hover border border-border hover:border-border-bright text-[11px] font-medium text-ink cursor-pointer transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span>New</span>
            </button>
          </div>
        </div>

        {/* Python runtime status banner */}
        <div className="px-3 py-2 border-b border-border bg-sunken space-y-1 text-[11px] font-mono">
          <div className="flex items-center justify-between gap-2">
            <span
              className={
                pluginsInfo.python_installed
                  ? "text-success truncate"
                  : "text-error truncate"
              }
            >
              {pluginsInfo.python_installed
                ? `● ${pluginsInfo.python_version || "python3"}`
                : "○ python3 not found"}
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

        {/* Catalog List: flat hairline-separated rows */}
        <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
          {pluginsInfo.plugins.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-ink-muted">
              No plugins found. Click <span className="text-ink">+ New</span> to create one.
            </div>
          ) : (
            pluginsInfo.plugins.map((p) => {
              const isSelected = !creatingNew && selectedName === p.name;
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    void loadPluginIntoEditor(p.name);
                  }}
                  className={`w-full text-left px-3 py-2.5 cursor-pointer transition-colors space-y-1 ${
                    isSelected
                      ? "bg-surface-active text-ink"
                      : "bg-transparent hover:bg-surface-hover"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink truncate">
                      {p.title || p.name}
                    </span>
                    {p.category && (
                      <span className="text-[10px] font-mono text-ink-muted shrink-0">
                        {p.category}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-ink-muted">
                    <span className="truncate">
                      plugins/{p.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-1.5 py-0.5 rounded-sm border border-border-subtle text-ink-muted">
                        {p.output_mode || "markdown"}
                      </span>
                      {p.has_venv && (
                        <span
                          title="Plugin has isolated Python .venv"
                          className="px-1.5 py-0.5 rounded-sm border border-border-subtle text-ink-secondary"
                        >
                          venv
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
      </aside>

      {/* Right: Runner & Inline Python Studio */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {/* Tab bar */}
        <div className="h-10 shrink-0 px-4 bg-surface border-b border-border flex items-center justify-between gap-3 select-none">
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-sunken border border-border">
            {!creatingNew && (
              <button
                type="button"
                onClick={() => setActiveTab("run")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-sm text-xs font-medium cursor-pointer transition-colors border ${
                  activeTab === "run"
                    ? "bg-surface-active text-ink border-[var(--warm-glow)]"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-hover border-transparent"
                }`}
              >
                <Play className="w-3 h-3" />
                <span>Run Plugin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab("code")}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-sm text-xs font-medium cursor-pointer transition-colors border ${
                activeTab === "code" || creatingNew
                  ? "bg-surface-active text-ink border-[var(--warm-glow)]"
                  : "text-ink-secondary hover:text-ink hover:bg-surface-hover border-transparent"
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Edit Python & Manifest</span>
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-ink-muted truncate">
            <FolderCode className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
            <span className="truncate">{pluginsInfo.plugins_dir || "~/harness/plugins"}</span>
          </div>
        </div>

        {/* Workspace Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
          {activeTab === "run" && !creatingNew ? (
            selectedManifest ? (
              <div className="max-w-2xl mx-auto rounded-lg bg-surface-raised border border-border p-5 sm:p-6 space-y-5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display text-lg font-medium tracking-wide text-ink">
                        {selectedManifest.title || selectedManifest.name}
                      </h2>
                      <span className="px-2 py-0.5 rounded-sm text-[10px] font-mono bg-sunken text-ink-secondary border border-border">
                        {selectedManifest.output_mode || "markdown"}
                      </span>
                      {selectedManifest.has_venv && (
                        <span className="px-2 py-0.5 rounded-sm text-[10px] font-mono bg-sunken text-ink-secondary border border-border">
                          .venv active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {selectedManifest.description}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-ink-muted shrink-0">
                    plugins/{selectedManifest.name}/
                    {selectedManifest.entrypoint || "main.py"}
                  </span>
                </div>

                {selectedManifest.args.length > 0 && (
                  <div className="space-y-3.5 pt-4 border-t border-border-subtle">
                    {selectedManifest.args.map((arg) => {
                      const fieldId = `plugin-arg-${selectedManifest.name}-${arg.name}`;
                      const value = argValues[arg.name] ?? arg.default ?? "";
                      const label = arg.label?.trim() || arg.name;
                      const argType = arg.type || "text";

                      return (
                        <div key={arg.name} className="space-y-1.5">
                          <label
                            htmlFor={fieldId}
                            className="text-xs text-ink-secondary flex items-center gap-1.5 flex-wrap"
                          >
                            <span className="font-medium text-ink">{label}</span>
                            <span className="text-[10px] font-mono text-ink-muted">
                              ({arg.name})
                            </span>
                            {arg.required && (
                              <span className="px-1.5 py-0.5 rounded-sm bg-error/10 border border-error/35 text-[10px] font-mono text-error">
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
                              className="w-full bg-sunken border border-border focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)] rounded-md px-3 py-2 text-xs font-mono text-ink placeholder:text-ink-muted resize-y"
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
                              className="w-full bg-sunken border border-border focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)] rounded-md px-3 py-2 text-xs font-mono text-ink placeholder:text-ink-muted"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {runError && (
                  <div
                    role="alert"
                    className="rounded-md bg-error/10 border border-error/35 px-3 py-2 text-xs font-mono text-error"
                  >
                    {runError}
                  </div>
                )}

                <div className="pt-2 flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-[11px] font-mono text-ink-muted">
                    Streams live via WSS &amp; persists output to SQLite
                  </span>
                  <button
                    type="button"
                    disabled={runningPlugin}
                    onClick={() => {
                      void handleRunSelected();
                    }}
                    className="px-5 py-2 rounded-md bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {runningPlugin ? "Launching..." : "Run on Pixel 7 Pro"}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-16 text-center text-xs text-ink-muted">
                Select a Python plugin from the left list or click + New to
                create one.
              </div>
            )
          ) : (
            /* Edit Python & Manifest Tab */
            <div className="max-w-4xl mx-auto rounded-lg bg-surface-raised border border-border p-5 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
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
                    className="w-full bg-sunken disabled:opacity-55 border border-border rounded-md px-2.5 py-1.5 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
                  />
                </div>

                <div className="space-y-1">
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
                    className="w-full bg-sunken border border-border rounded-md px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
                  />
                </div>

                <div className="space-y-1">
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
                          className={`px-2 py-1 rounded-sm text-xs font-mono cursor-pointer transition-colors border ${
                            selected
                              ? "bg-surface-active text-ink border-[var(--warm-glow)]"
                              : "bg-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover border-transparent"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2 space-y-1">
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
                    className="w-full bg-sunken border border-border rounded-md px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
                  />
                </div>

                <div className="space-y-1">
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
                    className="w-full bg-sunken border border-border rounded-md px-2.5 py-1.5 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="plugin-ed-code"
                  className="text-[11px] text-ink-secondary font-mono flex items-center justify-between gap-2"
                >
                  <span>
                    {edEntrypoint || "main.py"} (reads JSON args on stdin; print
                    @@LOG:... for console, stdout for Markdown)
                  </span>
                  <span className="text-ink-muted">Tab inserts 4 spaces</span>
                </label>
                <textarea
                  id="plugin-ed-code"
                  rows={15}
                  spellCheck={false}
                  value={edCode}
                  onChange={(ev) => setEdCode(ev.target.value)}
                  onKeyDown={handleCodeKeyDown}
                  className="w-full bg-sunken border border-border rounded-md p-3 text-xs font-mono text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)] resize-y leading-relaxed"
                />
              </div>

              <div className="space-y-1">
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
                  className="w-full bg-sunken border border-border rounded-md p-3 text-xs font-mono text-ink-secondary focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)] resize-y"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  {!creatingNew && selectedName && (
                    <button
                      type="button"
                      disabled={edBusy}
                      onClick={() => {
                        void handleDeletePlugin();
                      }}
                      className="px-3 py-1.5 rounded-md bg-destructive/10 hover:bg-destructive/20 disabled:opacity-50 border border-destructive/35 text-xs font-medium text-destructive flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Plugin</span>
                    </button>
                  )}
                  {edMsg && (
                    <span
                      role={edMsg.kind === "error" ? "alert" : "status"}
                      className={`text-xs font-mono truncate ${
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
                  onClick={() => {
                    void handleSavePlugin();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{edBusy ? "Saving..." : "Save Plugin to Phone"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
