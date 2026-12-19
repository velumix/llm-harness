use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::rc::Rc;
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::{spawn_local, JsFuture};
use web_sys::{
    CloseEvent, Document, Element, ErrorEvent, Event, Headers, HtmlElement, HtmlInputElement,
    HtmlSelectElement, HtmlTextAreaElement, KeyboardEvent, MessageEvent, Request, RequestInit,
    RequestMode, Response, WebSocket, Window,
};

const DEFAULT_BASE_URL: &str = "https://harness-phone.tail956e36.ts.net";
const STORAGE_KEY: &str = "llm_harness_daemon_url";

#[derive(Serialize)]
struct CreateRunBody {
    prompt: String,
    mode: String,
    provider: String,
    model: String,
}

#[derive(Deserialize)]
struct HealthResp {
    ok: bool,
    user: String,
    service: String,
    #[serde(default)]
    run_count: usize,
    #[serde(default)]
    active_runs: usize,
}

#[derive(Deserialize)]
struct SystemStats {
    mem_total_mb: u64,
    mem_available_mb: u64,
    mem_used_pct: f64,
    disk_summary: String,
    db_size_kb: i64,
    active_runs: usize,
}

#[derive(Deserialize)]
struct PublicSettings {
    default_provider: String,
    default_model: String,
    system_prompt: String,
    openai_base_url: String,
    has_anthropic_key: bool,
    has_openai_key: bool,
    has_gemini_key: bool,
}

#[derive(Serialize)]
struct SettingsPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    default_provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    default_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    system_prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    openai_base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    anthropic_api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    openai_api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    gemini_api_key: Option<String>,
}

#[derive(Clone, Deserialize)]
struct Run {
    id: String,
    #[serde(default)]
    mode: String,
    #[serde(default)]
    provider: String,
    #[serde(default)]
    model: String,
    status: String,
    prompt: String,
    #[serde(default)]
    duration_ms: i64,
    #[serde(default)]
    created_at: String,
}

#[derive(Deserialize)]
struct StreamEvent {
    #[serde(rename = "type")]
    ev_type: String,
    #[serde(default)]
    ts: String,
    #[serde(default)]
    stream: String,
    #[serde(default)]
    line: String,
    #[serde(default)]
    status: String,
    #[serde(default)]
    error: String,
    #[serde(default)]
    duration_ms: i64,
}

#[derive(Default)]
struct PortalState {
    selected_run_id: Option<String>,
    active_ws: Option<WebSocket>,
    assembled_output: String,
    raw_lines: Vec<String>,
}

