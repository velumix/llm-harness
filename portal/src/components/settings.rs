use crate::api;
use crate::icons::{IconCopy, IconRefresh, IconSettings, IconSparkles};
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

    let auth_busy = RwSignal::new(false);
    let auth_code = RwSignal::new(String::new());
    let auth_err = RwSignal::new(Option::<String>::None);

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

    let on_start_antigravity_login = move |_| {
        auth_busy.set(true);
        auth_err.set(None);
        let base = state.base_url.get_untracked();
        spawn_local(async move {
            match api::start_antigravity_login(&base).await {
                Ok(st) => {
                    let already_signed_in = st.signed_in;
                    state.antigravity_auth.set(st);
                    if already_signed_in {
                        state.composer_provider.set("antigravity".to_string());
                        state.notify("Signed in to Google Antigravity");
                    } else {
                        state.notify("Google sign-in link ready");
                    }
                }
                Err(e) => {
                    auth_err.set(Some(e.clone()));
                    state.notify(format!("Antigravity sign-in failed: {e}"));
                }
            }
            auth_busy.set(false);
        });
    };

    let complete_antigravity_login_action = move || {
        let code = auth_code.get_untracked().trim().to_string();
        if code.is_empty() {
            auth_err.set(Some("Paste the authorization code or full callback URL first.".to_string()));
            return;
        }
        auth_busy.set(true);
        auth_err.set(None);
        let base = state.base_url.get_untracked();
        spawn_local(async move {
            match api::complete_antigravity_login(&base, &code).await {
                Ok(st) => {
                    let signed_in = st.signed_in;
                    let msg = st.status_text.clone();
                    state.antigravity_auth.set(st);
                    if signed_in {
                        state.composer_provider.set("antigravity".to_string());
                        auth_code.set(String::new());
                        state.notify("Connected to Google Antigravity!");
                    } else {
                        let note = if msg.is_empty() {
                            "Sign-in did not complete. Check the pasted code and try again.".to_string()
                        } else {
                            msg
                        };
                        auth_err.set(Some(note.clone()));
                        state.notify(note);
                    }
                }
                Err(e) => {
                    auth_err.set(Some(e.clone()));
                    state.notify(format!("Failed to complete sign-in: {e}"));
                }
            }
            auth_busy.set(false);
        });
    };

    let on_logout_antigravity = move |_| {
        auth_busy.set(true);
        auth_err.set(None);
        let base = state.base_url.get_untracked();
        spawn_local(async move {
            match api::logout_antigravity(&base).await {
                Ok(st) => {
                    state.antigravity_auth.set(st);
                    auth_code.set(String::new());
                    state.notify("Signed out of Google Antigravity");
                }
                Err(e) => {
                    auth_err.set(Some(e.clone()));
                    state.notify(format!("Sign-out failed: {e}"));
                }
            }
            auth_busy.set(false);
        });
    };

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
                        // Prominent Google Antigravity OAuth section
                        <div class="rounded-xl bg-[#0a0f18] border border-[#223047] p-3.5 space-y-3">
                            <div class="flex items-start justify-between gap-2">
                                <div class="space-y-1 min-w-0">
                                    <div class="flex items-center gap-1.5">
                                        <IconSparkles class="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                        <span class="text-xs font-semibold text-slate-100">
                                            "Google Antigravity OAuth"
                                        </span>
                                    </div>
                                    <div class="flex items-center gap-1.5 flex-wrap">
                                        <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-[#141c28] text-slate-300 border border-[#243247]">
                                            {move || {
                                                let st = state.antigravity_auth.get();
                                                if !st.version.is_empty() {
                                                    format!("agy {}", st.version)
                                                } else if st.installed {
                                                    "agy installed".to_string()
                                                } else {
                                                    "agy unknown".to_string()
                                                }
                                            }}
                                        </span>
                                        <span class=move || {
                                            if state.antigravity_auth.get().signed_in {
                                                "px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/40"
                                            } else {
                                                "px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/15 text-amber-300 border border-amber-500/40"
                                            }
                                        }>
                                            {move || {
                                                if state.antigravity_auth.get().signed_in {
                                                    "Signed In"
                                                } else {
                                                    "Not Signed In"
                                                }
                                            }}
                                        </span>
                                    </div>
                                </div>
                                <button
                                    on:click=move |_| {
                                        auth_err.set(None);
                                        state.refresh_antigravity_auth();
                                    }
                                    title="Refresh Antigravity status"
                                    class="p-1.5 rounded-md bg-[#131b27] hover:bg-[#1b2638] border border-[#232f42] text-slate-400 hover:text-slate-200 cursor-pointer transition shrink-0"
                                >
                                    <IconRefresh class="w-3 h-3" />
                                </button>
                            </div>

                            <Show when=move || !state.antigravity_auth.get().status_text.is_empty()>
                                <p class="text-[11px] font-mono text-slate-400 leading-relaxed break-words bg-[#080b11] border border-[#1a2434] rounded-md px-2.5 py-1.5">
                                    {move || state.antigravity_auth.get().status_text}
                                </p>
                            </Show>

                            <Show when=move || auth_err.get().is_some()>
                                <p class="text-[11px] font-mono text-rose-300 bg-rose-500/10 border border-rose-500/35 rounded-md px-2.5 py-1.5 break-words">
                                    {move || auth_err.get().unwrap_or_default()}
                                </p>
                            </Show>

                            <Show
                                when=move || state.antigravity_auth.get().signed_in
                                fallback=move || {
                                    view! {
                                        <div class="space-y-3">
                                            <button
                                                on:click=on_start_antigravity_login
                                                prop:disabled=move || auth_busy.get()
                                                class="w-full px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition flex items-center justify-center gap-2"
                                            >
                                                {move || {
                                                    if auth_busy.get() {
                                                        "Starting Google OAuth..."
                                                    } else if state.antigravity_auth.get().login_pending {
                                                        "Restart Google Sign-In"
                                                    } else {
                                                        "Sign in with Google"
                                                    }
                                                }}
                                            </button>

                                            <Show when=move || {
                                                let st = state.antigravity_auth.get();
                                                st.login_pending && !st.auth_url.is_empty()
                                            }>
                                                <div class="rounded-lg bg-[#080c14] border border-sky-500/35 p-3 space-y-2.5">
                                                    <div class="text-[11px] font-medium text-sky-300">
                                                        "1. Authorize in your browser:"
                                                    </div>
                                                    <div class="flex items-center gap-2">
                                                        <a
                                                            href=move || state.antigravity_auth.get().auth_url
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            class="flex-1 text-center px-3 py-1.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/45 text-sky-200 text-xs font-semibold transition"
                                                        >
                                                            "Open Google Sign-In ↗"
                                                        </a>
                                                        <button
                                                            on:click=move |_| {
                                                                let url = state.antigravity_auth.get_untracked().auth_url;
                                                                if !url.is_empty() {
                                                                    api::copy_to_clipboard(&url);
                                                                    state.notify("Copied Google Sign-In URL");
                                                                }
                                                            }
                                                            class="px-2.5 py-1.5 rounded-md bg-[#141c28] hover:bg-[#1c2738] border border-[#243247] text-slate-200 text-xs flex items-center gap-1.5 cursor-pointer transition shrink-0"
                                                        >
                                                            <IconCopy class="w-3 h-3" />
                                                            <span>"Copy URL"</span>
                                                        </button>
                                                    </div>

                                                    <div class="pt-1 space-y-1.5">
                                                        <label class="block text-[11px] font-medium text-sky-300">
                                                            "2. Paste authorization code (or full callback URL):"
                                                        </label>
                                                        <input
                                                            type="text"
                                                            prop:value=move || auth_code.get()
                                                            on:input=move |ev| auth_code.set(event_target_value(&ev))
                                                            on:keydown=move |ev| {
                                                                if ev.key() == "Enter" && !auth_busy.get_untracked() {
                                                                    complete_antigravity_login_action();
                                                                }
                                                            }
                                                            placeholder="Paste authorization code (or full callback URL)"
                                                            class="w-full bg-[#06090f] border border-[#243247] focus:border-sky-500 focus:outline-none rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500"
                                                        />
                                                        <button
                                                            on:click=move |_| complete_antigravity_login_action()
                                                            prop:disabled=move || auth_busy.get()
                                                            class="w-full px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
                                                        >
                                                            {move || if auth_busy.get() { "Completing Sign-In..." } else { "Complete Sign-In" }}
                                                        </button>
                                                    </div>
                                                </div>
                                            </Show>
                                        </div>
                                    }
                                }
                            >
                                <div class="rounded-lg bg-emerald-500/10 border border-emerald-500/35 p-3 space-y-2.5">
                                    <div class="flex items-center justify-between gap-2">
                                        <div class="flex items-center gap-2 min-w-0">
                                            <span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0"></span>
                                            <span class="text-xs font-semibold text-emerald-200 truncate">
                                                "Connected to Google Antigravity"
                                            </span>
                                        </div>
                                        <button
                                            on:click=on_logout_antigravity
                                            prop:disabled=move || auth_busy.get()
                                            class="px-2.5 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 border border-rose-500/40 text-rose-200 text-[11px] font-medium cursor-pointer transition shrink-0"
                                        >
                                            {move || if auth_busy.get() { "Signing out..." } else { "Sign Out" }}
                                        </button>
                                    </div>
                                    <Show when=move || !state.antigravity_auth.get().models.is_empty()>
                                        <div class="flex flex-wrap gap-1 pt-0.5">
                                            {move || {
                                                state
                                                    .antigravity_auth
                                                    .get()
                                                    .models
                                                    .into_iter()
                                                    .map(|m| {
                                                        view! {
                                                            <span class="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-200">
                                                                {m}
                                                            </span>
                                                        }
                                                    })
                                                    .collect_view()
                                            }}
                                        </div>
                                    </Show>
                                </div>
                            </Show>
                        </div>

                        <div class="space-y-1.5">
                            <label class="text-xs text-slate-400">"Default LLM Provider"</label>
                            <select
                                prop:value=move || default_provider.get()
                                on:change=move |ev| default_provider.set(event_target_value(&ev))
                                class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                            >
                                <option value="antigravity">"Google Antigravity (OAuth)"</option>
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
