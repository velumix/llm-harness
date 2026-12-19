use crate::icons::IconSearch;
use crate::state::AppState;
use crate::types::WorkspaceView;
use leptos::prelude::*;

#[derive(Clone, PartialEq, Eq)]
struct PaletteAction {
    id: &'static str,
    title: &'static str,
    subtitle: &'static str,
    tag: &'static str,
}

const ACTIONS: &[PaletteAction] = &[
    PaletteAction { id: "view:mission", title: "Mission Control (Split View)", subtitle: "LLM Scratchpad + Termux Console + Job Queue", tag: "View" },
    PaletteAction { id: "view:scratchpad", title: "LLM Scratchpad Focus", subtitle: "Maximize prompt composer and Markdown output", tag: "View" },
    PaletteAction { id: "view:terminal", title: "Live Termux Terminal Focus", subtitle: "Maximize live WSS console and shell bar", tag: "View" },
    PaletteAction { id: "view:plugins", title: "Python Plugins Studio", subtitle: "Run, edit, and create Python 3 plugins on Pixel 7 Pro", tag: "Plugins" },
    PaletteAction { id: "plugin:sys-audit", title: "Run Plugin → Pixel 7 Pro Health Report", subtitle: "Execute Python sys-audit plugin live", tag: "Plugins" },
    PaletteAction { id: "view:telemetry", title: "Pixel 7 Pro Telemetry", subtitle: "Inspect RAM, /data disk, SQLite DB, and Go heap", tag: "View" },
    PaletteAction { id: "toggle:sidebar", title: "Toggle Job Queue Sidebar", subtitle: "Show or hide persisted SQLite run history", tag: "Layout" },
    PaletteAction { id: "auth:antigravity", title: "Sign in to Google Antigravity (OAuth)", subtitle: "One-click Google sign-in via Pixel 7 Pro or remote browser code", tag: "Auth" },
    PaletteAction { id: "open:settings", title: "Open Daemon Settings & API Keys", subtitle: "Configure Google Antigravity, Anthropic, OpenAI, Gemini, and default model", tag: "Settings" },
    PaletteAction { id: "sync:all", title: "Sync Daemon State", subtitle: "Refresh health, telemetry, runs, and settings", tag: "Action" },
    PaletteAction { id: "diag:sys", title: "Run Phone System Check", subtitle: "uname -a && uptime && free -h && df -h /data", tag: "Shell" },
    PaletteAction { id: "diag:ps", title: "Inspect Running Processes", subtitle: "ps -ef | head -n 25", tag: "Shell" },
    PaletteAction { id: "diag:logs", title: "Tail Harness Daemon Logs", subtitle: "tail -n 30 ~/.local/state/harness-daemon/daemon.log", tag: "Shell" },
    PaletteAction { id: "prov:antigravity", title: "Switch Provider → Google Antigravity (OAuth)", subtitle: "Use Google Antigravity via agy CLI on Pixel 7 Pro", tag: "Provider" },
    PaletteAction { id: "prov:anthropic", title: "Switch Provider → Anthropic (Claude)", subtitle: "Use Anthropic Messages SSE streaming", tag: "Provider" },
    PaletteAction { id: "prov:openai", title: "Switch Provider → OpenAI / Compatible", subtitle: "Use OpenAI / OpenRouter / Ollama SSE", tag: "Provider" },
    PaletteAction { id: "prov:gemini", title: "Switch Provider → Google Gemini", subtitle: "Use Google Gemini SSE streaming", tag: "Provider" },
    PaletteAction { id: "prov:echo", title: "Switch Provider → Echo (Local Test)", subtitle: "Test Markdown token streaming with zero API key", tag: "Provider" },
];