#[wasm_bindgen(start)]
pub fn start() -> Result<(), JsValue> {
    let window = web_sys::window().ok_or("no window")?;
    let doc = window.document().ok_or("no document")?;
    let state = Rc::new(RefCell::new(PortalState::default()));

    if let Some(saved) = get_storage(&window)
        .and_then(|s| s.get_item(STORAGE_KEY).ok().flatten())
        .filter(|v| !v.trim().is_empty())
    {
        if let Some(input) = get_input(&doc, "daemon-url") {
            input.set_value(&saved);
        }
    }

    // Reconnect / sync button
    wire_click(&doc, "btn-health", {
        let window = window.clone();
        let doc = doc.clone();
        let state = state.clone();
        move || {
            let window = window.clone();
            let doc = doc.clone();
            let state = state.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                sync_all(&window, &doc, &base, &state).await;
            });
        }
    })?;

    wire_click(&doc, "btn-refresh", {
        let window = window.clone();
        let doc = doc.clone();
        let state = state.clone();
        move || {
            let window = window.clone();
            let doc = doc.clone();
            let state = state.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                load_runs(&window, &doc, &base, &state).await;
                load_telemetry(&window, &doc, &base).await;
            });
        }
    })?;

    wire_click(&doc, "btn-run", {
        let window = window.clone();
        let doc = doc.clone();
        let state = state.clone();
        move || {
            let window = window.clone();
            let doc = doc.clone();
            let state = state.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                submit_run(&window, &doc, &base, &state).await;
            });
        }
    })?;

    // Cancel active run
    wire_click(&doc, "btn-cancel", {
        let window = window.clone();
        let doc = doc.clone();
        let state = state.clone();
        move || {
            let run_id = state.borrow().selected_run_id.clone();
            if let Some(id) = run_id {
                let window = window.clone();
                let doc = doc.clone();
                spawn_local(async move {
                    let base = read_and_save_base_url(&window, &doc);
                    let url = format!("{base}/api/runs/{id}/cancel");
                    let _ = fetch_json(&window, "POST", &url, None).await;
                });
            }
        }
    })?;

    // Copy output
    wire_click(&doc, "btn-copy", {
        let window = window.clone();
        let doc = doc.clone();
        let state = state.clone();
        move || {
            let text = {
                let st = state.borrow();
                if !st.assembled_output.is_empty() {
                    st.assembled_output.clone()
                } else {
                    st.raw_lines.join("\n")
                }
            };
            if !text.is_empty() {
                let clip = window.navigator().clipboard();
                let _ = clip.write_text(&text);
                if let Some(btn) = doc.get_element_by_id("btn-copy") {
                    btn.set_text_content(Some("Copied!"));
                    let btn_c = btn.clone();
                    let cb = Closure::once(move || btn_c.set_text_content(Some("Copy")));
                    let _ = window.set_timeout_with_callback_and_timeout_and_arguments_0(
                        cb.as_ref().unchecked_ref(),
                        1200,
                    );
                    cb.forget();
                }
            }
        }
    })?;

    // Provider selector updates placeholder
    if let Some(sel) = doc.get_element_by_id("provider-select") {
        let doc_p = doc.clone();
        let cb = Closure::<dyn FnMut()>::new(move || update_model_placeholder(&doc_p));
        sel.add_event_listener_with_callback("change", cb.as_ref().unchecked_ref())?;
        cb.forget();
    }
    update_model_placeholder(&doc);

    // Quick sample chips
    wire_chip(&doc, "chip-sys", "shell", "uname -a && uptime && df -h /data")?;
    wire_chip(&doc, "chip-proc", "shell", "ps -ef | head -n 15")?;
    wire_chip(
        &doc,
        "chip-sleep",
        "shell",
        "for i in 1 2 3 4 5; do echo \"tick $i\"; sleep 1; done",
    )?;
    wire_chip(
        &doc,
        "chip-llm",
        "echo",
        "Explain this Pixel 7 Pro Tailscale architecture in 3 bullets",
    )?;

    // Search filter
    if let Some(search) = doc.get_element_by_id("search-input") {
        let window_s = window.clone();
        let doc_s = doc.clone();
        let state_s = state.clone();
        let cb = Closure::<dyn FnMut()>::new(move || {
            let window = window_s.clone();
            let doc = doc_s.clone();
            let state = state_s.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                load_runs(&window, &doc, &base, &state).await;
            });
        });
        search.add_event_listener_with_callback("input", cb.as_ref().unchecked_ref())?;
        cb.forget();
    }

    // Settings modal open/close/save
    wire_click(&doc, "btn-settings", {
        let window = window.clone();
        let doc = doc.clone();
        move || {
            toggle_modal(&doc, true);
            let window = window.clone();
            let doc = doc.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                load_settings(&window, &doc, &base).await;
            });
        }
    })?;
    wire_click(&doc, "btn-close-settings", {
        let doc = doc.clone();
        move || toggle_modal(&doc, false)
    })?;
    wire_click(&doc, "btn-save-settings", {
        let window = window.clone();
        let doc = doc.clone();
        move || {
            let window = window.clone();
            let doc = doc.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                save_settings(&window, &doc, &base).await;
            });
        }
    })?;

    // Ctrl+Enter submits; Esc closes settings modal
    if let Some(ta) = doc.get_element_by_id("prompt-input") {
        let window_k = window.clone();
        let doc_k = doc.clone();
        let state_k = state.clone();
        let cb = Closure::<dyn FnMut(KeyboardEvent)>::new(move |ev: KeyboardEvent| {
            if (ev.ctrl_key() || ev.meta_key()) && ev.key() == "Enter" {
                ev.prevent_default();
                let window = window_k.clone();
                let doc = doc_k.clone();
                let state = state_k.clone();
                spawn_local(async move {
                    let base = read_and_save_base_url(&window, &doc);
                    submit_run(&window, &doc, &base, &state).await;
                });
            }
        });
        ta.add_event_listener_with_callback("keydown", cb.as_ref().unchecked_ref())?;
        cb.forget();
    }

    {
        let doc_esc = doc.clone();
        let cb = Closure::<dyn FnMut(KeyboardEvent)>::new(move |ev: KeyboardEvent| {
            if ev.key() == "Escape" {
                toggle_modal(&doc_esc, false);
            }
        });
        doc.add_event_listener_with_callback("keydown", cb.as_ref().unchecked_ref())?;
        cb.forget();
    }

    // Initial sync
    spawn_local(async move {
        let base = read_and_save_base_url(&window, &doc);
        sync_all(&window, &doc, &base, &state).await;
    });

    Ok(())
}

