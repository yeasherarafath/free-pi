import type { FromWebview } from "../shared/protocol";
import { icon, IconName } from "./icons";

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

const STYLES: Record<ButtonKind, string> = {
  primary: "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-primary-container text-on-primary text-body-sm hover:opacity-90 disabled:opacity-50 focus-ring",
  secondary: "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-container-high text-on-surface text-body-sm hover:bg-hover disabled:opacity-50 focus-ring",
  ghost: "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-label text-on-surface-variant hover:bg-hover hover:text-on-surface focus-ring",
  icon: "inline-flex items-center justify-center w-6 h-6 rounded text-on-surface-variant hover:bg-hover hover:text-on-surface disabled:opacity-40 focus-ring",
};

export function button(label: string, kind: ButtonKind, onClick: () => void, title?: string, iconName?: IconName): HTMLButtonElement {
  const b = el("button", STYLES[kind]);
  b.type = "button";
  if (iconName) b.append(icon(iconName, kind === "ghost" ? 12 : 14));
  if (label) b.append(document.createTextNode(label));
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

export function iconButton(name: IconName, title: string, onClick: () => void, className = ""): HTMLButtonElement {
  const b = button("", "icon", onClick, title, name);
  if (className) b.classList.add(...className.split(" ").filter(Boolean));
  return b;
}
