import DOMPurify from "dompurify";
// Core + curated languages instead of the full highlight.js bundle
// (~190 languages): LLM output is overwhelmingly shell/code in a
// handful of languages. Saves roughly two-thirds of the JS payload
// on the phone-first portal. Theme CSS still comes from index.css.
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { Marked } from "marked";

hljs.registerLanguage("bash", bash);
hljs.registerLanguage("c", c);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("csharp", csharp);
hljs.registerLanguage("css", css);
hljs.registerLanguage("diff", diff);
hljs.registerLanguage("dockerfile", dockerfile);
hljs.registerLanguage("go", go);
hljs.registerLanguage("ini", ini);
hljs.registerLanguage("java", java);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("json", json);
hljs.registerLanguage("kotlin", kotlin);
hljs.registerLanguage("php", php);
hljs.registerLanguage("python", python);
hljs.registerLanguage("ruby", ruby);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("yaml", yaml);

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderCodeBlock(
  text: string,
  lang: string | undefined,
  highlight: boolean,
): string {
  const rawLang = (lang ?? "").trim().split(/\s+/)[0] ?? "";
  const language = rawLang && hljs.getLanguage(rawLang) ? rawLang : undefined;
  const body = highlight
    ? language
      ? hljs.highlight(text, { language }).value
      : hljs.highlightAuto(text).value
    : escapeHtml(text);
  const cls = highlight
    ? language
      ? `hljs language-${language}`
      : "hljs"
    : language
      ? `language-${language}`
      : "";
  const label = escapeHtml(language ?? (rawLang || "code"));
  const codeAttr = cls ? ` class="${cls}"` : "";
  return `<div class="md-code-block"><div class="md-code-header"><span class="md-code-lang">${label}</span><button type="button" class="md-copy-btn" data-copy-code="1" aria-label="Copy code">Copy</button></div><pre><code${codeAttr}>${body}</code></pre></div>`;
}

const markedSettled = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    code({ text, lang }) {
      return renderCodeBlock(text, lang, true);
    },
  },
});

const markedStreaming = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    code({ text, lang }) {
      return renderCodeBlock(text, lang, false);
    },
  },
});

export interface RenderMarkdownOptions {
  /** Skip highlight.js work while live tokens are still arriving; reparse settled text on completion. */
  streaming?: boolean;
}

export function renderMarkdownSafe(
  raw: string,
  options?: RenderMarkdownOptions,
): string {
  if (!raw) return "";
  const parser = options?.streaming ? markedStreaming : markedSettled;
  const html = parser.parse(raw, { async: false });
  return DOMPurify.sanitize(typeof html === "string" ? html : "", {
    USE_PROFILES: { html: true },
    ADD_TAGS: ["button"],
    ADD_ATTR: ["data-copy-code", "type", "aria-label"],
  });
}
