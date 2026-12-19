import { groupByDay, relativeTime } from "../shared/grouping";
import type { Backend, CliStatus, SessionItem, ToWebview, ViewState } from "../shared/protocol";
import { ChatView } from "./chat";
import { button, el, iconButton, send } from "./dom";
import { icon } from "./icons";

const root = document.getElementById("root")!;

// ---------- home ----------

const home = el("div", "flex flex-col min-h-screen");
const statusBox = el("div");
const main = el("div", "flex flex-col gap-2.5 p-3 flex-1");

const header = el("div", "flex items-center gap-2");
const logo = el("span", "w-6 h-6 rounded-md inline-flex items-center justify-center bg-primary-container text-on-primary");
logo.append(icon("pi", 14));
header.append(
  logo,
  el("span", "flex-1 text-headline text-on-surface", "Free Pi"),
  iconButton("terminal", "Run a slash command", () => send({ type: "slash" })),
  iconButton("refresh", "Refresh sessions", () => send({ type: "refresh" })),
  iconButton("more", "More actions", () => send({ type: "menu" })),
);

const newChat = button("New chat", "primary", () => send({ type: "newChat" }), "Start a new Free Pi chat", "plus");
newChat.classList.add("w-full", "py-2");
const continueLast = button("Continue last session", "secondary", () => send({ type: "continueLast" }), "Resume the most recent session in this folder", "history");
continueLast.classList.add("w-full");

const returnBox = el("div");

// Where chats open: native sidebar chat or Free Pi's own terminal UI.
const modeSwitch = el("div", "flex p-0.5 rounded-md bg-surface-container text-label");
const modeButtons = new Map<Backend, HTMLButtonElement>();
for (const [backend, label, title] of [
  ["native", "Sidebar chat · beta", "Chat right here (experimental bridge)"],
  ["terminal", "Terminal", "Open Free Pi's own terminal UI in an editor tab"],
] as const) {
  const b = button(label, "ghost", () => send({ type: "setBackend", backend }), title);
  b.classList.add("flex-1", "justify-center", "py-1");
  modeButtons.set(backend, b);
  modeSwitch.append(b);
}

const folderSelect = el("select", "chip-select w-full py-1");
folderSelect.title = "Workspace folder";
folderSelect.addEventListener("change", () => send({ type: "selectFolder", path: folderSelect.value }));

const searchWrap = el("label", "flex items-center gap-1.5 px-2 py-1 rounded-md bg-surface-container-lowest border border-outline-variant focus-within:border-primary");
const search = el("input", "flex-1 min-w-0 bg-transparent text-body-sm text-on-surface outline-none placeholder:text-on-surface-variant");
search.type = "search";
search.placeholder = "Search sessions";
search.addEventListener("input", () => renderList());
searchWrap.append(icon("search", 13, "text-on-surface-variant"), search);

const list = el("div", "flex flex-col gap-0.5");

const footer = el("div", "flex flex-wrap items-center gap-1 pt-2 mt-auto border-t border-outline-variant");
footer.append(
  button("Usage", "ghost", () => send({ type: "slash", name: "usage" }), "Credits left today"),
  button("Buy credits", "ghost", () => send({ type: "slash", name: "buy-credits" })),
  button("Invite friends", "ghost", () => send({ type: "slash", name: "invite" }), "You and a friend both get bonus credits"),
);

main.append(header, newChat, continueLast, returnBox, modeSwitch, folderSelect, searchWrap, list, footer);
home.append(statusBox, main);

// ---------- chat ----------

const chat = new ChatView(() => show("home"));
let current: "home" | "chat" = "home";

function show(view: "home" | "chat"): void {
  current = view;
  home.style.display = view === "home" ? "" : "none";
  chat.root.style.display = view === "chat" ? "" : "none";
  if (view === "chat") chat.focusInput();
  if (state) renderHome(state);
}

root.append(home, chat.root);

// ---------- rendering ----------

let state: ViewState | undefined;

function cliCard(status: CliStatus): HTMLElement | undefined {
  if (status.state === "ok") return undefined;
  const card = el("div", "m-3 p-3 rounded-lg bg-surface-container border border-outline-variant flex flex-col gap-2");
  const head = el("div", "flex items-center gap-2");
  head.append(
    status.state === "checking" ? icon("loader", 14, "spin text-primary") : icon("x", 14, "text-error"),
    el(
      "div",
      "text-headline text-on-surface",
      status.state === "checking"
        ? "Checking free-pi-cli…"
        : status.state === "missing"
          ? "free-pi-cli is not installed"
          : status.state === "error"
            ? "free-pi-cli could not be started"
            : `free-pi-cli ${status.version} is too old`,
    ),
  );
  card.append(head);
  if (status.state === "missing") card.append(el("div", "text-body-sm text-on-surface-variant", "Free Pi Chat runs the Free Pi CLI on your machine. Install it with npm (Node 22.15+), or set freepi-chat.cliPath."));
  if (status.state === "outdated") card.append(el("div", "text-body-sm text-on-surface-variant", `Version ${status.min} or newer is required.`));
  if (status.state === "error") {
    card.append(
      el("div", "text-body-sm text-on-surface-variant", "It is installed, but running it from VS Code failed. This usually clears after reloading the window."),
      el("div", "px-2 py-1 rounded bg-surface-container-lowest font-code text-label text-error break-words", status.message),
    );
  }

  const actions = el("div", "flex gap-2 pt-1");
  if (status.state === "missing") actions.append(button("Install free-pi-cli", "primary", () => send({ type: "installCli" }), undefined, "download"));
  if (status.state === "outdated") actions.append(button("Update", "primary", () => send({ type: "installCli" }), undefined, "download"));
  if (status.state === "error") actions.append(button("Reload window", "primary", () => send({ type: "reloadWindow" }), undefined, "refresh"));
  if (status.state !== "checking") actions.append(button("Check again", "secondary", () => send({ type: "recheckCli" }), undefined, "refresh"));
  if (status.state === "error") actions.append(button("Show log", "ghost", () => send({ type: "showLog" })));
  actions.classList.add("flex-wrap");
  if (actions.childElementCount) card.append(actions);
  return card;
}

