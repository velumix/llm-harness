use crate::api;
use crate::types::{
    AntigravityAuthStatus, CreateRunBody, HealthResp, PluginsListResponse, PublicSettings, Run,
    StatusFilter, StreamEvent, SystemStats, TerminalLine, WorkspaceView, short_time,
};
use leptos::prelude::*;
use std::cell::RefCell;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::spawn_local;
use web_sys::{CloseEvent, ErrorEvent, MessageEvent, WebSocket};

thread_local! {
    static ACTIVE_WS: RefCell<Option<WebSocket>> = const { RefCell::new(None) };
    static AUTH_POLL_GEN: RefCell<u64> = const { RefCell::new(0) };
}

fn next_auth_poll_gen() -> u64 {
    AUTH_POLL_GEN.with(|cell| {
        let mut g = cell.borrow_mut();
        *g = g.wrapping_add(1);
        *g
    })
}

fn current_auth_poll_gen() -> u64 {
    AUTH_POLL_GEN.with(|cell| *cell.borrow())
}

#[derive(Clone, Copy)]
pub struct AppState {
    pub base_url: RwSignal<String>,
    pub view: RwSignal<WorkspaceView>,
    pub sidebar_open: RwSignal<bool>,
    pub settings_open: RwSignal<bool>,
    pub palette_open: RwSignal<bool>,
    pub auth_modal_open: RwSignal<bool>,
    pub auth_modal_busy: RwSignal<bool>,
    pub auth_modal_error: RwSignal<Option<String>>,

    pub health: RwSignal<Option<HealthResp>>,
    pub health_err: RwSignal<Option<String>>,
    pub stats: RwSignal<SystemStats>,
    pub settings: RwSignal<PublicSettings>,
    pub antigravity_auth: RwSignal<AntigravityAuthStatus>,
    pub plugins_info: RwSignal<PluginsListResponse>,

    pub runs: RwSignal<Vec<Run>>,
    pub search_query: RwSignal<String>,
    pub status_filter: RwSignal<StatusFilter>,
    pub selected_run_id: RwSignal<Option<String>>,

    pub ws_status: RwSignal<String>,
    pub ws_duration_ms: RwSignal<i64>,
    pub stream_output: RwSignal<String>,
    pub terminal_lines: RwSignal<Vec<TerminalLine>>,

    pub composer_provider: RwSignal<String>,
    pub composer_model: RwSignal<String>,
    pub composer_prompt: RwSignal<String>,
    pub terminal_cmd: RwSignal<String>,

    pub toast: RwSignal<Option<String>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            base_url: RwSignal::new(api::load_saved_base_url()),
            view: RwSignal::new(WorkspaceView::MissionControl),
            sidebar_open: RwSignal::new(true),
            settings_open: RwSignal::new(false),
            palette_open: RwSignal::new(false),
            auth_modal_open: RwSignal::new(false),
            auth_modal_busy: RwSignal::new(false),
            auth_modal_error: RwSignal::new(None),

            health: RwSignal::new(None),
            health_err: RwSignal::new(None),
            stats: RwSignal::new(SystemStats::default()),
            settings: RwSignal::new(PublicSettings::default()),
            antigravity_auth: RwSignal::new(AntigravityAuthStatus::default()),
            plugins_info: RwSignal::new(PluginsListResponse::default()),

            runs: RwSignal::new(Vec::new()),
            search_query: RwSignal::new(String::new()),
            status_filter: RwSignal::new(StatusFilter::All),
            selected_run_id: RwSignal::new(None),

            ws_status: RwSignal::new("idle".to_string()),
            ws_duration_ms: RwSignal::new(0),
            stream_output: RwSignal::new(String::new()),
            terminal_lines: RwSignal::new(Vec::new()),

            composer_provider: RwSignal::new("echo".to_string()),
            composer_model: RwSignal::new(String::new()),
            composer_prompt: RwSignal::new(String::new()),
            terminal_cmd: RwSignal::new(String::new()),

