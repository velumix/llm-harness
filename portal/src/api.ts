import {
  DEFAULT_BASE_URL,
  EMPTY_AUTH_STATUS,
  STORAGE_KEY_URL,
  type AntigravityAuthStatus,
  type CreateRunBody,
  type HealthResp,
  type PluginDetail,
  type PluginManifest,
  type PluginsListResponse,
  type ProviderModelInfo,
  type ProviderModelsResponse,
  type PublicSettings,
  type Run,
  type SettingsPatch,
  type SystemStats,
} from "./types";

export function cleanBaseUrl(base: string): string {
  return base.trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
}

export function loadSavedBaseUrl(): string {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_URL);
    const cleaned = raw?.trim().replace(/\/+$/, "") ?? "";
    return cleaned || DEFAULT_BASE_URL;
  } catch {
    return DEFAULT_BASE_URL;
  }
}

export function saveBaseUrl(url: string): string {
  const cleaned = cleanBaseUrl(url);
  try {
    window.localStorage.setItem(STORAGE_KEY_URL, cleaned);
  } catch {
    // ignore storage quota / privacy errors
  }
  return cleaned;
}

export function wsUrlForRun(base: string, runId: string): string {
  const cleaned = cleanBaseUrl(base);
  const wsBase = cleaned.startsWith("https://")
    ? `wss://${cleaned.slice(8)}`
    : cleaned.startsWith("http://")
      ? `ws://${cleaned.slice(7)}`
      : cleaned;
  return `${wsBase}/api/runs/${encodeURIComponent(runId)}/ws`;
}

function normalizeAuthStatus(
  raw: Partial<AntigravityAuthStatus> | null | undefined,
): AntigravityAuthStatus {
  return {
    installed: Boolean(raw?.installed),
    version: raw?.version ?? "",
    signed_in: Boolean(raw?.signed_in),
    status_text: raw?.status_text ?? "",
    login_pending: Boolean(raw?.login_pending),
    mode: raw?.mode ?? "",
    auth_url: raw?.auth_url ?? "",
    callback_port: raw?.callback_port ?? 0,
    models: Array.isArray(raw?.models) ? raw.models : [],
  };
}

function normalizePluginManifest(
  raw: Partial<PluginManifest> | null | undefined,
): PluginManifest {
  const name = raw?.name ?? "";
  return {
    name,
    title: raw?.title ?? name,
    description: raw?.description ?? "",
    category: raw?.category ?? "",
    entrypoint: raw?.entrypoint ?? "",
    output_mode: raw?.output_mode || "markdown",
    args: Array.isArray(raw?.args) ? raw.args : [],
    ...(raw?.has_venv !== undefined ? { has_venv: Boolean(raw.has_venv) } : {}),
  };
}

function normalizePluginsList(
  raw: Partial<PluginsListResponse> | null | undefined,
): PluginsListResponse {
  return {
    python_installed: Boolean(raw?.python_installed),
    python_version: raw?.python_version ?? "",
    plugins_dir: raw?.plugins_dir ?? "",
    plugins: Array.isArray(raw?.plugins)
      ? raw.plugins.map((p) => normalizePluginManifest(p))
      : [],
  };
}

function normalizePluginDetail(
  raw: Partial<PluginDetail> | null | undefined,
): PluginDetail {
  return {
    manifest: normalizePluginManifest(raw?.manifest),
    code: raw?.code ?? "",
  };
}

function formatHttpError(status: number, text: string): string {
  const trimmed = text.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error.trim()) {
        return `HTTP ${status}: ${parsed.error.trim()}`;
      }
    } catch {
      // fall through to raw text
    }
  }
  return trimmed ? `HTTP ${status}: ${trimmed}` : `HTTP ${status}`;
}

async function fetchRaw(
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; text: string }> {
  const init: RequestInit = {
    method,
    mode: "cors",
  };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  let resp: Response;
  try {
    resp = await fetch(url, init);
  } catch {
    throw new Error("Tailscale daemon unreachable (check Tailscale VPN)");
  }
  const text = await resp.text();
  return { status: resp.status, text };
}

function ensureOk(status: number, text: string): void {
  if (status < 200 || status >= 300) {
    throw new Error(formatHttpError(status, text));
  }
}

async function fetchJson<T>(method: string, url: string, body?: unknown): Promise<T> {
  const { status, text } = await fetchRaw(method, url, body);
  ensureOk(status, text);
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    throw new Error(`JSON decode error: ${String(err)}`);
  }
}

export const getHealth = (base: string) =>
  fetchJson<HealthResp>("GET", `${cleanBaseUrl(base)}/api/health`);

export const getSystem = (base: string) =>
  fetchJson<SystemStats>("GET", `${cleanBaseUrl(base)}/api/system`);

export const getRuns = async (base: string, query: string): Promise<Run[]> => {
  const root = cleanBaseUrl(base);
  const q = query.trim();
  const url = q
    ? `${root}/api/runs?q=${encodeURIComponent(q)}`
    : `${root}/api/runs`;
  const list = await fetchJson<Run[] | null>("GET", url);
  return Array.isArray(list) ? list : [];
};

export const createRun = (base: string, body: CreateRunBody) =>
  fetchJson<Run>("POST", `${cleanBaseUrl(base)}/api/runs`, body);

export const cancelRun = async (base: string, id: string): Promise<void> => {
  const { status, text } = await fetchRaw(
    "POST",
    `${cleanBaseUrl(base)}/api/runs/${encodeURIComponent(id)}/cancel`,
  );
  ensureOk(status, text);
};

