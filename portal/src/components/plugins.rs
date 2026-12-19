use crate::api;
use crate::icons::{IconPlay, IconPuzzle, IconRefresh, IconTrash};
use crate::state::AppState;
use crate::types::{PluginArg, PluginDetail, PluginManifest};
use leptos::prelude::*;
use std::collections::HashMap;
use wasm_bindgen_futures::spawn_local;

const NEW_PLUGIN_TEMPLATE: &str = r##"import json, sys

params = json.loads(sys.stdin.read() or "{}")
message = str(params.get("message", "Hello from Python on Pixel 7 Pro!")).strip()

print("@@LOG:Running custom Python plugin...")
print(f"# Custom Plugin Output\n\n> {message}\n")
print("- Executed natively on Pixel 7 Pro ARM64 Python")
print("- Streamed live over Tailscale WSS & persisted in SQLite")
"##;

#[component]
pub fn PluginsPane() -> impl IntoView {
    let state = expect_context::<AppState>();

    let selected_name = RwSignal::new(Option::<String>::None);
    let creating_new = RwSignal::new(false);
    let active_tab = RwSignal::new("run".to_string()); // "run" | "code"
    let arg_values = RwSignal::new(HashMap::<String, String>::new());

    // Editor signals
    let ed_slug = RwSignal::new(String::new());
    let ed_title = RwSignal::new(String::new());
    let ed_desc = RwSignal::new(String::new());
    let ed_category = RwSignal::new("custom".to_string());
    let ed_output_mode = RwSignal::new("markdown".to_string());
    let ed_args_json = RwSignal::new("[]".to_string());
    let ed_code = RwSignal::new(String::new());
    let ed_busy = RwSignal::new(false);
    let ed_msg = RwSignal::new(Option::<String>::None);

    let load_plugin_into_editor = move |name: String| {
        creating_new.set(false);
        selected_name.set(Some(name.clone()));
        ed_msg.set(None);

        // Initialize arg form defaults immediately from manifest list
        if let Some(m) = state
            .plugins_info
            .get_untracked()
            .plugins
            .into_iter()
            .find(|p| p.name == name)
        {
            let mut map = HashMap::new();
            for a in &m.args {
                map.insert(a.name.clone(), a.default.clone());
            }
            arg_values.set(map);
        }

        let base = state.base_url.get_untracked();
        spawn_local(async move {
            if let Ok(detail) = api::get_plugin(&base, &name).await {
                ed_slug.set(detail.manifest.name.clone());
                ed_title.set(detail.manifest.title.clone());
                ed_desc.set(detail.manifest.description.clone());
                ed_category.set(detail.manifest.category.clone());
                ed_output_mode.set(detail.manifest.output_mode.clone());
                ed_args_json.set(
                    serde_json::to_string_pretty(&detail.manifest.args)
                        .unwrap_or_else(|_| "[]".to_string()),
                );
                ed_code.set(detail.code);
            }
        });
    };

    // Auto-select first plugin when list loads
    Effect::new(move |_| {
        let info = state.plugins_info.get();
        if selected_name.get_untracked().is_none() && !creating_new.get_untracked() {
            if let Some(first) = info.plugins.first() {
                load_plugin_into_editor(first.name.clone());
            }
        }
    });

    let start_new_plugin = move |_| {
        creating_new.set(true);
        selected_name.set(None);
        active_tab.set("code".to_string());
        ed_slug.set("my-plugin".to_string());
        ed_title.set("My Python Plugin".to_string());
        ed_desc.set("Runs custom Python on your Pixel 7 Pro.".to_string());
        ed_category.set("custom".to_string());
        ed_output_mode.set("markdown".to_string());
        ed_args_json.set(
            serde_json::to_string_pretty(&vec![PluginArg {
                name: "message".to_string(),
                label: "Message".to_string(),
                r#type: "text".to_string(),
                required: true,
                default: "Hello from Pixel 7 Pro!".to_string(),
                placeholder: "Type anything...".to_string(),
            }])
            .unwrap_or_else(|_| "[]".to_string()),
        );
        ed_code.set(NEW_PLUGIN_TEMPLATE.to_string());
        ed_msg.set(None);
    };

    let selected_manifest = Memo::new(move |_| {
        let name = selected_name.get()?;
        state
            .plugins_info
            .get()
            .plugins
            .into_iter()
            .find(|p| p.name == name)
    });

    let on_run_selected = move |_| {
        let Some(m) = selected_manifest.get_untracked() else {
            return;
        };
        let vals = arg_values.get_untracked();
        let mut payload = serde_json::Map::new();
        for a in &m.args {
            let v = vals.get(&a.name).cloned().unwrap_or_else(|| a.default.clone());
            if a.r#type == "number" {
                if let Ok(n) = v.trim().parse::<i64>() {
                    payload.insert(a.name.clone(), serde_json::Value::from(n));
                    continue;
                }
            }
            payload.insert(a.name.clone(), serde_json::Value::from(v));
        }
        state.launch_plugin(m.name, payload);
    };

    let on_save_plugin = move |_| {
        let slug = ed_slug.get_untracked().trim().to_lowercase();
        if slug.is_empty() {
            ed_msg.set(Some("Plugin slug is required (e.g. my-plugin)".to_string()));
            return;
        }
        let parsed_args: Vec<PluginArg> = match serde_json::from_str(&ed_args_json.get_untracked())
        {
            Ok(v) => v,
            Err(e) => {
                ed_msg.set(Some(format!("Invalid args JSON: {e}")));
                return;
            }
        };

        ed_busy.set(true);
        ed_msg.set(None);
        let detail = PluginDetail {
            manifest: PluginManifest {
                name: slug.clone(),
                title: ed_title.get_untracked(),
                description: ed_desc.get_untracked(),
                category: ed_category.get_untracked(),
                entrypoint: "main.py".to_string(),
                output_mode: ed_output_mode.get_untracked(),
                args: parsed_args,
                has_venv: false,
            },
            code: ed_code.get_untracked(),
        };

        let base = state.base_url.get_untracked();
        spawn_local(async move {
            match api::save_plugin(&base, &slug, &detail).await {
                Ok(saved) => {
                    creating_new.set(false);
                    selected_name.set(Some(saved.manifest.name.clone()));
                    let mut map = HashMap::new();
                    for a in &saved.manifest.args {
                        map.insert(a.name.clone(), a.default.clone());
                    }
                    arg_values.set(map);
                    state.refresh_plugins();
                    ed_msg.set(Some("Saved directly to Pixel 7 Pro!".to_string()));
                    state.notify(format!("Saved plugin '{}'", saved.manifest.name));
                }
                Err(e) => {
                    ed_msg.set(Some(format!("Save failed: {e}")));
                }
            }
            ed_busy.set(false);
        });
    };

    let on_delete_plugin = move |_| {
        let Some(name) = selected_name.get_untracked() else {
            return;
        };
        let base = state.base_url.get_untracked();
        spawn_local(async move {
            if api::delete_plugin(&base, &name).await.is_ok() {
                selected_name.set(None);
                creating_new.set(false);
                state.refresh_plugins();
                state.notify(format!("Deleted plugin '{name}'"));
            }
        });
    };

    view! {
        <section class="flex-1 min-h-0 flex bg-[#090c12] overflow-hidden">
            // Left: Plugin Catalog
            <div class="w-80 shrink-0 bg-[#0d121a] border-r border-[#1d2635] flex flex-col min-h-0">
                <div class="h-10 px-3 border-b border-[#1d2635] flex items-center justify-between gap-2 select-none">
                    <div class="flex items-center gap-2 min-w-0">
                        <IconPuzzle class="w-4 h-4 text-emerald-400 shrink-0" />
                        <span class="text-xs font-semibold text-slate-200 truncate">"Python Plugins"</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <button
                            on:click=move |_| state.refresh_plugins()
                            title="Refresh plugins from Pixel 7 Pro"
                            class="p-1 rounded bg-[#141c28] hover:bg-[#1c2638] border border-[#232f42] text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                            <IconRefresh class="w-3 h-3" />
                        </button>
                        <button
                            on:click=start_new_plugin
                            class="px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-[11px] font-medium text-emerald-300 cursor-pointer transition"
                        >
                            "+ New"
                        </button>
                    </div>
                </div>

                // Python runtime banner
                <div class="px-3 py-2 border-b border-[#1d2635] bg-[#0a0e15] flex items-center justify-between text-[11px] font-mono">
                    <span class=move || {
                        if state.plugins_info.get().python_installed {
                            "text-emerald-300"
                        } else {
                            "text-rose-300"
                        }
                    }>
                        {move || {
                            let info = state.plugins_info.get();
                            if info.python_installed {
                                format!("● {}", info.python_version)
                            } else {
                                "○ python3 not found".to_string()
                            }
                        }}
                    </span>
                    <span class="text-slate-500">
                        {move || format!("{} plugins", state.plugins_info.get().plugins.len())}
                    </span>
                </div>

                // Plugin list
                <div class="flex-1 overflow-y-auto p-2 space-y-1.5">
                    <For
                        each=move || state.plugins_info.get().plugins
                        key=|p| format!("{}:{}:{}", p.name, p.title, p.args.len())
                        children=move |p| {
                            let name_click = p.name.clone();
                            let name_sel = p.name.clone();
                            let is_sel = move || {
                                !creating_new.get()
                                    && selected_name.get().as_deref() == Some(name_sel.as_str())
                            };
                            view! {
                                <div
                                    on:click=move |_| load_plugin_into_editor(name_click.clone())
                                    class=move || {
                                        if is_sel() {
                                            "p-2.5 rounded-lg border border-emerald-500/50 bg-[#121e28] cursor-pointer transition space-y-1"
                                        } else {
                                            "p-2.5 rounded-lg border border-[#1d2635] bg-[#090d14] hover:border-[#2e3d54] cursor-pointer transition space-y-1"
                                        }
                                    }
                                >
                                    <div class="flex items-center justify-between gap-2">
                                        <span class="text-xs font-semibold text-slate-100 truncate">{p.title.clone()}</span>
                                        <span class="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#141d2b] border border-[#243248] text-sky-300 shrink-0">
                                            {p.category.clone()}
                                        </span>
                                    </div>
                                    <div class="text-[11px] font-mono text-slate-500">{format!("plugins/{}", p.name)}</div>
                                    <p class="text-[11px] text-slate-400 leading-snug line-clamp-2">{p.description.clone()}</p>
                                </div>
                            }
                        }
                    />
                </div>
            </div>

            // Right: Plugin Runner & Inline Code Studio
            <div class="flex-1 min-w-0 flex flex-col overflow-hidden">
                // Tab bar
                <div class="h-10 px-4 bg-[#0d121a] border-b border-[#1d2635] flex items-center justify-between gap-3 select-none">
                    <div class="flex items-center gap-1.5">
                        <Show when=move || !creating_new.get()>
                            <button
                                on:click=move |_| active_tab.set("run".to_string())
                                class=move || {
                                    if active_tab.get() == "run" {
                                        "px-3 py-1 rounded-md text-xs font-medium bg-[#182334] text-emerald-300 border border-emerald-500/40 cursor-pointer"
                                    } else {
                                        "px-3 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 cursor-pointer"
                                    }
                                }
                            >
                                "▶ Run Plugin"
                            </button>
                        </Show>
                        <button
                            on:click=move |_| active_tab.set("code".to_string())
                            class=move || {
                                if active_tab.get() == "code" || creating_new.get() {
                                    "px-3 py-1 rounded-md text-xs font-medium bg-[#182334] text-sky-300 border border-sky-500/40 cursor-pointer"
                                } else {
                                    "px-3 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 cursor-pointer"
                                }
                            }
                        >
                            "</> Edit Python & Manifest"
                        </button>
                    </div>

                    <div class="text-[11px] font-mono text-slate-500 truncate">
                        {move || state.plugins_info.get().plugins_dir}
                    </div>
                </div>

                // Tab Body
                <div class="flex-1 overflow-y-auto p-6">
                    <Show
                        when=move || active_tab.get() == "run" && !creating_new.get()
                        fallback=move || view! {
                            // Code Editor View
                            <div class="max-w-4xl mx-auto space-y-4">
                                <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div class="space-y-1">
                                        <label class="text-[11px] text-slate-400 font-mono">"Slug (folder name)"</label>
                                        <input
                                            type="text"
                                            prop:value=move || ed_slug.get()
                                            prop:disabled=move || !creating_new.get()
                                            on:input=move |ev| ed_slug.set(event_target_value(&ev))
                                            placeholder="my-plugin"
                                            class="w-full bg-[#080b11] disabled:opacity-55 border border-[#232f42] rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:border-sky-500 focus:outline-none"
                                        />
                                    </div>
                                    <div class="space-y-1">
                                        <label class="text-[11px] text-slate-400 font-mono">"Title"</label>
                                        <input
                                            type="text"
                                            prop:value=move || ed_title.get()
                                            on:input=move |ev| ed_title.set(event_target_value(&ev))
                                            class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                                        />
                                    </div>
                                    <div class="space-y-1">
                                        <label class="text-[11px] text-slate-400 font-mono">"Output Mode"</label>
                                        <select
                                            prop:value=move || ed_output_mode.get()
                                            on:change=move |ev| ed_output_mode.set(event_target_value(&ev))
                                            class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:border-sky-500 focus:outline-none"
                                        >
                                            <option value="markdown">"markdown (renders in Scratchpad)"</option>
                                            <option value="terminal">"terminal (raw console lines)"</option>
                                        </select>
                                    </div>
                                </div>

                                <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div class="md:col-span-2 space-y-1">
                                        <label class="text-[11px] text-slate-400 font-mono">"Description"</label>
                                        <input
                                            type="text"
                                            prop:value=move || ed_desc.get()
                                            on:input=move |ev| ed_desc.set(event_target_value(&ev))
                                            class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                                        />
                                    </div>
                                    <div class="space-y-1">
                                        <label class="text-[11px] text-slate-400 font-mono">"Category"</label>
                                        <input
                                            type="text"
                                            prop:value=move || ed_category.get()
                                            on:input=move |ev| ed_category.set(event_target_value(&ev))
                                            class="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:border-sky-500 focus:outline-none"
                                        />
                                    </div>
                                </div>

                                <div class="space-y-1">
                                    <label class="text-[11px] text-slate-400 font-mono">"main.py (reads JSON args on stdin; print @@LOG:... for console, stdout for Markdown)"</label>
                                    <textarea
                                        rows="15"
                                        prop:value=move || ed_code.get()
                                        on:input=move |ev| ed_code.set(event_target_value(&ev))
                                        class="w-full bg-[#06080d] border border-[#232f42] rounded-lg p-3 text-xs font-mono text-emerald-100 focus:border-sky-500 focus:outline-none resize-y leading-relaxed"
                                    ></textarea>
                                </div>

                                <div class="space-y-1">
                                    <label class="text-[11px] text-slate-400 font-mono">"Args Schema JSON (plugin.json → args)"</label>
                                    <textarea
                                        rows="5"
                                        prop:value=move || ed_args_json.get()
                                        on:input=move |ev| ed_args_json.set(event_target_value(&ev))
                                        class="w-full bg-[#06080d] border border-[#232f42] rounded-lg p-3 text-xs font-mono text-slate-300 focus:border-sky-500 focus:outline-none resize-y"
                                    ></textarea>
                                </div>

                                <div class="flex items-center justify-between gap-3 pt-2">
                                    <div class="flex items-center gap-2">
                                        <Show when=move || !creating_new.get() && selected_name.get().is_some()>
                                            <button
                                                on:click=on_delete_plugin
                                                class="px-3 py-1.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-xs text-rose-300 flex items-center gap-1.5 cursor-pointer transition"
                                            >
                                                <IconTrash class="w-3.5 h-3.5" />
                                                <span>"Delete Plugin"</span>
                                            </button>
                                        </Show>
                                        <Show when=move || ed_msg.get().is_some()>
                                            <span class="text-xs font-mono text-sky-300">{move || ed_msg.get().unwrap_or_default()}</span>
                                        </Show>
                                    </div>

                                    <button
                                        on:click=on_save_plugin
                                        prop:disabled=move || ed_busy.get()
                                        class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
                                    >
                                        {move || if ed_busy.get() { "Saving..." } else { "Save Plugin to Phone" }}
                                    </button>
                                </div>
                            </div>
                        }
                    >
                        // Run Plugin View
                        {move || match selected_manifest.get() {
                            None => view! {
                                <div class="py-16 text-center text-xs text-slate-500">
                                    "Select a Python plugin from the left list or click + New to create one."
                                </div>
                            }.into_any(),
                            Some(m) => {
                                let args = m.args.clone();
                                let has_args = !args.is_empty();
                                view! {
                                    <div class="max-w-2xl mx-auto rounded-2xl bg-[#0e141e] border border-[#1f2937] p-6 space-y-5 shadow-xl shadow-black/25">
                                        <div class="flex items-start justify-between gap-3">
                                            <div class="space-y-1">
                                                <div class="flex items-center gap-2">
                                                    <h2 class="text-base font-semibold text-slate-100">{m.title.clone()}</h2>
                                                    <span class="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                                                        {m.output_mode.clone()}
                                                    </span>
                                                </div>
                                                <p class="text-xs text-slate-400 leading-relaxed">{m.description.clone()}</p>
                                            </div>
                                            <span class="text-[11px] font-mono text-slate-500 shrink-0">
                                                {format!("plugins/{}/{}", m.name, m.entrypoint)}
                                            </span>
                                        </div>

                                        <Show when=move || has_args>
                                            <div class="space-y-3 pt-2 border-t border-[#1d2635]">
                                                {args.iter().cloned().map(|arg| {
                                                    let arg_name = arg.name.clone();
                                                    let arg_name_in = arg.name.clone();
                                                    let default_val = arg.default.clone();
                                                    let label = if arg.label.is_empty() { arg.name.clone() } else { arg.label.clone() };
                                                    let input_type = match arg.r#type.as_str() {
                                                        "number" => "number",
                                                        "url" => "url",
                                                        _ => "text",
                                                    };
                                                    view! {
                                                        <div class="space-y-1">
                                                            <label class="text-xs text-slate-300 flex items-center gap-1.5">
                                                                <span>{label}</span>
                                                                <span class="text-[10px] font-mono text-slate-500">{format!("({})", arg.name)}</span>
                                                            </label>
                                                            <input
                                                                type=input_type
                                                                placeholder=arg.placeholder.clone()
                                                                prop:value=move || {
                                                                    arg_values
                                                                        .get()
                                                                        .get(&arg_name)
                                                                        .cloned()
                                                                        .unwrap_or_else(|| default_val.clone())
                                                                }
                                                                on:input=move |ev| {
                                                                    let v = event_target_value(&ev);
                                                                    let k = arg_name_in.clone();
                                                                    arg_values.update(|m| { m.insert(k, v); });
                                                                }
                                                                class="w-full bg-[#080b11] border border-[#232f42] focus:border-emerald-500/70 focus:outline-none rounded-lg px-3 py-2 text-xs font-mono text-slate-100"
                                                            />
                                                        </div>
                                                    }
                                                }).collect_view()}
                                            </div>
                                        </Show>

                                        <div class="pt-2 flex items-center justify-between gap-3">
                                            <span class="text-[11px] font-mono text-slate-500">
                                                "Streams live via WSS & persists output to SQLite"
                                            </span>
                                            <button
                                                on:click=on_run_selected
                                                class="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm shadow-emerald-950/50 cursor-pointer transition"
                                            >
                                                <IconPlay class="w-3.5 h-3.5" />
                                                <span>"Run on Pixel 7 Pro"</span>
                                            </button>
                                        </div>
                                    </div>
                                }.into_any()
                            }
                        }}
                    </Show>
                </div>
            </div>
        </section>
    }
}
