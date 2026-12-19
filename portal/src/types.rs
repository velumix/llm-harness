use serde::{Deserialize, Serialize};

pub const DEFAULT_BASE_URL: &str = "https://harness-phone.tail956e36.ts.net";
pub const STORAGE_KEY_URL: &str = "llm_harness_daemon_url";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum WorkspaceView {
    MissionControl, // Split LLM Scratchpad + Live Terminal + Queue Sidebar
    ScratchpadOnly, // Full-height LLM Scratchpad
    TerminalOnly,   // Full-height Termux Terminal
    Plugins,        // Python Plugin Studio (run forms + live editor)
    Telemetry,      // Full Pixel 7 Pro hardware & daemon diagnostics
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum StatusFilter {
    All,
    Active,
    Done,
    Failed,
}

#[derive(Clone, Serialize)]
pub struct CreateRunBody {
    pub prompt: String,
    pub mode: String,
    pub provider: String,
    pub model: String,
}

#[allow(dead_code)]
#[derive(Clone, Default, Deserialize)]
pub struct HealthResp {
    pub ok: bool,
    pub user: String,
    pub service: String,
    #[serde(default)]
    pub db_ok: bool,
    #[serde(default)]
    pub run_count: usize,
    #[serde(default)]
    pub active_runs: usize,
}

#[derive(Clone, Default, Deserialize)]
pub struct SystemStats {
    #[serde(default)]
    pub service: String,
    #[serde(default)]
    pub arch: String,
    #[serde(default)]
    pub os: String,
    #[serde(default)]
    pub kernel: String,
    #[serde(default)]
    pub daemon_uptime_secs: i64,
    #[serde(default)]
    pub mem_total_mb: u64,
    #[serde(default)]
    pub mem_available_mb: u64,
    #[serde(default)]
    pub mem_used_pct: f64,
    #[serde(default)]
    pub disk_summary: String,
    #[serde(default)]
    pub db_size_kb: i64,
    #[serde(default)]
    pub run_count: usize,
    #[serde(default)]
    pub active_runs: usize,
    #[serde(default)]
    pub goroutines: usize,
    #[serde(default)]
    pub go_heap_mb: f64,
}

#[derive(Clone, Default, Deserialize)]
pub struct AntigravityAuthStatus {
    #[serde(default)]
    pub installed: bool,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub signed_in: bool,
    #[serde(default)]
    pub status_text: String,
    #[serde(default)]
    pub login_pending: bool,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub auth_url: String,
    #[serde(default)]
    pub callback_port: u16,
    #[serde(default)]
    pub models: Vec<String>,
}

#[derive(Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginArg {
    pub name: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub r#type: String,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub default: String,
    #[serde(default)]
    pub placeholder: String,
}

#[derive(Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginManifest {
    pub name: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub entrypoint: String,
    #[serde(default)]
    pub output_mode: String,
    #[serde(default)]
    pub args: Vec<PluginArg>,
    #[serde(default)]
    pub has_venv: bool,
}

#[derive(Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginDetail {
    pub manifest: PluginManifest,
    pub code: String,
}

#[derive(Clone, Default, Deserialize)]
pub struct PluginsListResponse {
    #[serde(default)]
    pub python_installed: bool,
    #[serde(default)]
    pub python_version: String,
    #[serde(default)]
    pub plugins_dir: String,
    #[serde(default)]
    pub plugins: Vec<PluginManifest>,
}

#[derive(Clone, Default, Deserialize)]
pub struct PublicSettings {
    #[serde(default)]
    pub default_provider: String,
    #[serde(default)]
    pub default_model: String,
    #[serde(default)]
    pub system_prompt: String,
    #[serde(default)]
    pub openai_base_url: String,
    #[serde(default)]
    pub has_anthropic_key: bool,
    #[serde(default)]
    pub has_openai_key: bool,
    #[serde(default)]
    pub has_gemini_key: bool,
}

#[derive(Clone, Serialize)]
pub struct SettingsPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub openai_base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anthropic_api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub openai_api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gemini_api_key: Option<String>,
}

#[derive(Clone, PartialEq, Eq, Deserialize)]
pub struct Run {
    pub id: String,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub model: String,
    pub status: String,
    pub prompt: String,
    #[serde(default)]
    pub output: String,
    #[serde(default)]
    pub error: String,
    #[serde(default)]
    pub duration_ms: i64,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Clone, PartialEq, Eq)]
pub struct TerminalLine {
    pub seq: i64,
    pub ts: String,
    pub stream: String,
    pub text: String,
}

#[derive(Deserialize)]
pub struct StreamEvent {
    #[serde(rename = "type")]
    pub ev_type: String,
    #[serde(default)]
    pub seq: i64,
    #[serde(default)]
    pub ts: String,
    #[serde(default)]
    pub stream: String,
    #[serde(default)]
    pub line: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub error: String,
    #[serde(default)]
    pub duration_ms: i64,
}

pub fn format_duration(ms: i64) -> String {
    if ms <= 0 {
        return String::new();
    }
    if ms < 1000 {
        format!("{ms}ms")
    } else if ms < 60_000 {
        format!("{:.1}s", ms as f64 / 1000.0)
    } else {
        let mins = ms / 60_000;
        let secs = (ms % 60_000) / 1000;
        format!("{mins}m {secs}s")
    }
}

pub fn format_uptime(secs: i64) -> String {
    if secs < 60 {
        format!("{secs}s")
    } else if secs < 3600 {
        format!("{}m {}s", secs / 60, secs % 60)
    } else if secs < 86400 {
        format!("{}h {}m", secs / 3600, (secs % 3600) / 60)
    } else {
        format!("{}d {}h", secs / 86400, (secs % 86400) / 3600)
    }
}

pub fn short_time(iso: &str) -> String {
    iso.get(11..19).unwrap_or("--:--:--").to_string()
}