async fn sync_all(
    window: &Window,
    doc: &Document,
    base: &str,
    state: &Rc<RefCell<PortalState>>,
) {
    check_health(window, doc, base).await;
    load_telemetry(window, doc, base).await;
    load_runs(window, doc, base, state).await;
}

fn update_model_placeholder(doc: &Document) {
    let provider = get_select_val(doc, "provider-select");
    let (ph, hint) = match provider.as_str() {
        "shell" => ("termux-bash", "Streams live stdout/stderr from Termux on your Pixel 7 Pro"),
        "echo" => ("local-echo", "Streams test tokens locally — zero API key required"),
        "anthropic" => ("claude-sonnet-4-20250514", "Streams via Anthropic Messages SSE (set key in ⚙ Settings)"),
        "openai" => ("gpt-4o-mini", "Streams via OpenAI / Ollama / OpenRouter SSE (set key/URL in ⚙ Settings)"),
        "gemini" => ("gemini-2.5-flash", "Streams via Google Gemini SSE (set key in ⚙ Settings)"),
        _ => ("auto default", "Runs on your Pixel 7 Pro"),
    };
    if let Some(m) = get_input(doc, "model-input") {
        m.set_placeholder(ph);
        m.set_disabled(provider == "shell" || provider == "echo");
        if provider == "shell" || provider == "echo" {
            m.set_value("");
        }
    }
    if let Some(el) = doc.get_element_by_id("provider-hint") {
        el.set_text_content(Some(hint));
    }
}

fn toggle_modal(doc: &Document, open: bool) {
    if let Some(el) = doc.get_element_by_id("settings-modal") {
        if open {
            let _ = el.class_list().remove_1("hidden");
        } else {
            let _ = el.class_list().add_1("hidden");
        }
    }
}

fn wire_chip(doc: &Document, id: &str, provider: &'static str, text: &'static str) -> Result<(), JsValue> {
    let doc_c = doc.clone();
    wire_click(doc, id, move || {
        if let Some(sel) = doc_c
            .get_element_by_id("provider-select")
            .and_then(|e| e.dyn_into::<HtmlSelectElement>().ok())
        {
            sel.set_value(provider);
            update_model_placeholder(&doc_c);
        }
        if let Some(el) = doc_c
            .get_element_by_id("prompt-input")
            .and_then(|e| e.dyn_into::<HtmlTextAreaElement>().ok())
        {
            el.set_value(text);
            let _ = el.focus();
        }
    })
}

fn wire_click<F: FnMut() + 'static>(doc: &Document, id: &str, mut cb: F) -> Result<(), JsValue> {
    let el = doc
        .get_element_by_id(id)
        .ok_or_else(|| JsValue::from_str(&format!("missing #{id}")))?;
    let closure = Closure::<dyn FnMut()>::new(move || cb());
    el.add_event_listener_with_callback("click", closure.as_ref().unchecked_ref())?;
    closure.forget();
    Ok(())
}

fn get_storage(window: &Window) -> Option<web_sys::Storage> {
    window.local_storage().ok().flatten()
}

fn get_input(doc: &Document, id: &str) -> Option<HtmlInputElement> {
    doc.get_element_by_id(id)?.dyn_into::<HtmlInputElement>().ok()
}

fn get_select_val(doc: &Document, id: &str) -> String {
    doc.get_element_by_id(id)
        .and_then(|e| e.dyn_into::<HtmlSelectElement>().ok())
        .map(|s| s.value())
        .unwrap_or_default()
}

fn read_and_save_base_url(window: &Window, doc: &Document) -> String {
    let raw = get_input(doc, "daemon-url")
        .map(|i| i.value())
        .unwrap_or_else(|| DEFAULT_BASE_URL.to_string());
    let cleaned = raw.trim().trim_end_matches('/').to_string();
    let final_url = if cleaned.is_empty() {
        DEFAULT_BASE_URL.to_string()
    } else {
        cleaned
    };
    if let Some(storage) = get_storage(window) {
        let _ = storage.set_item(STORAGE_KEY, &final_url);
    }
    final_url
}

fn set_badge(doc: &Document, id: &str, cls: &str, text: &str) {
    if let Some(el) = doc.get_element_by_id(id) {
        el.set_class_name(&format!("badge {cls}"));
        el.set_text_content(Some(text));
    }
}

