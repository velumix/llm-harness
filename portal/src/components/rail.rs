use crate::icons::{
    IconActivity, IconCommand, IconLayout, IconPuzzle, IconSettings, IconSparkles, IconTerminal,
};
use crate::state::AppState;
use crate::types::WorkspaceView;
use leptos::prelude::*;

#[component]
pub fn ActivityRail() -> impl IntoView {
    let state = expect_context::<AppState>();

    let nav_btn = move |target: WorkspaceView| {
        let is_active = move || state.view.get() == target;
        move || {
            if is_active() {
                "relative w-9 h-9 rounded-lg flex items-center justify-center bg-[#182233] text-sky-400 border border-sky-500/40 cursor-pointer transition"
            } else {
                "relative w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-[#141c28] border border-transparent cursor-pointer transition"
            }
        }
    };

    view! {
        <nav class="w-12 shrink-0 bg-[#0b0f17] border-r border-[#1d2635] flex flex-col items-center justify-between py-2.5 select-none">
            <div class="flex flex-col items-center gap-1.5">
                <button
                    class=nav_btn(WorkspaceView::MissionControl)
                    title="Mission Control (Split View)"
                    on:click=move |_| {
                        if state.view.get_untracked() == WorkspaceView::MissionControl {
                            state.sidebar_open.update(|v| *v = !*v);
                        } else {
                            state.view.set(WorkspaceView::MissionControl);
                        }
                    }
                >
                    <IconLayout class="w-4 h-4" />
                </button>

                <button
                    class=nav_btn(WorkspaceView::ScratchpadOnly)
                    title="LLM Scratchpad Focus"
                    on:click=move |_| state.view.set(WorkspaceView::ScratchpadOnly)
                >
                    <IconSparkles class="w-4 h-4" />
                </button>

                <button
                    class=nav_btn(WorkspaceView::TerminalOnly)
                    title="Live Termux Terminal Focus"
                    on:click=move |_| state.view.set(WorkspaceView::TerminalOnly)
                >
                    <IconTerminal class="w-4 h-4" />
                </button>

                <button
                    class=nav_btn(WorkspaceView::Plugins)
                    title="Python Plugins Studio"
                    on:click=move |_| {
                        state.refresh_plugins();
                        state.view.set(WorkspaceView::Plugins);
                    }
                >
                    <IconPuzzle class="w-4 h-4" />
                </button>

                <button
                    class=nav_btn(WorkspaceView::Telemetry)
                    title="Pixel 7 Pro Telemetry & Health"
                    on:click=move |_| {
                        state.refresh_telemetry();
                        state.view.set(WorkspaceView::Telemetry);
                    }
                >
                    <IconActivity class="w-4 h-4" />
                </button>
            </div>

            <div class="flex flex-col items-center gap-1.5">
                <button
                    class="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-[#141c28] cursor-pointer transition"
                    title="Command Palette (Ctrl+K)"
                    on:click=move |_| state.palette_open.set(true)
                >
                    <IconCommand class="w-4 h-4" />
                </button>
                <button
                    class="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-[#141c28] cursor-pointer transition"
                    title="Daemon Settings"
                    on:click=move |_| {
                        state.refresh_settings();
                        state.settings_open.set(true);
                    }
                >
                    <IconSettings class="w-4 h-4" />
                </button>
            </div>
        </nav>
    }
}
