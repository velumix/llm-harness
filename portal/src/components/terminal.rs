use crate::api::copy_to_clipboard;
use crate::icons::{IconCopy, IconPlay, IconStop, IconTerminal};
use crate::state::AppState;
use leptos::prelude::*;

#[component]
pub fn TerminalPane(#[prop(default = false)] full_height: bool) -> impl IntoView {
    let state = expect_context::<AppState>();
    let stream_filter = RwSignal::new("all".to_string());

    let visible_lines = Memo::new(move |_| {
        let f = stream_filter.get();
        state
            .terminal_lines
            .get()
            .into_iter()
            .filter(|l| f == "all" || l.stream == f)
            .collect::<Vec<_>>()
    });

    let run_terminal_cmd = move || {
        let cmd = state.terminal_cmd.get_untracked();
        if cmd.trim().is_empty() {
            return;
        }
        state.terminal_cmd.set(String::new());
        state.launch_shell(cmd);
    };

    let container_cls = if full_height {
        "flex-1 min-h-0 flex flex-col bg-[#06080d]"
    } else {
        "h-64 shrink-0 border-t border-[#1d2635] flex flex-col bg-[#06080d]"
    };

    let filter_btn = move |target: &'static str, label: &'static str| {
        let is_active = move || stream_filter.get() == target;
        view! {
            <button
                on:click=move |_| stream_filter.set(target.to_string())
                class=move || {
                    if is_active() {
                        "px-2 py-0.5 rounded text-[10px] font-mono bg-[#182334] text-sky-300 border border-sky-500/40 cursor-pointer"
                    } else {
                        "px-2 py-0.5 rounded text-[10px] font-mono text-slate-500 hover:text-slate-300 cursor-pointer"
                    }
                }
            >
                {label}
            </button>
        }
    };

    view! {
        <section class=container_cls>
            // Terminal Header
            <div class="h-8 shrink-0 px-3 bg-[#0c1018] border-b border-[#1d2635] flex items-center justify-between gap-2 select-none">
                <div class="flex items-center gap-2">
                    <IconTerminal class="w-3.5 h-3.5 text-emerald-400" />
                    <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                        "Termux Live Console · WSS"
                    </span>
                    <div class="hidden sm:flex items-center gap-0.5 ml-2">
                        {filter_btn("all", "all")}
                        {filter_btn("stdout", "stdout")}
                        {filter_btn("stderr", "stderr")}
                        {filter_btn("system", "system")}
                    </div>
                </div>

                <div class="flex items-center gap-1.5">
                    <Show when=move || state.is_selected_active()>
                        <button
                            on:click=move |_| state.cancel_selected()
                            class="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[10px] font-mono text-rose-300 cursor-pointer"
                        >
                            <IconStop class="w-2.5 h-2.5" />
                            <span>"Ctrl+C"</span>
                        </button>
                    </Show>

                    <button
                        on:click=move |_| {
                            let joined = visible_lines
                                .get_untracked()
                                .into_iter()
                                .map(|l| l.text)
                                .collect::<Vec<_>>()
                                .join("\n");
                            if !joined.is_empty() {
                                copy_to_clipboard(&joined);
                                state.notify("Copied terminal output");
                            }
                        }
                        class="flex items-center gap-1 px-2 py-0.5 rounded bg-[#141b26] hover:bg-[#1c2535] border border-[#232f42] text-[10px] font-mono text-slate-300 cursor-pointer"
                    >
                        <IconCopy class="w-2.5 h-2.5" />
                        <span>"Copy"</span>
                    </button>

                    <button
                        on:click=move |_| state.terminal_lines.set(Vec::new())
                        class="px-2 py-0.5 rounded bg-[#141b26] hover:bg-[#1c2535] border border-[#232f42] text-[10px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                        "Clear"
                    </button>
                </div>
            </div>

            // Streaming Monospace Lines
            <div class="flex-1 overflow-y-auto px-3.5 py-2 font-mono text-[12px] leading-relaxed">
                <Show
                    when=move || !visible_lines.get().is_empty()
                    fallback=move || view! {
                        <div class="text-slate-600 py-3">
                            "$ Ready. Type a Termux command below or select a run from the Job Queue."
                        </div>
                    }
                >
                    <For
                        each=move || visible_lines.get()
                        key=|l| format!("{}:{}", l.seq, l.text.len())
                        children=move |line| {
                            let text_cls = match line.stream.as_str() {
                                "stderr" => "text-rose-400",
                                "system" => "text-sky-400",
                                _ => "text-slate-200",
                            };
                            view! {
                                <div class="flex gap-3 hover:bg-[#0d131d] px-1 rounded">
                                    <span class="text-slate-600 select-none shrink-0">{line.ts}</span>
                                    <span class=format!("whitespace-pre-wrap break-all {text_cls}")>{line.text}</span>
                                </div>
                            }
                        }
                    />
                </Show>
            </div>

            // Direct Termux Shell Command Bar
            <div class="shrink-0 px-3 py-1.5 bg-[#0a0e15] border-t border-[#1a2230] flex items-center gap-2 font-mono">
                <span class="text-emerald-400 text-xs font-semibold select-none">"u0_a329@pixel7pro:~$"</span>
                <input
                    type="text"
                    prop:value=move || state.terminal_cmd.get()
                    on:input=move |ev| state.terminal_cmd.set(event_target_value(&ev))
                    on:keydown=move |ev| {
                        if ev.key() == "Enter" {
                            ev.prevent_default();
                            run_terminal_cmd();
                        }
                    }
                    placeholder="Run live command on Pixel 7 Pro (e.g. ps -ef, df -h /data, uname -a)..."
                    class="flex-1 bg-transparent border-0 focus:outline-none text-xs text-slate-100 placeholder:text-slate-600"
                />
                <button
                    on:click=move |_| run_terminal_cmd()
                    class="px-2.5 py-1 rounded bg-[#162231] hover:bg-[#1e2f44] border border-sky-500/35 text-sky-300 text-[11px] flex items-center gap-1 cursor-pointer transition"
                >
                    <IconPlay class="w-2.5 h-2.5" />
                    <span>"Exec"</span>
                </button>
            </div>
        </section>
    }
}