fn set_text(doc: &Document, id: &str, text: &str) {
    if let Some(el) = doc.get_element_by_id(id) {
        el.set_text_content(Some(text));
    }
}

async fn fetch_json(
    window: &Window,
    method: &str,
    url: &str,
    body: Option<String>,
) -> Result<(u16, String), String> {
    let opts = RequestInit::new();
    opts.set_method(method);
    opts.set_mode(RequestMode::Cors);

    if let Some(payload) = body {
        let headers = Headers::new().map_err(|e| format!("{e:?}"))?;
        headers
            .set("Content-Type", "application/json")
            .map_err(|e| format!("{e:?}"))?;
        opts.set_headers(&headers);
        opts.set_body(&JsValue::from_str(&payload));
    }

    let req = Request::new_with_str_and_init(url, &opts).map_err(|e| format!("{e:?}"))?;
    let resp_val = JsFuture::from(window.fetch_with_request(&req))
        .await
        .map_err(|e| format!("Network error (is Tailscale connected?): {e:?}"))?;
    let resp: Response = resp_val.dyn_into().map_err(|e| format!("{e:?}"))?;
    let status = resp.status();
    let text_promise = resp.text().map_err(|e| format!("{e:?}"))?;
    let text = JsFuture::from(text_promise)
        .await
        .map_err(|e| format!("{e:?}"))?
        .as_string()
        .unwrap_or_default();
    Ok((status, text))
}

async fn check_health(window: &Window, doc: &Document, base: &str) {
    set_badge(doc, "health-badge", "", "syncing...");
    let url = format!("{base}/api/health");
    match fetch_json(window, "GET", &url, None).await {
        Ok((200, body)) => {
            if let Ok(parsed) = serde_json::from_str::<HealthResp>(&body) {
                let cls = if parsed.ok { "ok" } else { "err" };
                if let Some(dot) = doc.get_element_by_id("status-dot") {
                    dot.set_class_name(&format!("dot {cls}"));
                }
                set_badge(
                    doc,
                    "health-badge",
                    cls,
                    &format!("{} · {}", parsed.service, parsed.user),
                );
                set_text(doc, "tel-active", &parsed.active_runs.to_string());
                set_text(doc, "run-count", &parsed.run_count.to_string());
            }
        }
        Ok((code, _)) => {
            if let Some(dot) = doc.get_element_by_id("status-dot") {
                dot.set_class_name("dot err");
            }
            set_badge(doc, "health-badge", "err", &format!("HTTP {code}"));
        }
        Err(_) => {
            if let Some(dot) = doc.get_element_by_id("status-dot") {
                dot.set_class_name("dot err");
            }
            set_badge(doc, "health-badge", "err", "tailscale unreachable");
        }
    }
}

async fn load_telemetry(window: &Window, doc: &Document, base: &str) {
    let url = format!("{base}/api/system");
    if let Ok((200, body)) = fetch_json(window, "GET", &url, None).await {
        if let Ok(s) = serde_json::from_str::<SystemStats>(&body) {
            let used_mb = s.mem_total_mb.saturating_sub(s.mem_available_mb);
            set_text(
                doc,
                "tel-ram",
                &format!("{}% ({:.1}/{:.1}GB)", s.mem_used_pct, used_mb as f64 / 1024.0, s.mem_total_mb as f64 / 1024.0),
            );
            set_text(doc, "tel-disk", if s.disk_summary.is_empty() { "--" } else { &s.disk_summary });
            set_text(doc, "tel-db", &format!("{} KB", s.db_size_kb));
            set_text(doc, "tel-active", &s.active_runs.to_string());
        }
    }
}