#[component]
pub fn CommandPalette() -> impl IntoView {
    let state = expect_context::<AppState>();
    let query = RwSignal::new(String::new());

    let matches = Memo::new(move |_| {
        let q = query.get().to_lowercase();
        ACTIONS
            .iter()
            .filter(|a| {
                q.is_empty()
                    || a.title.to_lowercase().contains(&q)
                    || a.subtitle.to_lowercase().contains(&q)
                    || a.tag.to_lowercase().contains(&q)
            })
            .cloned()
            .collect::<Vec<_>>()
    });

    let run_action = move |id: &'static str| {
        state.palette_open.set(false);
        query.set(String::new());
        match id {
            "view:mission" => state.view.set(WorkspaceView::MissionControl),
            "view:scratchpad" => state.view.set(WorkspaceView::ScratchpadOnly),
            "view:terminal" => state.view.set(WorkspaceView::TerminalOnly),
            "view:plugins" => {
                state.refresh_plugins();
                state.view.set(WorkspaceView::Plugins);
            }
            "plugin:sys-audit" => {
                state.launch_plugin("sys-audit".to_string(), serde_json::Map::new());
            }
            "view:telemetry" => {
                state.refresh_telemetry();
                state.view.set(WorkspaceView::Telemetry);
            }
            "toggle:sidebar" => state.sidebar_open.update(|v| *v = !*v),
            "auth:antigravity" => {
                state.start_one_click_google_login();
            }
            "open:settings" => {
                state.refresh_antigravity_auth();
                state.refresh_settings();
                state.settings_open.set(true);
            }
            "sync:all" => {
                state.sync_all();
                state.notify("Synced with Pixel 7 Pro");
            }
            "diag:sys" => {
                state.view.set(WorkspaceView::MissionControl);
                state.launch_shell("uname -a && uptime && free -h && df -h /data".to_string());
            }
            "diag:ps" => {
                state.view.set(WorkspaceView::MissionControl);
                state.launch_shell("ps -ef | head -n 25".to_string());
            }
            "diag:logs" => {
                state.view.set(WorkspaceView::MissionControl);
                state.launch_shell("tail -n 30 ~/.local/state/harness-daemon/daemon.log".to_string());
            }
            "prov:antigravity" => state.composer_provider.set("antigravity".to_string()),
            "prov:anthropic" => state.composer_provider.set("anthropic".to_string()),
            "prov:openai" => state.composer_provider.set("openai".to_string()),
            "prov:gemini" => state.composer_provider.set("gemini".to_string()),
            "prov:echo" => state.composer_provider.set("echo".to_string()),
            _ => {}
        }
    };

    view! {
        <Show when=move || state.palette_open.get()>
            <div
                class="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-start justify-center pt-20 px-4"
                on:click=move |_| state.palette_open.set(false)
            >
                <div
                    class="w-full max-w-lg rounded-xl bg-[#0e141e] border border-[#2a384f] shadow-2xl overflow-hidden"
                    on:click=move |ev| ev.stop_propagation()
                >
                    <div class="px-3.5 py-2.5 border-b border-[#1f2937] flex items-center gap-2.5">
                        <IconSearch class="w-4 h-4 text-slate-400" />
                        <input
                            type="text"
                            autofocus=true
                            prop:value=move || query.get()
                            on:input=move |ev| query.set(event_target_value(&ev))
                            on:keydown=move |ev| {
                                if ev.key() == "Enter" {
                                    if let Some(first) = matches.get_untracked().first() {
                                        run_action(first.id);
                                    }
                                }
                            }
                            placeholder="Type a command, view, provider, or diagnostic..."
                            class="flex-1 bg-transparent border-0 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                        />
                        <span class="px-1.5 py-0.5 rounded bg-[#151e2c] border border-[#243042] text-[10px] font-mono text-slate-400">
                            "ESC"
                        </span>
                    </div>

                    <div class="max-h-80 overflow-y-auto p-1.5 space-y-0.5">
                        <For
                            each=move || matches.get()
                            key=|a| a.id
                            children=move |act| {
                                let id = act.id;
                                view! {
                                    <button
                                        on:click=move |_| run_action(id)
                                        class="w-full px-3 py-2 rounded-lg hover:bg-[#162030] flex items-center justify-between gap-3 text-left cursor-pointer transition"
                                    >
                                        <div class="min-w-0">
                                            <div class="text-xs font-medium text-slate-100 truncate">{act.title}</div>
                                            <div class="text-[11px] font-mono text-slate-500 truncate">{act.subtitle}</div>
                                        </div>
                                        <span class="px-2 py-0.5 rounded text-[10px] font-mono bg-[#121926] border border-[#243042] text-sky-300 shrink-0">
                                            {act.tag}
                                        </span>
                                    </button>
                                }
                            }
                        />
                    </div>
                </div>
            </div>
        </Show>
    }
}
