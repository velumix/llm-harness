use crate::api::copy_to_clipboard;
use crate::icons::{IconCopy, IconPlay, IconSparkles, IconStop};
use crate::markdown::render_markdown_safe;
use crate::state::AppState;
use crate::types::format_duration;
use leptos::prelude::*;

#[component]
pub fn ScratchpadPane() -> impl IntoView {
    let state = expect_context::<AppState>();

    let submit_action = move || {
        let prompt = state.composer_prompt.get_untracked();
        if prompt.trim().is_empty() {
            return;
        }
        let prov = state.composer_provider.get_untracked();
        let (mode, provider) = if prov == "shell" || prompt.trim().starts_with("/sh ") {
            ("shell".to_string(), "shell".to_string())
        } else {
            ("llm".to_string(), prov)
        };
        let model = state.composer_model.get_untracked();
        state.composer_prompt.set(String::new());
        state.launch_run(mode, provider, model, prompt);
    };

    let model_placeholder = move || match state.composer_provider.get().as_str() {
        "antigravity" => "default (or model name)",
        "anthropic" => "claude-sonnet-4-20250514",
        "openai" => "gpt-4o-mini",
        "gemini" => "gemini-2.5-flash",
        "shell" => "termux-bash",
        _ => "local-echo",
    };

    let model_disabled = move || {
        let p = state.composer_provider.get();
        p == "shell" || p == "echo"
    };

    let rendered_md = Memo::new(move |_| {
        let raw = state.stream_output.get();
        if raw.is_empty() {
            String::new()
        } else {
            render_markdown_safe(&raw)
        }
    });

    view! {
        <section class="flex-1 min-h-0 flex flex-col bg-[#090c12]">
            // Pane Header
            <div class="h-9 shrink-0 px-3.5 bg-[#0d121a] border-b border-[#1d2635] flex items-center justify-between gap-2 select-none">
                <div class="flex items-center gap-2 min-w-0">
                    <IconSparkles class="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                        "LLM Scratchpad"
                    </span>
                    <Show when=move || state.selected_run_id.get().is_some()>
                        <span class="text-[11px] font-mono text-slate-500 truncate">
                            {move || state.selected_run_id.get().unwrap_or_default()}
                        </span>
                    </Show>
                </div>

                <div class="flex items-center gap-2">
                    <Show when=move || state.is_selected_active()>
                        <button
                            on:click=move |_| state.cancel_selected()
                            class="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/45 text-[11px] font-medium text-rose-300 cursor-pointer transition"
                        >
                            <IconStop class="w-3 h-3" />
                            <span>"Stop"</span>
                        </button>
                    </Show>

                    <button
                        on:click=move |_| {
                            let out = state.stream_output.get_untracked();
                            if !out.is_empty() {
                                copy_to_clipboard(&out);
                                state.notify("Copied Markdown output");
                            }
                        }
                        class="flex items-center gap-1 px-2 py-0.5 rounded bg-[#141c28] hover:bg-[#1c2738] border border-[#232f42] text-[11px] text-slate-300 cursor-pointer transition"
                    >
                        <IconCopy class="w-3 h-3" />
                        <span>"Copy"</span>
                    </button>

                    <span class="px-2 py-0.5 rounded-full text-[10px] font-mono border border-[#243042] text-slate-400">
                        {move || {
                            let st = state.ws_status.get();
                            let dur = format_duration(state.ws_duration_ms.get());
                            if dur.is_empty() { st } else { format!("{st} · {dur}") }
                        }}
                    </span>
                </div>
            </div>

            // Composer Bar
            <div class="shrink-0 p-3 bg-[#0b0f17] border-b border-[#1d2635] space-y-2">
                <div class="flex items-center gap-2 flex-wrap">
                    <select
                        prop:value=move || state.composer_provider.get()
                        on:change=move |ev| state.composer_provider.set(event_target_value(&ev))
                        class="bg-[#080b11] border border-[#232f42] focus:border-sky-500/70 focus:outline-none rounded-md px-2.5 py-1 text-xs text-slate-200 font-mono"
                    >
                        <option value="antigravity">"Google Antigravity (OAuth)"</option>
                        <option value="echo">"Echo (Local Stream Test)"</option>
                        <option value="anthropic">"Anthropic (Claude)"</option>
                        <option value="openai">"OpenAI / Compatible"</option>
                        <option value="gemini">"Google Gemini"</option>
                        <option value="shell">"Termux Shell"</option>
                    </select>

                    <input
                        type="text"
                        prop:value=move || state.composer_model.get()
                        prop:disabled=model_disabled
                        placeholder=model_placeholder
                        on:input=move |ev| state.composer_model.set(event_target_value(&ev))
                        class="w-52 bg-[#080b11] disabled:opacity-45 border border-[#232f42] focus:border-sky-500/70 focus:outline-none rounded-md px-2.5 py-1 text-xs font-mono text-slate-200"
                    />

                    <div class="flex items-center gap-1.5 ml-auto flex-wrap">
                        <button
                            on:click=move |_| {
                                state.composer_provider.set("echo".to_string());
                                state.composer_prompt.set("Summarize this Pixel 7 Pro Tailscale architecture and verify Markdown streaming.".to_string());
                            }
                            class="px-2 py-0.5 rounded-full text-[11px] bg-[#131b27] hover:bg-[#1b2638] border border-[#232f42] text-slate-400 hover:text-slate-200 cursor-pointer transition"
                        >
                            "Test Echo"
                        </button>
                        <button
                            on:click=move |_| {
                                state.composer_provider.set("shell".to_string());
                                state.composer_prompt.set("uname -a && uptime && df -h /data".to_string());
                            }
                            class="px-2 py-0.5 rounded-full text-[11px] bg-[#131b27] hover:bg-[#1b2638] border border-[#232f42] text-slate-400 hover:text-slate-200 cursor-pointer transition"
                        >
                            "Phone Sysinfo"
                        </button>
                    </div>
                </div>

                <div class="flex gap-2 items-end">
                    <textarea
                        rows="2"
                        prop:value=move || state.composer_prompt.get()
                        on:input=move |ev| state.composer_prompt.set(event_target_value(&ev))
                        on:keydown=move |ev| {
                            if (ev.ctrl_key() || ev.meta_key()) && ev.key() == "Enter" {
                                ev.prevent_default();
                                submit_action();
                            }
                        }
                        placeholder="Prompt an LLM or type a Termux command... (Ctrl+Enter to dispatch)"
                        class="flex-1 bg-[#080b11] border border-[#232f42] focus:border-sky-500/70 focus:outline-none rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 resize-y min-h-[54px] max-h-40"
                    ></textarea>

                    <button
                        on:click=move |_| submit_action()
                        class="h-[54px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm shadow-emerald-950/50 cursor-pointer transition shrink-0"
                    >
                        <IconPlay class="w-3.5 h-3.5" />
                        <span>"Run"</span>
                    </button>
                </div>
            </div>

            // Rendered Output Viewport
            <div class="flex-1 overflow-y-auto p-4">
                <Show
                    when=move || !rendered_md.get().is_empty()
                    fallback=move || view! {
                        <div class="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto gap-2 py-8">
                            <div class="w-10 h-10 rounded-xl bg-[#111824] border border-[#1f2a3c] flex items-center justify-center text-sky-400">
                                <IconSparkles class="w-5 h-5" />
                            </div>
                            <p class="text-sm font-medium text-slate-300">"LLM Scratchpad Ready"</p>
                            <p class="text-xs text-slate-500 leading-relaxed">
                                "Stream live Markdown responses from Anthropic, OpenAI/Ollama, Gemini, or local Echo directly through your Pixel 7 Pro over Tailscale HTTPS. Shell run output appears in the live terminal below."
                            </p>
                        </div>
                    }
                >
                    <div class="max-w-4xl mx-auto rounded-xl bg-[#0e141e] border border-[#1f2a3c] p-5 shadow-lg shadow-black/20">
                        <Show when=move || state.selected_run().is_some()>
                            {move || state.selected_run().map(|r| view! {
                                <div class="mb-3 pb-2.5 border-b border-[#1d2635] flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                                    <span class="truncate text-slate-300">{r.prompt}</span>
                                    <span class="shrink-0 text-sky-400">{format!("{} · {}", r.provider, r.model)}</span>
                                </div>
                            })}
                        </Show>
                        <div class="md-prose" inner_html=move || rendered_md.get()></div>
                    </div>
                </Show>
            </div>
        </section>
    }
}
