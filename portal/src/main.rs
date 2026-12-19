mod api;
mod components;
mod icons;
mod markdown;
mod state;
mod types;

use components::{
    auth_modal::AuthModal, palette::CommandPalette, plugins::PluginsPane, rail::ActivityRail,
    scratchpad::ScratchpadPane, settings::SettingsDrawer, sidebar::JobSidebar,
    telemetry::TelemetryPane, terminal::TerminalPane, topbar::TopBar,
};
use leptos::prelude::*;
use state::AppState;
use types::WorkspaceView;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;
use web_sys::KeyboardEvent;

#[component]
fn App() -> impl IntoView {
    let state = AppState::new();
    provide_context(state);

    // Initial full sync with Pixel 7 Pro
    state.sync_all();

    // Auto-poll Pixel 7 Pro telemetry every 10 seconds
    if let Some(window) = web_sys::window() {
        let cb = Closure::<dyn FnMut()>::new(move || {
            state.refresh_telemetry();
            state.refresh_health();
        });
        let _ = window.set_interval_with_callback_and_timeout_and_arguments_0(
            cb.as_ref().unchecked_ref(),
            10_000,
        );
        cb.forget();
    }

    // Global keyboard shortcuts (Ctrl+K Command Palette, Ctrl+B Sidebar, Esc Close Modals)
    if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
        let cb = Closure::<dyn FnMut(KeyboardEvent)>::new(move |ev: KeyboardEvent| {
            let key = ev.key();
            if (ev.ctrl_key() || ev.meta_key()) && key.eq_ignore_ascii_case("k") {
                ev.prevent_default();
                state.palette_open.update(|v| *v = !*v);
            } else if (ev.ctrl_key() || ev.meta_key()) && key.eq_ignore_ascii_case("b") {
                ev.prevent_default();
                state.sidebar_open.update(|v| *v = !*v);
            } else if key == "Escape" {
                state.palette_open.set(false);
                state.settings_open.set(false);
                state.auth_modal_open.set(false);
            }
        });
        let _ = doc.add_event_listener_with_callback("keydown", cb.as_ref().unchecked_ref());
        cb.forget();
    }

    view! {
        <div class="h-screen w-screen flex flex-col bg-[#090c12] text-[#e6edf3] overflow-hidden">
            <TopBar />

            <div class="flex-1 min-h-0 flex overflow-hidden">
                <ActivityRail />
                <JobSidebar />

                <main class="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
                    {move || match state.view.get() {
                        WorkspaceView::MissionControl => view! {
                            <div class="flex-1 min-h-0 flex flex-col">
                                <ScratchpadPane />
                                <TerminalPane full_height=false />
                            </div>
                        }.into_any(),
                        WorkspaceView::ScratchpadOnly => view! {
                            <ScratchpadPane />
                        }.into_any(),
                        WorkspaceView::TerminalOnly => view! {
                            <TerminalPane full_height=true />
                        }.into_any(),
                        WorkspaceView::Plugins => view! {
                            <PluginsPane />
                        }.into_any(),
                        WorkspaceView::Telemetry => view! {
                            <TelemetryPane />
                        }.into_any(),
                    }}
                </main>
            </div>

            <SettingsDrawer />
            <CommandPalette />
            <AuthModal />

            // Toast notification
            <Show when=move || state.toast.get().is_some()>
                <div class="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg bg-[#162133] border border-sky-500/40 text-xs font-mono text-sky-200 shadow-xl shadow-black/40">
                    {move || state.toast.get().unwrap_or_default()}
                </div>
            </Show>
        </div>
    }
}

fn main() {
    console_error_panic_hook::set_once();
    leptos::mount::mount_to_body(App);
}
