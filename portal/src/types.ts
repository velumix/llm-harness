export const DEFAULT_BASE_URL = "https://harness-phone.tail956e36.ts.net";
export const STORAGE_KEY_URL = "llm_harness_daemon_url";

export type WorkspaceView =
  | "mission_control"
  | "scratchpad_only"
  | "terminal_only"
  | "plugins"
  | "telemetry";

export type StatusFilter = "all" | "active" | "done" | "failed";

export interface CreateRunBody {
  prompt: string;
  mode: string;
  provider: string;
  model: string;
}

export interface HealthResp {
  ok: boolean;
  user: string;
  service: string;
  db_ok?: boolean;
  run_count?: number;
  active_runs?: number;
}

export interface ProviderModelInfo {
  id: string;
  label: string;
  default: boolean;
}

export interface ProviderModelsResponse {
  provider: string;
  defaultModel: string;
  models: ProviderModelInfo[];
}

export interface SystemStats {
  service: string;
  arch: string;
  os: string;
  kernel: string;
  daemon_uptime_secs: number;
  mem_total_mb: number;
  mem_available_mb: number;
  mem_used_pct: number;
  disk_summary: string;
  db_size_kb: number;
  run_count: number;
  active_runs: number;
  goroutines: number;
  go_heap_mb: number;
}

export const EMPTY_SYSTEM_STATS: SystemStats = {
  service: "",
  arch: "",
  os: "",
  kernel: "",
  daemon_uptime_secs: 0,
  mem_total_mb: 0,
  mem_available_mb: 0,
  mem_used_pct: 0,
  disk_summary: "",
  db_size_kb: 0,
  run_count: 0,
  active_runs: 0,
  goroutines: 0,
  go_heap_mb: 0,
};

export interface AntigravityAuthStatus {
  installed: boolean;
  version: string;
  signed_in: boolean;
  status_text: string;
  login_pending: boolean;
  mode: string;
  auth_url: string;
  callback_port: number;
  models: string[];
}

export const EMPTY_AUTH_STATUS: AntigravityAuthStatus = {
  installed: false,
  version: "",
  signed_in: false,
  status_text: "",
  login_pending: false,
  mode: "",
  auth_url: "",
  callback_port: 0,
  models: [],
};

export interface PluginArg {
  name: string;
  label?: string;
  type?: string;
  required?: boolean;
  default?: string;
  placeholder?: string;
}

export interface PluginManifest {
  name: string;
  title: string;
  description: string;
  category: string;
  entrypoint: string;
  output_mode: string;
  args: PluginArg[];
  has_venv?: boolean;
}

export interface PluginDetail {
  manifest: PluginManifest;
  code: string;
}

export interface PluginsListResponse {
  python_installed: boolean;
  python_version: string;
  plugins_dir: string;
  plugins: PluginManifest[];
}

export const EMPTY_PLUGINS_LIST: PluginsListResponse = {
  python_installed: false,
  python_version: "",
  plugins_dir: "",
  plugins: [],
};

export interface PublicSettings {
  default_provider: string;
  default_model: string;
  system_prompt: string;
  openai_base_url: string;
  has_anthropic_key: boolean;
  has_openai_key: boolean;
  has_gemini_key: boolean;
}

export const EMPTY_SETTINGS: PublicSettings = {
  default_provider: "",
  default_model: "",
  system_prompt: "",
  openai_base_url: "",
  has_anthropic_key: false,
  has_openai_key: false,
  has_gemini_key: false,
};

export interface SettingsPatch {
  default_provider?: string;
  default_model?: string;
  system_prompt?: string;
  openai_base_url?: string;
  anthropic_api_key?: string;
  openai_api_key?: string;
  gemini_api_key?: string;
}

export interface Run {
  id: string;
  mode: string;
  provider: string;
  model: string;
  status: string;
  prompt: string;
  output?: string;
  error?: string;
  duration_ms: number;
  created_at: string;
  updated_at?: string;
}

export interface TerminalLine {
  uid: number;
  seq: number;
  ts: string;
  stream: string;
  text: string;
}

export interface StreamEvent {
  type: string;
  run_id?: string;
  seq?: number;
  ts?: string;
  stream?: string;
  line?: string;
  status?: string;
  error?: string;
  duration_ms?: number;
}

export function formatDuration(ms: number): string {
  if (!ms || ms <= 0) return "";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.floor((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}

export function formatUptime(secs: number): string {
  if (!secs || secs < 0) return "0s";
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ${secs % 60}s`;
  if (secs < 86400) {
    return `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m`;
  }
  return `${Math.floor(secs / 86400)}d ${Math.floor((secs % 86400) / 3600)}h`;
}

export function shortTime(iso?: string): string {
  if (!iso || iso.length < 19) return "--:--:--";
  return iso.slice(11, 19);
}
