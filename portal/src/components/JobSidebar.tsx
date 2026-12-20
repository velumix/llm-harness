import { Inbox, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useMemo } from "react";
import { useApp } from "../store";
import { formatDuration, shortTime, type StatusFilter } from "../types";

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "done", label: "Done" },
  { id: "failed", label: "Failed" },
];

export function JobSidebar() {
  const {
    sidebarOpen,
    setSidebarOpen,
    runs,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    selectedRunId,
    openRunStream,
    deleteRun,
    setComposerProvider,
    setComposerModel,
    setComposerPrompt,
    notify,
  } = useApp();

  const filteredRuns = useMemo(() => {
    return runs.filter((r) => {
      switch (statusFilter) {
        case "all":
          return true;
        case "active":
          return r.status === "running" || r.status === "queued";
        case "done":
          return r.status === "done";
        case "failed":
          return r.status === "failed" || r.status === "cancelled";
      }
    });
  }, [runs, statusFilter]);

  if (!sidebarOpen) return null;

  const hasFiltersActive = statusFilter !== "all" || searchQuery.trim().length > 0;

  return (
    <aside
      aria-label="Job Queue Sidebar"
      className="w-[264px] max-w-full h-full shrink-0 bg-sunken border-r border-border flex flex-col min-h-0"
    >
      {/* Header */}
      <div className="h-9 shrink-0 px-3 border-b border-border flex items-center justify-between gap-2 text-[11px] font-medium text-ink-secondary select-none">
        <span className="label-display truncate">Job Queue · SQLite</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-ink-muted tabular-nums">
            {filteredRuns.length}
          </span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close job queue sidebar"
            className="md:hidden p-1 rounded-sm text-ink-secondary hover:text-ink hover:bg-midground/5 cursor-pointer transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Search + Status Filter Pills */}
      <div className="p-2 border-b border-border space-y-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none" />
          <input
            type="search"
            aria-label="Search runs"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter runs, prompts, models..."
            className="w-full bg-canvas border border-border hover:border-border-bright focus:border-accent focus:outline-none rounded-md pl-8 pr-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted transition-colors"
          />
        </div>
        <div
          role="group"
          aria-label="Filter runs by status"
          className="flex items-center gap-1 flex-wrap"
        >
          {FILTERS.map((f) => {
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(f.id)}
                className={
                  active
                    ? "px-2 py-0.5 rounded-sm text-[11px] font-medium bg-midground/10 text-ink border border-border-bright cursor-pointer transition-colors"
                    : "px-2 py-0.5 rounded-sm text-[11px] font-medium text-ink-secondary hover:text-ink hover:bg-midground/5 border border-transparent cursor-pointer transition-colors"
                }
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Run Rows */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {filteredRuns.length === 0 ? (
          <div className="py-10 px-4 flex flex-col items-center justify-center text-center gap-2">
            <div className="w-8 h-8 rounded-md bg-surface border border-border flex items-center justify-center text-ink-muted">
              <Inbox className="w-4 h-4" />
            </div>
            <p className="text-xs font-medium text-ink">
              {hasFiltersActive ? "No matching runs" : "No runs recorded yet"}
            </p>
            <p className="text-[11px] text-ink-muted leading-relaxed">
              {hasFiltersActive
                ? "Try clearing the search query or switching status filter."
                : "Launch a prompt from the Scratchpad or a command in the Terminal."}
            </p>
            {hasFiltersActive && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("all");
                  if (searchQuery) setSearchQuery("");
                }}
                className="mt-1 px-2.5 py-1 rounded-md text-[11px] font-mono bg-surface hover:bg-surface-hover border border-border hover:border-border-bright text-ink cursor-pointer transition-colors"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          filteredRuns.map((run) => {
            const isSelected = selectedRunId === run.id;
            const statusBadgeCls =
              run.status === "done"
                ? "text-success bg-success/10 border-success/30"
                : run.status === "running" || run.status === "queued"
                  ? "text-warning bg-warning/10 border-warning/35 animate-pulse"
                  : run.status === "cancelled"
                    ? "text-ink-secondary bg-midground/[0.06] border-border"
                    : "text-error bg-error/10 border-error/35";
            const providerLabel = run.provider || run.mode;
            const dur = formatDuration(run.duration_ms);
            const timeLabel = dur
              ? `${shortTime(run.created_at)} · ${dur}`
              : shortTime(run.created_at);

            return (
              <div
                key={run.id}
                role="button"
                tabIndex={0}
                aria-current={isSelected ? "true" : undefined}
                aria-label={`Select run ${providerLabel}: ${run.prompt}`}
                onClick={() => openRunStream(run.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openRunStream(run.id);
                  }
                }}
                className={
                  isSelected
                    ? "group px-2.5 py-2 rounded-sm border-l-2 border-l-accent bg-midground/10 text-ink cursor-pointer transition-colors space-y-1"
                    : "group px-2.5 py-2 rounded-sm border-l-2 border-l-transparent text-ink-secondary hover:bg-midground/5 hover:text-ink cursor-pointer transition-colors space-y-1"
                }
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-medium border shrink-0 ${
                        isSelected
                          ? "bg-midground/[0.08] text-ink border-border"
                          : "bg-midground/[0.05] text-ink-secondary border-border-subtle"
                      }`}
                    >
                      {providerLabel}
                    </span>
                    <span className="text-[10px] font-mono text-ink-muted truncate tabular-nums">
                      {timeLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono border ${statusBadgeCls}`}
                    >
                      {run.status}
                    </span>
                    <button
                      type="button"
                      aria-label="Load run into composer"
                      title="Load into composer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setComposerProvider(
                          run.mode === "shell" ? "shell" : run.provider || "echo",
                        );
                        setComposerModel(run.model || "");
                        setComposerPrompt(run.prompt);
                        notify("Loaded prompt into Scratchpad");
                      }}
                      className="opacity-70 md:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded-sm text-ink-muted hover:text-ink hover:bg-midground/10 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete run"
                      title="Delete run"
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteRun(run.id);
                      }}
                      className="opacity-70 md:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded-sm text-ink-muted hover:text-error hover:bg-error/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <p
                  className={`text-xs leading-snug line-clamp-2 break-words font-mono transition-colors ${
                    isSelected ? "text-ink" : "text-ink-secondary group-hover:text-ink"
                  }`}
                >
                  {run.prompt}
                </p>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
