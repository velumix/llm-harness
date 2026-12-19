use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::{spawn_local, JsFuture};
use web_sys::{
    Document, Element, Headers, HtmlInputElement, HtmlTextAreaElement, Request, RequestInit,
    RequestMode, Response, Window,
};

const DEFAULT_BASE_URL: &str = "https://harness-phone.tail956e36.ts.net";
const STORAGE_KEY: &str = "llm_harness_daemon_url";

#[derive(Serialize)]
struct CreateRunBody {
    prompt: String,
}

#[derive(Deserialize, Serialize)]
struct HealthResp {
    ok: bool,
    user: String,
    service: String,
}

#[wasm_bindgen(start)]
pub fn start() -> Result<(), JsValue> {
    let window = web_sys::window().ok_or("no window")?;
    let doc = window.document().ok_or("no document")?;

    if let Some(saved) = get_storage(&window)
        .and_then(|s| s.get_item(STORAGE_KEY).ok().flatten())
        .filter(|v| !v.trim().is_empty())
    {
        if let Some(input) = get_input(&doc, "daemon-url") {
            input.set_value(&saved);
        }
    }

    wire_click(&doc, "btn-health", {
        let doc = doc.clone();
        let window = window.clone();
        move || {
            let doc = doc.clone();
            let window = window.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                check_health(&window, &doc, &base).await;
            });
        }
    })?;

    wire_click(&doc, "btn-refresh", {
        let doc = doc.clone();
        let window = window.clone();
        move || {
            let doc = doc.clone();
            let window = window.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                load_runs(&window, &doc, &base).await;
            });
        }
    })?;

    wire_click(&doc, "btn-run", {
        let doc = doc.clone();
        let window = window.clone();
        move || {
            let doc = doc.clone();
            let window = window.clone();
            spawn_local(async move {
                let base = read_and_save_base_url(&window, &doc);
                submit_run(&window, &doc, &base).await;
            });
        }
    })?;

    // Auto-check health & runs on page load
    spawn_local(async move {
        let base = read_and_save_base_url(&window, &doc);
        check_health(&window, &doc, &base).await;
        load_runs(&window, &doc, &base).await;
    });

    Ok(())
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

fn set_text(doc: &Document, id: &str, text: &str) {
    if let Some(el) = doc.get_element_by_id(id) {
        el.set_text_content(Some(text));
    }
}

fn set_badge(doc: &Document, cls: &str, text: &str) {
    if let Some(el) = doc.get_element_by_id("health-badge") {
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
        .map_err(|e| format!("network error (is Tailscale active on this device?): {e:?}"))?;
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
    set_badge(doc, "", "checking...");
    let url = format!("{base}/api/health");
    match fetch_json(window, "GET", &url, None).await {
        Ok((200, body)) => {
            if let Ok(parsed) = serde_json::from_str::<HealthResp>(&body) {
                set_badge(doc, "ok", &format!("ok · {}", parsed.user));
                let pretty = serde_json::to_string_pretty(&parsed).unwrap_or(body);
                set_text(doc, "health-out", &pretty);
            } else {
                set_badge(doc, "ok", "200 OK");
                set_text(doc, "health-out", &body);
            }
        }
        Ok((code, body)) => {
            set_badge(doc, "err", &format!("HTTP {code}"));
            set_text(doc, "health-out", &body);
        }
        Err(err) => {
            set_badge(doc, "err", "unreachable");
            set_text(doc, "health-out", &err);
        }
    }
}

async fn load_runs(window: &Window, doc: &Document, base: &str) {
    let url = format!("{base}/api/runs");
    match fetch_json(window, "GET", &url, None).await {
        Ok((200, body)) => {
            let pretty = serde_json::from_str::<serde_json::Value>(&body)
                .ok()
                .and_then(|v| serde_json::to_string_pretty(&v).ok())
                .unwrap_or(body);
            set_text(doc, "runs-out", &pretty);
        }
        Ok((code, body)) => {
            set_text(doc, "runs-out", &format!("HTTP {code}: {body}"));
        }
        Err(err) => {
            set_text(doc, "runs-out", &err);
        }
    }
}

async fn submit_run(window: &Window, doc: &Document, base: &str) {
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
        Ok((200..=299, _)) => {
            if let Some(el) = prompt_el {
                el.set_value("");
            }
            load_runs(window, doc, base).await;
        }
        Ok((code, body)) => {
            set_text(doc, "runs-out", &format!("POST HTTP {code}: {body}"));
        }
        Err(err) => {
            set_text(doc, "runs-out", &err);
        }
    }
}
