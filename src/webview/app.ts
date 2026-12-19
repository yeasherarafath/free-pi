import { groupByDay, relativeTime } from "../shared/grouping";
import type { CliStatus, FromWebview, SessionItem, ToWebview, ViewState } from "../shared/protocol";

declare function acquireVsCodeApi(): { postMessage(msg: FromWebview): void };

const vscode = acquireVsCodeApi();
const send = (msg: FromWebview) => vscode.postMessage(msg);
const root = document.getElementById("root")!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, kind: "primary" | "secondary" | "ghost", onClick: () => void, title?: string): HTMLButtonElement {
  const styles = {
    primary: "px-3 py-1.5 rounded bg-primary-container text-on-primary text-body-sm hover:opacity-90",
    secondary: "px-3 py-1.5 rounded bg-surface-container-high text-on-surface text-body-sm hover:bg-hover",
    ghost: "px-1.5 py-0.5 rounded text-label text-on-surface-variant hover:bg-hover hover:text-on-surface",
  };
  const b = el("button", styles[kind], label);
  if (title) b.title = title;
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

// ---------- static layout ----------

const statusBox = el("div");
const main = el("div", "flex flex-col gap-2 p-3");

const toolbar = el("div", "flex flex-wrap gap-2");
toolbar.append(
  button("New chat", "primary", () => send({ type: "newChat" })),
  button("Continue", "secondary", () => send({ type: "continueLast" }), "Resume the last session in this folder"),
  button("/ Commands", "secondary", () => send({ type: "slash" }), "Run a Free Pi slash command"),
  button("More…", "secondary", () => send({ type: "menu" })),
);

const folderSelect = el("select", "w-full px-2 py-1 rounded bg-surface-container-lowest text-on-surface text-body-sm border border-outline-variant");
folderSelect.addEventListener("change", () => send({ type: "selectFolder", path: folderSelect.value }));

const search = el("input", "w-full px-2 py-1 rounded bg-surface-container-lowest text-on-surface text-body-sm border border-outline-variant");
search.type = "search";
search.placeholder = "Search sessions";
search.addEventListener("input", () => renderList());

const list = el("div", "flex flex-col gap-1");

const footer = el("div", "flex flex-wrap gap-1 pt-2 border-t border-outline-variant");
footer.append(
  button("Usage", "ghost", () => send({ type: "slash", name: "usage" })),
  button("Buy credits", "ghost", () => send({ type: "slash", name: "buy-credits" })),
  button("Invite", "ghost", () => send({ type: "slash", name: "invite" })),
  button("Refresh", "ghost", () => send({ type: "refresh" })),
);

main.append(toolbar, folderSelect, search, list, footer);
root.append(statusBox, main);

// ---------- rendering ----------

let state: ViewState | undefined;

function cliCard(status: CliStatus): HTMLElement | undefined {
  if (status.state === "ok") return undefined;
  const card = el("div", "m-3 p-3 rounded-md bg-surface-container border border-outline-variant flex flex-col gap-2");
  const title = {
    checking: "Checking free-pi-cli…",
    missing: "free-pi-cli not found",
    outdated: status.state === "outdated" ? `free-pi-cli ${status.version} is too old` : "",
  }[status.state];
  card.append(el("div", "text-headline text-on-surface", title));
  if (status.state === "missing") card.append(el("div", "text-body-sm text-on-surface-variant", "Install it with npm, or set freepi-chat.cliPath."));
  if (status.state === "outdated") card.append(el("div", "text-body-sm text-on-surface-variant", `Version ${status.min} or newer is required.`));

  const actions = el("div", "flex gap-2 pt-1");
  if (status.state === "missing") actions.append(button("Install", "primary", () => send({ type: "installCli" })));
  if (status.state === "outdated") actions.append(button("Update", "primary", () => send({ type: "installCli" })));
  if (status.state !== "checking") actions.append(button("Check again", "secondary", () => send({ type: "recheckCli" })));
  if (actions.childElementCount) card.append(actions);
  return card;
}

function signInCard(): HTMLElement {
  const card = el("div", "mx-3 mt-3 p-3 rounded-md bg-surface-container border border-outline-variant flex flex-col gap-2");
  card.append(
    el("div", "text-headline text-on-surface", "Sign in to Free Pi"),
    el("div", "text-body-sm text-on-surface-variant", "The first run shows Free Pi's terms and a short guest trial, then sign-in on freepi.ai."),
  );
  const actions = el("div", "flex gap-2");
  actions.append(button("Sign in", "primary", () => send({ type: "signIn" })));
  card.append(actions);
  return card;
}

function sessionRow(s: SessionItem): HTMLElement {
  const row = el("div", "group flex flex-col gap-0.5 px-2 py-1.5 rounded cursor-pointer hover:bg-hover");
  row.title = s.title;
  row.tabIndex = 0;
  row.addEventListener("click", () => send({ type: "resume", id: s.id }));
  row.addEventListener("keydown", (e) => {
    if (e.key === "Enter") send({ type: "resume", id: s.id });
  });

  const top = el("div", "flex items-center gap-1.5");
  if (s.open) top.append(el("span", "text-label text-primary", "●"));
  top.append(el("span", "flex-1 truncate text-body-sm text-on-surface", s.title));

  const meta = el("div", "flex items-center gap-2");
  const parts = [relativeTime(s.modified), `${s.userMessages} msg${s.userMessages === 1 ? "" : "s"}`];
  if (s.model) parts.push(s.model);
  meta.append(el("span", "flex-1 truncate text-label text-on-surface-variant", parts.join(" · ")));

  const actions = el("span", "hidden group-hover:flex group-focus-within:flex gap-0.5");
  actions.append(
    button("Rename", "ghost", () => send({ type: "rename", id: s.id })),
    button("Export", "ghost", () => send({ type: "export", id: s.id })),
    button("Delete", "ghost", () => send({ type: "delete", id: s.id })),
  );
  meta.append(actions);

  row.append(top, meta);
  return row;
}

function renderList(): void {
  if (!state) return;
  const q = search.value.trim().toLowerCase();
  const sessions = q ? state.sessions.filter((s) => s.title.toLowerCase().includes(q)) : state.sessions;
  const nodes: HTMLElement[] = [];
  if (!state.folders.length) {
    nodes.push(el("div", "px-2 py-3 text-body-sm text-on-surface-variant", "Open a folder to chat with Free Pi about its files."));
  } else if (!sessions.length) {
    nodes.push(el("div", "px-2 py-3 text-body-sm text-on-surface-variant", q ? "No matching sessions." : "No sessions in this folder yet."));
  }
  for (const group of groupByDay(sessions)) {
    nodes.push(el("div", "px-2 pt-2 text-label text-on-surface-variant uppercase", group.label));
    nodes.push(...group.items.map(sessionRow));
  }
  list.replaceChildren(...nodes);
}

function render(next: ViewState): void {
  state = next;
  const card = cliCard(next.cli);
  statusBox.replaceChildren(...(card ? [card] : !next.signedIn ? [signInCard()] : []));
  main.style.display = next.cli.state === "ok" ? "" : "none";

  folderSelect.style.display = next.folders.length > 1 ? "" : "none";
  folderSelect.replaceChildren(
    ...next.folders.map((f) => {
      const o = el("option", "", f.name);
      o.value = f.path;
      o.selected = f.path === next.folder;
      return o;
    }),
  );
  renderList();
}

window.addEventListener("message", (event: MessageEvent<ToWebview>) => {
  if (event.data?.type === "state") render(event.data.state);
});

statusBox.replaceChildren(cliCard({ state: "checking" })!);
main.style.display = "none";
send({ type: "ready" });
