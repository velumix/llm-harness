import { AlertTriangle, Copy, Play, Sparkles, Square } from "lucide-react";
import { useMemo, type MouseEvent } from "react";
import { copyToClipboard } from "../api";
import { renderMarkdownSafe } from "../markdown";
import { useApp } from "../store";
import { formatDuration } from "../types";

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

  return (
    <section
      aria-label="LLM Scratchpad"
      className="flex-1 min-h-0 flex flex-col bg-[#090c12]"
    >
      {/* Pane Header */}
      <div className="h-9 shrink-0 px-3.5 bg-[#0c111a] border-b border-[#1c2638] flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 truncate">
            LLM Scratchpad
          </span>
          {selectedRunId && (
            <span className="hidden sm:inline text-[11px] font-mono text-slate-500 truncate">
              {selectedRunId}
            </span>
          )}
          {isSelectedActive && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/35 text-[10px] font-mono text-amber-300 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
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
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/45 text-[11px] font-medium text-rose-300 cursor-pointer transition"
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
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#101724] hover:bg-[#172133] disabled:opacity-45 disabled:pointer-events-none border border-[#1c2638] hover:border-[#2c3d59] text-[11px] text-slate-300 cursor-pointer transition"
          >
            <Copy className="w-3 h-3" />
            <span>Copy</span>
          </button>

          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono border border-[#1c2638] bg-[#090d14] text-slate-400 tabular-nums">
            {statusBadge}
          </span>
        </div>
      </div>

      {/* Composer Bar */}
      <div className="shrink-0 p-3 bg-[#0b0f17] border-b border-[#1c2638] space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="Provider"
            value={composerProvider}
            onChange={(e) => setComposerProvider(e.target.value)}
            className="bg-[#070a10] border border-[#1c2638] hover:border-[#2c3d59] focus:border-sky-500/70 focus:outline-none rounded-md px-2.5 py-1 text-xs text-slate-200 font-mono transition"
          >
            <option value="antigravity">Google Antigravity (OAuth)</option>
            <option value="echo">Echo (Local Stream Test)</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="openai">OpenAI / Compatible</option>
            <option value="gemini">Google Gemini</option>
            <option value="shell">Termux Shell</option>
          </select>

          <input
            type="text"
            aria-label="Model"
            list="scratchpad-model-options"
            value={composerModel}
            disabled={modelDisabled}
            placeholder={modelPlaceholder}
            onChange={(e) => setComposerModel(e.target.value)}
            className="w-full sm:w-52 bg-[#070a10] disabled:opacity-45 border border-[#1c2638] hover:border-[#2c3d59] focus:border-sky-500/70 focus:outline-none rounded-md px-2.5 py-1 text-xs font-mono text-slate-200 placeholder:text-slate-500 transition"
          />
          <datalist id="scratchpad-model-options">
            {modelSuggestions.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>

          <div className="flex items-center gap-1.5 ml-auto flex-wrap">
            <button
              type="button"
              onClick={() => {
                setComposerProvider("echo");
                setComposerPrompt(
                  "Summarize this Pixel 7 Pro Tailscale architecture and verify Markdown streaming.",
                );
              }}
              className="px-2 py-0.5 rounded-full text-[11px] bg-[#101724] hover:bg-[#172133] border border-[#1c2638] hover:border-[#2c3d59] text-slate-300 cursor-pointer transition"
            >
              Test Echo
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerProvider("shell");
                setComposerPrompt("uname -a && uptime && df -h /data");
              }}
              className="px-2 py-0.5 rounded-full text-[11px] bg-[#101724] hover:bg-[#172133] border border-[#1c2638] hover:border-[#2c3d59] text-slate-300 cursor-pointer transition"
            >
              Phone Sysinfo
            </button>
          </div>
        </div>

        <div className="flex gap-2 items-end">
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
            className="flex-1 bg-[#070a10] border border-[#1c2638] hover:border-[#2c3d59] focus:border-sky-500/70 focus:outline-none rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 resize-y min-h-[54px] max-h-40 transition"
          />

          <button
            type="button"
            onClick={submitAction}
            disabled={!composerPrompt.trim()}
            aria-label="Run prompt"
            className="h-[54px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:pointer-events-none text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm shadow-emerald-950/50 cursor-pointer transition shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run</span>
          </button>
        </div>
      </div>

      {/* Rendered Output Viewport */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
        {hasError && (
          <div
            role="alert"
            className="max-w-4xl mx-auto rounded-lg bg-rose-500/10 border border-rose-500/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-200"
          >
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="font-semibold text-rose-300">Run Failed</div>
              <div className="font-mono text-[11px] break-words text-rose-200/90">
                {errorMessage}
              </div>
            </div>
          </div>
        )}

        {!renderedMd ? (
          isSelectedActive ? (
            <div className="max-w-4xl mx-auto rounded-xl bg-[#0c111a] border border-[#1c2638] p-5 shadow-lg shadow-black/20">
              {selectedRun && (
                <div className="mb-3 pb-2.5 border-b border-[#1c2638] flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                  <span className="truncate text-slate-300">{selectedRun.prompt}</span>
                  <span className="shrink-0 text-sky-400">
                    {selectedRun.provider} · {selectedRun.model}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                <span className="inline-block w-2 h-4 bg-sky-400/80 animate-pulse rounded-xs" />
                <span>Waiting for first streamed token from Pixel 7 Pro...</span>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto gap-2.5 py-8">
              <div className="w-11 h-11 rounded-xl bg-[#0c111a] border border-[#1c2638] flex items-center justify-center text-sky-400 shadow-lg shadow-black/30">
                <Sparkles className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-200">
                LLM Scratchpad Ready
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                Stream live syntax-highlighted Markdown responses from Google
                Antigravity, Anthropic, OpenAI/Ollama, Gemini, Python plugins, or
                local Echo directly through your Pixel 7 Pro over Tailscale HTTPS.
              </p>
              <p className="text-[11px] font-mono text-slate-500">
                Press <span className="text-slate-300">Ctrl+Enter</span> to dispatch
              </p>
            </div>
          )
        ) : (
          <div className="max-w-4xl mx-auto rounded-xl bg-[#0c111a] border border-[#1c2638] p-4 sm:p-5 shadow-lg shadow-black/25">
            {selectedRun && (
              <div className="mb-3 pb-2.5 border-b border-[#1c2638] flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <span className="truncate text-slate-300">{selectedRun.prompt}</span>
                <span className="shrink-0 text-sky-400">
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
                className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-mono text-sky-400"
              >
                <span className="inline-block w-2 h-3.5 bg-sky-400 animate-pulse rounded-xs" />
                <span>streaming...</span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
