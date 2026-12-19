use crate::icons::{IconRefresh, IconSearch, IconTrash};
use crate::state::AppState;
use crate::types::{format_duration, short_time, StatusFilter};
use leptos::prelude::*;

#[component]
pub fn JobSidebar() -> impl IntoView {
    let state = expect_context::<AppState>();

    let filtered_runs = Memo::new(move |_| {
        let filter = state.status_filter.get();
        state
            .runs
            .get()
            .into_iter()
            .filter(|r| match filter {
                StatusFilter::All => true,
                StatusFilter::Active => r.status == "running" || r.status == "queued",
                StatusFilter::Done => r.status == "done",
                StatusFilter::Failed => r.status == "failed" || r.status == "cancelled",
            })
            .collect::<Vec<_>>()
    });

    let pill_class = move |target: StatusFilter| {
        move || {
            if state.status_filter.get() == target {
                "px-2 py-0.5 rounded text-[11px] font-medium bg-[#1b273a] text-sky-300 border border-sky-500/40 cursor-pointer"
            } else {
                "px-2 py-0.5 rounded text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-[#141c28] border border-transparent cursor-pointer"
            }
        }
    };

    view! {
        <aside
            class="w-80 shrink-0 bg-[#0d121a] border-r border-[#1d2635] flex flex-col min-h-0"
            class:hidden=move || !state.sidebar_open.get()
        >
            // Header
            <div class="h-9 px-3 border-b border-[#1d2635] flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400 select-none">
                <span>"Job Queue · SQLite"</span>
                <span class="font-mono text-slate-500">{move || filtered_runs.get().len()}</span>
            </div>

            // Search + Status Filter Pills
            <div class="p-2 border-b border-[#1d2635] space-y-2">
                <div class="relative">
                    <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none">
                        <IconSearch class="w-3.5 h-3.5" />
                    </span>
                    <input
                        type="search"
                        prop:value=move || state.search_query.get()
                        on:input=move |ev| {
                            state.search_query.set(event_target_value(&ev));
                            state.refresh_runs();
                        }
                        placeholder="Filter runs, prompts, models..."
                        class="w-full bg-[#080b11] border border-[#1f2937] focus:border-sky-500/60 focus:outline-none rounded-md pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500"
                    />
                </div>
                <div class="flex items-center gap-1">
                    <button class=pill_class(StatusFilter::All) on:click=move |_| state.status_filter.set(StatusFilter::All)>"All"</button>
                    <button class=pill_class(StatusFilter::Active) on:click=move |_| state.status_filter.set(StatusFilter::Active)>"Active"</button>
                    <button class=pill_class(StatusFilter::Done) on:click=move |_| state.status_filter.set(StatusFilter::Done)>"Done"</button>
                    <button class=pill_class(StatusFilter::Failed) on:click=move |_| state.status_filter.set(StatusFilter::Failed)>"Failed"</button>
                </div>
            </div>

            // Run Cards
            <div class="flex-1 overflow-y-auto p-2 space-y-1.5">
                <Show
                    when=move || !filtered_runs.get().is_empty()
                    fallback=move || view! {
                        <div class="py-10 px-4 text-center text-xs text-slate-500">
                            "No runs match this filter. Launch one from the Scratchpad or Terminal."
                        </div>
                    }
                >
                    <For
                        each=move || filtered_runs.get()
                        key=|r| format!("{}:{}:{}", r.id, r.status, r.duration_ms)
                        children=move |run| {
                            let run_id = run.id.clone();
                            let run_id_sel = run.id.clone();
                            let run_id_del = run.id.clone();
                            let rerun_prompt = run.prompt.clone();
                            let rerun_provider = if run.mode == "shell" { "shell".to_string() } else { run.provider.clone() };
                            let rerun_model = run.model.clone();

                            let is_selected = move || state.selected_run_id.get().as_deref() == Some(run_id_sel.as_str());
                            let status_badge_cls = match run.status.as_str() {
                                "done" => "text-emerald-300 bg-emerald-500/10 border-emerald-500/30",
                                "running" | "queued" => "text-amber-300 bg-amber-500/10 border-amber-500/35 animate-pulse",
                                "cancelled" => "text-violet-300 bg-violet-500/10 border-violet-500/35",
                                _ => "text-rose-300 bg-rose-500/10 border-rose-500/35",
                            };
                            let provider_label = if run.provider.is_empty() {
                                run.mode.clone()
                            } else {
                                run.provider.clone()
                            };
                            let dur = format_duration(run.duration_ms);
                            let time_label = if dur.is_empty() {
                                short_time(&run.created_at)
                            } else {
                                format!("{} · {}", short_time(&run.created_at), dur)
                            };

                            view! {
                                <div
                                    on:click=move |_| state.open_run_stream(run_id.clone())
                                    class=move || {
                                        if is_selected() {
                                            "group p-2.5 rounded-lg border border-sky-500/60 bg-[#131d2d] cursor-pointer transition space-y-1.5"
                                        } else {
                                            "group p-2.5 rounded-lg border border-[#1d2635] bg-[#090d14] hover:border-[#2e3d54] hover:bg-[#0e1520] cursor-pointer transition space-y-1.5"
                                        }
                                    }
                                >
                                    <div class="flex items-center justify-between gap-1.5">
                                        <div class="flex items-center gap-1.5 min-w-0">
                                            <span class="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-sky-500/10 text-sky-300 border border-sky-500/25 shrink-0">
                                                {provider_label}
                                            </span>
                                            <span class="text-[10px] font-mono text-slate-500 truncate">
                                                {time_label}
                                            </span>
                                        </div>

                                        <div class="flex items-center gap-1 shrink-0">
                                            <span class=format!("px-1.5 py-0.5 rounded-full text-[10px] font-mono border {status_badge_cls}")>
                                                {run.status.clone()}
                                            </span>
                                            <button
                                                title="Load into composer"
                                                on:click=move |ev| {
                                                    ev.stop_propagation();
                                                    state.composer_provider.set(rerun_provider.clone());
                                                    state.composer_model.set(rerun_model.clone());
                                                    state.composer_prompt.set(rerun_prompt.clone());
                                                    state.notify("Loaded prompt into Scratchpad");
                                                }
                                                class="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-sky-300 hover:bg-[#1c283b] transition cursor-pointer"
                                            >
                                                <IconRefresh class="w-3 h-3" />
                                            </button>
                                            <button
                                                title="Delete run"
                                                on:click=move |ev| {
                                                    ev.stop_propagation();
                                                    state.delete_run(run_id_del.clone());
                                                }
                                                class="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                                            >
                                                <IconTrash class="w-3 h-3" />
                                            </button>
                                        </div>
                                    </div>

                                    <p class="text-xs text-slate-200 leading-snug line-clamp-2 break-words font-mono">
                                        {run.prompt.clone()}
                                    </p>
                                </div>
                            }
                        }
                    />
                </Show>
            </div>
        </aside>
    }
}
