import {
  AlertTriangle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useApp } from "../store";
import { formatDuration, shortTime, type Run } from "../types";
import { Skeleton, Spinner } from "./ui/motion";

const PRESS_FILL =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

type DateBucketId = "today" | "yesterday" | "previous-7-days" | "older";

const DATE_GROUPS: { id: DateBucketId; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "previous-7-days", label: "Previous 7 days" },
  { id: "older", label: "Older" },
];

function getDateBucket(createdAt: string, now: Date): DateBucketId {
  const parsed = Date.parse(createdAt);
  if (!createdAt || Number.isNaN(parsed)) return "older";

  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  if (parsed >= startOfToday) return "today";

  const startOfYesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  ).getTime();
  if (parsed >= startOfYesterday) return "yesterday";

  const startOfPrev7 = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 7,
  ).getTime();
  if (parsed >= startOfPrev7) return "previous-7-days";

  return "older";
}

function getRunStateMeta(status: Run["status"]): {
  symbol: string;
  inkCls: string;
} {
  if (status === "done") {
    return { symbol: "✓", inkCls: "text-success" };
  }
  if (status === "running" || status === "streaming") {
    return { symbol: "▶", inkCls: "text-accent" };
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
    initialRunsPending,
    runsErr,
    healthErr,
    refreshRuns,
    searchQuery,
    setSearchQuery,
    selectedRunId,
    openRunStream,
    clearSelection,
    deleteRun,
    setComposerProvider,
    setComposerModel,
    setComposerPrompt,
    notify,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const groupedSections = useMemo(() => {
    if (runs.length === 0) return [];
    const now = new Date();
    const buckets: Record<DateBucketId, Run[]> = {
      today: [],
      yesterday: [],
      "previous-7-days": [],
      older: [],
    };
    for (const run of runs) {
      buckets[getDateBucket(run.created_at, now)].push(run);
    }
    return DATE_GROUPS.filter((group) => buckets[group.id].length > 0).map(
      (group) => ({
        id: group.id,
        label: group.label,
        items: buckets[group.id],
      }),
    );
  }, [runs]);

  if (!sidebarOpen) return null;

  const hasSearchActive = searchQuery.trim().length > 0;
  const loadError = healthErr || runsErr;
  const isInitialLoading =
    initialRunsPending &&
    runs.length === 0 &&
    !loadError &&
    !hasSearchActive;
  const showSkeletons = isInitialLoading || (refreshing && runs.length === 0);
  const showLoadError =
    !showSkeletons && runs.length === 0 && Boolean(loadError);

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
    const overlay =
      window.matchMedia?.("(width < 50rem)")?.matches ??
      window.innerWidth < 800;
    if (overlay) setSidebarOpen(false);
  };

  const handleNewChat = () => {
    flushSync(() => {
      if (view !== "mission_control" && view !== "scratchpad_only") {
        setView("scratchpad_only");
      }
      clearSelection();
      closeOverlay();
    });
    const editor = document.getElementById("scratchpad-prompt");
    editor?.scrollIntoView?.({ block: "nearest" });
    editor?.focus();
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
      setComposerProvider(
        run.mode === "shell" ? "shell" : run.provider || "echo",
      );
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
      aria-label="Chats"
      className="w-full md:w-72 max-w-full h-full shrink-0 bg-canvas md:border-r md:border-border flex flex-col min-h-0"
    >
      {/* Chats Header */}
      <div className="min-h-12 shrink-0 px-3 bg-surface border-b border-border flex items-center justify-between gap-2 select-none">
        <h2 className="text-section text-ink truncate">Chats</h2>
        <div className="flex items-center gap-1 shrink-0">
          {runs.length > 0 && (
            <span className="font-mono text-meta font-semibold tabular-nums pr-1 text-ink-muted">
              {runs.length}
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            aria-busy={refreshing || undefined}
            aria-label="Refresh chats"
            title="Refresh chats"
            className={`min-h-11 min-w-11 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-sm text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer disabled:cursor-not-allowed ${PRESS_FILL}`}
          >
            {refreshing ? (
              <Spinner size="sm" data-icon="inline-start" />
            ) : (
              <RefreshCw
                className="w-[18px] h-[18px] md:w-4 md:h-4"
                aria-hidden="true"
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close chats sidebar"
            className={`md:hidden min-h-11 min-w-11 flex items-center justify-center rounded-sm text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
          >
            <X className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* New Chat + Search */}
      <div className="px-3 py-2 bg-surface border-b border-border space-y-2 shrink-0">
        <button
          type="button"
          onClick={handleNewChat}
          aria-label="New chat"
          className={`w-full min-h-11 px-3 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink inline-flex items-center justify-center gap-1.5 cursor-pointer ${PRESS_FILL}`}
        >
          <Plus className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
          <span>New chat</span>
        </button>

        <div className="relative">
          <Search
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search chats"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats..."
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
      </div>

      {/* Chat Register */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {showSkeletons ? (
          <div role="status" aria-busy="true" aria-label="Loading chats">
            <p className="px-3 py-2 border-b border-border font-mono text-meta text-ink-secondary">
              Loading chats
            </p>
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="min-h-[60px] px-3 py-2.5 border-b border-border border-l-[3px] border-l-transparent flex flex-col gap-2"
              >
                <div className="flex items-center gap-2">
                  <Skeleton variant="text" className="h-3.5 w-3 rounded-none border-0 shrink-0" />
                  <Skeleton variant="text" className="h-4 w-4/5 rounded-none border-0" />
                </div>
                <div className="pl-5 flex items-center justify-between gap-2">
                  <Skeleton variant="text" className="h-3.5 w-16 rounded-none border-0" />
                  <Skeleton variant="text" className="h-3.5 w-14 rounded-none border-0" />
                </div>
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
                <p className="text-action text-ink">Could not load chats</p>
                <p className="font-mono text-meta text-error break-words">
                  {loadError}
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
        ) : runs.length === 0 ? (
          <div className="px-3 py-4 border-b border-border text-left space-y-2">
            <p className="text-action text-ink">
              {hasSearchActive ? "No matching chats" : "No chats yet"}
            </p>
            <p className="text-meta font-sans text-ink-secondary">
              {hasSearchActive
                ? "Try a different search query or clear search."
                : "Submit a prompt in Pad or a shell command in Logs."}
            </p>
            {hasSearchActive && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className={`inline-flex items-center min-h-11 px-3 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink cursor-pointer ${PRESS_FILL}`}
              >
                Clear search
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
                        aria-label={`Select chat ${providerLabel}: ${run.prompt}`}
                        onClick={() => handleSelectRun(run.id)}
                        className={`w-full min-h-[60px] text-left px-3 py-2.5 border-l-[3px] rounded-none cursor-pointer flex flex-col gap-1 ${PRESS_FILL} ${
                          isSelected
                            ? "border-l-accent bg-surface-active text-ink"
                            : "border-l-transparent bg-canvas text-ink-secondary hover:bg-surface-hover hover:text-ink active:bg-surface-active"
                        }`}
                      >
                        <span className="flex items-start gap-2 min-w-0 w-full">
                          <span
                            title={run.status}
                            className={`font-mono text-meta font-semibold leading-snug shrink-0 w-3 text-center ${stateMeta.inkCls}`}
                          >
                            <span aria-hidden="true">{stateMeta.symbol}</span>
                            <span className="sr-only">{run.status}</span>
                          </span>
                          <span
                            className={`min-w-0 flex-1 text-action font-normal leading-snug line-clamp-2 break-words ${
                              isSelected
                                ? "text-ink"
                                : "text-ink-secondary group-hover:text-ink"
                            }`}
                          >
                            {run.prompt}
                          </span>
                        </span>

                        <span className="pl-5 flex items-center justify-between gap-2 font-mono text-meta text-ink-muted tabular-nums min-w-0 w-full">
                          <span className="truncate">
                            {providerLabel}
                            {showDetailLine &&
                            run.model &&
                            run.model !== providerLabel
                              ? ` · ${run.model}`
                              : ""}
                            {showDetailLine && dur ? ` · ${dur}` : ""}
                          </span>
                          <span
                            title={run.created_at || undefined}
                            className="shrink-0"
                          >
                            {shortTime(run.created_at)}
                          </span>
                        </span>
                      </button>

                      {/* Actions outside selection button: dedicated touch row when selected, desktop hover/focus bar otherwise */}
                      {isSelected ? (
                        <div className="border-l-[3px] border-l-accent bg-surface-active border-t border-border pl-8 pr-3 py-1.5 flex items-center gap-2">
                          <button
                            type="button"
                            aria-label="Load chat into composer"
                            title="Load chat into composer"
                            onClick={() => handleLoadRun(run)}
                            className={`inline-flex items-center gap-1.5 min-h-11 px-2.5 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-ink cursor-pointer ${PRESS_FILL}`}
                          >
                            <RefreshCw
                              className="w-3.5 h-3.5 text-ink-secondary"
                              aria-hidden="true"
                            />
                            <span>Load</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Delete chat"
                            title="Delete chat"
                            disabled={isDeleting}
                            aria-busy={isDeleting || undefined}
                            onClick={() => void handleDeleteRun(run.id)}
                            className={`inline-flex items-center gap-1.5 min-h-11 px-2.5 rounded-sm border border-border-bright bg-canvas hover:bg-surface-hover active:bg-surface-active text-action text-error cursor-pointer disabled:cursor-not-allowed ${PRESS_FILL}`}
                          >
                            {isDeleting ? (
                              <Spinner size="xs" data-icon="inline-start" />
                            ) : (
                              <Trash2
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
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
                            aria-label="Load chat into composer"
                            title="Load chat into composer"
                            onClick={() => handleLoadRun(run)}
                            className={`h-7 px-2 inline-flex items-center gap-1 rounded-sm text-meta font-mono text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer ${PRESS_FILL}`}
                          >
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                            <span>Load</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Delete chat"
                            title="Delete chat"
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
