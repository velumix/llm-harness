import {
  Eye,
  EyeOff,
  RefreshCw,
  Save,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import * as api from "../api";
import { useApp } from "../store";
import type { SettingsPatch } from "../types";

const PROVIDER_OPTIONS = [
  { value: "antigravity", label: "Google Antigravity (OAuth)" },
  { value: "anthropic", label: "Anthropic (Claude)" },
  { value: "openai", label: "OpenAI / Compatible" },
  { value: "gemini", label: "Google Gemini" },
  { value: "echo", label: "Echo (Local Test)" },
] as const;

function KeyStatusBadge({ configured }: { configured: boolean }) {
  if (configured) {
    return (
      <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-mono bg-success/10 text-success border border-success/35">
        configured
      </span>
    );
  }
  return (
    <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-mono bg-sunken text-ink-muted border border-border-subtle">
      unset
    </span>
  );
}

export function SettingsDrawer() {
  const {
    baseUrl,
    syncAll,
    settingsOpen,
    setSettingsOpen,
    settings,
    setSettings,
    refreshSettings,
    antigravityAuth,
    setAntigravityAuth,
    refreshAntigravityAuth,
    startOneClickGoogleLogin,
    notify,
  } = useApp();

  const [draftUrl, setDraftUrl] = useState(baseUrl);
  const [defaultProvider, setDefaultProvider] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [openaiBase, setOpenaiBase] = useState("");

  const [keyAnthropic, setKeyAnthropic] = useState("");
  const [keyOpenai, setKeyOpenai] = useState("");
  const [keyGemini, setKeyGemini] = useState("");

  const [showAnthropic, setShowAnthropic] = useState(false);
  const [showOpenai, setShowOpenai] = useState(false);
  const [showGemini, setShowGemini] = useState(false);

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState(
    "API keys are saved exclusively in your Pixel 7 Pro SQLite DB.",
  );
  const [authBusy, setAuthBusy] = useState(false);
  const [authErr, setAuthErr] = useState<string | null>(null);

  useEffect(() => {
    setDraftUrl(baseUrl);
  }, [baseUrl]);

  useEffect(() => {
    if (!settingsOpen) return;
    setDraftUrl(baseUrl);
    setDefaultProvider(settings.default_provider || "echo");
    setDefaultModel(settings.default_model || "");
    setSystemPrompt(settings.system_prompt || "");
    setOpenaiBase(settings.openai_base_url || "");
    setKeyAnthropic("");
    setKeyOpenai("");
    setKeyGemini("");
    setShowAnthropic(false);
    setShowOpenai(false);
    setShowGemini(false);
    setAuthErr(null);
    setStatusMsg("API keys are saved exclusively in your Pixel 7 Pro SQLite DB.");
  }, [settingsOpen, baseUrl, settings]);

  if (!settingsOpen) return null;

  const handleApplyUrl = () => {
    syncAll(draftUrl);
    notify("Daemon URL synced");
  };

  const handleLogoutAntigravity = async () => {
    setAuthBusy(true);
    setAuthErr(null);
    try {
      const st = await api.logoutAntigravity(baseUrl);
      setAntigravityAuth(st);
      notify("Signed out of Google Antigravity");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAuthErr(msg);
      notify(`Sign-out failed: ${msg}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg("Saving to Pixel 7 Pro...");

    const patch: SettingsPatch = {
      default_provider: defaultProvider,
      default_model: defaultModel,
      system_prompt: systemPrompt,
      openai_base_url: openaiBase,
    };

    const trimmedAnthropic = keyAnthropic.trim();
    const trimmedOpenai = keyOpenai.trim();
    const trimmedGemini = keyGemini.trim();
    if (trimmedAnthropic) patch.anthropic_api_key = trimmedAnthropic;
    if (trimmedOpenai) patch.openai_api_key = trimmedOpenai;
    if (trimmedGemini) patch.gemini_api_key = trimmedGemini;

    try {
      const updated = await api.putSettings(baseUrl, patch);
      setSettings(updated);
      setKeyAnthropic("");
      setKeyOpenai("");
      setKeyGemini("");
      await refreshSettings();
      setStatusMsg("Saved to Pixel 7 Pro SQLite!");
      notify("Settings saved on phone");
    } catch (err) {
      setStatusMsg(
        `Save failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSaving(false);
    }
  };

  const agyVersionBadge = antigravityAuth.version
    ? `agy ${antigravityAuth.version}`
    : antigravityAuth.installed
      ? "agy installed"
      : "agy not installed";

  const isSaveError = statusMsg.startsWith("Save failed:");

  return (
    <div
      className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-xs flex justify-end"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="w-full max-w-md h-full bg-surface-raised border-l border-border shadow-2xl shadow-black/60 flex flex-col"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="h-12 shrink-0 px-4 border-b border-border bg-surface flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Settings className="w-4 h-4 text-ink-secondary shrink-0" />
            <h2 className="label-display text-sm font-medium text-ink-secondary truncate">
              Phone Daemon Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
            title="Close (Esc)"
            className="p-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-surface-hover cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Daemon URL Editor */}
          <div className="rounded-lg bg-surface border border-border p-3.5 space-y-2">
            <label
              htmlFor="settings-daemon-url"
              className="label-display block text-[11px] font-medium text-ink-muted"
            >
              Tailscale Daemon URL
            </label>
            <div className="flex items-center gap-2">
              <input
                id="settings-daemon-url"
                type="url"
                value={draftUrl}
                onChange={(ev) => setDraftUrl(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter") {
                    ev.preventDefault();
                    handleApplyUrl();
                  }
                }}
                placeholder="https://harness-phone.tail956e36.ts.net"
                className="flex-1 min-w-0 bg-sunken border border-border rounded-md px-2.5 py-1.5 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
              />
              <button
                type="button"
                onClick={handleApplyUrl}
                className="px-3 py-1.5 rounded-md bg-surface-raised hover:bg-surface-hover border border-border hover:border-border-bright text-xs font-medium text-ink cursor-pointer transition-colors shrink-0"
              >
                Apply &amp; Sync
              </button>
            </div>
          </div>

          {/* Google Antigravity OAuth Card */}
          <div className="rounded-lg bg-surface border border-border p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="label-display text-xs font-medium text-ink-secondary">
                    Google Antigravity OAuth
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-mono bg-sunken text-ink-secondary border border-border">
                    {agyVersionBadge}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-sm text-[10px] font-mono border ${
                      antigravityAuth.signed_in
                        ? "bg-success/10 text-success border-success/35"
                        : "bg-warning/10 text-warning border-warning/35"
                    }`}
                  >
                    {antigravityAuth.signed_in ? "Signed In" : "Not Signed In"}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setAuthErr(null);
                  void refreshAntigravityAuth();
                }}
                aria-label="Refresh Antigravity status"
                title="Refresh Antigravity status"
                className="p-1.5 rounded-md bg-surface-raised hover:bg-surface-hover border border-border hover:border-border-bright text-ink-secondary hover:text-ink cursor-pointer transition-colors shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {antigravityAuth.status_text && (
              <p className="text-[11px] font-mono text-ink-secondary leading-relaxed break-words bg-sunken border border-border-subtle rounded-md px-2.5 py-1.5">
                {antigravityAuth.status_text}
              </p>
            )}

            {authErr && (
              <p
                role="alert"
                className="text-[11px] font-mono text-error bg-error/10 border border-error/35 rounded-md px-2.5 py-1.5 break-words"
              >
                {authErr}
              </p>
            )}

            {antigravityAuth.signed_in ? (
              <div className="rounded-md bg-success/10 border border-success/30 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-success shrink-0" />
                    <span className="text-xs font-semibold text-ink truncate">
                      Connected to Google Antigravity
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => {
                      void handleLogoutAntigravity();
                    }}
                    className="px-2.5 py-1 rounded-md bg-destructive/10 hover:bg-destructive/20 disabled:opacity-50 border border-destructive/35 text-destructive text-[11px] font-medium cursor-pointer transition-colors shrink-0"
                  >
                    {authBusy ? "Signing out..." : "Sign Out"}
                  </button>
                </div>

                {antigravityAuth.models.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {antigravityAuth.models.map((model) => (
                      <span
                        key={model}
                        className="px-1.5 py-0.5 rounded-sm bg-sunken border border-border text-[10px] font-mono text-ink-secondary"
                      >
                        {model}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  void startOneClickGoogleLogin();
                }}
                className="w-full px-3 py-2 rounded-md bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold cursor-pointer transition-colors flex items-center justify-center gap-2"
              >
                <span>Sign in with Google</span>
              </button>
            )}
          </div>

          {/* Defaults & System Prompt */}
          <div className="space-y-1.5">
            <span
              id="settings-default-provider-label"
              className="label-display block text-[11px] font-medium text-ink-muted"
            >
              Default LLM Provider
            </span>
            <div
              id="settings-default-provider"
              role="radiogroup"
              aria-labelledby="settings-default-provider-label"
              className="flex flex-wrap gap-1 p-1 rounded-md bg-sunken border border-border"
            >
              {PROVIDER_OPTIONS.map((opt) => {
                const selected = defaultProvider === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setDefaultProvider(opt.value)}
                    className={`px-2.5 py-1.5 rounded-sm text-[11px] font-mono cursor-pointer transition-colors border ${
                      selected
                        ? "bg-surface-active text-ink border-[var(--warm-glow)]"
                        : "bg-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover border-transparent"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-default-model"
              className="block text-xs text-ink-secondary"
            >
              Default Model
            </label>
            <input
              id="settings-default-model"
              type="text"
              value={defaultModel}
              onChange={(ev) => setDefaultModel(ev.target.value)}
              placeholder="claude-sonnet-4-20250514"
              className="w-full bg-sunken border border-border rounded-md px-2.5 py-2 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-system-prompt"
              className="block text-xs text-ink-secondary"
            >
              System Prompt
            </label>
            <textarea
              id="settings-system-prompt"
              rows={3}
              value={systemPrompt}
              onChange={(ev) => setSystemPrompt(ev.target.value)}
              className="w-full bg-sunken border border-border rounded-md px-2.5 py-2 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)] resize-y"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-openai-base"
              className="block text-xs text-ink-secondary"
            >
              OpenAI-Compatible Base URL (OpenAI / OpenRouter / Ollama)
            </label>
            <input
              id="settings-openai-base"
              type="url"
              value={openaiBase}
              onChange={(ev) => setOpenaiBase(ev.target.value)}
              placeholder="https://api.openai.com/v1"
              className="w-full bg-sunken border border-border rounded-md px-2.5 py-2 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
            />
          </div>

          {/* Phone-Only API Keys */}
          <div className="pt-3 border-t border-border space-y-3">
            <div className="label-display text-[11px] font-medium text-ink-muted">
              Provider API Keys (Stored on Phone Only)
            </div>

            {/* Anthropic */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <label htmlFor="settings-key-anthropic">Anthropic API Key</label>
                <KeyStatusBadge configured={settings.has_anthropic_key} />
              </div>
              <div className="relative flex items-center">
                <input
                  id="settings-key-anthropic"
                  type={showAnthropic ? "text" : "password"}
                  autoComplete="off"
                  value={keyAnthropic}
                  onChange={(ev) => setKeyAnthropic(ev.target.value)}
                  placeholder="sk-ant-... (leave blank to keep existing)"
                  className="w-full bg-sunken border border-border rounded-md pl-2.5 pr-9 py-2 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
                />
                <button
                  type="button"
                  onClick={() => setShowAnthropic((v) => !v)}
                  aria-label={
                    showAnthropic
                      ? "Hide Anthropic API key"
                      : "Reveal Anthropic API key"
                  }
                  className="absolute right-2 p-1 rounded-sm text-ink-muted hover:text-ink cursor-pointer transition-colors"
                >
                  {showAnthropic ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* OpenAI */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <label htmlFor="settings-key-openai">OpenAI API Key</label>
                <KeyStatusBadge configured={settings.has_openai_key} />
              </div>
              <div className="relative flex items-center">
                <input
                  id="settings-key-openai"
                  type={showOpenai ? "text" : "password"}
                  autoComplete="off"
                  value={keyOpenai}
                  onChange={(ev) => setKeyOpenai(ev.target.value)}
                  placeholder="sk-... (leave blank to keep existing)"
                  className="w-full bg-sunken border border-border rounded-md pl-2.5 pr-9 py-2 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
                />
                <button
                  type="button"
                  onClick={() => setShowOpenai((v) => !v)}
                  aria-label={
                    showOpenai ? "Hide OpenAI API key" : "Reveal OpenAI API key"
                  }
                  className="absolute right-2 p-1 rounded-sm text-ink-muted hover:text-ink cursor-pointer transition-colors"
                >
                  {showOpenai ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Gemini */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <label htmlFor="settings-key-gemini">Google Gemini API Key</label>
                <KeyStatusBadge configured={settings.has_gemini_key} />
              </div>
              <div className="relative flex items-center">
                <input
                  id="settings-key-gemini"
                  type={showGemini ? "text" : "password"}
                  autoComplete="off"
                  value={keyGemini}
                  onChange={(ev) => setKeyGemini(ev.target.value)}
                  placeholder="AIza... (leave blank to keep existing)"
                  className="w-full bg-sunken border border-border rounded-md pl-2.5 pr-9 py-2 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-[var(--warm-glow)]"
                />
                <button
                  type="button"
                  onClick={() => setShowGemini((v) => !v)}
                  aria-label={
                    showGemini
                      ? "Hide Google Gemini API key"
                      : "Reveal Google Gemini API key"
                  }
                  className="absolute right-2 p-1 rounded-sm text-ink-muted hover:text-ink cursor-pointer transition-colors"
                >
                  {showGemini ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border bg-surface flex items-center justify-between gap-3">
          <span
            className={`text-[11px] truncate ${
              isSaveError ? "text-error" : "text-ink-secondary"
            }`}
          >
            {statusMsg}
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void handleSave();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground text-xs font-semibold cursor-pointer transition-colors shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? "Saving..." : "Save to Phone"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