export const deleteRun = async (base: string, id: string): Promise<void> => {
  const { status, text } = await fetchRaw(
    "DELETE",
    `${cleanBaseUrl(base)}/api/runs/${encodeURIComponent(id)}`,
  );
  ensureOk(status, text);
};

export const getSettings = (base: string) =>
  fetchJson<PublicSettings>("GET", `${cleanBaseUrl(base)}/api/settings`);

export const putSettings = (base: string, patch: SettingsPatch) =>
  fetchJson<PublicSettings>("PUT", `${cleanBaseUrl(base)}/api/settings`, patch);

export const getAntigravityStatus = async (
  base: string,
): Promise<AntigravityAuthStatus> => {
  const raw = await fetchJson<Partial<AntigravityAuthStatus>>(
    "GET",
    `${cleanBaseUrl(base)}/api/auth/antigravity/status`,
  );
  return normalizeAuthStatus(raw);
};

export function normalizeProviderModels(
  raw: unknown,
  provider: string,
): ProviderModelsResponse {
  const models: ProviderModelInfo[] = [];
  if (raw && typeof raw === "object") {
    const r = raw as Record<string, unknown>;
    const list = Array.isArray(r.models) ? r.models : [];
    for (const item of list) {
      if (typeof item === "string" && item.trim()) {
        models.push({ id: item.trim(), label: item.trim(), default: false });
      } else if (item && typeof item === "object") {
        const m = item as Record<string, unknown>;
        const id = typeof m.id === "string" ? m.id.trim() : "";
        if (!id) continue;
        const label =
          typeof m.label === "string" && m.label.trim() ? m.label.trim() : id;
        models.push({ id, label, default: m.default === true });
      }
    }
    const flagged = models.find((m) => m.default);
    const declared =
      typeof r.default === "string" ? r.default.trim() : "";
    const defaultModel =
      declared || flagged?.id || models[0]?.id || "";
    return {
      provider:
        typeof r.provider === "string" && r.provider.trim()
          ? r.provider.trim()
          : provider,
      defaultModel,
      models,
    };
  }
  return { provider, defaultModel: "", models };
}

export const getProviderModels = async (
  base: string,
  provider: string,
): Promise<ProviderModelsResponse> => {
  const raw = await fetchJson<unknown>(
    "GET",
    `${cleanBaseUrl(base)}/api/models?provider=${encodeURIComponent(provider)}`,
  );
  return normalizeProviderModels(raw, provider);
};

export const startAntigravityLogin = async (
  base: string,
  mode: "auto" | "code",
): Promise<AntigravityAuthStatus> => {
  const raw = await fetchJson<Partial<AntigravityAuthStatus>>(
    "POST",
    `${cleanBaseUrl(base)}/api/auth/antigravity/start`,
    { mode },
  );
  return normalizeAuthStatus(raw);
};

export const completeAntigravityLogin = async (
  base: string,
  code: string,
): Promise<AntigravityAuthStatus> => {
  const raw = await fetchJson<Partial<AntigravityAuthStatus>>(
    "POST",
    `${cleanBaseUrl(base)}/api/auth/antigravity/complete`,
    { code },
  );
  return normalizeAuthStatus(raw);
};

export const cancelAntigravityLogin = async (
  base: string,
): Promise<AntigravityAuthStatus> => {
  const { status, text } = await fetchRaw(
    "POST",
    `${cleanBaseUrl(base)}/api/auth/antigravity/cancel`,
  );
  ensureOk(status, text);
  if (!text.trim()) return { ...EMPTY_AUTH_STATUS };
  try {
    return normalizeAuthStatus(JSON.parse(text) as Partial<AntigravityAuthStatus>);
  } catch (err) {
    throw new Error(`JSON decode error: ${String(err)}`);
  }
};

export const logoutAntigravity = async (
  base: string,
): Promise<AntigravityAuthStatus> => {
  const raw = await fetchJson<Partial<AntigravityAuthStatus>>(
    "POST",
    `${cleanBaseUrl(base)}/api/auth/antigravity/logout`,
  );
  return normalizeAuthStatus(raw);
};

export const listPlugins = async (base: string): Promise<PluginsListResponse> => {
  const raw = await fetchJson<Partial<PluginsListResponse>>(
    "GET",
    `${cleanBaseUrl(base)}/api/plugins`,
  );
  return normalizePluginsList(raw);
};

export const getPlugin = async (base: string, name: string): Promise<PluginDetail> => {
  const raw = await fetchJson<Partial<PluginDetail>>(
    "GET",
    `${cleanBaseUrl(base)}/api/plugins/${encodeURIComponent(name)}`,
  );
  return normalizePluginDetail(raw);
};

export const savePlugin = async (
  base: string,
  name: string,
  detail: PluginDetail,
): Promise<PluginDetail> => {
  const raw = await fetchJson<Partial<PluginDetail>>(
    "PUT",
    `${cleanBaseUrl(base)}/api/plugins/${encodeURIComponent(name)}`,
    detail,
  );
  return normalizePluginDetail(raw);
};

export const deletePlugin = async (base: string, name: string): Promise<void> => {
  const { status, text } = await fetchRaw(
    "DELETE",
    `${cleanBaseUrl(base)}/api/plugins/${encodeURIComponent(name)}`,
  );
  ensureOk(status, text);
};

export const runPlugin = (
  base: string,
  name: string,
  args: Record<string, string | number | boolean>,
) =>
  fetchJson<Run>(
    "POST",
    `${cleanBaseUrl(base)}/api/plugins/${encodeURIComponent(name)}/run`,
    { args },
  );

export function copyToClipboard(text: string): void {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    void navigator.clipboard.writeText(text);
  }
}