async fn load_settings(window: &Window, doc: &Document, base: &str) {
    set_text(doc, "settings-status", "Loading from Pixel 7 Pro...");
    let url = format!("{base}/api/settings");
    match fetch_json(window, "GET", &url, None).await {
        Ok((200, body)) => {
            if let Ok(s) = serde_json::from_str::<PublicSettings>(&body) {
                if let Some(sel) = doc
                    .get_element_by_id("set-default-provider")
                    .and_then(|e| e.dyn_into::<HtmlSelectElement>().ok())
                {
                    sel.set_value(&s.default_provider);
                }
                if let Some(i) = get_input(doc, "set-default-model") {
                    i.set_value(&s.default_model);
                }
                if let Some(ta) = doc
                    .get_element_by_id("set-system-prompt")
                    .and_then(|e| e.dyn_into::<HtmlTextAreaElement>().ok())
                {
                    ta.set_value(&s.system_prompt);
                }
                if let Some(i) = get_input(doc, "set-openai-base") {
                    i.set_value(&s.openai_base_url);
                }
                for key_id in ["set-key-anthropic", "set-key-openai", "set-key-gemini"] {
                    if let Some(i) = get_input(doc, key_id) {
                        i.set_value("");
                    }
                }
                set_key_badge(doc, "key-badge-anthropic", s.has_anthropic_key);
                set_key_badge(doc, "key-badge-openai", s.has_openai_key);
                set_key_badge(doc, "key-badge-gemini", s.has_gemini_key);
                set_text(doc, "settings-status", "Keys are saved exclusively on your phone's SQLite DB.");
            }
        }
        Ok((code, body)) => set_text(doc, "settings-status", &format!("HTTP {code}: {body}")),
        Err(e) => set_text(doc, "settings-status", &e),
    }
}

fn set_key_badge(doc: &Document, id: &str, has: bool) {
    if has {
        set_badge(doc, id, "ok", "configured");
    } else {
        set_badge(doc, id, "", "unset");
    }
}

async fn save_settings(window: &Window, doc: &Document, base: &str) {
    set_text(doc, "settings-status", "Saving to Pixel 7 Pro...");
    let non_empty = |id: &str| -> Option<String> {
        let v = get_input(doc, id)?.value();
        let t = v.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    };
    let sys_prompt = doc
        .get_element_by_id("set-system-prompt")
        .and_then(|e| e.dyn_into::<HtmlTextAreaElement>().ok())
        .map(|ta| ta.value());

    let patch = SettingsPatch {
        default_provider: Some(get_select_val(doc, "set-default-provider")),
        default_model: get_input(doc, "set-default-model").map(|i| i.value()),
        system_prompt: sys_prompt,
        openai_base_url: get_input(doc, "set-openai-base").map(|i| i.value()),
        anthropic_api_key: non_empty("set-key-anthropic"),
        openai_api_key: non_empty("set-key-openai"),
        gemini_api_key: non_empty("set-key-gemini"),
    };

    let payload = serde_json::to_string(&patch).unwrap_or_default();
    let url = format!("{base}/api/settings");
    match fetch_json(window, "PUT", &url, Some(payload)).await {
        Ok((200, body)) => {
            if let Ok(s) = serde_json::from_str::<PublicSettings>(&body) {
                set_key_badge(doc, "key-badge-anthropic", s.has_anthropic_key);
                set_key_badge(doc, "key-badge-openai", s.has_openai_key);
                set_key_badge(doc, "key-badge-gemini", s.has_gemini_key);
                for key_id in ["set-key-anthropic", "set-key-openai", "set-key-gemini"] {
                    if let Some(i) = get_input(doc, key_id) {
                        i.set_value("");
                    }
                }
            }
            set_text(doc, "settings-status", "Saved to Pixel 7 Pro SQLite!");
        }
        Ok((code, body)) => set_text(doc, "settings-status", &format!("HTTP {code}: {body}")),
        Err(e) => set_text(doc, "settings-status", &e),
    }
}

async fn load_runs(
    window: &Window,
    doc: &Document,
    base: &str,
    state: &Rc<RefCell<PortalState>>,
) {
    let q = get_input(doc, "search-input")
        .map(|i| i.value().trim().to_string())
        .unwrap_or_default();
    let url = if q.is_empty() {
        format!("{base}/api/runs")
    } else {
        format!("{base}/api/runs?q={}", js_sys::encode_uri_component(&q))
    };

    let container = match doc.get_element_by_id("runs-list") {
        Some(el) => el,
        None => return,
    };

    match fetch_json(window, "GET", &url, None).await {
        Ok((200, body)) => {
            let runs: Vec<Run> = serde_json::from_str(&body).unwrap_or_default();
            set_text(doc, "run-count", &runs.len().to_string());
            render_runs_list(window, doc, base, &container, &runs, state);
        }
        Ok((code, body)) => {
            container.set_inner_html(&format!(
                "<div class='empty'>HTTP {code}: {}</div>",
                escape_html(&body)
            ));
        }
        Err(err) => {
            container.set_inner_html(&format!("<div class='empty'>{}</div>", escape_html(&err)));
        }
    }
}