            toast: RwSignal::new(None),
        }
    }

    pub fn notify(&self, msg: impl Into<String>) {
        let m = msg.into();
        self.toast.set(Some(m.clone()));
        let toast = self.toast;
        if let Some(w) = web_sys::window() {
            let cb = Closure::once(move || {
                if toast.get_untracked().as_deref() == Some(m.as_str()) {
                    toast.set(None);
                }
            });
            let _ = w.set_timeout_with_callback_and_timeout_and_arguments_0(
                cb.as_ref().unchecked_ref(),
                2600,
            );
            cb.forget();
        }
    }

    pub fn selected_run(&self) -> Option<Run> {
        let id = self.selected_run_id.get()?;
        self.runs.get().into_iter().find(|r| r.id == id)
    }

    pub fn is_selected_active(&self) -> bool {
        let st = self.ws_status.get();
        st == "running" || st == "queued" || st == "streaming" || st == "connecting"
    }

    pub fn sync_all(&self) {
        let base = api::save_base_url(&self.base_url.get_untracked());
        self.base_url.set(base.clone());
        self.refresh_health();
        self.refresh_telemetry();
        self.refresh_runs();
        self.refresh_settings();
        self.refresh_antigravity_auth();
        self.refresh_plugins();
    }

    pub fn refresh_plugins(&self) {
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            if let Ok(info) = api::list_plugins(&base).await {
                this.plugins_info.set(info);
            }
        });
    }

    pub fn launch_plugin(
        &self,
        name: String,
        args: serde_json::Map<String, serde_json::Value>,
    ) {
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            match api::run_plugin(&base, &name, &args).await {
                Ok(run) => {
                    this.open_run_stream(run.id.clone());
                    this.view.set(WorkspaceView::MissionControl);
                    this.refresh_runs();
                    this.refresh_telemetry();
                    this.refresh_health();
                    this.notify(format!("Running Python plugin: {name}"));
                }
                Err(e) => {
                    this.notify(format!("Plugin failed: {e}"));
                }
            }
        });
    }

    pub fn refresh_antigravity_auth(&self) {
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            if let Ok(st) = api::get_antigravity_status(&base).await {
                if st.signed_in && this.composer_provider.get_untracked() == "echo" {
                    this.composer_provider.set("antigravity".to_string());
                }
                this.antigravity_auth.set(st);
            }
        });
    }

    pub fn start_one_click_google_login(&self) {
        let this = *self;
        let base = this.base_url.get_untracked();
        this.auth_modal_error.set(None);
        this.auth_modal_busy.set(true);
        this.antigravity_auth.update(|st| {
            st.mode = "auto".to_string();
            st.login_pending = true;
        });
        this.auth_modal_open.set(true);
        let gen = next_auth_poll_gen();

        spawn_local(async move {
            match api::start_antigravity_login(&base, "auto").await {
                Ok(mut st) => {
                    this.auth_modal_busy.set(false);
                    if current_auth_poll_gen() != gen || !this.auth_modal_open.get_untracked() {
                        return;
                    }
                    if st.mode.is_empty() {
                        st.mode = "auto".to_string();
                    }
                    let signed_in = st.signed_in;
                    this.antigravity_auth.set(st);
                    if signed_in {
                        this.finish_google_sign_in();
                    } else {
                        this.schedule_auth_poll(gen);
                    }
                }
                Err(e) => {
                    this.auth_modal_busy.set(false);
                    if current_auth_poll_gen() != gen || !this.auth_modal_open.get_untracked() {
                        return;
                    }
                    this.auth_modal_error.set(Some(e));
                }
            }
        });
    }

    pub fn start_google_code_login(&self) {
        let this = *self;
        let base = this.base_url.get_untracked();
        this.auth_modal_error.set(None);
        this.auth_modal_busy.set(true);
        let gen = next_auth_poll_gen();

        spawn_local(async move {
            match api::start_antigravity_login(&base, "code").await {
                Ok(mut st) => {
                    this.auth_modal_busy.set(false);
                    if current_auth_poll_gen() != gen || !this.auth_modal_open.get_untracked() {
                        return;
                    }
                    if st.mode.is_empty() {
                        st.mode = "code".to_string();
                    }
                    let signed_in = st.signed_in;
                    let url = st.auth_url.clone();
                    this.antigravity_auth.set(st);
                    if signed_in {
                        this.finish_google_sign_in();
                    } else {
                        if !url.is_empty() {
                            if let Some(w) = web_sys::window() {
                                let _ = w.open_with_url_and_target(&url, "_blank");
                            }
                        }
                        this.schedule_auth_poll(gen);
                    }
                }
                Err(e) => {
                    this.auth_modal_busy.set(false);
                    if current_auth_poll_gen() != gen || !this.auth_modal_open.get_untracked() {
                        return;
                    }
                    this.auth_modal_error.set(Some(e));
                }
            }
        });
    }

    pub fn finish_google_sign_in(&self) {
        let _ = next_auth_poll_gen();
        self.auth_modal_busy.set(false);
        self.auth_modal_error.set(None);
        self.auth_modal_open.set(false);
        self.composer_provider.set("antigravity".to_string());
        self.notify("Signed in to Google Antigravity!");
    }

    pub fn cancel_google_login(&self) {
        let _ = next_auth_poll_gen();
        self.auth_modal_busy.set(false);
        self.auth_modal_error.set(None);
        self.auth_modal_open.set(false);
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            match api::cancel_antigravity_login(&base).await {
                Ok(st) => this.antigravity_auth.set(st),
                Err(_) => {
                    this.antigravity_auth.update(|st| {
                        st.login_pending = false;
                    });
                }
            }
        });
    }

    fn schedule_auth_poll(&self, gen: u64) {
        let this = *self;
        let Some(window) = web_sys::window() else {
            return;
        };
        let cb = Closure::once(move || {
            if current_auth_poll_gen() != gen
                || !this.auth_modal_open.get_untracked()
                || this.antigravity_auth.get_untracked().signed_in
            {
                return;
            }
            let base = this.base_url.get_untracked();
            spawn_local(async move {
                if let Ok(mut st) = api::get_antigravity_status(&base).await {
                    if current_auth_poll_gen() != gen || !this.auth_modal_open.get_untracked() {
                        return;
                    }
                    if st.mode.is_empty() {
                        st.mode = this.antigravity_auth.get_untracked().mode;
                    }
                    let signed_in = st.signed_in;
                    this.antigravity_auth.set(st);
                    if signed_in {
                        this.finish_google_sign_in();
                        return;
                    }
                }
                if current_auth_poll_gen() == gen
                    && this.auth_modal_open.get_untracked()
                    && !this.antigravity_auth.get_untracked().signed_in
                {
                    this.schedule_auth_poll(gen);
                }
            });
        });
        let _ = window.set_timeout_with_callback_and_timeout_and_arguments_0(
            cb.as_ref().unchecked_ref(),
            1500,
        );
        cb.forget();
    }

    pub fn refresh_health(&self) {
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            match api::get_health(&base).await {
                Ok(h) => {
                    this.health.set(Some(h));
                    this.health_err.set(None);
                }
                Err(e) => {
                    this.health.set(None);
                    this.health_err.set(Some(e));
                }
            }
        });
    }

    pub fn refresh_telemetry(&self) {
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            if let Ok(s) = api::get_system(&base).await {
                this.stats.set(s);
            }
        });
    }

    pub fn refresh_settings(&self) {
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            if let Ok(cfg) = api::get_settings(&base).await {
                this.settings.set(cfg);
            }
        });
    }

    pub fn refresh_runs(&self) {
        let this = *self;
        let base = this.base_url.get_untracked();
        let q = this.search_query.get_untracked();
        spawn_local(async move {
            if let Ok(list) = api::get_runs(&base, &q).await {
                let had_selection = this.selected_run_id.get_untracked().is_some();
                let first_id = list.first().map(|r| r.id.clone());
                this.runs.set(list);
                if !had_selection {
                    if let Some(id) = first_id {
                        this.open_run_stream(id);
                    }
                }
            }
        });
    }

    pub fn launch_run(&self, mode: String, provider: String, model: String, prompt: String) {
        let prompt = prompt.trim().to_string();
        if prompt.is_empty() {
            return;
        }
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            let body = CreateRunBody {
                prompt,
                mode,
                provider,
                model,
            };
            match api::create_run(&base, body).await {
                Ok(run) => {
                    this.open_run_stream(run.id.clone());
                    this.refresh_runs();
                    this.refresh_telemetry();
                    this.refresh_health();
                }
                Err(e) => {
                    this.notify(format!("Launch failed: {e}"));
                }
            }
        });
    }

    pub fn launch_shell(&self, cmd: String) {
        let trimmed = cmd.trim().to_string();
        if trimmed.is_empty() {
            return;
        }
        self.launch_run(
            "shell".to_string(),
            "shell".to_string(),
            String::new(),
            trimmed,
        );
    }

    pub fn cancel_selected(&self) {
        let Some(id) = self.selected_run_id.get_untracked() else {
            return;
        };
        let this = *self;
        let base = this.base_url.get_untracked();
        spawn_local(async move {
            if api::cancel_run(&base, &id).await.is_ok() {
                this.notify("Cancellation signal sent");
                this.refresh_runs();
                this.refresh_telemetry();
            }
        });
    }

    pub fn delete_run(&self, id: String) {
        let this = *self;
        let base = this.base_url.get_untracked();
        let was_selected = this.selected_run_id.get_untracked().as_deref() == Some(id.as_str());
        spawn_local(async move {
            if api::delete_run(&base, &id).await.is_ok() {
                if was_selected {
                    ACTIVE_WS.with(|cell| {
                        if let Some(ws) = cell.borrow_mut().take() {
                            let _ = ws.close();
                        }
                    });
                    this.selected_run_id.set(None);
                    this.stream_output.set(String::new());
                    this.terminal_lines.set(Vec::new());
                    this.ws_status.set("idle".to_string());
                }
                this.refresh_runs();
                this.refresh_telemetry();
                this.refresh_health();
            }
        });
    }

    pub fn open_run_stream(&self, run_id: String) {
        ACTIVE_WS.with(|cell| {
            if let Some(prev) = cell.borrow_mut().take() {
                let _ = prev.close();
            }
        });

        self.selected_run_id.set(Some(run_id.clone()));
        self.stream_output.set(String::new());
        self.terminal_lines.set(Vec::new());
        self.ws_duration_ms.set(0);
        self.ws_status.set("connecting".to_string());

        let base = self.base_url.get_untracked();
        let ws_url = api::ws_url_for_run(&base, &run_id);
        let ws = match WebSocket::new(&ws_url) {
            Ok(s) => s,
            Err(_) => {
                self.ws_status.set("error".to_string());
                return;
            }
        };

        let this = *self;
        {
            let cb = Closure::<dyn FnMut()>::new(move || {
                this.ws_status.set("streaming".to_string());
            });
            ws.set_onopen(Some(cb.as_ref().unchecked_ref()));
            cb.forget();
        }

        {
            let cb = Closure::<dyn FnMut(MessageEvent)>::new(move |ev: MessageEvent| {
                let Some(txt) = ev.data().as_string() else {
                    return;
                };
                if let Ok(parsed) = serde_json::from_str::<StreamEvent>(&txt) {
                    match parsed.ev_type.as_str() {
                        "log" => {
                            if parsed.stream == "token" {
                                this.stream_output.update(|buf| buf.push_str(&parsed.line));
                            } else {
                                this.terminal_lines.update(|lines| {
                                    lines.push(TerminalLine {
                                        seq: parsed.seq,
                                        ts: short_time(&parsed.ts),
                                        stream: parsed.stream,
                                        text: parsed.line,
                                    });
                                });
                            }
                        }
                        "status" => {
                            this.ws_status.set(parsed.status.clone());
                            if parsed.duration_ms > 0 {
                                this.ws_duration_ms.set(parsed.duration_ms);
                            }
                            if !parsed.error.is_empty() && parsed.status != "cancelled" {
                                this.terminal_lines.update(|lines| {
                                    lines.push(TerminalLine {
                                        seq: 999_999,
                                        ts: short_time(&parsed.ts),
                                        stream: "stderr".to_string(),
                                        text: format!("Error: {}", parsed.error),
                                    });
                                });
                            }
                            this.refresh_runs();
                            this.refresh_telemetry();
                        }
                        _ => {}
                    }
                }
            });
            ws.set_onmessage(Some(cb.as_ref().unchecked_ref()));
            cb.forget();
        }

        {
            let cb = Closure::<dyn FnMut(ErrorEvent)>::new(move |_| {
                this.ws_status.set("error".to_string());
            });
            ws.set_onerror(Some(cb.as_ref().unchecked_ref()));
            cb.forget();
        }

        {
            let cb = Closure::<dyn FnMut(CloseEvent)>::new(move |ev: CloseEvent| {
                if ev.code() != 1000 {
                    let cur = this.ws_status.get_untracked();
                    if cur == "streaming" || cur == "connecting" {
                        this.ws_status.set("closed".to_string());
                    }
                }
            });
            ws.set_onclose(Some(cb.as_ref().unchecked_ref()));
            cb.forget();
        }

        ACTIVE_WS.with(|cell| {
            *cell.borrow_mut() = Some(ws);
        });
    }
}
