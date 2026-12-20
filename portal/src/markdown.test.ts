import { describe, expect, it } from "vitest";
import { renderMarkdownSafe } from "./markdown";

describe("renderMarkdownSafe", () => {
  it("returns empty string for empty input", () => {
    expect(renderMarkdownSafe("")).toBe("");
  });

  it("renders GitHub-Flavored Markdown tables cleanly", () => {
    const md = [
      "| Service | Status | Port |",
      "| --- | --- | --- |",
      "| harness-phone | ok | 8080 |",
    ].join("\n");

    const html = renderMarkdownSafe(md);
    const container = document.createElement("div");
    container.innerHTML = html;

    const table = container.querySelector("table");
    expect(table).not.toBeNull();
    expect(container.querySelectorAll("thead th")).toHaveLength(3);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(container.textContent).toContain("harness-phone");
  });

  it("renders fenced code blocks with highlight.js classes and safe copy button", () => {
    const md = [
      "```ts",
      "const status: string = 'ready';",
      "console.log(status);",
      "```",
    ].join("\n");

    const html = renderMarkdownSafe(md);
    const container = document.createElement("div");
    container.innerHTML = html;

    const block = container.querySelector(".md-code-block");
    expect(block).not.toBeNull();

    const langBadge = container.querySelector(".md-code-lang");
    expect(langBadge?.textContent).toBe("ts");

    const copyBtn = container.querySelector<HTMLButtonElement>("button.md-copy-btn[data-copy-code]");
    expect(copyBtn).not.toBeNull();
    expect(copyBtn?.getAttribute("type")).toBe("button");
    expect(copyBtn?.getAttribute("data-copy-code")).toBe("1");
    expect(copyBtn?.getAttribute("aria-label")).toBe("Copy code");

    const codeEl = container.querySelector("pre > code");
    expect(codeEl).not.toBeNull();
    expect(codeEl?.classList.contains("hljs")).toBe(true);
    expect(codeEl?.classList.contains("language-ts")).toBe(true);
    expect(codeEl?.textContent).toContain("const status: string = 'ready';");
  });

  it("highlights unknown or omitted code block languages without crashing", () => {
    const md = ["```", "echo hello", "```"].join("\n");
    const html = renderMarkdownSafe(md);
    const container = document.createElement("div");
    container.innerHTML = html;

    expect(container.querySelector(".md-code-lang")?.textContent).toBe("code");
    expect(container.querySelector("pre > code")?.classList.contains("hljs")).toBe(true);
  });

  it("strips dangerous XSS vectors via DOMPurify", () => {
    const malicious = [
      "# Unsafe Test",
      "",
      `<script>window.__xss = true;</script>`,
      `<img src="x" onerror="alert(1)" />`,
      `<svg onload="alert(2)"><circle r="10" /></svg>`,
      `[Click me](javascript:alert('xss'))`,
      `<a href="javascript:void(0)" onclick="alert(3)">Link</a>`,
    ].join("\n");

    const html = renderMarkdownSafe(malicious);
    const container = document.createElement("div");
    container.innerHTML = html;

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    expect(container.querySelector("[onload]")).toBeNull();
    expect(container.querySelector("[onclick]")).toBeNull();
    for (const anchor of container.querySelectorAll("a")) {
      const href = anchor.getAttribute("href") ?? "";
      expect(href.toLowerCase()).not.toContain("javascript:");
    }
    expect(html.toLowerCase()).not.toContain("<script");
    expect(html.toLowerCase()).not.toContain("onerror");
  });

  it("defers syntax highlighting while streaming, keeps copy markup and sanitization, and highlights when settled", () => {
    const md = [
      "```ts",
      "const tag = '<script>alert(1)</script>';",
      "```",
      "",
      "<img src=x onerror=alert(2)>",
    ].join("\n");

    const liveHtml = renderMarkdownSafe(md, { streaming: true });
    const liveContainer = document.createElement("div");
    liveContainer.innerHTML = liveHtml;

    const liveCopyBtn = liveContainer.querySelector<HTMLButtonElement>(
      'button.md-copy-btn[data-copy-code="1"]',
    );
    expect(liveCopyBtn).not.toBeNull();
    expect(liveCopyBtn?.getAttribute("aria-label")).toBe("Copy code");
    expect(liveContainer.querySelector(".md-code-lang")?.textContent).toBe("ts");

    const liveCode = liveContainer.querySelector("pre > code");
    expect(liveCode).not.toBeNull();
    expect(liveCode?.classList.contains("hljs")).toBe(false);
    expect(liveCode?.querySelector(".hljs-keyword")).toBeNull();
    expect(liveCode?.textContent).toBe("const tag = '<script>alert(1)</script>';");
    expect(liveContainer.querySelector("[onerror]")).toBeNull();
    expect(liveContainer.querySelector("script")).toBeNull();

    const settledHtml = renderMarkdownSafe(md, { streaming: false });
    const settledContainer = document.createElement("div");
    settledContainer.innerHTML = settledHtml;
    const settledCode = settledContainer.querySelector("pre > code");
    expect(settledCode?.classList.contains("hljs")).toBe(true);
    expect(settledCode?.classList.contains("language-ts")).toBe(true);
    expect(settledCode?.querySelector(".hljs-keyword")).not.toBeNull();
    expect(settledCode?.textContent).toBe("const tag = '<script>alert(1)</script>';");
  });
});
