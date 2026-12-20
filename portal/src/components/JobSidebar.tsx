import {
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useApp } from "../store";
import { formatDuration, shortTime, type Run, type StatusFilter } from "../types";
import { Skeleton, Spinner } from "./ui/motion";

const PRESS_FILL =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "done", label: "Done" },
  { id: "failed", label: "Failed" },
];

function isActiveStatus(status: Run["status"]): boolean {
  return status === "running" || status === "queued";
}

function getRunStateMeta(status: Run["status"]): {
  symbol: string;
  inkCls: string;
} {
  if (status === "done") {
    return { symbol: "✓", inkCls: "text-success" };
  }
  if (status === "running" || status === "streaming") {
    return { symbol: "▶", inkCls: "text-ink" };
  }
  if (status === "queued" || status === "connecting") {
    return { symbol: "□", inkCls: "text-ink-secondary" };
  }
  if (status === "cancelled") {
    return { symbol: "/", inkCls: "text-ink-secondary" };
  }
  if (status === "failed") {
    return { symbol: "×", inkCls: "text-error" };
  }
  return { symbol: "·", inkCls: "text-ink-secondary" };
}

export function JobSidebar() {
  const {
    view,
    setView,
    sidebarOpen,
    setSidebarOpen,
    runs,
    health,
    healthErr,
    refreshRuns,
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

  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [hasReceivedRuns, setHasReceivedRuns] = useState(false);

  useEffect(() => {
    if (runs.length > 0) {
      setHasReceivedRuns(true);
    }
  }, [runs.length]);

  const filterCounts = useMemo(() => {
    let active = 0;
    let done = 0;
    let failed = 0;
    for (const r of runs) {
      if (isActiveStatus(r.status)) active += 1;
      else if (r.status === "done") done += 1;
      else if (r.status === "failed" || r.status === "cancelled") failed += 1;
    }
    return {
      all: runs.length,
      active,
      done,
      failed,
    } satisfies Record<StatusFilter, number>;
  }, [runs]);

  const filteredRuns = useMemo(() => {
    return runs.filter((r) => {
      switch (statusFilter) {
        case "all":
          return true;
        case "active":
          return isActiveStatus(r.status);
        case "done":
          return r.status === "done";
        case "failed":
          return r.status === "failed" || r.status === "cancelled";
      }
    });
  }, [runs, statusFilter]);

  const groupedSections = useMemo(() => {
    if (filteredRuns.length === 0) return [];
    if (statusFilter === "all") {
      const inProgress = filteredRuns.filter((r) => isActiveStatus(r.status));
      const history = filteredRuns.filter((r) => !isActiveStatus(r.status));
      if (inProgress.length > 0 && history.length > 0) {
        return [
          { id: "in-progress", label: "Active", items: inProgress },
          { id: "history", label: "History", items: history },
        ];
      }
    }
    const labelMap: Record<StatusFilter, string> = {
      all: "Recent runs",
      active: "Active",
      done: "Done",
      failed: "Failed",
    };
    return [{ id: statusFilter, label: labelMap[statusFilter], items: filteredRuns }];
  }, [filteredRuns, statusFilter]);

  if (!sidebarOpen) return null;

  const hasFiltersActive = statusFilter !== "all" || searchQuery.trim().length > 0;
  const isInitialLoading =
    !hasReceivedRuns &&
    runs.length === 0 &&
    !healthErr &&
    !searchQuery.trim() &&
    (!health || (health.run_count ?? 0) > 0);
  const showSkeletons = isInitialLoading || (refreshing && runs.length === 0);
  const showLoadError =
    !showSkeletons &&
    filteredRuns.length === 0 &&
    runs.length === 0 &&
    Boolean(healthErr);

  const summaryText =
    filterCounts.failed > 0
      ? `${filterCounts.failed} failed`
      : filterCounts.active > 0
        ? `${filterCounts.active} active`
        : `${filteredRuns.length}`;
  const summaryTone =
    filterCounts.failed > 0
      ? "text-error"
      : filterCounts.active > 0
        ? "text-ink"
        : "text-ink-muted";

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshRuns();
    } finally {
      setRefreshing(false);
    }
  };

  const closeOverlay = () => {
    const overlay = window.matchMedia?.("(width < 50rem)")?.matches ?? window.innerWidth < 800;
    if (overlay) setSidebarOpen(false);
  };

  const handleSelectRun = (runId: string) => {
    openRunStream(runId);
    closeOverlay();
  };

  const handleLoadRun = (run: Run) => {
    // Mount the editor and close the sheet in this user gesture so mobile
    // browsers can focus it even when Load was invoked from another pane.
    flushSync(() => {
      if (view !== "mission_control" && view !== "scratchpad_only") {
        setView("scratchpad_only");
      }
      closeOverlay();
      setComposerProvider(run.mode === "shell" ? "shell" : run.provider || "echo");
      setComposerModel(run.model || "");
      setComposerPrompt(run.prompt);
    });
    const editor = document.getElementById("scratchpad-prompt");
    editor?.scrollIntoView?.({ block: "nearest" });
    editor?.focus();
    notify("Loaded prompt into Scratchpad");
  };

  const handleDeleteRun = async (runId: string) => {
    if (deletingId === runId) return;
    setDeletingId(runId);
    try {
      await deleteRun(runId);
    } finally {
      setDeletingId((cur) => (cur === runId ? null : cur));
    }
  };

  return (
    <aside
      aria-label="Job Queue Sidebar"
      className="w-full md:w-72 max-w-full h-full shrink-0 bg-canvas md:border-r md:border-border flex flex-col min-h-0"
    >
      {/* Queue Header */}
      <div className="min-h-12 shrink-0 px-3 bg-surface border-b border-border flex items-center justify-between gap-2 select-none">
        <h2 className="text-section text-ink truncate">Runs</h2>
        <div className="flex items-center gap-1 shrink-0">
          <span className={`font-mono text-meta font-semibold tabular-nums pr-1 ${summaryTone}`}>
            {summaryText}
          </span>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            aria-busy={refreshing || undefined}
            aria-label="Refresh runs"
            title="Refresh run queue"
            className={`min-h-11 min-w-11 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-sm text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer disabled:cursor-not-allowed ${PRESS_FILL}`}
          >
            {refreshing ? (
              <Spinner size="sm" data-icon="inline-start" />
            ) : (
              <RefreshCw className="w-[18px] h-[18px] md:w-4 md:h-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close job queue sidebar"
            className={`md:hidden min-h-11 min-w-11 flex items-center justify-center rounded-sm text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
          >
            <X className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search + Plain Underlined Status Filters */}
      <div className="px-3 pt-2 bg-surface border-b border-border space-y-2 shrink-0">
        <div className="relative">
          <Search
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search runs"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter runs, prompts, models..."
            className={`w-full min-h-11 md:min-h-9 bg-canvas border border-input hover:border-ink-secondary rounded-sm pl-8 text-entry md:text-action font-normal text-ink placeholder:text-ink-muted ${PRESS_FILL} ${
              searchQuery ? "pr-11 md:pr-8" : "pr-3"
            }`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className={`absolute right-0 top-1/2 -translate-y-1/2 min-h-11 min-w-11 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-sm text-ink-muted hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter runs by status"
          className="flex items-stretch gap-1 -mx-3 px-3 overflow-x-auto"
        >
          {FILTERS.map((f) => {
            const active = statusFilter === f.id;
            const count = filterCounts[f.id];
            return (
              <button
                key={f.id}
                type="button"
                aria-label={f.label}
                aria-pressed={active}
                onClick={() => setStatusFilter(f.id)}
                className={`inline-flex items-center gap-1 min-h-11 md:min-h-9 px-2 rounded-none border-b-2 text-action shrink-0 cursor-pointer ${PRESS_FILL} ${
                  active
                    ? "border-b-accent text-ink"
                    : "border-b-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active"
                }`}
              >
                <span>{f.label}</span>
                {count > 0 && (
                  <span
                    aria-hidden="true"
                    className={`font-mono text-meta tabular-nums ${
                      active ? "text-ink-secondary" : "text-ink-muted"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Run Register */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {showSkeletons ? (
          <div
            role="status"
            aria-busy="true"
            aria-label="Loading runs"
          >
            <p className="px-3 py-2 border-b border-border font-mono text-meta text-ink-secondary">
              Loading runs
            </p>
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="min-h-[60px] px-3 py-2.5 border-b border-border border-l-[3px] border-l-transparent grid grid-cols-[8ch_minmax(0,1fr)] gap-x-2 gap-y-2 items-center"
              >
                <Skeleton variant="text" className="h-3.5 w-16 rounded-none border-0" />
                <div className="flex items-center justify-between gap-2">
                  <Skeleton variant="text" className="h-3.5 w-16 rounded-none border-0" />
                  <Skeleton variant="text" className="h-3.5 w-14 rounded-none border-0" />
                </div>
                <Skeleton
                  variant="text"
                  className="col-start-2 h-4 w-4/5 rounded-none border-0"
                />
              </div>
            ))}
          </div>
        ) : showLoadError ? (
          <div
            role="alert"
            className="ui-enter-notice bg-surface border-b border-border border-l-[3px] border-l-error px-3 py-3 space-y-2"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="w-4 h-4 mt-0.5 text-error shrink-0"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1">
                <p className="text-action text-ink">Could not load runs</p>
                <p className="font-mono text-meta text-error break-words">
                  {healthErr}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              aria-busy={refreshing || undefined}
              className={`inline-flex items-center gap-1.5 min-h-11 px-3 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink cursor-pointer disabled:cursor-not-allowed ${PRESS_FILL}`}
            >
              {refreshing ? (
                <Spinner size="xs" data-icon="inline-start" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Retry</span>
            </button>
          </div>
        ) : filteredRuns.length === 0 ? (
          <div className="px-3 py-4 border-b border-border text-left space-y-2">
            <p className="text-action text-ink">
              {hasFiltersActive ? "No matching runs" : "No runs recorded yet"}
            </p>
            <p className="text-meta font-sans text-ink-secondary">
              {hasFiltersActive
                ? "Clear the search query or switch the status filter."
                : "Submit a prompt in Pad or a shell command in Logs."}
            </p>
            {hasFiltersActive && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("all");
                  if (searchQuery) setSearchQuery("");
                }}
                className={`inline-flex items-center min-h-11 px-3 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink cursor-pointer ${PRESS_FILL}`}
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          groupedSections.map((section) => (
            <section key={section.id} aria-label={section.label}>
              <div className="px-3 py-1.5 bg-surface border-b border-border flex items-center justify-between gap-2 select-none">
                <span className="font-mono text-meta font-semibold text-ink-secondary">
                  {section.label}
                </span>
                <span className="font-mono text-meta text-ink-muted tabular-nums">
                  {section.items.length}
                </span>
              </div>

              <ul>
                {section.items.map((run) => {
                  const isSelected = selectedRunId === run.id;
                  const isDeleting = deletingId === run.id;
                  const stateMeta = getRunStateMeta(run.status);
                  const providerLabel = run.provider || run.mode;
                  const dur = formatDuration(run.duration_ms);
                  const showDetailLine =
                    isSelected &&
                    (Boolean(dur) ||
                      Boolean(run.model && run.model !== providerLabel));

                  return (
                    <li
                      key={run.id}
                      className="group relative border-b border-border"
                    >
                      <button
                        type="button"
                        aria-current={isSelected ? "true" : undefined}
                        aria-label={`Select run ${providerLabel}: ${run.prompt}`}
                        onClick={() => handleSelectRun(run.id)}
                        className={`w-full min-h-[60px] text-left px-3 py-2.5 border-l-[3px] rounded-none cursor-pointer grid grid-cols-[8ch_minmax(0,1fr)] gap-x-2 gap-y-1 items-baseline ${PRESS_FILL} ${
                          isSelected
                            ? "border-l-accent bg-surface-active text-ink"
                            : "border-l-transparent bg-canvas text-ink-secondary hover:bg-surface-hover hover:text-ink active:bg-surface-active"
                        }`}
                      >
                        <span
                          title={run.created_at || undefined}
                          className="font-mono text-meta text-ink-muted tabular-nums"
                        >
                          {shortTime(run.created_at)}
                        </span>

                        <span className="flex items-baseline justify-between gap-2 min-w-0">
                          <span className="font-mono text-meta text-ink truncate">
                            {providerLabel}
                          </span>
                          <span
                            className={`font-mono text-meta font-semibold shrink-0 inline-flex items-center gap-1 ${stateMeta.inkCls}`}
                          >
                            <span aria-hidden="true">{stateMeta.symbol}</span>
                            <span>{run.status}</span>
                          </span>
                        </span>

                        <span
                          className={`col-start-2 text-action font-normal leading-snug line-clamp-2 break-words ${
                            isSelected
                              ? "text-ink"
                              : "text-ink-secondary group-hover:text-ink"
                          }`}
                        >
                          {run.prompt}
                        </span>

                        {showDetailLine && (
                          <span className="col-start-2 flex items-center gap-2 font-mono text-meta text-ink-muted tabular-nums min-w-0">
                            {run.model && run.model !== providerLabel && (
                              <span className="truncate">{run.model}</span>
                            )}
                            {dur && <span className="shrink-0">{dur}</span>}
                          </span>
                        )}
                      </button>

                      {/* Actions outside selection button: dedicated touch row when selected, desktop hover/focus bar otherwise */}
                      {isSelected ? (
                        <div className="border-l-[3px] border-l-accent bg-surface-active border-t border-border pl-[calc(0.75rem+8ch+0.5rem)] pr-3 py-1.5 flex items-center gap-2">
                          <button
                            type="button"
                            aria-label="Load run into composer"
                            title="Load into composer"
                            onClick={() => handleLoadRun(run)}
                            className={`inline-flex items-center gap-1.5 min-h-11 px-2.5 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink cursor-pointer ${PRESS_FILL}`}
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-ink-secondary" aria-hidden="true" />
                            <span>Load</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Delete run"
                            title="Delete run"
                            disabled={isDeleting}
                            aria-busy={isDeleting || undefined}
                            onClick={() => void handleDeleteRun(run.id)}
                            className={`inline-flex items-center gap-1.5 min-h-11 px-2.5 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-error cursor-pointer disabled:cursor-not-allowed ${PRESS_FILL}`}
                          >
                            {isDeleting ? (
                              <Spinner size="xs" data-icon="inline-start" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>Delete</span>
                          </button>
                        </div>
                      ) : (
                        <div
                          className={`max-md:hidden absolute bottom-1.5 right-2 flex items-center gap-1 bg-surface border border-border-bright px-1 py-0.5 ${
                            isDeleting
                              ? "opacity-100"
                              : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100"
                          }`}
                        >
                          <button
                            type="button"
                            aria-label="Load run into composer"
                            title="Load into composer"
                            onClick={() => handleLoadRun(run)}
                            className={`h-7 px-2 inline-flex items-center gap-1 rounded-sm text-meta font-mono text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
                          >
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                            <span>Load</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Delete run"
                            title="Delete run"
                            disabled={isDeleting}
                            aria-busy={isDeleting || undefined}
                            onClick={() => void handleDeleteRun(run.id)}
                            className={`h-7 px-2 inline-flex items-center gap-1 rounded-sm text-meta font-mono text-error hover:bg-surface-hover active:bg-surface-active cursor-pointer disabled:cursor-not-allowed ${PRESS_FILL}`}
                          >
                            {isDeleting ? (
                              <Spinner size="xs" />
                            ) : (
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                            )}
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </aside>
  );
}