fn format_duration(ms: i64) -> String {
    if ms <= 0 {
        return String::new();
    }
    if ms < 1000 {
        format!("{ms}ms")
    } else {
        format!("{:.1}s", ms as f64 / 1000.0)
    }
}

fn render_runs_list(
    window: &Window,
    doc: &Document,
    base: &str,
    container: &Element,
    runs: &[Run],
    state: &Rc<RefCell<PortalState>>,
) {
    container.set_inner_html("");
    if runs.is_empty() {
        container.set_inner_html("<div class='empty'>No matching runs.</div>");
        return;
    }

    let selected_id = state.borrow().selected_run_id.clone();

    for run in runs {
        let Ok(card) = doc.create_element("div") else { continue; };
        let active_cls = if selected_id.as_deref() == Some(run.id.as_str()) {
            "run-item active"
        } else {
            "run-item"
        };
        card.set_class_name(active_cls);

        let Ok(top) = doc.create_element("div") else { continue; };
        top.set_class_name("run-top");

        if let Ok(meta) = doc.create_element("div") {
            meta.set_class_name("run-meta");
            if let Ok(p_badge) = doc.create_element("span") {
                p_badge.set_class_name("badge meta");
                let label = if run.provider.is_empty() { &run.mode } else { &run.provider };
                p_badge.set_text_content(Some(label));
                let _ = meta.append_child(&p_badge);
            }
            if let Ok(ts_span) = doc.create_element("span") {
                let short_ts = run.created_at.get(11..19).unwrap_or("");
                let dur = format_duration(run.duration_ms);
                let txt = if dur.is_empty() {
                    short_ts.to_string()
                } else {
                    format!("{short_ts} · {dur}")
                };
                ts_span.set_text_content(Some(&txt));
                let _ = meta.append_child(&ts_span);
            }
            let _ = top.append_child(&meta);
        }

        if let Ok(right_box) = doc.create_element("div") {
            let _ = right_box.set_attribute("style", "display:flex;align-items:center;gap:0.25rem;");
            if let Ok(badge) = doc.create_element("span") {
                badge.set_class_name(&format!("badge {}", run.status));
                badge.set_text_content(Some(&run.status));
                let _ = right_box.append_child(&badge);
            }

            // Re-run button
            if let Ok(rerun_btn) = doc.create_element("button") {
                rerun_btn.set_class_name("icon-btn");
                rerun_btn.set_text_content(Some("↻"));
                let _ = rerun_btn.set_attribute("title", "Re-run prompt");
                let r_prompt = run.prompt.clone();
                let r_provider = if run.mode == "shell" { "shell".to_string() } else { run.provider.clone() };
                let r_model = run.model.clone();
                let doc_r = doc.clone();
                let cb = Closure::<dyn FnMut(Event)>::new(move |ev: Event| {
                    ev.stop_propagation();
                    if let Some(sel) = doc_r
                        .get_element_by_id("provider-select")
                        .and_then(|e| e.dyn_into::<HtmlSelectElement>().ok())
                    {
                        if !r_provider.is_empty() {
                            sel.set_value(&r_provider);
                            update_model_placeholder(&doc_r);
                        }
                    }
                    if let Some(m) = get_input(&doc_r, "model-input") {
                        if r_provider != "shell" && r_provider != "echo" {
                            m.set_value(&r_model);
                        }
                    }
                    if let Some(ta) = doc_r
                        .get_element_by_id("prompt-input")
                        .and_then(|e| e.dyn_into::<HtmlTextAreaElement>().ok())
                    {
                        ta.set_value(&r_prompt);
                        let _ = ta.focus();
                    }
                });
                let _ = rerun_btn.add_event_listener_with_callback("click", cb.as_ref().unchecked_ref());
                cb.forget();
                let _ = right_box.append_child(&rerun_btn);
            }

            // Delete button
            if let Ok(del_btn) = doc.create_element("button") {
                del_btn.set_class_name("icon-btn del");
                del_btn.set_text_content(Some("✕"));
                let _ = del_btn.set_attribute("title", "Delete run");
                let run_id_del = run.id.clone();
                let window_d = window.clone();
                let doc_d = doc.clone();
                let base_d = base.to_string();
                let state_d = state.clone();
                let cb = Closure::<dyn FnMut(Event)>::new(move |ev: Event| {
                    ev.stop_propagation();
                    let run_id = run_id_del.clone();
                    let window = window_d.clone();
                    let doc = doc_d.clone();
                    let base = base_d.clone();
                    let state = state_d.clone();
                    spawn_local(async move {
                        let url = format!("{base}/api/runs/{run_id}");
                        let _ = fetch_json(&window, "DELETE", &url, None).await;
                        sync_all(&window, &doc, &base, &state).await;
                    });
                });
                let _ = del_btn.add_event_listener_with_callback("click", cb.as_ref().unchecked_ref());
                cb.forget();
                let _ = right_box.append_child(&del_btn);
            }

            let _ = top.append_child(&right_box);
        }
        let _ = card.append_child(&top);

        if let Ok(prompt_el) = doc.create_element("div") {
            prompt_el.set_class_name("run-prompt");
            prompt_el.set_text_content(Some(&run.prompt));
            let _ = card.append_child(&prompt_el);
        }

        let run_id_click = run.id.clone();
        let window_c = window.clone();
        let doc_c = doc.clone();
        let base_c = base.to_string();
        let state_c = state.clone();
        let cb = Closure::<dyn FnMut()>::new(move || {
            open_run_stream(&window_c, &doc_c, &base_c, &run_id_click, &state_c);
        });
        let _ = card.add_event_listener_with_callback("click", cb.as_ref().unchecked_ref());
        cb.forget();

        let _ = container.append_child(&card);
    }
}

