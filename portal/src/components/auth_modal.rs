use crate::api;
use crate::icons::IconCopy;
use crate::state::AppState;
use leptos::prelude::*;
use wasm_bindgen_futures::spawn_local;

fn is_auto_submittable_auth_input(raw: &str) -> bool {
    let s = raw.trim();
    if s.is_empty() || s.chars().any(char::is_whitespace) {
        return false;
    }
    if s.starts_with("http://localhost:")
        || s.starts_with("http://127.0.0.1:")
        || s.starts_with("https://antigravity.google/oauth-callback")
    {
        return s.contains("code=");
    }
    if (s.starts_with("http://") || s.starts_with("https://"))
        && (s.contains("?code=") || s.contains("&code="))
    {
        return true;
    }
    if !s.starts_with("http://") && !s.starts_with("https://") {
        return s.len() >= 20 || (s.starts_with("4/") && s.len() >= 12);
    }
    false
}

#[component]
fn GoogleMark(#[prop(default = "w-5 h-5")] class: &'static str) -> impl IntoView {
    view! {
        <svg class=class viewBox="0 0 24 24" aria-hidden="true">
            <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
            />
            <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z"
            />
            <path
                fill="#FBBC05"
                d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1z"
            />
            <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
            />
        </svg>
    }
}

#[component]
pub fn AuthModal() -> impl IntoView {
    let state = expect_context::<AppState>();

    let code_input = RwSignal::new(String::new());
    let submitting = RwSignal::new(false);
    let last_submitted = RwSignal::new(String::new());
    let paste_fallback = RwSignal::new(false);
    let input_ref = NodeRef::<leptos::html::Input>::new();

    let is_code_mode = move || state.antigravity_auth.get().mode == "code";
    let show_input_view = move || is_code_mode() || paste_fallback.get();

    // Reset local modal fields whenever modal closes
    Effect::new(move |_| {
        if !state.auth_modal_open.get() {
            code_input.set(String::new());
            submitting.set(false);
            last_submitted.set(String::new());
            paste_fallback.set(false);
        }
    });

    // Auto-focus the code / callback input whenever entering code/paste view
    Effect::new(move |_| {
        if state.auth_modal_open.get() && show_input_view() {
            if let Some(el) = input_ref.get() {
                let _ = el.focus();
            }
        }
    });

    let submit_code = move |raw: String| {
        let trimmed = raw.trim().to_string();
        if trimmed.is_empty() || submitting.get_untracked() {
            return;
        }
        submitting.set(true);
        last_submitted.set(trimmed.clone());
        state.auth_modal_error.set(None);

        let base = state.base_url.get_untracked();
        spawn_local(async move {
            match api::complete_antigravity_login(&base, &trimmed).await {
                Ok(st) => {
                    let signed_in = st.signed_in;
                    let status_text = st.status_text.clone();
                    state.antigravity_auth.set(st);
                    if signed_in {
                        code_input.set(String::new());
                        state.finish_google_sign_in();
                    } else {
                        let msg = if status_text.is_empty() {
                            "Verification did not complete. Check the pasted code or URL and try again."
                                .to_string()
                        } else {
                            status_text
                        };
                        state.auth_modal_error.set(Some(msg));
                    }
                }
                Err(e) => {
                    state.auth_modal_error.set(Some(e));
                }
            }
            submitting.set(false);
        });
    };

    view! {
        <Show when=move || state.auth_modal_open.get()>
            <div
                class="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
                on:click=move |_| state.auth_modal_open.set(false)
            >
                <div
                    class="w-full max-w-md rounded-2xl bg-[#0d121b] border border-[#233148] shadow-2xl shadow-black/70 overflow-hidden"
                    on:click=move |ev| ev.stop_propagation()
                >
                    // Subtle top accent bar
                    <div class="h-0.5 w-full bg-gradient-to-r from-emerald-400 via-sky-400 to-blue-500"></div>

                    // Header
                    <div class="px-5 py-3.5 border-b border-[#1b2535] flex items-center justify-between gap-3">
                        <div class="flex items-center gap-2.5 min-w-0">
                            <div class="w-7 h-7 rounded-lg bg-[#141d2b] border border-[#243248] flex items-center justify-center shrink-0">
                                <GoogleMark class="w-4 h-4" />
                            </div>
                            <div class="min-w-0">
                                <h2 class="text-sm font-semibold text-slate-100 tracking-tight truncate">
                                    "Google Antigravity Sign-In"
                                </h2>
                                <p class="text-[11px] font-mono text-slate-500 truncate">
                                    {move || {
                                        let st = state.antigravity_auth.get();
                                        if st.mode == "code" {
                                            "Remote browser verification".to_string()
                                        } else if st.callback_port > 0 {
                                            format!("Pixel 7 Pro loopback · localhost:{}", st.callback_port)
                                        } else {
                                            "One-click Pixel 7 Pro OAuth".to_string()
                                        }
                                    }}
                                </p>
                            </div>
                        </div>

                        <button
                            on:click=move |_| state.auth_modal_open.set(false)
                            title="Close (Esc)"
                            class="px-2 py-1 rounded-md text-[11px] font-mono text-slate-400 hover:text-slate-100 hover:bg-[#182233] transition cursor-pointer"
                        >
                            "Esc"
                        </button>
                    </div>

                    // Body
                    <div class="p-5 space-y-4">
                        <Show
                            when=show_input_view
                            fallback=move || {
                                view! {
                                    // Auto mode: waiting for Pixel 7 Pro loopback sign-in
                                    <div class="flex flex-col items-center text-center pt-2 pb-1 space-y-3.5">
                                        // Animated emerald/sky pulse ring
                                        <div class="relative w-16 h-16 flex items-center justify-center">
                                            <span class="absolute inset-0 rounded-full bg-emerald-400/20 animate-ping"></span>
                                            <span class="absolute inset-1 rounded-full border border-sky-400/40 animate-pulse"></span>
                                            <div class="relative w-12 h-12 rounded-full bg-[#101826] border border-emerald-400/50 shadow-lg shadow-emerald-950/50 flex items-center justify-center">
                                                <GoogleMark class="w-6 h-6" />
                                            </div>
                                        </div>

                                        <div class="space-y-1.5 max-w-sm">
                                            <h3 class="text-sm font-semibold text-slate-100">
                                                {move || {
                                                    if state.auth_modal_busy.get() {
                                                        "Opening Google Sign-In on your Pixel 7 Pro..."
                                                    } else {
                                                        "Google Sign-In opened on your Pixel 7 Pro"
                                                    }
                                                }}
                                            </h3>
                                            <p class="text-xs text-slate-400 leading-relaxed">
                                                "Tap your Google account on the phone — this window will sign in and close automatically."
                                            </p>
                                        </div>

                                        <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono text-emerald-300">
                                            <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                            <span>
                                                {move || {
                                                    let port = state.antigravity_auth.get().callback_port;
                                                    if port > 0 {
                                                        format!("Waiting for phone sign-in · :{port}")
                                                    } else {
                                                        "Waiting for phone sign-in...".to_string()
                                                    }
                                                }}
                                            </span>
                                        </div>
                                    </div>

                                    // Direct Open Sign-In Here link when auth_url is available
                                    <Show when=move || !state.antigravity_auth.get().auth_url.is_empty()>
                                        <div class="flex items-center gap-2">
                                            <a
                                                href=move || state.antigravity_auth.get().auth_url
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                class="flex-1 text-center px-3 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 text-xs font-medium transition"
                                            >
                                                "Open Sign-In Here ↗"
                                            </a>
                                            <button
                                                on:click=move |_| {
                                                    let url = state.antigravity_auth.get_untracked().auth_url;
                                                    if !url.is_empty() {
                                                        api::copy_to_clipboard(&url);
                                                        state.notify("Copied Google Sign-In URL");
                                                    }
                                                }
                                                title="Copy Sign-In URL"
                                                class="px-2.5 py-2 rounded-lg bg-[#131c2b] hover:bg-[#1a263a] border border-[#233148] text-slate-300 text-xs flex items-center gap-1.5 cursor-pointer transition shrink-0"
                                            >
                                                <IconCopy class="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </Show>

                                    // Compact remote browser code fallback
                                    <div class="pt-1 border-t border-[#182233] space-y-1.5">
                                        <button
                                            on:click=move |_| {
                                                paste_fallback.set(false);
                                                state.start_google_code_login();
                                            }
                                            prop:disabled=move || state.auth_modal_busy.get()
                                            class="w-full px-3.5 py-2 rounded-xl bg-[#090d14] hover:bg-[#101826] disabled:opacity-50 border border-[#1d283b] hover:border-sky-500/40 flex items-center justify-between gap-2 text-left text-[11px] font-medium text-slate-300 hover:text-sky-200 transition cursor-pointer"
                                        >
                                            <span>
                                                {move || {
                                                    if state.auth_modal_busy.get() {
                                                        "Starting remote browser sign-in..."
                                                    } else {
                                                        "Not holding the phone? Use remote browser code →"
                                                    }
                                                }}
                                            </span>
                                        </button>

                                        <button
                                            on:click=move |_| paste_fallback.set(true)
                                            class="w-full text-center text-[11px] text-slate-500 hover:text-slate-300 py-0.5 cursor-pointer transition"
                                        >
                                            "Already have a localhost callback URL? Paste it here"
                                        </button>
                                    </div>
                                }
                            }
                        >
                            // Code / Callback URL auto-submit view
                            <div class="space-y-3.5">
                                <div class="space-y-1">
                                    <h3 class="text-sm font-semibold text-slate-100">
                                        {move || {
                                            if is_code_mode() {
                                                "Paste Google authorization code"
                                            } else {
                                                "Paste callback URL"
                                            }
                                        }}
                                    </h3>
                                    <p class="text-xs text-slate-400 leading-relaxed">
                                        {move || {
                                            if is_code_mode() {
                                                "Complete sign-in in the browser tab that opened, then paste the code or callback URL below — it submits automatically."
                                            } else {
                                                "Paste the http://localhost:... redirect URL from your browser address bar — it verifies automatically."
                                            }
                                        }}
                                    </p>
                                </div>

                                <Show when=move || !state.antigravity_auth.get().auth_url.is_empty()>
                                    <div class="flex items-center gap-2">
                                        <a
                                            href=move || state.antigravity_auth.get().auth_url
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            class="flex-1 text-center px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 text-xs font-medium transition"
                                        >
                                            "Open Sign-In Here ↗"
                                        </a>
                                        <button
                                            on:click=move |_| {
                                                let url = state.antigravity_auth.get_untracked().auth_url;
                                                if !url.is_empty() {
                                                    api::copy_to_clipboard(&url);
                                                    state.notify("Copied Google Sign-In URL");
                                                }
                                            }
                                            class="px-2.5 py-1.5 rounded-lg bg-[#131c2b] hover:bg-[#1a263a] border border-[#233148] text-slate-300 text-xs flex items-center gap-1.5 cursor-pointer transition shrink-0"
                                        >
                                            <IconCopy class="w-3.5 h-3.5" />
                                            <span>"Copy"</span>
                                        </button>
                                    </div>
                                </Show>

                                <div class="space-y-2">
                                    <div class="flex items-center gap-2">
                                        <input
                                            node_ref=input_ref
                                            type="text"
                                            autofocus=true
                                            prop:value=move || code_input.get()
                                            prop:disabled=move || submitting.get()
                                            on:input=move |ev| {
                                                let val = event_target_value(&ev);
                                                code_input.set(val.clone());
                                                state.auth_modal_error.set(None);
                                                let trimmed = val.trim().to_string();
                                                if is_auto_submittable_auth_input(&trimmed)
                                                    && !submitting.get_untracked()
                                                    && last_submitted.get_untracked() != trimmed
                                                {
                                                    submit_code(trimmed);
                                                }
                                            }
                                            on:keydown=move |ev| {
                                                if ev.key() == "Enter" && !submitting.get_untracked() {
                                                    submit_code(code_input.get_untracked());
                                                }
                                            }
                                            placeholder="Paste code or http://localhost:... callback URL"
                                            class="flex-1 min-w-0 bg-[#070a10] border border-[#26354d] focus:border-emerald-400/80 focus:outline-none rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500"
                                        />
                                        <button
                                            on:click=move |_| submit_code(code_input.get_untracked())
                                            prop:disabled=move || {
                                                submitting.get() || code_input.get().trim().is_empty()
                                            }
                                            class="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-semibold cursor-pointer transition shrink-0"
                                        >
                                            {move || if submitting.get() { "Verifying..." } else { "Verify" }}
                                        </button>
                                    </div>

                                    <div class="flex items-center justify-between text-[11px] text-slate-500">
                                        <span>"Auto-submits on paste"</span>
                                        <button
                                            on:click=move |_| {
                                                paste_fallback.set(false);
                                                state.start_one_click_google_login();
                                            }
                                            class="text-sky-400 hover:text-sky-300 cursor-pointer transition"
                                        >
                                            "← Back to Pixel 7 Pro auto sign-in"
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </Show>

                        // Error display
                        <Show when=move || state.auth_modal_error.get().is_some()>
                            <div class="rounded-lg bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-[11px] font-mono text-rose-300 break-words">
                                {move || state.auth_modal_error.get().unwrap_or_default()}
                            </div>
                        </Show>
                    </div>

                    // Footer
                    <div class="px-5 py-3 border-t border-[#1b2535] bg-[#090d14] flex items-center justify-between gap-3">
                        <span class="text-[11px] font-mono text-slate-500 truncate">
                            {move || {
                                let v = state.antigravity_auth.get().version;
                                if v.is_empty() {
                                    "Google Antigravity OAuth".to_string()
                                } else {
                                    format!("agy {v}")
                                }
                            }}
                        </span>

                        <button
                            on:click=move |_| state.cancel_google_login()
                            class="px-3 py-1.5 rounded-lg bg-[#141c28] hover:bg-[#1c2738] border border-[#243247] text-xs font-medium text-slate-300 hover:text-slate-100 cursor-pointer transition"
                        >
                            "Cancel"
                        </button>
                    </div>
                </div>
            </div>
        </Show>
    }
}
