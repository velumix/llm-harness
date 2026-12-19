import DOMPurify from "dompurify";
import hljs from "highlight.js";
import { Marked } from "marked";

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    code({ text, lang }) {
      const rawLang = (lang ?? "").trim().split(/\s+/)[0] ?? "";
      const language = rawLang && hljs.getLanguage(rawLang) ? rawLang : undefined;
      const highlighted = language
        ? hljs.highlight(text, { language }).value
        : hljs.highlightAuto(text).value;
      const cls = language ? `hljs language-${language}` : "hljs";
      const label = escapeHtml(language ?? (rawLang || "code"));
      return `<div class="md-code-block"><div class="md-code-header"><span class="md-code-lang">${label}</span><button type="button" class="md-copy-btn" data-copy-code="1" aria-label="Copy code">Copy</button></div><pre><code class="${cls}">${highlighted}</code></pre></div>`;
    },
  },
});

export function renderMarkdownSafe(raw: string): string {
  if (!raw) return "";
  const html = marked.parse(raw, { async: false });
  return DOMPurify.sanitize(typeof html === "string" ? html : "", {
    USE_PROFILES: { html: true },
    ADD_TAGS: ["button"],
    ADD_ATTR: ["data-copy-code", "type", "aria-label"],
  });
}