function signInCard(): HTMLElement {
  const card = el("div", "mx-3 mt-3 p-3 rounded-lg bg-surface-container border border-primary flex flex-col gap-2");
  card.append(
    el("div", "text-headline text-on-surface", "Sign in to Free Pi"),
    el("div", "text-body-sm text-on-surface-variant", "Free Pi shows its terms and a short guest trial in a terminal, then you sign in on freepi.ai (GitHub, Google or email)."),
  );
  const actions = el("div", "flex gap-2");
  actions.append(button("Sign in", "primary", () => send({ type: "signIn" }), undefined, "chat"));
  card.append(actions);
  return card;
}

function sessionRow(s: SessionItem): HTMLElement {
  const row = el("div", `group relative flex flex-col gap-0.5 pl-2.5 pr-2 py-1.5 rounded-md cursor-pointer hover:bg-hover focus-ring ${s.open ? "bg-surface-container" : ""}`);
  row.title = s.title;
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.addEventListener("click", () => send({ type: "resume", id: s.id }));
  row.addEventListener("keydown", (e) => {
    if (e.key === "Enter") send({ type: "resume", id: s.id });
  });
  if (s.open) row.append(el("span", "absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-primary"));

  const top = el("div", "flex items-center gap-1.5 min-w-0");
  top.append(el("span", "flex-1 truncate text-body-sm text-on-surface", s.title));
  const actions = el("span", "row-actions flex gap-0.5");
  actions.append(
    iconButton("pencil", "Rename", () => send({ type: "rename", id: s.id })),
    iconButton("download", "Export as .jsonl", () => send({ type: "export", id: s.id })),
    iconButton("trash", "Delete (moves to trash)", () => send({ type: "delete", id: s.id })),
  );
  top.append(actions);

  const parts = [relativeTime(s.modified), `${s.userMessages} message${s.userMessages === 1 ? "" : "s"}`];
  if (s.model) parts.push(s.model);
  if (s.open) parts.unshift("open");
  row.append(top, el("div", "truncate text-label text-on-surface-variant", parts.join(" · ")));
  return row;
}

function emptySessions(text: string, withAction: boolean): HTMLElement {
  const box = el("div", "flex flex-col items-center gap-2 px-3 py-6 text-center");
  box.append(icon("chat", 20, "text-on-surface-variant"), el("div", "text-body-sm text-on-surface-variant", text));
  if (withAction) box.append(button("Start your first chat", "secondary", () => send({ type: "newChat" }), undefined, "plus"));
  return box;
}

function renderList(): void {
  if (!state) return;
  const q = search.value.trim().toLowerCase();
  const sessions = q ? state.sessions.filter((s) => s.title.toLowerCase().includes(q)) : state.sessions;
  const nodes: HTMLElement[] = [];
  if (!state.folders.length) nodes.push(emptySessions("Open a folder to chat with Free Pi about its files.", false));
  else if (!sessions.length) nodes.push(emptySessions(q ? "No sessions match your search." : "No sessions in this folder yet.", !q));
  for (const group of groupByDay(sessions)) {
    nodes.push(el("div", "px-2.5 pt-2 pb-0.5 text-label font-headline text-on-surface-variant uppercase tracking-wide", group.label));
    nodes.push(...group.items.map(sessionRow));
  }
  list.replaceChildren(...nodes);
}

function renderHome(next: ViewState): void {
  const card = cliCard(next.cli);
  statusBox.replaceChildren(...(card ? [card] : !next.signedIn ? [signInCard()] : []));
  main.style.display = next.cli.state === "ok" ? "" : "none";

  for (const [backend, b] of modeButtons) {
    const active = next.backend === backend;
    b.classList.toggle("bg-surface-container-highest", active);
    b.classList.toggle("text-on-surface", active);
    b.setAttribute("aria-pressed", String(active));
  }

  const openTitle = next.sessions.find((s) => s.open)?.title;
  if (next.backend === "native" && next.chatActive) {
    const back = el("button", "w-full flex items-center gap-2 px-2.5 py-2 rounded-md border border-primary bg-surface-container text-left hover:bg-hover focus-ring");
    back.type = "button";
    back.addEventListener("click", () => show("chat"));
    const text = el("div", "flex-1 min-w-0 flex flex-col");
    text.append(el("span", "text-label text-primary", "Current chat"), el("span", "truncate text-body-sm text-on-surface", openTitle ?? "New chat"));
    back.append(icon("chat", 14, "text-primary"), text, icon("chevron", 14, "text-on-surface-variant"));
    returnBox.replaceChildren(back);
  } else returnBox.replaceChildren();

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
  const msg = event.data;
  if (!msg?.type) return;
  if (msg.type === "state") {
    state = msg.state;
    if (current === "chat" && msg.state.backend !== "native") show("home");
    renderHome(msg.state);
    return;
  }
  if (msg.type === "chat:show") {
    show("chat");
    return;
  }
  chat.handle(msg);
  if (msg.type === "chat:insert" && current !== "chat") show("chat");
});

statusBox.replaceChildren(cliCard({ state: "checking" })!);
main.style.display = "none";
show("home");
send({ type: "ready" });
