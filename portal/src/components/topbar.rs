use crate::icons::{IconCommand, IconRefresh, IconSettings};
use crate::state::AppState;
use crate::types::WorkspaceView;
use leptos::prelude::*;

#[component]
pub fn TopBar() -> impl IntoView {
    let state = expect_context::<AppState>();

    let connected = move || state.health.get().map(|h| h.ok).unwrap_or(false);
    let user_label = move || {
        if let Some(h) = state.health.get() {
            format!("{} · {}", h.service, h.user)
        } else if state.health_err.get().is_some() {
            "tailscale unreachable".to_string()
        } else {
            "connecting...".to_string()
        }
    };

    view! {
        <header class="h-12 shrink-0 bg-[#0d121a] border-b border-[#1d2635] px-3 flex items-center justify-between gap-3 select-none">
            // Left: Brand + Connection pill
            <div class="flex items-center gap-2.5 min-w-0">
                <div class="flex items-center gap-2">
                    <div class="w-6 h-6 rounded-md bg-gradient-to-br from-[#3b82f6] to-[#8b5cf6] flex items-center justify-center text-[11px] font-bold text-white shadow-sm shadow-blue-500/20">
                        "LH"
                    </div>
                    <span class="font-semibold text-sm tracking-tight text-slate-100 hidden sm:inline">
                        "LLM Harness"
                    </span>
                </div>

                <div class="h-4 w-px bg-[#1f2937] hidden sm:block"></div>

                <div class=move || {
                    let base = "flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-mono truncate";
                    if connected() {
                        format!("{base} border-emerald-500/40 bg-emerald-500/10 text-emerald-300")
                    } else if state.health_err.get().is_some() {
                        format!("{base} border-rose-500/40 bg-rose-500/10 text-rose-300")
                    } else {
                        format!("{base} border-[#243042] text-slate-400")
                    }
                }>
                    <span class=move || {
                        if connected() {
                            "w-1.5 h-1.5 rounded-full shrink-0 bg-emerald-400 animate-pulse"
                        } else if state.health_err.get().is_some() {
                            "w-1.5 h-1.5 rounded-full shrink-0 bg-rose-400"
                        } else {
                            "w-1.5 h-1.5 rounded-full shrink-0 bg-slate-500"
                        }
                    }></span>
                    <span class="truncate">{user_label}</span>
                </div>
            </div>

            // Center: Live Pixel 7 Pro Telemetry Strip
            <button
                on:click=move |_| state.view.set(WorkspaceView::Telemetry)
                title="Open Pixel 7 Pro Telemetry"
                class="hidden xl:flex items-center gap-3 px-3 py-1 rounded-md bg-[#090d14] border border-[#1d2635] hover:border-[#2e3d54] transition text-[11px] font-mono text-slate-400 cursor-pointer"
            >
                <div class="flex items-center gap-1.5">
                    <span>"RAM"</span>
                    <div class="w-14 h-1.5 bg-[#1a2230] rounded-full overflow-hidden">
                        <div
                            class="h-full bg-sky-400 transition-all duration-300"
                            style:width=move || format!("{}%", state.stats.get().mem_used_pct.clamp(0.0, 100.0))
                        ></div>
                    </div>
                    <span class="text-slate-200">{move || format!("{:.0}%", state.stats.get().mem_used_pct)}</span>
                </div>
                <span class="text-[#263245]">"|"</span>
                <span>
                    "Disk "
                    <strong class="text-slate-200 font-medium">
                        {move || {
                            let d = state.stats.get().disk_summary;
                            if d.is_empty() { "--".to_string() } else { d }
                        }}
                    </strong>
                </span>
                <span class="text-[#263245]">"|"</span>
                <span>
                    "Heap "
                    <strong class="text-slate-200 font-medium">
                        {move || format!("{:.1}MB", state.stats.get().go_heap_mb)}
                    </strong>
                </span>
                <span class="text-[#263245]">"|"</span>
                <span>
                    "Active "
                    <strong class=move || {
                        if state.stats.get().active_runs > 0 {
                            "text-amber-400 font-semibold"
                        } else {
                            "text-slate-200 font-medium"
                        }
                    }>
                        {move || state.stats.get().active_runs}
                    </strong>
                </span>
            </button>

            // Right: Daemon URL + Palette + Sync + Settings
            <div class="flex items-center gap-1.5">
                <input
                    type="url"
                    prop:value=move || state.base_url.get()
                    on:input=move |ev| state.base_url.set(event_target_value(&ev))
                    on:keydown=move |ev| {
                        if ev.key() == "Enter" {
                            state.sync_all();
                        }
                    }
                    class="hidden md:block w-60 lg:w-72 bg-[#080b11] border border-[#1f2937] focus:border-sky-500/70 focus:outline-none rounded-md px-2.5 py-1 text-[11px] font-mono text-slate-300"
                    placeholder="https://harness-phone.<tailnet>.ts.net"
                />

                <button
                    on:click=move |_| {
                        if state.antigravity_auth.get_untracked().signed_in {
                            state.refresh_antigravity_auth();
                            state.refresh_settings();
                            state.settings_open.set(true);
                        } else {
                            state.start_one_click_google_login();
                        }
                    }
                    title=move || {
                        if state.antigravity_auth.get().signed_in {
                            "Signed in to Google Antigravity — open Settings"
                        } else {
                            "One-click Sign in with Google Antigravity"
                        }
                    }
                    class=move || {
                        let base = "flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition shrink-0";
                        if state.antigravity_auth.get().signed_in {
                            format!("{base} border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300")
                        } else {
                            format!("{base} border-sky-500/45 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300")
                        }
                    }
                >
                    <span class=move || {
                        if state.antigravity_auth.get().signed_in {
                            "w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                        } else {
                            "w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0"
                        }
                    }></span>
                    <span>
                        {move || {
                            if state.antigravity_auth.get().signed_in {
                                "Antigravity ✓"
                            } else {
                                "Sign in with Google"
                            }
                        }}
                    </span>
                </button>

                <button
                    on:click=move |_| state.palette_open.set(true)
                    title="Command Palette (Ctrl+K)"
                    class="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#141b26] hover:bg-[#1b2433] border border-[#232f42] text-[11px] text-slate-300 cursor-pointer transition"
                >
                    <IconCommand class="w-3.5 h-3.5 text-slate-400" />
                    <span class="hidden sm:inline font-mono text-[10px] text-slate-400">"Ctrl+K"</span>
                </button>

                <button
                    on:click=move |_| {
                        state.sync_all();
                        state.notify("Synced with Pixel 7 Pro");
                    }
                    title="Sync daemon state"
                    class="p-1.5 rounded-md bg-[#141b26] hover:bg-[#1b2433] border border-[#232f42] text-slate-300 cursor-pointer transition"
                >
                    <IconRefresh class="w-3.5 h-3.5" />
                </button>

                <button
                    on:click=move |_| {
                        state.refresh_antigravity_auth();
                        state.refresh_settings();
                        state.settings_open.set(true);
                    }
                    title="Daemon Settings & API Keys"
                    class="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#141b26] hover:bg-[#1b2433] border border-[#232f42] text-xs text-slate-200 cursor-pointer transition"
                >
                    <IconSettings class="w-3.5 h-3.5 text-sky-400" />
                    <span class="hidden sm:inline">"Settings"</span>
                </button>
            </div>
        </header>
    }
}