async fn submit_run(
    window: &Window,
    doc: &Document,
    base: &str,
    state: &Rc<RefCell<PortalState>>,
) {
    let prompt_el: Option<HtmlTextAreaElement> = doc
        .get_element_by_id("prompt-input")
        .and_then(|e: Element| e.dyn_into().ok());
    let prompt = prompt_el
        .as_ref()
        .map(|el| el.value().trim().to_string())
        .unwrap_or_default();
    if prompt.is_empty() {
        return;
    }

    let selected = get_select_val(doc, "provider-select");
    let (mode, provider) = if selected == "shell" || prompt.starts_with("/sh ") {
        ("shell".to_string(), "shell".to_string())
    } else {
        ("llm".to_string(), selected)
    };
    let model = get_input(doc, "model-input")
        .map(|i| i.value().trim().to_string())
        .unwrap_or_default();

    let payload = serde_json::to_string(&CreateRunBody {
        prompt,
        mode,
        provider,
        model,
    })
    .unwrap_or_default();

    let url = format!("{base}/api/runs");
    match fetch_json(window, "POST", &url, Some(payload)).await {
        Ok((200..=299, body)) => {
            if let Some(el) = prompt_el {
                el.set_value("");
            }
            if let Ok(created) = serde_json::from_str::<Run>(&body) {
                open_run_stream(window, doc, base, &created.id, state);
            }
            sync_all(window, doc, base, state).await;
        }
        Ok((code, body)) => {
            append_log_line(doc, "stderr", "", &format!("POST /api/runs HTTP {code}: {body}"));
        }
        Err(err) => {
            append_log_line(doc, "stderr", "", &err);
        }
    }
}

fn set_cancel_visible(doc: &Document, visible: bool) {
    if let Some(btn) = doc.get_element_by_id("btn-cancel") {
        if visible {
            let _ = btn.class_list().remove_1("hidden");
        } else {
            let _ = btn.class_list().add_1("hidden");
        }
    }
}

