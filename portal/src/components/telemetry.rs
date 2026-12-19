use crate::icons::{IconActivity, IconRefresh, IconTerminal};
use crate::state::AppState;
use crate::types::{format_uptime, WorkspaceView};
use leptos::prelude::*;

#[component]
pub fn TelemetryPane() -> impl IntoView {
    let state = expect_context::<AppState>();

    let quick_diag = move |label: &'static str, cmd: &'static str| {
        view! {
            <button
                on:click=move |_| {
                    state.launch_shell(cmd.to_string());
                    state.view.set(WorkspaceView::MissionControl);
                }
                class="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#0d121a] hover:bg-[#131b28] border border-[#1f2937] hover:border-sky-500/40 text-left cursor-pointer transition"
            >
                <div>
                    <div class="text-xs font-medium text-slate-200">{label}</div>
                    <div class="text-[11px] font-mono text-slate-500 mt-0.5">{cmd}</div>
                </div>
                <IconTerminal class="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            </button>
        }
    };

    view! {
        <section class="flex-1 min-h-0 overflow-y-auto p-6 bg-[#090c12]">
            <div class="max-w-5xl mx-auto space-y-6">
                <div class="flex items-center justify-between">
                    <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
                            <IconActivity class="w-4 h-4" />
                        </div>
                        <div>
                            <h2 class="text-base font-semibold text-slate-100">"Pixel 7 Pro · Hardware & Daemon Telemetry"</h2>
                            <p class="text-xs font-mono text-slate-500">
                                {move || {
                                    let s = state.stats.get();
                                    format!("{} · {}/{} · {}", s.service, s.os, s.arch, s.kernel)
                                }}
                            </p>
                        </div>
                    </div>

                    <button
                        on:click=move |_| {
                            state.refresh_telemetry();
                            state.refresh_health();
                            state.notify("Telemetry refreshed");
                        }
                        class="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#141b26] hover:bg-[#1c2636] border border-[#243042] text-xs text-slate-200 cursor-pointer transition"
                    >
                        <IconRefresh class="w-3.5 h-3.5" />
                        <span>"Refresh"</span>
                    </button>
                </div>

                // Metric Grid
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div class="p-4 rounded-xl bg-[#0e141e] border border-[#1d2635] space-y-2">
                        <div class="text-[11px] uppercase tracking-wider text-slate-500">"Memory (12 GB LPDDR5)"</div>
                        <div class="text-2xl font-mono font-semibold text-slate-100">
                            {move || format!("{:.1}%", state.stats.get().mem_used_pct)}
                        </div>
                        <div class="w-full h-1.5 bg-[#1a2230] rounded-full overflow-hidden">
                            <div
                                class="h-full bg-gradient-to-r from-sky-500 to-indigo-400 transition-all duration-300"
                                style:width=move || format!("{}%", state.stats.get().mem_used_pct.clamp(0.0, 100.0))
                            ></div>
                        </div>
                        <div class="text-[11px] font-mono text-slate-400">
                            {move || {
                                let s = state.stats.get();
                                format!("{} MB avail / {} MB total", s.mem_available_mb, s.mem_total_mb)
                            }}
                        </div>
                    </div>

                    <div class="p-4 rounded-xl bg-[#0e141e] border border-[#1d2635] space-y-2">
                        <div class="text-[11px] uppercase tracking-wider text-slate-500">"Storage (/data)"</div>
                        <div class="text-xl font-mono font-semibold text-slate-100">
                            {move || {
                                let d = state.stats.get().disk_summary;
                                if d.is_empty() { "--".to_string() } else { d }
                            }}
                        </div>
                        <div class="text-[11px] font-mono text-slate-400">
                            {move || format!("SQLite DB: {} KB ({} runs)", state.stats.get().db_size_kb, state.stats.get().run_count)}
                        </div>
                    </div>

                    <div class="p-4 rounded-xl bg-[#0e141e] border border-[#1d2635] space-y-2">
                        <div class="text-[11px] uppercase tracking-wider text-slate-500">"Go tsnet Runtime"</div>
                        <div class="text-2xl font-mono font-semibold text-emerald-400">
                            {move || format!("{:.1} MB", state.stats.get().go_heap_mb)}
                        </div>
                        <div class="text-[11px] font-mono text-slate-400">
                            {move || format!("{} goroutines · {} active runs", state.stats.get().goroutines, state.stats.get().active_runs)}
                        </div>
                    </div>

                    <div class="p-4 rounded-xl bg-[#0e141e] border border-[#1d2635] space-y-2">
                        <div class="text-[11px] uppercase tracking-wider text-slate-500">"Daemon Uptime"</div>
                        <div class="text-2xl font-mono font-semibold text-slate-100">
                            {move || format_uptime(state.stats.get().daemon_uptime_secs)}
                        </div>
                        <div class="text-[11px] font-mono text-slate-400">
                            "Tailscale HTTPS + Termux:Boot"
                        </div>
                    </div>
                </div>

                // Quick One-Click Phone Diagnostics
                <div class="space-y-2.5">
                    <h3 class="text-xs font-semibold uppercase tracking-wider text-slate-400">"One-Click Phone Diagnostics"</h3>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {quick_diag("System & Kernel Summary", "uname -a && uptime && free -h")}
                        {quick_diag("Running Termux Processes", "ps -ef | head -n 25")}
                        {quick_diag("Disk & SQLite State", "df -h /data && ls -lh ~/harness")}
                        {quick_diag("Recent Daemon Logs", "tail -n 30 ~/.local/state/harness-daemon/daemon.log")}
                    </div>
                </div>
            </div>
        </section>
    }
}
