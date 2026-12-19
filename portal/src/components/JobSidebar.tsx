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
      className="w-[264px] max-w-full h-full shrink-0 bg-[#0c111a] border-r border-[#1c2638] flex flex-col min-h-0"
    >
      {/* Header */}
      <div className="h-9 shrink-0 px-3 border-b border-[#1c2638] flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 select-none">
        <span className="truncate">Job Queue · SQLite</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-slate-400 tabular-nums">
            {filteredRuns.length}
          </span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close job queue sidebar"
            className="md:hidden p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-[#101724] cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Search + Status Filter Pills */}
      <div className="p-2 border-b border-[#1c2638] space-y-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
          <input
            type="search"
            aria-label="Search runs"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter runs, prompts, models..."
            className="w-full bg-[#070a10] border border-[#1c2638] hover:border-[#2c3d59] focus:border-sky-500/60 focus:outline-none rounded-md pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 transition"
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
                    ? "px-2 py-0.5 rounded text-[11px] font-medium bg-[#182336] text-sky-300 border border-sky-500/45 cursor-pointer transition"
                    : "px-2 py-0.5 rounded text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-[#101724] border border-transparent cursor-pointer transition"
                }
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Run Cards */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {filteredRuns.length === 0 ? (
          <div className="py-10 px-4 flex flex-col items-center justify-center text-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#101724] border border-[#1c2638] flex items-center justify-center text-slate-500">
              <Inbox className="w-4 h-4" />
            </div>
            <p className="text-xs font-medium text-slate-300">
              {hasFiltersActive ? "No matching runs" : "No runs recorded yet"}
            </p>
            <p className="text-[11px] text-slate-500 leading-relaxed">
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
                className="mt-1 px-2.5 py-1 rounded-md text-[11px] font-mono bg-[#101724] hover:bg-[#172133] border border-[#1c2638] text-sky-300 cursor-pointer transition"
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
                ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
                : run.status === "running" || run.status === "queued"
                  ? "text-amber-300 bg-amber-500/10 border-amber-500/35 animate-pulse"
                  : run.status === "cancelled"
                    ? "text-violet-300 bg-violet-500/10 border-violet-500/35"
                    : "text-rose-300 bg-rose-500/10 border-rose-500/35";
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
                    ? "group p-2.5 rounded-lg border border-sky-500/60 bg-[#121c2c] cursor-pointer transition space-y-1.5"
                    : "group p-2.5 rounded-lg border border-[#1c2638] bg-[#090d14] hover:border-[#2c3d59] hover:bg-[#101724] cursor-pointer transition space-y-1.5"
                }
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-sky-500/10 text-sky-300 border border-sky-500/25 shrink-0">
                      {providerLabel}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 truncate tabular-nums">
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
                      className="opacity-70 md:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded text-slate-400 hover:text-sky-300 hover:bg-[#1c283b] transition cursor-pointer"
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
                      className="opacity-70 md:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-200 leading-snug line-clamp-2 break-words font-mono">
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
