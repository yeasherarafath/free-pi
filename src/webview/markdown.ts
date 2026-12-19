import { Marked } from "marked";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Raw HTML from the model is shown as text, never parsed; links are opened by the extension.
const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens);
      return `<a href="#" data-href="${escapeHtml(href ?? "")}" title="${escapeHtml(href ?? "")}">${label}</a>`;
    },
    image({ href, text }) {
      return `<a href="#" data-href="${escapeHtml(href ?? "")}">${escapeHtml(text || href || "image")}</a>`;
    },
    code({ text, lang }) {
      const language = (lang ?? "").split(/\s/)[0];
      return `<div class="md-code"><div class="md-code-head"><span>${escapeHtml(language)}</span><button class="md-copy" type="button">Copy</button></div><pre><code>${escapeHtml(text)}</code></pre></div>`;
    },
  },
});

export function renderMarkdown(text: string): string {
  return marked.parse(text, { async: false }) as string;
}
