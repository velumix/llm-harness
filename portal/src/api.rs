use crate::types::{
    AntigravityAuthStatus, CreateRunBody, HealthResp, PluginDetail, PluginsListResponse,
    PublicSettings, Run, SettingsPatch, SystemStats, DEFAULT_BASE_URL, STORAGE_KEY_URL,
};
use serde::de::DeserializeOwned;
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::JsFuture;
use web_sys::{Headers, Request, RequestInit, RequestMode, Response};

pub fn load_saved_base_url() -> String {
    web_sys::window()
        .and_then(|w| w.local_storage().ok().flatten())
        .and_then(|s| s.get_item(STORAGE_KEY_URL).ok().flatten())
        .map(|v| v.trim().trim_end_matches('/').to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| DEFAULT_BASE_URL.to_string())
}

pub fn save_base_url(url: &str) -> String {
    let cleaned = url.trim().trim_end_matches('/').to_string();
    let final_url = if cleaned.is_empty() {
        DEFAULT_BASE_URL.to_string()
    } else {
        cleaned
    };
    if let Some(storage) = web_sys::window().and_then(|w| w.local_storage().ok().flatten()) {
        let _ = storage.set_item(STORAGE_KEY_URL, &final_url);
    }
    final_url
}

pub fn ws_url_for_run(base: &str, run_id: &str) -> String {
    let ws_base = if let Some(rest) = base.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = base.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        base.to_string()
    };
    format!("{ws_base}/api/runs/{run_id}/ws")
}

pub async fn fetch_raw(
    method: &str,
    url: &str,
    body: Option<String>,
) -> Result<(u16, String), String> {
    let window = web_sys::window().ok_or("no window")?;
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
        .map_err(|_| "Tailscale daemon unreachable (check Tailscale VPN)".to_string())?;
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

async fn fetch_json<T: DeserializeOwned>(
    method: &str,
    url: &str,
    body: Option<String>,
) -> Result<T, String> {
    let (status, text) = fetch_raw(method, url, body).await?;
    if !(200..300).contains(&status) {
        return Err(format!("HTTP {status}: {text}"));
    }
    serde_json::from_str::<T>(&text).map_err(|e| format!("JSON decode error: {e}"))
}

pub async fn get_health(base: &str) -> Result<HealthResp, String> {
    fetch_json("GET", &format!("{base}/api/health"), None).await
}

pub async fn get_system(base: &str) -> Result<SystemStats, String> {
    fetch_json("GET", &format!("{base}/api/system"), None).await
}

pub async fn get_runs(base: &str, query: &str) -> Result<Vec<Run>, String> {
    let q = query.trim();
    let url = if q.is_empty() {
        format!("{base}/api/runs")
    } else {
        format!("{base}/api/runs?q={}", js_sys::encode_uri_component(q))
    };
    fetch_json("GET", &url, None).await
}

pub async fn create_run(base: &str, body: CreateRunBody) -> Result<Run, String> {
    let payload = serde_json::to_string(&body).map_err(|e| e.to_string())?;
    fetch_json("POST", &format!("{base}/api/runs"), Some(payload)).await
}

pub async fn cancel_run(base: &str, id: &str) -> Result<(), String> {
    let _ = fetch_raw("POST", &format!("{base}/api/runs/{id}/cancel"), None).await?;
    Ok(())
}

pub async fn delete_run(base: &str, id: &str) -> Result<(), String> {
    let _ = fetch_raw("DELETE", &format!("{base}/api/runs/{id}"), None).await?;
    Ok(())
}

pub async fn get_settings(base: &str) -> Result<PublicSettings, String> {
    fetch_json("GET", &format!("{base}/api/settings"), None).await
}

pub async fn put_settings(base: &str, patch: SettingsPatch) -> Result<PublicSettings, String> {
    let payload = serde_json::to_string(&patch).map_err(|e| e.to_string())?;
    fetch_json("PUT", &format!("{base}/api/settings"), Some(payload)).await
}

pub async fn get_antigravity_status(base: &str) -> Result<AntigravityAuthStatus, String> {
    fetch_json("GET", &format!("{base}/api/auth/antigravity/status"), None).await
}

pub async fn start_antigravity_login(
    base: &str,
    mode: &str,
) -> Result<AntigravityAuthStatus, String> {
    let payload = serde_json::json!({ "mode": mode }).to_string();
    fetch_json(
        "POST",
        &format!("{base}/api/auth/antigravity/start"),
        Some(payload),
    )
    .await
}

pub async fn complete_antigravity_login(
    base: &str,
    code: &str,
) -> Result<AntigravityAuthStatus, String> {
    let payload = serde_json::json!({ "code": code }).to_string();
    fetch_json(
        "POST",
        &format!("{base}/api/auth/antigravity/complete"),
        Some(payload),
    )
    .await
}

pub async fn cancel_antigravity_login(base: &str) -> Result<AntigravityAuthStatus, String> {
    let (status, text) =
        fetch_raw("POST", &format!("{base}/api/auth/antigravity/cancel"), None).await?;
    if !(200..300).contains(&status) {
        return Err(format!("HTTP {status}: {text}"));
    }
    if text.trim().is_empty() {
        return Ok(AntigravityAuthStatus::default());
    }
    serde_json::from_str::<AntigravityAuthStatus>(&text)
        .map_err(|e| format!("JSON decode error: {e}"))
}

pub async fn logout_antigravity(base: &str) -> Result<AntigravityAuthStatus, String> {
    fetch_json("POST", &format!("{base}/api/auth/antigravity/logout"), None).await
}

pub async fn list_plugins(base: &str) -> Result<PluginsListResponse, String> {
    fetch_json("GET", &format!("{base}/api/plugins"), None).await
}

pub async fn get_plugin(base: &str, name: &str) -> Result<PluginDetail, String> {
    fetch_json("GET", &format!("{base}/api/plugins/{name}"), None).await
}

pub async fn save_plugin(base: &str, name: &str, detail: &PluginDetail) -> Result<PluginDetail, String> {
    let payload = serde_json::to_string(detail).map_err(|e| e.to_string())?;
    fetch_json("PUT", &format!("{base}/api/plugins/{name}"), Some(payload)).await
}

pub async fn delete_plugin(base: &str, name: &str) -> Result<(), String> {
    let _ = fetch_raw("DELETE", &format!("{base}/api/plugins/{name}"), None).await?;
    Ok(())
}

pub async fn run_plugin(
    base: &str,
    name: &str,
    args: &serde_json::Map<String, serde_json::Value>,
) -> Result<Run, String> {
    let payload = serde_json::json!({ "args": args }).to_string();
    fetch_json("POST", &format!("{base}/api/plugins/{name}/run"), Some(payload)).await
}

pub fn copy_to_clipboard(text: &str) {
    if let Some(w) = web_sys::window() {
        let clip = w.navigator().clipboard();
        let _ = clip.write_text(text);
    }
}
