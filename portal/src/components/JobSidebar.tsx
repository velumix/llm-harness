import {
  AlertTriangle,
  Inbox,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "../store";
import { formatDuration, shortTime, type Run, type StatusFilter } from "../types";
import { Skeleton, Spinner } from "./ui/motion";

const SIDEBAR_BTN_MOTION =
  "transition-[background-color,border-color,color,opacity,transform,scale] duration-150 active:duration-100 ease-standard enabled:motion-safe:active:scale-[0.97] motion-reduce:transition-none";

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "done", label: "Done" },
  { id: "failed", label: "Failed" },
];

function isActiveStatus(status: Run["status"]): boolean {
  return status === "running" || status === "queued";
}

function getStatusBadgeMeta(status: Run["status"]): {
  badgeCls: string;
  dotCls: string;
} {
  if (status === "done") {
    return {
      badgeCls: "text-success bg-success/10 border-success/30",
      dotCls: "bg-success",
    };
  }
  if (status === "running" || status === "queued") {
    return {
      badgeCls: "text-warning bg-warning/10 border-warning/35",
      dotCls: "bg-warning motion-safe:animate-status-pulse",
    };
  }
  if (status === "cancelled") {
    return {
      badgeCls: "text-ink-secondary bg-surface-raised border-border",
      dotCls: "bg-ink-muted",
    };
  }
  return {
    badgeCls: "text-error bg-error/10 border-error/35",
    dotCls: "bg-error",
  };
}

