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

function KeyStatusBadge({ configured }: { configured: boolean }) {
  if (configured) {
    return (
      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/10 text-emerald-300 border border-emerald-500/35">
        configured
      </span>
    );
  }
  return (
    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-[#141c28] text-slate-500 border border-[#232f42]">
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

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex justify-end"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="w-full max-w-md h-full bg-[#0e141e] border-l border-[#243042] shadow-2xl flex flex-col"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="h-12 shrink-0 px-4 border-b border-[#1f2937] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Settings className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Phone Daemon Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
            title="Close (Esc)"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#192232] cursor-pointer transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Daemon URL Editor */}
          <div className="rounded-xl bg-[#0a0f18] border border-[#1d283b] p-3.5 space-y-2">
            <label
              htmlFor="settings-daemon-url"
              className="block text-xs font-medium text-slate-300"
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
                className="flex-1 min-w-0 bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyUrl}
                className="px-3 py-1.5 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-xs font-medium text-sky-200 cursor-pointer transition shrink-0"
              >
                Apply &amp; Sync
              </button>
            </div>
          </div>

          {/* Google Antigravity OAuth Card */}
          <div className="rounded-xl bg-[#0a0f18] border border-[#223047] p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-100">
                    Google Antigravity OAuth
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-[#141c28] text-slate-300 border border-[#243247]">
                    {agyVersionBadge}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono border ${
                      antigravityAuth.signed_in
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                        : "bg-amber-500/15 text-amber-300 border-amber-500/40"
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
                className="p-1.5 rounded-md bg-[#131b27] hover:bg-[#1b2638] border border-[#232f42] text-slate-400 hover:text-slate-200 cursor-pointer transition shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {antigravityAuth.status_text && (
              <p className="text-[11px] font-mono text-slate-400 leading-relaxed break-words bg-[#080b11] border border-[#1a2434] rounded-md px-2.5 py-1.5">
                {antigravityAuth.status_text}
              </p>
            )}

            {authErr && (
              <p
                role="alert"
                className="text-[11px] font-mono text-rose-300 bg-rose-500/10 border border-rose-500/35 rounded-md px-2.5 py-1.5 break-words"
              >
                {authErr}
              </p>
            )}

            {antigravityAuth.signed_in ? (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/35 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                    <span className="text-xs font-semibold text-emerald-200 truncate">
                      Connected to Google Antigravity
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => {
                      void handleLogoutAntigravity();
                    }}
                    className="px-2.5 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 border border-rose-500/40 text-rose-200 text-[11px] font-medium cursor-pointer transition shrink-0"
                  >
                    {authBusy ? "Signing out..." : "Sign Out"}
                  </button>
                </div>

                {antigravityAuth.models.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {antigravityAuth.models.map((model) => (
                      <span
                        key={model}
                        className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-200"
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
                className="w-full px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer transition flex items-center justify-center gap-2"
              >
                <span>Sign in with Google</span>
              </button>
            )}
          </div>

          {/* Defaults & System Prompt */}
          <div className="space-y-1.5">
            <label
              htmlFor="settings-default-provider"
              className="block text-xs text-slate-400"
            >
              Default LLM Provider
            </label>
            <select
              id="settings-default-provider"
              value={defaultProvider}
              onChange={(ev) => setDefaultProvider(ev.target.value)}
              className="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              <option value="antigravity">Google Antigravity (OAuth)</option>
              <option value="anthropic">Anthropic (Claude)</option>
              <option value="openai">OpenAI / Compatible</option>
              <option value="gemini">Google Gemini</option>
              <option value="echo">Echo (Local Test)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-default-model"
              className="block text-xs text-slate-400"
            >
              Default Model
            </label>
            <input
              id="settings-default-model"
              type="text"
              value={defaultModel}
              onChange={(ev) => setDefaultModel(ev.target.value)}
              placeholder="claude-sonnet-4-20250514"
              className="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-system-prompt"
              className="block text-xs text-slate-400"
            >
              System Prompt
            </label>
            <textarea
              id="settings-system-prompt"
              rows={3}
              value={systemPrompt}
              onChange={(ev) => setSystemPrompt(ev.target.value)}
              className="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none resize-y"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-openai-base"
              className="block text-xs text-slate-400"
            >
              OpenAI-Compatible Base URL (OpenAI / OpenRouter / Ollama)
            </label>
            <input
              id="settings-openai-base"
              type="url"
              value={openaiBase}
              onChange={(ev) => setOpenaiBase(ev.target.value)}
              placeholder="https://api.openai.com/v1"
              className="w-full bg-[#080b11] border border-[#232f42] rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Phone-Only API Keys */}
          <div className="pt-3 border-t border-[#1f2937] space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Provider API Keys (Stored on Phone Only)
            </div>

            {/* Anthropic */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-400">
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
                  className="w-full bg-[#080b11] border border-[#232f42] rounded-md pl-2.5 pr-9 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAnthropic((v) => !v)}
                  aria-label={
                    showAnthropic
                      ? "Hide Anthropic API key"
                      : "Reveal Anthropic API key"
                  }
                  className="absolute right-2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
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
              <div className="flex items-center justify-between text-xs text-slate-400">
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
                  className="w-full bg-[#080b11] border border-[#232f42] rounded-md pl-2.5 pr-9 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowOpenai((v) => !v)}
                  aria-label={
                    showOpenai ? "Hide OpenAI API key" : "Reveal OpenAI API key"
                  }
                  className="absolute right-2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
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
              <div className="flex items-center justify-between text-xs text-slate-400">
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
                  className="w-full bg-[#080b11] border border-[#232f42] rounded-md pl-2.5 pr-9 py-2 text-xs font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowGemini((v) => !v)}
                  aria-label={
                    showGemini
                      ? "Hide Google Gemini API key"
                      : "Reveal Google Gemini API key"
                  }
                  className="absolute right-2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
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
        <div className="p-4 border-t border-[#1f2937] bg-[#0b0f17] flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-400 truncate">
            {statusMsg}
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void handleSave();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? "Saving..." : "Save to Phone"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
