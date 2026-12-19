use crate::api;
use crate::icons::IconSettings;
use crate::state::AppState;
use crate::types::SettingsPatch;
use leptos::prelude::*;
use wasm_bindgen_futures::spawn_local;

#[component]
pub fn SettingsDrawer() -> impl IntoView {
    let state = expect_context::<AppState>();

    let default_provider = RwSignal::new(String::new());
    let default_model = RwSignal::new(String::new());
    let system_prompt = RwSignal::new(String::new());
    let openai_base = RwSignal::new(String::new());
    let key_anthropic = RwSignal::new(String::new());
    let key_openai = RwSignal::new(String::new());
    let key_gemini = RwSignal::new(String::new());
    let saving = RwSignal::new(false);
    let status_msg = RwSignal::new("API keys are saved exclusively in your Pixel 7 Pro SQLite DB.".to_string());

    // Populate form whenever daemon settings refresh or drawer opens
    Effect::new(move |_| {
        if state.settings_open.get() {
            let cfg = state.settings.get();
            default_provider.set(cfg.default_provider);
            default_model.set(cfg.default_model);
            system_prompt.set(cfg.system_prompt);
            openai_base.set(cfg.openai_base_url);
            key_anthropic.set(String::new());
            key_openai.set(String::new());
            key_gemini.set(String::new());
        }
    });

    let on_save = move |_| {
        saving.set(true);
        status_msg.set("Saving to Pixel 7 Pro...".to_string());
        let base = state.base_url.get_untracked();
        let non_empty = |s: String| {
            let t = s.trim().to_string();
            if t.is_empty() { None } else { Some(t) }
        };
        let patch = SettingsPatch {
            default_provider: Some(default_provider.get_untracked()),
            default_model: Some(default_model.get_untracked()),
            system_prompt: Some(system_prompt.get_untracked()),
            openai_base_url: Some(openai_base.get_untracked()),
            anthropic_api_key: non_empty(key_anthropic.get_untracked()),
            openai_api_key: non_empty(key_openai.get_untracked()),
            gemini_api_key: non_empty(key_gemini.get_untracked()),
        };

        spawn_local(async move {
            match api::put_settings(&base, patch).await {
                Ok(updated) => {
                    state.settings.set(updated);
                    key_anthropic.set(String::new());
                    key_openai.set(String::new());
                    key_gemini.set(String::new());
                    status_msg.set("Saved to Pixel 7 Pro SQLite!".to_string());
                    state.notify("Settings saved on phone");
                }
                Err(e) => {
                    status_msg.set(format!("Save failed: {e}"));
                }
            }
            saving.set(false);
        });
    };

    let key_badge = move |has: bool| {
        if has {
            view! {
                <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/10 text-emerald-300 border border-emerald-500/35">
                    "configured"
                </span>
            }
        } else {
            view! {
                <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-[#141c28] text-slate-500 border border-[#232f42]">
                    "unset"
                </span>
            }
        }
    };

    view! {
        <Show when=move || state.settings_open.get()>
            <div
                class="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex justify-end"
                on:click=move |_| state.settings_open.set(false)
            >
                <div
                    class="w-full max-w-md h-full bg-[#0e141e] border-l border-[#243042] shadow-2xl flex flex-col"
                    on:click=move |ev| ev.stop_propagation()
                >
                    <div class="h-12 px-4 border-b border-[#1f2937] flex items-center justify-between">
                        <div class="flex items-center gap-2">
                            <IconSettings class="w-4 h-4 text-sky-400" />
                            <h2 class="text-sm font-semibold text-slate-100">"Phone Daemon Settings"</h2>
                        </div>
                        <button
                            on:click=move |_| state.settings_open.set(false)
                            class="px-2 py-1 rounded text-xs text-slate-400 hover:text-slate-100 hover:bg-[#192232] cursor-pointer"
                        >
                            "Esc"
                        </button>
                    </div>

                    <div class="flex-1 overflow-y-auto p-4 space-y-4">
                        <div class="space-y-1.5">
                            <label class="text-xs text-slate-400">"Default LLM Provider"</label>
                            <select
                                prop:value=move || default_provider.get()
                                on:change=move |ev| default_provider.set(event_target_value(&ev))
                                class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                            >
                                <option value="anthropic">"Anthropic (Claude)"</option>
                                <option value="openai">"OpenAI / Compatible"</option>
                                <option value="gemini">"Google Gemini"</option>
                                <option value="echo">"Echo (Local Test)"</option>
                            </select>
                        </div>

                        <div class="space-y-1.5">
                            <label class="text-xs text-slate-400">"Default Model"</label>
                            <input
                                type="text"
                                prop:value=move || default_model.get()
                                on:input=move |ev| default_model.set(event_target_value(&ev))
                                placeholder="claude-sonnet-4-20250514"
                                class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                            />
                        </div>

                        <div class="space-y-1.5">
                            <label class="text-xs text-slate-400">"System Prompt"</label>
                            <textarea
                                rows="3"
                                prop:value=move || system_prompt.get()
                                on:input=move |ev| system_prompt.set(event_target_value(&ev))
                                class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none resize-y"
                            ></textarea>
                        </div>

                        <div class="space-y-1.5">
                            <label class="text-xs text-slate-400">"OpenAI-Compatible Base URL (OpenAI / OpenRouter / Ollama)"</label>
                            <input
                                type="url"
                                prop:value=move || openai_base.get()
                                on:input=move |ev| openai_base.set(event_target_value(&ev))
                                placeholder="https://api.openai.com/v1"
                                class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                            />
                        </div>

                        <div class="pt-2 border-t border-[#1f2937] space-y-3">
                            <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">"Provider API Keys (Stored on Phone Only)"</div>

                            <div class="space-y-1">
                                <div class="flex items-center justify-between text-xs text-slate-400">
                                    <span>"Anthropic API Key"</span>
                                    {move || key_badge(state.settings.get().has_anthropic_key)}
                                </div>
                                <input
                                    type="password"
                                    prop:value=move || key_anthropic.get()
                                    on:input=move |ev| key_anthropic.set(event_target_value(&ev))
                                    placeholder="sk-ant-... (leave blank to keep existing)"
                                    class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                                />
                            </div>

                            <div class="space-y-1">
                                <div class="flex items-center justify-between text-xs text-slate-400">
                                    <span>"OpenAI API Key"</span>
                                    {move || key_badge(state.settings.get().has_openai_key)}
                                </div>
                                <input
                                    type="password"
                                    prop:value=move || key_openai.get()
                                    on:input=move |ev| key_openai.set(event_target_value(&ev))
                                    placeholder="sk-... (leave blank to keep existing)"
                                    class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                                />
                            </div>

                            <div class="space-y-1">
                                <div class="flex items-center justify-between text-xs text-slate-400">
                                    <span>"Google Gemini API Key"</span>
                                    {move || key_badge(state.settings.get().has_gemini_key)}
                                </div>
                                <input
                                    type="password"
                                    prop:value=move || key_gemini.get()
                                    on:input=move |ev| key_gemini.set(event_target_value(&ev))
                                    placeholder="AIza... (leave blank to keep existing)"
                                    class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                                />
                            </div>
                        </div>
                    </div>

                    <div class="p-4 border-t border-[#1f2937] bg-[#0b0f17] flex items-center justify-between gap-3">
                        <span class="text-[11px] text-slate-400 truncate">{move || status_msg.get()}</span>
                        <button
                            on:click=on_save
                            prop:disabled=move || saving.get()
                            class="px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition shrink-0"
                        >
                            {move || if saving.get() { "Saving..." } else { "Save to Phone" }}
                        </button>
                    </div>
                </div>
            </div>
        </Show>
    }
}