export function JobSidebar() {
  const {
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
          { id: "in-progress", label: "In Progress", items: inProgress },
          { id: "history", label: "History", items: history },
        ];
      }
    }
    const labelMap: Record<StatusFilter, string> = {
      all: "Recent Runs",
      active: "In Progress",
      done: "Completed",
      failed: "Failed & Cancelled",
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

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshRuns();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSelectRun = (runId: string) => {
    openRunStream(runId);
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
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
      className="w-[264px] max-w-full h-full shrink-0 bg-sunken border-r border-border flex flex-col min-h-0"
    >
      {/* Header */}
      <div className="h-9 shrink-0 px-3 border-b border-border flex items-center justify-between gap-2 text-[11px] font-medium text-ink-secondary select-none">
        <span className="label-display truncate">Job Queue · SQLite</span>
        <div className="flex items-center gap-1 shrink-0">
          <span className="px-1.5 py-0.5 rounded-sm bg-surface-raised border border-border-subtle font-mono text-[10px] leading-none text-ink-secondary tabular-nums">
            {filteredRuns.length}
          </span>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            aria-busy={refreshing || undefined}
            aria-label="Refresh runs"
            title="Refresh run queue"
            className={`p-1 rounded-sm text-ink-secondary hover:text-ink hover:bg-surface-hover focus-visible:text-ink focus-visible:bg-surface-hover active:bg-surface-active cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed ${SIDEBAR_BTN_MOTION}`}
          >
            {refreshing ? (
              <Spinner size="sm" data-icon="inline-start" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close job queue sidebar"
            className={`md:hidden p-1 rounded-sm text-ink-secondary hover:text-ink hover:bg-surface-hover focus-visible:text-ink focus-visible:bg-surface-hover active:bg-surface-active cursor-pointer ${SIDEBAR_BTN_MOTION}`}
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search + Status Filter Pills */}
      <div className="p-2 border-b border-border space-y-2 shrink-0">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search runs"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter runs, prompts, models..."
            className={`w-full h-8 bg-canvas border border-border hover:border-border-bright focus:border-accent focus:outline-none rounded-md pl-8 text-xs text-ink placeholder:text-ink-muted transition-[background-color,border-color,color] duration-150 ease-standard motion-reduce:transition-none ${
              searchQuery ? "pr-7" : "pr-2.5"
            }`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded-sm text-ink-muted hover:text-ink hover:bg-surface-hover focus-visible:text-ink focus-visible:bg-surface-hover active:bg-surface-active cursor-pointer ${SIDEBAR_BTN_MOTION}`}
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>
        <div
          role="group"
          aria-label="Filter runs by status"
          className="flex items-center gap-1 flex-wrap"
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
                className={`inline-flex items-center gap-1 h-6 px-2 rounded-sm text-[11px] font-medium border cursor-pointer ${SIDEBAR_BTN_MOTION} ${
                  active
                    ? "bg-surface-active text-ink border-border-bright"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-hover focus-visible:text-ink focus-visible:bg-surface-hover border-transparent"
                }`}
              >
                <span>{f.label}</span>
                {count > 0 && (
                  <span
                    aria-hidden="true"
                    className={`font-mono text-[10px] tabular-nums ${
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

      {/* Run Rows */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-2.5">
        {showSkeletons ? (
          <div
            role="status"
            aria-busy="true"
            aria-label="Loading runs"
            className="space-y-1.5 p-1"
          >
            <span className="sr-only">Loading runs</span>
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="px-2.5 py-2 rounded-md border border-border-subtle/60 bg-surface/50 space-y-2"
              >
                <div className="flex items-center gap-1.5">
                  <Skeleton variant="text" className="h-4 w-14" />
                  <Skeleton variant="text" className="h-4 w-12 rounded-full" />
                </div>
                <Skeleton variant="text" lines={2} />
                <Skeleton variant="text" className="h-2.5 w-24" />
              </div>
            ))}
          </div>
        ) : showLoadError ? (
          <div
            role="alert"
            className="ui-enter-notice m-1 p-3 rounded-md bg-error/10 border border-error/35 space-y-2"
          >
            <div className="flex items-start gap-2 text-error">
              <AlertTriangle
                className="w-3.5 h-3.5 mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-medium text-ink">
                  Could not load run queue
                </p>
                <p className="text-[11px] font-mono text-error/90 break-words leading-snug">
                  {healthErr}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              aria-busy={refreshing || undefined}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active border border-border hover:border-border-bright focus-visible:border-border-bright text-ink cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed ${SIDEBAR_BTN_MOTION}`}
            >
              {refreshing ? (
                <Spinner size="xs" data-icon="inline-start" />
              ) : (
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
              )}
              <span>Retry</span>
            </button>
          </div>
        ) : filteredRuns.length === 0 ? (
          <div className="py-10 px-4 flex flex-col items-center justify-center text-center gap-2">
            <div className="w-8 h-8 rounded-md bg-surface border border-border flex items-center justify-center text-ink-muted">
              <Inbox className="w-4 h-4" aria-hidden="true" />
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
                className={`mt-1 px-2.5 py-1 rounded-md text-[11px] font-mono bg-surface hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-active border border-border hover:border-border-bright focus-visible:border-border-bright text-ink cursor-pointer ${SIDEBAR_BTN_MOTION}`}
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          groupedSections.map((section) => (
            <section
              key={section.id}
              aria-label={section.label}
              className="space-y-1"
            >
              <div className="px-2 pt-1 pb-0.5 flex items-center justify-between gap-2 select-none">
                <span className="label-display text-[10px] text-ink-muted">
                  {section.label}
                </span>
                <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                  {section.items.length}
                </span>
              </div>

              <ul className="space-y-0.5">
                {section.items.map((run) => {
                  const isSelected = selectedRunId === run.id;
                  const isDeleting = deletingId === run.id;
                  const { badgeCls, dotCls } = getStatusBadgeMeta(run.status);
                  const providerLabel = run.provider || run.mode;
                  const dur = formatDuration(run.duration_ms);
                  const timeLabel = dur
                    ? `${shortTime(run.created_at)} · ${dur}`
                    : shortTime(run.created_at);

                  return (
                    <li
                      key={run.id}
                      className="ui-enter-fade group relative rounded-md"
                    >
                      <button
                        type="button"
                        aria-current={isSelected ? "true" : undefined}
                        aria-label={`Select run ${providerLabel}: ${run.prompt}`}
                        onClick={() => handleSelectRun(run.id)}
                        className={`w-full text-left px-2.5 py-2 rounded-md border-l-2 cursor-pointer transition-[background-color,border-color,color,opacity,transform,scale] duration-150 active:duration-100 ease-standard enabled:motion-safe:active:scale-[0.99] motion-reduce:transition-none space-y-1 ${
                          isSelected
                            ? "border-l-accent bg-surface-active text-ink"
                            : "border-l-transparent text-ink-secondary hover:bg-surface-hover hover:text-ink focus-visible:bg-surface-hover focus-visible:text-ink active:bg-surface-active"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 pr-12 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-medium border truncate max-w-[92px] shrink-0 ${
                              isSelected
                                ? "bg-surface-raised text-ink border-border"
                                : "bg-surface text-ink-secondary border-border-subtle"
                            }`}
                          >
                            {providerLabel}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono leading-none border shrink-0 ${badgeCls}`}
                          >
                            <span
                              aria-hidden="true"
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls}`}
                            />
                            <span>{run.status}</span>
                          </span>
                        </div>

                        <p
                          className={`text-xs leading-snug line-clamp-2 break-words font-mono transition-colors duration-150 ease-standard motion-reduce:transition-none ${
                            isSelected
                              ? "text-ink"
                              : "text-ink-secondary group-hover:text-ink group-focus-within:text-ink"
                          }`}
                        >
                          {run.prompt}
                        </p>

                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-ink-muted tabular-nums">
                          <span className="truncate">{timeLabel}</span>
                          {run.model && run.model !== providerLabel && (
                            <span className="truncate max-w-[100px] text-ink-muted/80">
                              {run.model}
                            </span>
                          )}
                        </div>
                      </button>

                      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5">
                        <button
                          type="button"
                          aria-label="Load run into composer"
                          title="Load into composer"
                          onClick={() => {
                            setComposerProvider(
                              run.mode === "shell"
                                ? "shell"
                                : run.provider || "echo",
                            );
                            setComposerModel(run.model || "");
                            setComposerPrompt(run.prompt);
                            notify("Loaded prompt into Scratchpad");
                          }}
                          className={`opacity-75 md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-1 rounded-sm text-ink-muted hover:text-ink hover:bg-surface-raised focus-visible:text-ink focus-visible:bg-surface-raised active:bg-surface-active cursor-pointer ${SIDEBAR_BTN_MOTION}`}
                        >
                          <RefreshCw className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete run"
                          title="Delete run"
                          disabled={isDeleting}
                          aria-busy={isDeleting || undefined}
                          onClick={() => void handleDeleteRun(run.id)}
                          className={`p-1 rounded-sm cursor-pointer disabled:cursor-not-allowed ${SIDEBAR_BTN_MOTION} ${
                            isDeleting
                              ? "opacity-100 text-error bg-error/10"
                              : "opacity-75 md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 text-ink-muted hover:text-error hover:bg-error/10 focus-visible:text-error focus-visible:bg-error/10"
                          }`}
                        >
                          {isDeleting ? (
                            <Spinner size="xs" />
                          ) : (
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                      </div>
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
