import { AlertTriangle, Eye, EyeOff, RefreshCw, Save, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api";
import { useApp } from "../store";
import type { SettingsPatch } from "../types";
import { Spinner } from "./ui/motion";

const PROVIDER_OPTIONS = [
  { value: "antigravity", label: "Google Antigravity (OAuth)" },
  { value: "chatgpt", label: "ChatGPT (Codex)" },
  { value: "muse", label: "Muse" },
  { value: "anthropic", label: "Anthropic (Claude)" },
  { value: "openai", label: "OpenAI / Compatible" },
  { value: "gemini", label: "Google Gemini" },
  { value: "echo", label: "Echo (Local Test)" },
] as const;

type SettingsTab = "defaults" | "auth";

const SETTINGS_TABS: readonly { id: SettingsTab; label: string }[] = [
  { id: "defaults", label: "Defaults & Daemon" },
  { id: "auth", label: "Auth & API Keys" },
];

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const INPUT_CLASS =
  "w-full min-h-11 bg-canvas border border-input rounded-sm px-3 py-2 text-entry font-mono text-ink placeholder:text-ink-muted focus:border-accent disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

const TEXTAREA_CLASS =
  "w-full bg-canvas border border-input rounded-sm px-3 py-2 text-entry font-mono text-ink placeholder:text-ink-muted focus:border-accent disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed resize-y transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

const PRESS_TRANSITION_CLASS =
  "transition-colors duration-[var(--motion-duration-instant)] ease-snappy motion-reduce:transition-none";

const SECONDARY_BUTTON_CLASS =
  `min-h-11 px-3 rounded-sm bg-canvas border border-border-bright text-action text-ink hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer ${PRESS_TRANSITION_CLASS}`;

const ICON_BUTTON_CLASS =
  `min-h-11 min-w-11 inline-flex items-center justify-center rounded-sm bg-canvas border border-border-bright text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer shrink-0 ${PRESS_TRANSITION_CLASS}`;

function KeyStatusText({ configured }: { configured: boolean }) {
  if (configured) {
    return (
      <span className="font-mono text-meta font-semibold text-success">
        ✓ configured
      </span>
    );
  }
  return <span className="font-mono text-meta text-ink-muted">unset</span>;
}

function trapFocusKeyDown(
  ev: React.KeyboardEvent<HTMLElement>,
  container: HTMLElement | null,
) {
  if (ev.key !== "Tab" || !container) return;
  const focusables = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1);

  if (focusables.length === 0) {
    ev.preventDefault();
    container.focus();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;

  if (ev.shiftKey) {
    if (!active || active === first || !container.contains(active)) {
      ev.preventDefault();
      last.focus();
    }
  } else if (!active || active === last || !container.contains(active)) {
    ev.preventDefault();
    first.focus();
  }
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

  const [activeTab, setActiveTab] = useState<SettingsTab>("defaults");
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
  const [refreshingAuth, setRefreshingAuth] = useState(false);
  const [authErr, setAuthErr] = useState<string | null>(null);
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const confirmSignOutBtnRef = useRef<HTMLButtonElement | null>(null);
  const tabRefs = useRef<Record<SettingsTab, HTMLButtonElement | null>>({
    defaults: null,
    auth: null,
  });
  const providerRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    setDraftUrl(baseUrl);
  }, [baseUrl]);

  useEffect(() => {
    if (!settingsOpen) return;
    setActiveTab("defaults");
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
    setConfirmSignOutOpen(false);
    setStatusMsg("API keys are saved exclusively in your Pixel 7 Pro SQLite DB.");
  }, [settingsOpen, baseUrl, settings]);

  // Body scroll lock, initial focus, and return-focus on close
  useEffect(() => {
    if (!settingsOpen) return;
    const prevFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const raf = window.requestAnimationFrame(() => {
      if (
        dialogRef.current &&
        !dialogRef.current.contains(document.activeElement)
      ) {
        dialogRef.current.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
      if (prevFocused && prevFocused.isConnected) {
        prevFocused.focus();
      }
    };
  }, [settingsOpen]);

  // Confirm sign-out dialog Escape capture & focus restore
  useEffect(() => {
    if (!confirmSignOutOpen) return;
    const prevActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    confirmSignOutBtnRef.current?.focus();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !authBusy) {
        ev.preventDefault();
        ev.stopPropagation();
        setConfirmSignOutOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (prevActive && prevActive.isConnected) {
        prevActive.focus();
      }
    };
  }, [authBusy, confirmSignOutOpen]);

  if (!settingsOpen) return null;

  const handleApplyUrl = () => {
    syncAll(draftUrl);
    notify("Daemon URL synced");
  };

  const handleRefreshAntigravity = async () => {
    setRefreshingAuth(true);
    setAuthErr(null);
    try {
      await refreshAntigravityAuth();
    } finally {
      setRefreshingAuth(false);
    }
  };

  const handleLogoutAntigravity = async () => {
    setAuthBusy(true);
    setAuthErr(null);
    try {
      const st = await api.logoutAntigravity(baseUrl);
      setAntigravityAuth(st);
      setConfirmSignOutOpen(false);
      notify("Signed out of Google Antigravity");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setConfirmSignOutOpen(false);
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

  const handleTabKeyDown = (
    ev: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    let nextIdx: number | null = null;
    if (ev.key === "ArrowRight") {
      nextIdx = (idx + 1) % SETTINGS_TABS.length;
    } else if (ev.key === "ArrowLeft") {
      nextIdx = (idx - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    } else if (ev.key === "Home") {
      nextIdx = 0;
    } else if (ev.key === "End") {
      nextIdx = SETTINGS_TABS.length - 1;
    }
    if (nextIdx !== null) {
      ev.preventDefault();
      const target = SETTINGS_TABS[nextIdx];
      setActiveTab(target.id);
      tabRefs.current[target.id]?.focus();
    }
  };

  const handleProviderKeyDown = (
    ev: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    let nextIdx: number | null = null;
    if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
      nextIdx = (idx + 1) % PROVIDER_OPTIONS.length;
    } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
      nextIdx =
        (idx - 1 + PROVIDER_OPTIONS.length) % PROVIDER_OPTIONS.length;
    }
    if (nextIdx !== null) {
      ev.preventDefault();
      setDefaultProvider(PROVIDER_OPTIONS[nextIdx].value);
      providerRefs.current[nextIdx]?.focus();
    }
  };

  const agyVersionBadge = antigravityAuth.version
    ? `agy ${antigravityAuth.version}`
    : antigravityAuth.installed
      ? "agy installed"
      : "agy not installed";

  const isSaveError = statusMsg.startsWith("Save failed:");
  const isUrlDirty = draftUrl.trim() !== baseUrl.trim();

  return createPortal(
    <div
      className="ui-enter-backdrop fixed inset-0 z-50 bg-canvas/72 flex justify-end"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-sheet-title"
        aria-describedby="settings-sheet-desc"
        tabIndex={-1}
        onKeyDown={(ev) => trapFocusKeyDown(ev, dialogRef.current)}
        className="ui-enter-drawer-right w-full max-w-[28rem] h-dvh bg-surface border-l border-border-bright flex flex-col focus-visible:-outline-offset-2"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="min-h-14 shrink-0 px-3 sm:px-4 py-2 border-b border-border bg-surface flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2
              id="settings-sheet-title"
              className="text-title text-ink truncate"
            >
              Settings
            </h2>
            <p className="font-mono text-meta text-ink-muted truncate">
              Pixel 7 Pro daemon
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
            title="Close (Esc)"
            className={`min-h-11 min-w-11 inline-flex items-center justify-center rounded-sm bg-transparent border border-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active cursor-pointer shrink-0 ${PRESS_TRANSITION_CLASS}`}
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </button>
        </div>

        {/* Underlined Tab Bar */}
        <div className="px-3 sm:px-4 border-b border-border bg-surface shrink-0">
          <div
            role="tablist"
            aria-label="Settings sections"
            className="flex items-stretch gap-2"
          >
            {SETTINGS_TABS.map((tab, idx) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`settings-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`settings-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(ev) => handleTabKeyDown(ev, idx)}
                  className={`min-h-11 px-2 -mb-px rounded-none border-b-2 text-action cursor-pointer ${PRESS_TRANSITION_CLASS} ${
                    selected
                      ? "border-b-accent text-ink"
                      : "border-b-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover active:bg-surface-active"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-5 space-y-6">
          {activeTab === "defaults" ? (
            <div
              key="defaults"
              id="settings-panel-defaults"
              role="tabpanel"
              aria-labelledby="settings-tab-defaults"
              className="ui-enter-fade space-y-6"
            >
              {/* Daemon URL Section */}
              <section className="space-y-3">
                <div className="space-y-1">
                  <h3 className="text-section text-ink">Daemon connection</h3>
                  <p className="text-meta font-mono text-ink-muted">
                    Apply &amp; Sync reconnects immediately without overwriting
                    saved defaults.
                  </p>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="settings-daemon-url"
                    className="block text-action text-ink"
                  >
                    Tailscale Daemon URL
                  </label>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      id="settings-daemon-url"
                      type="url"
                      disabled={saving}
                      value={draftUrl}
                      onChange={(ev) => setDraftUrl(ev.target.value)}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter") {
                          ev.preventDefault();
                          handleApplyUrl();
                        }
                      }}
                      placeholder="https://harness-phone.tail956e36.ts.net"
                      className={`flex-1 min-w-0 min-h-11 bg-canvas border rounded-sm px-3 py-2 text-entry font-mono text-ink placeholder:text-ink-muted focus:border-accent disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed ${PRESS_TRANSITION_CLASS} ${
                        isUrlDirty ? "border-warning" : "border-input"
                      }`}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleApplyUrl}
                      className={`${SECONDARY_BUTTON_CLASS} shrink-0`}
                    >
                      Apply &amp; Sync
                    </button>
                  </div>
                  {isUrlDirty && (
                    <p className="font-mono text-meta text-warning">
                      Unsynced URL — choose Apply &amp; Sync to reconnect.
                    </p>
                  )}
                </div>
              </section>

              {/* Run Defaults Section */}
              <section className="pt-6 border-t border-border space-y-4">
                <div className="space-y-1">
                  <h3 className="text-section text-ink">Run defaults</h3>
                  <p className="text-meta font-mono text-ink-muted">
                    Stored in SQLite when you choose Save to Phone.
                  </p>
                </div>

                <div className="space-y-2">
                  <span
                    id="settings-default-provider-label"
                    className="block text-action text-ink"
                  >
                    Default LLM Provider
                  </span>
                  <div
                    id="settings-default-provider"
                    role="radiogroup"
                    aria-labelledby="settings-default-provider-label"
                    className="grid grid-cols-1 gap-1.5"
                  >
                    {PROVIDER_OPTIONS.map((opt, idx) => {
                      const selected = defaultProvider === opt.value;
                      return (
                        <button
                          key={opt.value}
                          ref={(el) => {
                            providerRefs.current[idx] = el;
                          }}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={saving}
                          onClick={() => setDefaultProvider(opt.value)}
                          onKeyDown={(ev) => handleProviderKeyDown(ev, idx)}
                          className={`min-h-11 px-3 py-2 rounded-sm border text-left font-mono text-log flex items-center justify-between gap-2 cursor-pointer disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed ${PRESS_TRANSITION_CLASS} ${
                            selected
                              ? "bg-surface-active text-ink border-accent"
                              : "bg-canvas text-ink-secondary border-border hover:bg-surface-hover hover:text-ink active:bg-surface-active"
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          <span
                            aria-hidden="true"
                            className={`text-meta font-mono shrink-0 ${
                              selected ? "text-accent font-semibold" : "text-ink-muted"
                            }`}
                          >
                            {selected ? "✓" : " "}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="settings-default-model"
                    className="block text-action text-ink"
                  >
                    Default Model
                  </label>
                  <input
                    id="settings-default-model"
                    type="text"
                    disabled={saving}
                    value={defaultModel}
                    onChange={(ev) => setDefaultModel(ev.target.value)}
                    placeholder="claude-sonnet-4-20250514"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="settings-system-prompt"
                    className="block text-action text-ink"
                  >
                    System Prompt
                  </label>
                  <textarea
                    id="settings-system-prompt"
                    rows={3}
                    disabled={saving}
                    value={systemPrompt}
                    onChange={(ev) => setSystemPrompt(ev.target.value)}
                    className={TEXTAREA_CLASS}
                  />
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="settings-openai-base"
                    className="block text-action text-ink"
                  >
                    OpenAI-Compatible Base URL (OpenAI / OpenRouter / Ollama)
                  </label>
                  <input
                    id="settings-openai-base"
                    type="url"
                    disabled={saving}
                    value={openaiBase}
                    onChange={(ev) => setOpenaiBase(ev.target.value)}
                    placeholder="https://api.openai.com/v1"
                    className={INPUT_CLASS}
                  />
                </div>
              </section>
            </div>
          ) : (
            <div
              key="auth"
              id="settings-panel-auth"
              role="tabpanel"
              aria-labelledby="settings-tab-auth"
              className="ui-enter-fade space-y-6"
            >
              {/* Google Antigravity OAuth Section */}
              <section className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-section text-ink">
                      Google Antigravity OAuth
                    </h3>
                    <p className="font-mono text-meta text-ink-muted flex items-center gap-2 flex-wrap">
                      <span>{agyVersionBadge}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          antigravityAuth.signed_in
                            ? "text-success font-semibold"
                            : "text-warning font-semibold"
                        }
                      >
                        {antigravityAuth.signed_in
                          ? "✓ Signed In"
                          : "× Not Signed In"}
                      </span>
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={authBusy || refreshingAuth}
                    aria-busy={refreshingAuth || undefined}
                    onClick={() => {
                      void handleRefreshAntigravity();
                    }}
                    aria-label="Refresh Antigravity status"
                    title="Refresh Antigravity status"
                    className={ICON_BUTTON_CLASS}
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={`w-[18px] h-[18px] ${
                        refreshingAuth ? "motion-safe:animate-spin-fast" : ""
                      }`}
                    />
                  </button>
                </div>

                {antigravityAuth.status_text && (
                  <p className="font-mono text-log text-ink-secondary break-words border-l border-border-bright pl-3 py-1 bg-canvas">
                    {antigravityAuth.status_text}
                  </p>
                )}

                {authErr && (
                  <p
                    role="alert"
                    className="ui-enter-notice border border-error bg-canvas px-3 py-2 font-mono text-meta text-error break-words"
                  >
                    × {authErr}
                  </p>
                )}

                {antigravityAuth.signed_in ? (
                  <div className="border-t border-border pt-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-meta font-semibold text-success">
                        ✓ Connected to Google Antigravity
                      </span>
                      <button
                        type="button"
                        disabled={authBusy}
                        aria-busy={authBusy || undefined}
                        onClick={() => {
                          setConfirmSignOutOpen(true);
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-sm bg-canvas border border-error text-error text-action hover:bg-surface-hover active:bg-surface-active disabled:bg-surface disabled:border-border disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer shrink-0 ${PRESS_TRANSITION_CLASS}`}
                      >
                        {authBusy && (
                          <Spinner size="xs" data-icon="inline-start" />
                        )}
                        <span>{authBusy ? "Signing out..." : "Sign Out"}</span>
                      </button>
                    </div>

                    {antigravityAuth.models.length > 0 && (
                      <p className="font-mono text-meta text-ink-secondary break-words">
                        Models: {antigravityAuth.models.join(" · ")}
                      </p>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      void startOneClickGoogleLogin();
                    }}
                    className={`w-full ${SECONDARY_BUTTON_CLASS} inline-flex items-center justify-center gap-2`}
                  >
                    <span>Sign in with Google</span>
                  </button>
                )}
              </section>

              {/* Phone-Only API Keys Section */}
              <section className="pt-6 border-t border-border space-y-4">
                <div className="space-y-1">
                  <h3 className="text-section text-ink">Provider API Keys</h3>
                  <p className="font-mono text-meta text-ink-muted">
                    Stored on phone only. Leave a field blank to keep the
                    existing key.
                  </p>
                </div>

                {/* Anthropic */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="settings-key-anthropic"
                      className="text-action text-ink"
                    >
                      Anthropic API Key
                    </label>
                    <KeyStatusText configured={settings.has_anthropic_key} />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="settings-key-anthropic"
                      type={showAnthropic ? "text" : "password"}
                      autoComplete="off"
                      disabled={saving}
                      value={keyAnthropic}
                      onChange={(ev) => setKeyAnthropic(ev.target.value)}
                      placeholder="sk-ant-... (leave blank to keep existing)"
                      className={`flex-1 min-w-0 ${INPUT_CLASS}`}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setShowAnthropic((v) => !v)}
                      aria-label={
                        showAnthropic
                          ? "Hide Anthropic API key"
                          : "Reveal Anthropic API key"
                      }
                      className={ICON_BUTTON_CLASS}
                    >
                      {showAnthropic ? (
                        <EyeOff aria-hidden="true" className="w-[18px] h-[18px]" />
                      ) : (
                        <Eye aria-hidden="true" className="w-[18px] h-[18px]" />
                      )}
                    </button>
                  </div>
                </div>

                {/* OpenAI */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="settings-key-openai"
                      className="text-action text-ink"
                    >
                      OpenAI API Key
                    </label>
                    <KeyStatusText configured={settings.has_openai_key} />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="settings-key-openai"
                      type={showOpenai ? "text" : "password"}
                      autoComplete="off"
                      disabled={saving}
                      value={keyOpenai}
                      onChange={(ev) => setKeyOpenai(ev.target.value)}
                      placeholder="sk-... (leave blank to keep existing)"
                      className={`flex-1 min-w-0 ${INPUT_CLASS}`}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setShowOpenai((v) => !v)}
                      aria-label={
                        showOpenai
                          ? "Hide OpenAI API key"
                          : "Reveal OpenAI API key"
                      }
                      className={ICON_BUTTON_CLASS}
                    >
                      {showOpenai ? (
                        <EyeOff aria-hidden="true" className="w-[18px] h-[18px]" />
                      ) : (
                        <Eye aria-hidden="true" className="w-[18px] h-[18px]" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Gemini */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="settings-key-gemini"
                      className="text-action text-ink"
                    >
                      Google Gemini API Key
                    </label>
                    <KeyStatusText configured={settings.has_gemini_key} />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="settings-key-gemini"
                      type={showGemini ? "text" : "password"}
                      autoComplete="off"
                      disabled={saving}
                      value={keyGemini}
                      onChange={(ev) => setKeyGemini(ev.target.value)}
                      placeholder="AIza... (leave blank to keep existing)"
                      className={`flex-1 min-w-0 ${INPUT_CLASS}`}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setShowGemini((v) => !v)}
                      aria-label={
                        showGemini
                          ? "Hide Google Gemini API key"
                          : "Reveal Google Gemini API key"
                      }
                      className={ICON_BUTTON_CLASS}
                    >
                      {showGemini ? (
                        <EyeOff aria-hidden="true" className="w-[18px] h-[18px]" />
                      ) : (
                        <Eye aria-hidden="true" className="w-[18px] h-[18px]" />
                      )}
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Non-truncated save error banner */}
        {isSaveError && (
          <div
            id="settings-sheet-desc"
            role="alert"
            className="ui-enter-notice px-3 sm:px-4 py-2.5 border-t border-error bg-canvas font-mono text-meta text-error break-words shrink-0"
          >
            × {statusMsg}
          </div>
        )}

        {/* Footer */}
        <div className="px-3 sm:px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-border bg-surface flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 shrink-0">
          {isSaveError ? (
            <span className="font-mono text-meta text-ink-muted">
              API keys are saved exclusively in your Pixel 7 Pro SQLite DB.
            </span>
          ) : (
            <span
              id="settings-sheet-desc"
              className="font-mono text-meta text-ink-secondary"
            >
              {statusMsg}
            </span>
          )}
          <button
            type="button"
            disabled={saving}
            aria-busy={saving || undefined}
            onClick={() => {
              void handleSave();
            }}
            className={`inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-sm bg-accent text-accent-foreground border border-accent hover:border-ink active:bg-surface-active active:text-ink disabled:bg-surface-active disabled:border-border-bright disabled:text-ink disabled:cursor-not-allowed text-action cursor-pointer shrink-0 ${PRESS_TRANSITION_CLASS}`}
          >
            {saving ? (
              <Spinner size="sm" data-icon="inline-start" />
            ) : (
              <Save
                data-icon="inline-start"
                aria-hidden="true"
                className="w-[18px] h-[18px] shrink-0"
              />
            )}
            <span>{saving ? "Saving..." : "Save to Phone"}</span>
          </button>
        </div>
      </div>

      {confirmSignOutOpen && (
        <div
          className="ui-enter-backdrop fixed inset-0 z-[60] bg-canvas/72 flex items-center justify-center p-3 sm:p-4"
          onClick={(ev) => {
            ev.stopPropagation();
            if (ev.target === ev.currentTarget && !authBusy) {
              setConfirmSignOutOpen(false);
            }
          }}
        >
          <div
            ref={confirmDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-signout-title"
            aria-describedby="confirm-signout-desc"
            tabIndex={-1}
            onKeyDown={(ev) => trapFocusKeyDown(ev, confirmDialogRef.current)}
            onClick={(ev) => ev.stopPropagation()}
            className="ui-enter-dialog w-full max-w-md bg-surface border border-border-bright"
          >
            <div className="px-4 py-4 border-b border-border flex items-start gap-3">
              <AlertTriangle
                aria-hidden="true"
                className="w-5 h-5 text-destructive shrink-0 mt-0.5"
              />
              <div className="min-w-0 space-y-1.5">
                <h3
                  id="confirm-signout-title"
                  className="text-section text-ink"
                >
                  Sign out of Google Antigravity?
                </h3>
                <p
                  id="confirm-signout-desc"
                  className="text-reading text-ink-secondary"
                >
                  This disconnects Google Antigravity OAuth on your Pixel 7 Pro.
                  You will need to sign in again to run Antigravity models.
                </p>
              </div>
            </div>

            <div className="px-4 py-3 bg-surface flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => setConfirmSignOutOpen(false)}
                className={SECONDARY_BUTTON_CLASS}
              >
                Cancel
              </button>
              <button
                ref={confirmSignOutBtnRef}
                type="button"
                data-confirm="true"
                disabled={authBusy}
                aria-busy={authBusy || undefined}
                onClick={() => {
                  void handleLogoutAntigravity();
                }}
                className={`min-h-11 px-4 rounded-sm bg-destructive text-destructive-foreground border border-destructive hover:border-ink active:bg-surface-active active:text-destructive disabled:bg-surface-active disabled:border-border-bright disabled:text-ink disabled:cursor-not-allowed text-action inline-flex items-center justify-center gap-2 cursor-pointer ${PRESS_TRANSITION_CLASS}`}
              >
                {authBusy && <Spinner size="sm" data-icon="inline-start" />}
                <span>{authBusy ? "Signing out..." : "Sign Out"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
