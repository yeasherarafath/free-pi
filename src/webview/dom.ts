import type { FromWebview } from "../shared/protocol";

declare function acquireVsCodeApi(): { postMessage(msg: FromWebview): void };

const api = acquireVsCodeApi();
export const send = (msg: FromWebview) => api.postMessage(msg);

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export type ButtonKind = "primary" | "secondary" | "ghost" | "icon";

export function button(label: string, kind: ButtonKind, onClick: () => void, title?: string): HTMLButtonElement {
  const styles: Record<ButtonKind, string> = {
    primary: "px-3 py-1.5 rounded bg-primary-container text-on-primary text-body-sm hover:opacity-90 disabled:opacity-50",
    secondary: "px-3 py-1.5 rounded bg-surface-container-high text-on-surface text-body-sm hover:bg-hover disabled:opacity-50",
    ghost: "px-1.5 py-0.5 rounded text-label text-on-surface-variant hover:bg-hover hover:text-on-surface",
    icon: "w-6 h-6 flex items-center justify-center rounded text-body text-on-surface-variant hover:bg-hover hover:text-on-surface",
  };
  const b = el("button", styles[kind], label);
  if (title) {
    b.title = title;
    b.setAttribute("aria-label", title);
  }
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}
