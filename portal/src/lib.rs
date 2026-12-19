use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::rc::Rc;
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::{spawn_local, JsFuture};
use web_sys::{
    CloseEvent, Document, Element, ErrorEvent, Headers, HtmlElement, HtmlInputElement,
    HtmlTextAreaElement, KeyboardEvent, MessageEvent, Request, RequestInit, RequestMode, Response,
    WebSocket, Window,
};

const DEFAULT_BASE_URL: &str = "https://harness-phone.tail956e36.ts.net";
const STORAGE_KEY: &str = "llm_harness_daemon_url";

#[derive(Serialize)]
struct CreateRunBody {
    prompt: String,
}

#[derive(Deserialize)]
struct HealthResp {
    ok: bool,
    user: String,
    service: String,
    #[serde(default)]
    run_count: usize,
}

#[derive(Clone, Deserialize)]
struct Run {
    id: String,
    status: String,
    prompt: String,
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
}

#[derive(Default)]
struct PortalState {
    selected_run_id: Option<String>,
    active_ws: Option<WebSocket>,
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
                check_health(&window, &doc, &base).await;
                load_runs(&window, &doc, &base, &state).await;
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

    // Quick sample chips
    wire_chip(&doc, "chip-sys", "/sh uname -a && uptime && df -h /data")?;
    wire_chip(
        &doc,
        "chip-hello",
        "Summarize server health & verify live WSS log streaming",
    )?;

    // Ctrl+Enter submits prompt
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

    // Initial load
    spawn_local(async move {
        let base = read_and_save_base_url(&window, &doc);
        check_health(&window, &doc, &base).await;
        load_runs(&window, &doc, &base, &state).await;
    });

    Ok(())
}