fn open_run_stream(
    window: &Window,
    doc: &Document,
    base: &str,
    run_id: &str,
    state: &Rc<RefCell<PortalState>>,
) {
    {
        let mut st = state.borrow_mut();
        if let Some(prev) = st.active_ws.take() {
            let _ = prev.close();
        }
        st.selected_run_id = Some(run_id.to_string());
        st.assembled_output.clear();
        st.raw_lines.clear();
    }

    set_text(doc, "console-title", &format!("Run · {run_id}"));
    if let Some(resp) = doc.get_element_by_id("response-card") {
        resp.set_text_content(Some(""));
        let _ = resp.class_list().add_1("hidden");
    }
    if let Some(log_el) = doc.get_element_by_id("log-stream") {
        log_el.set_inner_html("");
    }
    set_cancel_visible(doc, false);
    set_badge(doc, "ws-badge", "running", "connecting wss...");

    let ws_base = if let Some(rest) = base.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = base.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        base.to_string()
    };
    let ws_url = format!("{ws_base}/api/runs/{run_id}/ws");

    let ws = match WebSocket::new(&ws_url) {
        Ok(s) => s,
        Err(e) => {
            set_badge(doc, "ws-badge", "err", "ws error");
            append_log_line(doc, "stderr", "", &format!("WebSocket init failed: {e:?}"));
            return;
        }
    };

    {
        let doc = doc.clone();
        let cb = Closure::<dyn FnMut()>::new(move || {
            set_badge(&doc, "ws-badge", "ok", "streaming");
        });
        ws.set_onopen(Some(cb.as_ref().unchecked_ref()));
        cb.forget();
    }

    {
        let window = window.clone();
        let doc = doc.clone();
        let base = base.to_string();
        let state = state.clone();
        let cb = Closure::<dyn FnMut(MessageEvent)>::new(move |ev: MessageEvent| {
            let Some(txt) = ev.data().as_string() else { return; };
            if let Ok(parsed) = serde_json::from_str::<StreamEvent>(&txt) {
                match parsed.ev_type.as_str() {
                    "log" => {
                        if parsed.stream == "token" {
                            state.borrow_mut().assembled_output.push_str(&parsed.line);
                            if let Some(card) = doc.get_element_by_id("response-card") {
                                let _ = card.class_list().remove_1("hidden");
                                card.set_text_content(Some(&state.borrow().assembled_output));
                            }
                            scroll_output_bottom(&doc);
                        } else {
                            if parsed.stream == "stdout" || parsed.stream == "stderr" {
                                state.borrow_mut().raw_lines.push(parsed.line.clone());
                            }
                            let ts_short = parsed.ts.get(11..19).unwrap_or("");
                            append_log_line(&doc, &parsed.stream, ts_short, &parsed.line);
                        }
                    }
                    "status" => {
                        let active = parsed.status == "running" || parsed.status == "queued";
                        set_cancel_visible(&doc, active);
                        let label = if parsed.duration_ms > 0 {
                            format!("{} · {}", parsed.status, format_duration(parsed.duration_ms))
                        } else {
                            parsed.status.clone()
                        };
                        set_badge(&doc, "ws-badge", &parsed.status, &label);
                        if !parsed.error.is_empty() && parsed.status != "cancelled" {
                            append_log_line(&doc, "stderr", "", &format!("Error: {}", parsed.error));
                        }
                        let w = window.clone();
                        let d = doc.clone();
                        let b = base.clone();
                        let st = state.clone();
                        spawn_local(async move {
                            load_runs(&w, &d, &b, &st).await;
                            load_telemetry(&w, &d, &b).await;
                        });
                    }
                    _ => {}
                }
            }
        });
        ws.set_onmessage(Some(cb.as_ref().unchecked_ref()));
        cb.forget();
    }

    {
        let doc = doc.clone();
        let cb = Closure::<dyn FnMut(ErrorEvent)>::new(move |_ev: ErrorEvent| {
            set_badge(&doc, "ws-badge", "err", "stream error");
            set_cancel_visible(&doc, false);
        });
        ws.set_onerror(Some(cb.as_ref().unchecked_ref()));
        cb.forget();
    }

    {
        let doc = doc.clone();
        let cb = Closure::<dyn FnMut(CloseEvent)>::new(move |ev: CloseEvent| {
            set_cancel_visible(&doc, false);
            if ev.code() != 1000 {
                set_badge(&doc, "ws-badge", "", "closed");
            }
        });
        ws.set_onclose(Some(cb.as_ref().unchecked_ref()));
        cb.forget();
    }

    state.borrow_mut().active_ws = Some(ws);
}

fn append_log_line(doc: &Document, stream: &str, ts: &str, line: &str) {
    let Some(container) = doc.get_element_by_id("log-stream") else { return; };
    let Ok(row) = doc.create_element("div") else { return; };
    row.set_class_name("log-line");

    if let Ok(ts_el) = doc.create_element("span") {
        ts_el.set_class_name("log-ts");
        ts_el.set_text_content(Some(if ts.is_empty() { "--:--:--" } else { ts }));
        let _ = row.append_child(&ts_el);
    }
    if let Ok(msg_el) = doc.create_element("span") {
        let cls = match stream {
            "stderr" => "log-stderr",
            "system" => "log-system",
            _ => "log-stdout",
        };
        msg_el.set_class_name(cls);
        msg_el.set_text_content(Some(line));
        let _ = row.append_child(&msg_el);
    }

    let _ = container.append_child(&row);
    scroll_output_bottom(doc);
}

fn scroll_output_bottom(doc: &Document) {
    if let Some(el) = doc
        .get_element_by_id("output-scroll")
        .and_then(|e| e.dyn_into::<HtmlElement>().ok())
    {
        el.set_scroll_top(el.scroll_height());
    }
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
