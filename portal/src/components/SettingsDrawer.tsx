import {
  AlertTriangle,
  Eye,
  EyeOff,
  RefreshCw,
  Save,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api";
import { useApp } from "../store";
import type { SettingsPatch } from "../types";
import { Spinner } from "./ui/motion";

const PROVIDER_OPTIONS = [
  { value: "antigravity", label: "Google Antigravity (OAuth)" },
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
  "w-full h-9 bg-sunken border border-border rounded-md px-2.5 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35 disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,border-color,color] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none";

const TEXTAREA_CLASS =
  "w-full bg-sunken border border-border rounded-md px-2.5 py-2 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35 disabled:opacity-50 disabled:cursor-not-allowed resize-y transition-[background-color,border-color,color] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none";

const BUTTON_MOTION_CLASS =
  "transition-[background-color,border-color,color,opacity,transform] duration-[var(--motion-duration-fast)] ease-standard active:duration-100 active:ease-snappy motion-safe:enabled:active:[transform:scale(0.97)] motion-reduce:transition-none";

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
  const activeTabIdx = Math.max(
    0,
    SETTINGS_TABS.findIndex((t) => t.id === activeTab),
  );

  return createPortal(
    <div
      className="ui-enter-backdrop fixed inset-0 z-50 bg-canvas/80 backdrop-blur-xs flex justify-end"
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
        className="ui-enter-drawer-right w-full max-w-md h-dvh bg-surface-raised border-l border-border shadow-2xl flex flex-col focus:outline-none"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="h-12 shrink-0 px-4 border-b border-border bg-surface flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Settings
              aria-hidden="true"
              className="w-4 h-4 text-ink-secondary shrink-0"
            />
            <h2 className="label-display text-sm font-medium text-ink-secondary truncate">
              Phone Daemon <span id="settings-sheet-title">Settings</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
            title="Close (Esc)"
            className={`min-h-8 min-w-8 flex items-center justify-center rounded-md text-ink-secondary hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover cursor-pointer ${BUTTON_MOTION_CLASS}`}
          >
            <X aria-hidden="true" className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Tab Bar */}
        <div className="px-4 py-2.5 border-b border-border-subtle bg-surface shrink-0">
          <div
            role="tablist"
            aria-label="Settings sections"
            className="relative grid grid-cols-2 p-1 rounded-md bg-sunken border border-border"
          >
            <span
              aria-hidden="true"
              data-slot="tab-indicator"
              className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-sm bg-surface-active border border-accent/50 transition-transform duration-[var(--motion-duration-panel)] ease-out-expo motion-reduce:transition-none"
              style={{ transform: `translateX(${activeTabIdx * 100}%)` }}
            />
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
                  className={`relative z-10 h-8 px-2.5 rounded-sm text-xs font-medium cursor-pointer border border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${BUTTON_MOTION_CLASS} ${
                    selected
                      ? "bg-transparent text-ink"
                      : "bg-transparent text-ink-secondary hover:text-ink focus-visible:text-ink hover:bg-surface-hover/50 focus-visible:bg-surface-hover/50"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {activeTab === "defaults" ? (
            <div
              key="defaults"
              id="settings-panel-defaults"
              role="tabpanel"
              aria-labelledby="settings-tab-defaults"
              className="ui-enter-fade space-y-4"
            >
              {/* Daemon URL Card */}
              <section className="rounded-lg bg-surface border border-border p-3.5 space-y-2.5">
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
                    className={`flex-1 min-w-0 h-9 bg-sunken border rounded-md px-2.5 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35 disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,border-color,color] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none ${
                      isUrlDirty ? "border-warning/60" : "border-border"
                    }`}
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleApplyUrl}
                    className={`h-9 px-3 rounded-md bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed border border-border hover:border-border-bright focus-visible:border-border-bright text-xs font-medium text-ink cursor-pointer shrink-0 ${BUTTON_MOTION_CLASS}`}
                  >
                    Apply &amp; Sync
                  </button>
                </div>
              </section>

              {/* Defaults & System Prompt Card */}
              <section className="rounded-lg bg-surface border border-border p-3.5 space-y-3.5">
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
                          className={`min-h-8 px-2.5 py-1 rounded-sm text-[11px] font-mono cursor-pointer border disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${BUTTON_MOTION_CLASS} ${
                            selected
                              ? "bg-surface-active text-ink border-accent/50"
                              : "bg-transparent text-ink-secondary hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover border-transparent"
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
                    className="block text-xs font-medium text-ink-secondary"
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

                <div className="space-y-1.5">
                  <label
                    htmlFor="settings-system-prompt"
                    className="block text-xs font-medium text-ink-secondary"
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

                <div className="space-y-1.5">
                  <label
                    htmlFor="settings-openai-base"
                    className="block text-xs font-medium text-ink-secondary"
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
              className="ui-enter-fade space-y-4"
            >
              {/* Google Antigravity OAuth Card */}
              <section className="rounded-lg bg-surface border border-border p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Sparkles
                        aria-hidden="true"
                        className="w-3.5 h-3.5 text-accent shrink-0"
                      />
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
                        {antigravityAuth.signed_in
                          ? "Signed In"
                          : "Not Signed In"}
                      </span>
                    </div>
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
                    className={`min-h-8 min-w-8 flex items-center justify-center rounded-md bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:cursor-not-allowed border border-border hover:border-border-bright focus-visible:border-border-bright text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer shrink-0 ${
                      refreshingAuth ? "disabled:opacity-75" : "disabled:opacity-45"
                    } ${BUTTON_MOTION_CLASS}`}
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={`w-3.5 h-3.5 ${refreshingAuth ? "motion-safe:animate-spin-fast" : ""}`}
                    />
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
                    className="ui-enter-notice text-[11px] font-mono text-error bg-error/10 border border-error/35 rounded-md px-2.5 py-1.5 break-words"
                  >
                    {authErr}
                  </p>
                )}

                {antigravityAuth.signed_in ? (
                  <div className="rounded-md bg-success/10 border border-success/30 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full bg-success shrink-0"
                        />
                        <span className="text-xs font-semibold text-ink truncate">
                          Connected to Google Antigravity
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={authBusy}
                        aria-busy={authBusy || undefined}
                        onClick={() => {
                          setConfirmSignOutOpen(true);
                        }}
                        className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-destructive/10 hover:bg-destructive/20 focus-visible:bg-destructive/20 disabled:cursor-not-allowed border border-destructive/35 text-destructive text-[11px] font-medium cursor-pointer shrink-0 ${
                          authBusy ? "disabled:opacity-75" : "disabled:opacity-45"
                        } ${BUTTON_MOTION_CLASS}`}
                      >
                        {authBusy && (
                          <Spinner size="xs" data-icon="inline-start" />
                        )}
                        <span>{authBusy ? "Signing out..." : "Sign Out"}</span>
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
                    className={`w-full h-9 px-3 rounded-md bg-primary hover:bg-primary/90 focus-visible:bg-primary/90 text-primary-foreground text-xs font-semibold cursor-pointer flex items-center justify-center gap-2 ${BUTTON_MOTION_CLASS}`}
                  >
                    <span>Sign in with Google</span>
                  </button>
                )}
              </section>

              {/* Phone-Only API Keys Card */}
              <section className="rounded-lg bg-surface border border-border p-3.5 space-y-3.5">
                <div className="label-display text-[11px] font-medium text-ink-muted">
                  Provider API Keys (Stored on Phone Only)
                </div>

                {/* Anthropic */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                    <label htmlFor="settings-key-anthropic">
                      Anthropic API Key
                    </label>
                    <KeyStatusBadge configured={settings.has_anthropic_key} />
                  </div>
                  <div className="relative flex items-center">
                    <input
                      id="settings-key-anthropic"
                      type={showAnthropic ? "text" : "password"}
                      autoComplete="off"
                      disabled={saving}
                      value={keyAnthropic}
                      onChange={(ev) => setKeyAnthropic(ev.target.value)}
                      placeholder="sk-ant-... (leave blank to keep existing)"
                      className="w-full h-9 bg-sunken border border-border rounded-md pl-2.5 pr-9 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35 disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,border-color,color] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none"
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
                      className={`absolute right-1.5 min-h-7 min-w-7 flex items-center justify-center rounded-sm text-ink-muted hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${BUTTON_MOTION_CLASS}`}
                    >
                      {showAnthropic ? (
                        <EyeOff aria-hidden="true" className="w-3.5 h-3.5" />
                      ) : (
                        <Eye aria-hidden="true" className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* OpenAI */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                    <label htmlFor="settings-key-openai">OpenAI API Key</label>
                    <KeyStatusBadge configured={settings.has_openai_key} />
                  </div>
                  <div className="relative flex items-center">
                    <input
                      id="settings-key-openai"
                      type={showOpenai ? "text" : "password"}
                      autoComplete="off"
                      disabled={saving}
                      value={keyOpenai}
                      onChange={(ev) => setKeyOpenai(ev.target.value)}
                      placeholder="sk-... (leave blank to keep existing)"
                      className="w-full h-9 bg-sunken border border-border rounded-md pl-2.5 pr-9 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35 disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,border-color,color] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none"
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
                      className={`absolute right-1.5 min-h-7 min-w-7 flex items-center justify-center rounded-sm text-ink-muted hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${BUTTON_MOTION_CLASS}`}
                    >
                      {showOpenai ? (
                        <EyeOff aria-hidden="true" className="w-3.5 h-3.5" />
                      ) : (
                        <Eye aria-hidden="true" className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Gemini */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                    <label htmlFor="settings-key-gemini">
                      Google Gemini API Key
                    </label>
                    <KeyStatusBadge configured={settings.has_gemini_key} />
                  </div>
                  <div className="relative flex items-center">
                    <input
                      id="settings-key-gemini"
                      type={showGemini ? "text" : "password"}
                      autoComplete="off"
                      disabled={saving}
                      value={keyGemini}
                      onChange={(ev) => setKeyGemini(ev.target.value)}
                      placeholder="AIza... (leave blank to keep existing)"
                      className="w-full h-9 bg-sunken border border-border rounded-md pl-2.5 pr-9 text-xs font-mono text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35 disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,border-color,color] duration-[var(--motion-duration-fast)] ease-standard motion-reduce:transition-none"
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
                      className={`absolute right-1.5 min-h-7 min-w-7 flex items-center justify-center rounded-sm text-ink-muted hover:text-ink focus-visible:text-ink hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${BUTTON_MOTION_CLASS}`}
                    >
                      {showGemini ? (
                        <EyeOff aria-hidden="true" className="w-3.5 h-3.5" />
                      ) : (
                        <Eye aria-hidden="true" className="w-3.5 h-3.5" />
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
            className="ui-enter-notice px-4 py-2 border-t border-error/35 bg-error/10 text-[11px] font-mono text-error break-words shrink-0"
          >
            {statusMsg}
          </div>
        )}

        {/* Footer */}
        <div className="p-4 border-t border-border bg-surface flex items-center justify-between gap-3 shrink-0">
          {isSaveError ? (
            <span className="text-[11px] text-ink-muted leading-snug">
              API keys are saved exclusively in your Pixel 7 Pro SQLite DB.
            </span>
          ) : (
            <span
              id="settings-sheet-desc"
              className="text-[11px] text-ink-secondary leading-snug"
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
            className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-primary hover:bg-primary/90 focus-visible:bg-primary/90 disabled:cursor-not-allowed text-primary-foreground text-xs font-semibold cursor-pointer shrink-0 ${
              saving ? "disabled:opacity-75" : "disabled:opacity-45"
            } ${BUTTON_MOTION_CLASS}`}
          >
            {saving ? (
              <Spinner size="sm" data-icon="inline-start" />
            ) : (
              <Save
                data-icon="inline-start"
                aria-hidden="true"
                className="w-3.5 h-3.5 shrink-0"
              />
            )}
            <span>{saving ? "Saving..." : "Save to Phone"}</span>
          </button>
        </div>
      </div>

      {confirmSignOutOpen && (
        <div
          className="ui-enter-backdrop fixed inset-0 z-[60] bg-canvas/80 backdrop-blur-[1px] flex items-center justify-center p-4"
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
            className="ui-enter-dialog [animation-duration:var(--motion-duration-panel)] w-full max-w-md rounded-lg bg-surface-raised border border-border shadow-2xl overflow-hidden focus:outline-none"
          >
            <div className="px-5 py-4 border-b border-border-subtle flex items-start gap-3">
              <div className="w-8 h-8 rounded-md bg-destructive/10 border border-destructive/30 flex items-center justify-center text-destructive shrink-0 mt-0.5">
                <AlertTriangle aria-hidden="true" className="w-4 h-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3
                  id="confirm-signout-title"
                  className="label-display text-sm font-medium text-ink"
                >
                  Sign out of Google Antigravity?
                </h3>
                <p
                  id="confirm-signout-desc"
                  className="text-xs text-ink-secondary leading-relaxed"
                >
                  This disconnects Google Antigravity OAuth on your Pixel 7 Pro.
                  You will need to sign in again to run Antigravity models.
                </p>
              </div>
            </div>

            <div className="px-5 py-3 bg-surface/60 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => setConfirmSignOutOpen(false)}
                className={`px-3 py-1.5 rounded-md bg-surface-raised hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed border border-border hover:border-border-bright focus-visible:border-border-bright text-xs font-medium text-ink-secondary hover:text-ink focus-visible:text-ink cursor-pointer ${BUTTON_MOTION_CLASS}`}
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
                className={`px-3.5 py-1.5 rounded-md bg-destructive hover:bg-destructive/90 focus-visible:bg-destructive/90 disabled:cursor-not-allowed text-destructive-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  authBusy ? "disabled:opacity-75" : "disabled:opacity-45"
                } ${BUTTON_MOTION_CLASS}`}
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