fn wire_chip(doc: &Document, id: &str, text: &'static str) -> Result<(), JsValue> {
    let doc_c = doc.clone();
    wire_click(doc, id, move || {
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
    set_badge(doc, "health-badge", "", "checking...");
    let url = format!("{base}/api/health");
    match fetch_json(window, "GET", &url, None).await {
        Ok((200, body)) => {
            if let Ok(parsed) = serde_json::from_str::<HealthResp>(&body) {
                let cls = if parsed.ok { "ok" } else { "err" };
                set_badge(
                    doc,
                    "health-badge",
                    cls,
                    &format!("{} · {} ({} runs)", parsed.service, parsed.user, parsed.run_count),
                );
            } else {
                set_badge(doc, "health-badge", "ok", "connected");
            }
        }
        Ok((code, _)) => set_badge(doc, "health-badge", "err", &format!("HTTP {code}")),
        Err(_) => set_badge(doc, "health-badge", "err", "tailscale unreachable"),
    }
}

async fn load_runs(
    window: &Window,
    doc: &Document,
    base: &str,
    state: &Rc<RefCell<PortalState>>,
) {
    let url = format!("{base}/api/runs");
    let container = match doc.get_element_by_id("runs-list") {
        Some(el) => el,
        None => return,
    };

    match fetch_json(window, "GET", &url, None).await {
        Ok((200, body)) => {
            let runs: Vec<Run> = serde_json::from_str(&body).unwrap_or_default();
            if let Some(cnt) = doc.get_element_by_id("run-count") {
                cnt.set_text_content(Some(&runs.len().to_string()));
            }
            render_runs_list(window, doc, base, &container, &runs, state);
        }
        Ok((code, body)) => {
            container.set_inner_html(&format!(
                "<div class='empty'>HTTP {code}: {}</div>",
                escape_html(&body)
            ));
        }
        Err(err) => {
            container.set_inner_html(&format!(
                "<div class='empty'>{}</div>",
                escape_html(&err)
            ));
        }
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
        container.set_inner_html("<div class='empty'>No runs yet. Queue one above!</div>");
        return;
    }

    let selected_id = state.borrow().selected_run_id.clone();

    for run in runs {
        let Ok(card) = doc.create_element("div") else {
            continue;
        };
        let active_cls = if selected_id.as_deref() == Some(run.id.as_str()) {
            "run-item active"
        } else {
            "run-item"
        };
        card.set_class_name(active_cls);

        let Ok(top) = doc.create_element("div") else {
            continue;
        };
        top.set_class_name("run-top");

        if let Ok(id_span) = doc.create_element("span") {
            id_span.set_class_name("run-id");
            let short_ts = run.created_at.get(11..19).unwrap_or(&run.id);
            id_span.set_text_content(Some(&format!("{} · {}", short_ts, run.id)));
            let _ = top.append_child(&id_span);
        }

        if let Ok(right_box) = doc.create_element("div") {
            let _ = right_box.set_attribute("style", "display:flex;align-items:center;gap:0.35rem;");
            if let Ok(badge) = doc.create_element("span") {
                let badge_cls = match run.status.as_str() {
                    "done" => "ok",
                    "failed" => "failed",
                    "running" => "running",
                    _ => "queued",
                };
                badge.set_class_name(&format!("badge {badge_cls}"));
                badge.set_text_content(Some(&run.status));
                let _ = right_box.append_child(&badge);
            }
            if let Ok(del_btn) = doc.create_element("button") {
                del_btn.set_class_name("danger");
                del_btn.set_text_content(Some("✕"));
                let run_id_del = run.id.clone();
                let window_d = window.clone();
                let doc_d = doc.clone();
                let base_d = base.to_string();
                let state_d = state.clone();
                let cb = Closure::<dyn FnMut(web_sys::Event)>::new(move |ev: web_sys::Event| {
                    ev.stop_propagation();
                    let run_id = run_id_del.clone();
                    let window = window_d.clone();
                    let doc = doc_d.clone();
                    let base = base_d.clone();
                    let state = state_d.clone();
                    spawn_local(async move {
                        let url = format!("{base}/api/runs/{run_id}");
                        let _ = fetch_json(&window, "DELETE", &url, None).await;
                        check_health(&window, &doc, &base).await;
                        load_runs(&window, &doc, &base, &state).await;
                    });
                });
                let _ = del_btn
                    .add_event_listener_with_callback("click", cb.as_ref().unchecked_ref());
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

    let payload = serde_json::to_string(&CreateRunBody { prompt }).unwrap_or_default();
    let url = format!("{base}/api/runs");
    match fetch_json(window, "POST", &url, Some(payload)).await {
        Ok((200..=299, body)) => {
            if let Some(el) = prompt_el {
                el.set_value("");
            }
            if let Ok(created) = serde_json::from_str::<Run>(&body) {
                open_run_stream(window, doc, base, &created.id, state);
            }
            check_health(window, doc, base).await;
            load_runs(window, doc, base, state).await;
        }
        Ok((code, body)) => {
            append_log_line(doc, "stderr", "", &format!("POST /api/runs HTTP {code}: {body}"));
        }
        Err(err) => {
            append_log_line(doc, "stderr", "", &err);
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
    // Close any previous socket
    if let Some(prev) = state.borrow_mut().active_ws.take() {
        let _ = prev.close();
    }
    state.borrow_mut().selected_run_id = Some(run_id.to_string());

    if let Some(title) = doc.get_element_by_id("console-title") {
        title.set_text_content(Some(&format!("Live Stream · {run_id}")));
    }
    if let Some(log_el) = doc.get_element_by_id("log-stream") {
        log_el.set_inner_html("");
    }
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

    // onopen
    {
        let doc = doc.clone();
        let cb = Closure::<dyn FnMut()>::new(move || {
            set_badge(&doc, "ws-badge", "ok", "streaming");
        });
        ws.set_onopen(Some(cb.as_ref().unchecked_ref()));
        cb.forget();
    }

    // onmessage
    {
        let window = window.clone();
        let doc = doc.clone();
        let base = base.to_string();
        let state = state.clone();
        let cb = Closure::<dyn FnMut(MessageEvent)>::new(move |ev: MessageEvent| {
            let Some(txt) = ev.data().as_string() else {
                return;
            };
            if let Ok(parsed) = serde_json::from_str::<StreamEvent>(&txt) {
                match parsed.ev_type.as_str() {
                    "log" => {
                        let ts_short = parsed.ts.get(11..19).unwrap_or("");
                        append_log_line(&doc, &parsed.stream, ts_short, &parsed.line);
                    }
                    "status" => {
                        let cls = match parsed.status.as_str() {
                            "done" => "ok",
                            "failed" => "failed",
                            _ => "running",
                        };
                        set_badge(&doc, "ws-badge", cls, &parsed.status);
                        if !parsed.error.is_empty() {
                            append_log_line(&doc, "stderr", "", &format!("Error: {}", parsed.error));
                        }
                        let w = window.clone();
                        let d = doc.clone();
                        let b = base.clone();
                        let st = state.clone();
                        spawn_local(async move {
                            load_runs(&w, &d, &b, &st).await;
                        });
                    }
                    _ => {}
                }
            }
        });
        ws.set_onmessage(Some(cb.as_ref().unchecked_ref()));
        cb.forget();
    }

    // onerror
    {
        let doc = doc.clone();
        let cb = Closure::<dyn FnMut(ErrorEvent)>::new(move |_ev: ErrorEvent| {
            set_badge(&doc, "ws-badge", "err", "stream error");
        });
        ws.set_onerror(Some(cb.as_ref().unchecked_ref()));
        cb.forget();
    }

    // onclose
    {
        let doc = doc.clone();
        let cb = Closure::<dyn FnMut(CloseEvent)>::new(move |ev: CloseEvent| {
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
    let Some(container) = doc.get_element_by_id("log-stream") else {
        return;
    };
    let Ok(row) = doc.create_element("div") else {
        return;
    };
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
    if let Ok(html_el) = container.dyn_into::<HtmlElement>() {
        html_el.set_scroll_top(html_el.scroll_height());
    }
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
