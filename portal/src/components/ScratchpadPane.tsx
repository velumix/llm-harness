import {
  AlertTriangle,
  Copy,
  HardDrive,
  Play,
  Sparkles,
  Square,
  Terminal,
} from "lucide-react";
import { useMemo, type MouseEvent } from "react";
import { copyToClipboard } from "../api";
import { renderMarkdownSafe } from "../markdown";
import { useApp } from "../store";
import { formatDuration } from "../types";

interface SuggestionPill {
  label: string;
  provider: string;
  prompt: string;
  icon: "sparkles" | "terminal" | "storage";
}

const EMPTY_SUGGESTIONS: SuggestionPill[] = [
  {
    label: "Test Echo",
    provider: "echo",
    prompt:
      "Summarize this Pixel 7 Pro Tailscale architecture and verify Markdown streaming.",
    icon: "sparkles",
  },
  {
    label: "Phone Sysinfo",
    provider: "shell",
    prompt: "uname -a && uptime && df -h /data",
    icon: "terminal",
  },
  {
    label: "Storage & Memory",
    provider: "shell",
    prompt: "df -h /data && free -h",
    icon: "storage",
  },
];

export function ScratchpadPane() {
  const {
    selectedRunId,
    selectedRun,
    isSelectedActive,
    wsStatus,
    wsDurationMs,
    streamOutput,
    antigravityAuth,
    composerProvider,
    setComposerProvider,
    composerModel,
    setComposerModel,
    composerPrompt,
    setComposerPrompt,
    launchRun,
    cancelSelected,
    notify,
  } = useApp();

  const submitAction = () => {
    const prompt = composerPrompt;
    if (!prompt.trim()) return;
    const isShell = composerProvider === "shell" || prompt.trim().startsWith("/sh ");
    const mode = isShell ? "shell" : "llm";
    const provider = isShell ? "shell" : composerProvider;
    const model = composerModel;
    setComposerPrompt("");
    void launchRun(mode, provider, model, prompt);
  };

  const modelPlaceholder = (() => {
    switch (composerProvider) {
      case "antigravity":
        return antigravityAuth.signed_in && antigravityAuth.models.length > 0
          ? antigravityAuth.models[0]
          : "default (or model name)";
      case "anthropic":
        return "claude-sonnet-4-20250514";
      case "openai":
        return "gpt-4o-mini";
      case "gemini":
        return "gemini-2.5-flash";
      case "shell":
        return "termux-bash";
      default:
        return "local-echo";
    }
  })();

  const modelDisabled = composerProvider === "shell" || composerProvider === "echo";

  const modelSuggestions = useMemo(() => {
    if (composerProvider === "antigravity" && antigravityAuth.signed_in) {
      return antigravityAuth.models;
    }
    if (composerProvider === "anthropic") {
      return ["claude-sonnet-4-20250514", "claude-3-7-sonnet-latest"];
    }
    if (composerProvider === "openai") {
      return ["gpt-4o-mini", "gpt-4.1-mini"];
    }
    if (composerProvider === "gemini") {
      return ["gemini-2.5-flash", "gemini-2.5-pro"];
    }
    return [];
  }, [antigravityAuth.models, antigravityAuth.signed_in, composerProvider]);

  const renderedMd = useMemo(
    () => (streamOutput ? renderMarkdownSafe(streamOutput) : ""),
    [streamOutput],
  );

  const dur = formatDuration(wsDurationMs);
  const statusBadge = dur ? `${wsStatus} · ${dur}` : wsStatus;

  const hasError =
    Boolean(selectedRun?.error?.trim()) || selectedRun?.status === "failed";
  const errorMessage =
    selectedRun?.error?.trim() ||
    (selectedRun?.status === "failed"
      ? "Run failed without a detailed error message. Check the Termux Console for stderr."
      : "");

  const handleProseClick = (ev: MouseEvent<HTMLDivElement>) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>("[data-copy-code]");
    if (!btn) return;
    const code =
      btn.closest(".md-code-block")?.querySelector("pre code")?.textContent ?? "";
    if (!code) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code);
    } else {
      copyToClipboard(code);
    }
    notify("Copied code block");
  };

  const applySuggestion = (pill: SuggestionPill) => {
    setComposerProvider(pill.provider);
    setComposerPrompt(pill.prompt);
  };

  return (
    <section
      aria-label="LLM Scratchpad"
      className="flex-1 min-h-0 flex flex-col bg-canvas"
    >
      {/* Pane Header */}
      <div className="h-9 shrink-0 px-3.5 bg-surface border-b border-border flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
          <span className="label-display text-[11px] font-medium text-ink-secondary truncate">
            LLM Scratchpad
          </span>
          {selectedRunId && (
            <span className="hidden sm:inline text-[11px] font-mono text-ink-muted truncate">
              {selectedRunId}
            </span>
          )}
          {isSelectedActive && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent/10 border border-accent/25 text-[10px] font-mono text-accent/90 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-accent/70 motion-safe:animate-pulse" />
              <span>streaming</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isSelectedActive && (
            <button
              type="button"
              onClick={() => void cancelSelected()}
              aria-label="Stop active run"
              className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-error/10 hover:bg-error/20 border border-error/30 text-[11px] font-medium text-error cursor-pointer transition-colors"
            >
              <Square className="w-3 h-3" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            disabled={!streamOutput}
            onClick={() => {
              if (streamOutput) {
                copyToClipboard(streamOutput);
                notify("Copied Markdown output");
              }
            }}
            aria-label="Copy Markdown output"
            className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface-raised hover:bg-surface-hover disabled:opacity-40 disabled:pointer-events-none border border-border hover:border-border-bright text-[11px] text-ink-secondary hover:text-ink cursor-pointer transition-colors"
          >
            <Copy className="w-3 h-3" />
            <span>Copy</span>
          </button>

          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono border border-border-subtle bg-sunken text-ink-secondary tabular-nums">
            {statusBadge}
          </span>
        </div>
      </div>

      {/* Composer Card (flat raised teal surface, cream hairline, transparent textarea, bottom-right cream primary fill) */}
      <div className="shrink-0 px-3 sm:px-4 py-3 bg-canvas border-b border-border-subtle">
        <div className="max-w-4xl mx-auto rounded-lg bg-surface-raised border border-border focus-within:border-border-bright focus-within:ring-1 focus-within:ring-accent/55 transition-colors">
          <textarea
            rows={2}
            aria-label="Prompt input"
            value={composerPrompt}
            onChange={(e) => setComposerPrompt(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                submitAction();
              }
            }}
            placeholder="Prompt an LLM or type a Termux command... (Ctrl+Enter to dispatch)"
            className="block w-full bg-transparent border-0 focus:outline-none focus-visible:shadow-none px-3.5 pt-3 pb-2 text-sm leading-relaxed font-sans text-ink placeholder:text-ink-muted resize-y min-h-[54px] max-h-40"
          />

          {/* Internal Toolbar Row */}
          <div className="px-2.5 py-2 border-t border-border-subtle flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
              <select
                aria-label="Provider"
                value={composerProvider}
                onChange={(e) => setComposerProvider(e.target.value)}
                className="bg-transparent hover:bg-surface-hover border border-transparent hover:border-border-subtle rounded-md px-2 py-1 text-xs font-mono text-ink-secondary hover:text-ink focus:text-ink cursor-pointer transition-colors max-w-full"
              >
                <option value="antigravity" className="bg-surface-raised text-ink">
                  Google Antigravity (OAuth)
                </option>
                <option value="echo" className="bg-surface-raised text-ink">
                  Echo (Local Stream Test)
                </option>
                <option value="anthropic" className="bg-surface-raised text-ink">
                  Anthropic (Claude)
                </option>
                <option value="openai" className="bg-surface-raised text-ink">
                  OpenAI / Compatible
                </option>
                <option value="gemini" className="bg-surface-raised text-ink">
                  Google Gemini
                </option>
                <option value="shell" className="bg-surface-raised text-ink">
                  Termux Shell
                </option>
              </select>

              <span
                aria-hidden="true"
                className="hidden sm:inline-block h-3.5 w-px bg-border-subtle shrink-0"
              />

              <input
                type="text"
                aria-label="Model"
                list="scratchpad-model-options"
                value={composerModel}
                disabled={modelDisabled}
                placeholder={modelPlaceholder}
                onChange={(e) => setComposerModel(e.target.value)}
                className="w-44 sm:w-52 bg-transparent hover:bg-surface-hover focus:bg-sunken/70 disabled:opacity-40 disabled:pointer-events-none border border-transparent hover:border-border-subtle focus:border-border rounded-md px-2 py-1 text-xs font-mono text-ink-secondary focus:text-ink placeholder:text-ink-muted transition-colors"
              />
              <datalist id="scratchpad-model-options">
                {modelSuggestions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <span className="hidden md:inline text-[10px] font-mono text-ink-muted select-none">
                Ctrl+Enter
              </span>
              <button
                type="button"
                onClick={submitAction}
                disabled={!composerPrompt.trim()}
                aria-label="Run prompt"
                className="h-7 px-3 rounded-md bg-primary hover:bg-primary/90 text-primary-foreground disabled:bg-surface-hover disabled:text-ink-muted disabled:border disabled:border-border-subtle disabled:pointer-events-none text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Run</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Rendered Output Viewport */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
        {hasError && (
          <div
            role="alert"
            className="max-w-4xl mx-auto rounded-lg bg-error/10 border border-error/30 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-ink"
          >
            <AlertTriangle className="w-4 h-4 text-error shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="label-display text-[11px] font-medium text-error">
                Run Failed
              </div>
              <div className="font-mono text-[11px] break-words text-ink-secondary">
                {errorMessage}
              </div>
            </div>
          </div>
        )}

        {!renderedMd ? (
          isSelectedActive ? (
            <div className="max-w-4xl mx-auto rounded-lg bg-surface border border-border p-4 sm:p-5">
              {selectedRun && (
                <div className="mb-3 pb-2.5 border-b border-border-subtle flex items-center justify-between gap-2 text-[11px] font-mono text-ink-muted">
                  <span className="truncate text-ink-secondary">
                    {selectedRun.prompt}
                  </span>
                  <span className="shrink-0 text-ink-muted">
                    {selectedRun.provider} · {selectedRun.model}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2 text-xs font-mono text-ink-secondary">
                <span className="inline-block w-1.5 h-4 bg-accent/35 motion-safe:animate-pulse rounded-[1px]" />
                <span>Waiting for first streamed token from Pixel 7 Pro...</span>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto gap-3 py-8 px-2">
              <h2 className="label-display text-lg font-medium text-ink">
                LLM Scratchpad Ready
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed max-w-md">
                Stream live syntax-highlighted Markdown responses from Google
                Antigravity, Anthropic, OpenAI/Ollama, Gemini, Python plugins, or
                local Echo directly through your Pixel 7 Pro over Tailscale HTTPS.
              </p>

              <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                {EMPTY_SUGGESTIONS.map((pill) => (
                  <button
                    key={pill.label}
                    type="button"
                    onClick={() => applySuggestion(pill)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface hover:bg-surface-hover border border-border hover:border-border-bright text-xs text-ink-secondary hover:text-ink cursor-pointer transition-colors"
                  >
                    {pill.icon === "sparkles" && (
                      <Sparkles className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                    )}
                    {pill.icon === "terminal" && (
                      <Terminal className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                    )}
                    {pill.icon === "storage" && (
                      <HardDrive className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                    )}
                    <span>{pill.label}</span>
                  </button>
                ))}
              </div>

              <p className="text-[11px] font-mono text-ink-muted pt-1">
                Press <span className="text-ink-secondary">Ctrl+Enter</span> to dispatch
              </p>
            </div>
          )
        ) : (
          <div className="max-w-4xl mx-auto rounded-lg bg-surface border border-border p-4 sm:p-5">
            {selectedRun && (
              <div className="mb-3 pb-2.5 border-b border-border-subtle flex items-center justify-between gap-2 text-[11px] font-mono text-ink-muted">
                <span className="truncate text-ink-secondary">
                  {selectedRun.prompt}
                </span>
                <span className="shrink-0 text-ink-muted">
                  {selectedRun.provider} · {selectedRun.model}
                </span>
              </div>
            )}
            <div
              className="md-prose"
              onClick={handleProseClick}
              dangerouslySetInnerHTML={{ __html: renderedMd }}
            />
            {isSelectedActive && (
              <div
                aria-label="Streaming response in progress"
                className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-mono text-accent/75"
              >
                <span className="inline-block w-1.5 h-3.5 bg-accent/35 motion-safe:animate-pulse rounded-[1px]" />
                <span>streaming...</span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
