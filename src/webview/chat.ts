import { isSafeLink, parseAnsi, stripAnsi } from "../shared/ansi";
import { ChatMessage, ChatModel, textOf, ToolRun } from "../shared/chatModel";
import type { ChatInfo, DialogRequest, DialogResponse, ImageAttachment, ToWebview } from "../shared/protocol";
import { button, el, iconButton, send } from "./dom";
import { icon, toolIcon } from "./icons";
import { renderMarkdown } from "./markdown";

const MAX_RESULT_CHARS = 6000;
const MAX_INPUT_HEIGHT = 220;
const PROSE_WIDGETS = new Set(["freepi-startup-notes"]);
const LOCAL_COMMANDS: { name: string; description: string }[] = [
  { name: "new", description: "Start a new session" },
  { name: "compact", description: "Compact the conversation context" },
  { name: "name", description: "Set the session name" },
  { name: "model", description: "Choose a model" },
  { name: "thinking", description: "Set the thinking level" },
  { name: "session", description: "Show session statistics" },
  { name: "copy", description: "Copy the last answer" },
  { name: "fork", description: "Fork a new session from an earlier message" },
  { name: "clone", description: "Duplicate this session" },
  { name: "export", description: "Export the session as HTML" },
];
const SUGGESTIONS = [
  "Explain how this project is structured",
  "Find bugs in the file I have open",
  "Write tests for the most important module",
  "Review my uncommitted changes",
];

function summarize(run: ToolRun): string {
  const a = run.args ?? {};
  const pick = a.command ?? a.path ?? a.file_path ?? a.pattern ?? a.query ?? a.url ?? a.prompt ?? a.name;
  if (typeof pick === "string") return pick.split("\n")[0].slice(0, 160);
  const first = Object.values(a).find((v) => typeof v === "string") as string | undefined;
  return first ? first.split("\n")[0].slice(0, 160) : "";
}

function resultText(result: any): string {
  const text = textOf(result?.content);
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n… (${text.length - MAX_RESULT_CHARS} more characters)` : text;
}

function images(content: unknown): HTMLElement[] {
  if (!Array.isArray(content)) return [];
  return content
    .filter((b: any) => b?.type === "image" && typeof b.data === "string" && /^image\/(png|jpe?g|gif|webp)$/.test(b.mimeType))
    .map((b: any) => {
      const img = el("img", "max-w-full rounded-md border border-outline-variant mt-1");
      img.src = `data:${b.mimeType};base64,${b.data}`;
      return img;
    });
}

function ansiLine(line: string): HTMLElement {
  const row = el("div", "whitespace-pre-wrap break-words");
  for (const seg of parseAnsi(line)) {
    const link = seg.href && isSafeLink(seg.href) ? seg.href : undefined;
    const node = link ? el("a", "text-primary hover:underline cursor-pointer", seg.text) : el("span", "", seg.text);
    if (seg.dim) node.classList.add("opacity-80");
    if (seg.bold) node.classList.add("font-headline");
    if (link) {
      node.title = link;
      node.addEventListener("click", (e) => {
        e.preventDefault();
        send({ type: "chat:openLink", url: link });
      });
    }
    row.append(node);
  }
  return row;
}

function spinner(size = 12): HTMLElement {
  return icon("loader", size, "spin text-primary");
}

export class ChatView {
  readonly root = el("div", "flex flex-col h-screen");
  private readonly model = new ChatModel();
  private info?: ChatInfo;
  private readonly nodes = new Map<number, HTMLElement>();
  private readonly pending = new Set<number>();
  private frame = 0;

  private readonly title = el("div", "truncate text-body-sm font-headline text-on-surface");
  private readonly subtitle = el("div", "truncate text-label text-on-surface-variant");
  private readonly listWrap = el("div", "relative flex-1 min-h-0");
  private readonly list = el("div", "absolute inset-0 overflow-y-auto px-3 pt-3 pb-4 flex flex-col gap-3");
  private readonly working = el("div", "hidden items-center gap-2 text-label text-on-surface-variant");
  private readonly empty = el("div", "hidden");
  private readonly jump: HTMLButtonElement;
  private readonly banner = el("div", "px-3");
  private readonly dialogs = el("div", "flex flex-col gap-2 px-3");
  private readonly widgetsAbove = el("div", "px-3 text-label text-on-surface-variant");
  private readonly widgetsBelow = el("div", "px-3 text-label text-on-surface-variant");
  private readonly input = el("textarea", "w-full resize-none bg-transparent text-body text-on-surface outline-none placeholder:text-on-surface-variant");
  private readonly attachments = el("div", "hidden");
  private readonly popup = el("div", "hidden absolute left-0 right-0 bottom-full mb-1 max-h-60 overflow-y-auto rounded-md border border-outline-variant bg-surface-container-highest shadow-lg z-10 py-1");
  private readonly modelSelect = el("select", "chip-select min-w-0 max-w-[55%] truncate");
  private readonly thinkingSelect = el("select", "chip-select");
  private readonly sendButton: HTMLButtonElement;
  private readonly stopButton: HTMLButtonElement;
  private readonly fileInput = el("input");
  private readonly statusLine = el("div", "px-3 pb-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-label text-on-surface-variant");
  private images: ImageAttachment[] = [];
  private readonly dismissed = new Set<string>();
  private readonly sent: string[] = [];
  private historyIndex = -1;
  private popupItems: { label: string; detail?: string; apply: () => void }[] = [];
  private popupIndex = 0;
  private fileRequest = 0;
  private fileTimer?: number;

  constructor(private readonly onBack: () => void) {
    const header = el("div", "flex items-center gap-1.5 px-2 py-1.5 border-b border-outline-variant");
    const titles = el("div", "flex-1 min-w-0 flex flex-col");
    titles.append(this.title, this.subtitle);
    header.append(
      iconButton("back", "Back to sessions", () => this.onBack()),
      titles,
      iconButton("plus", "New chat", () => send({ type: "newChat" })),
      iconButton("compact", "Compact context (summarize older messages)", () => send({ type: "chat:compact" })),
      iconButton("terminal", "Open this session in the terminal", () => send({ type: "chat:openTerminal" })),
    );

    this.jump = button("", "secondary", () => this.scrollToEnd(true), "Scroll to latest", "down");
    this.jump.className = "absolute right-3 bottom-3 w-7 h-7 items-center justify-center rounded-full bg-surface-container-highest text-on-surface shadow-lg border border-outline-variant hover:bg-hover";
    this.jump.style.display = "none";
    this.list.addEventListener("scroll", () => this.updateJump());
    this.list.addEventListener("click", (e) => this.onListClick(e));
    this.listWrap.append(this.list, this.jump);

    this.working.append(spinner(), el("span", "shimmer", "Free Pi is working…"));

    this.input.rows = 1;
    this.input.placeholder = "Ask Free Pi anything…";
    this.input.addEventListener("keydown", (e) => this.onKey(e));
    this.input.addEventListener("input", () => {
      this.autosize();
      this.onInput();
    });
    this.input.addEventListener("paste", (e) => this.onPaste(e));

    this.fileInput.type = "file";
    this.fileInput.accept = "image/png,image/jpeg,image/gif,image/webp";
    this.fileInput.multiple = true;
    this.fileInput.style.display = "none";
    this.fileInput.addEventListener("change", () => {
      this.addImages([...(this.fileInput.files ?? [])]);
      this.fileInput.value = "";
    });

    this.sendButton = button("", "primary", () => this.submit(), "Send (Enter)", "send");
    this.sendButton.className = "inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary-container text-on-primary hover:opacity-90 disabled:opacity-40 focus-ring";
    this.stopButton = button("", "secondary", () => send({ type: "chat:abort" }), "Stop (Esc)", "stop");
    this.stopButton.className = "inline-flex items-center justify-center w-7 h-7 rounded-full bg-surface-container-highest text-on-surface hover:bg-hover focus-ring";

    this.modelSelect.title = "Model";
    this.modelSelect.addEventListener("change", () => {
      const [provider, id] = this.modelSelect.value.split("\u0000");
      send({ type: "chat:setModel", provider, id });
    });
    this.thinkingSelect.title = "Thinking level";
    this.thinkingSelect.addEventListener("change", () => send({ type: "chat:setThinking", level: this.thinkingSelect.value }));

    const box = el("div", "composer relative mx-3 mb-1 px-2.5 pt-2 pb-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest flex flex-col gap-1.5");
    const controls = el("div", "flex items-center gap-1");
    controls.append(
      iconButton("clip", "Attach images (or paste them)", () => this.fileInput.click()),
      this.modelSelect,
      this.thinkingSelect,
      el("span", "flex-1"),
      this.stopButton,
      this.sendButton,
    );
    box.append(this.popup, this.attachments, this.input, controls, this.fileInput);
    box.addEventListener("click", (e) => {
      if (e.target === box) this.input.focus();
    });

    const hint = el("div", "px-3 pb-1 text-label text-on-surface-variant opacity-70 truncate", "Enter send · Shift+Enter new line · / commands · @ files");
    this.root.append(header, this.listWrap, this.banner, this.dialogs, this.widgetsAbove, box, hint, this.widgetsBelow, this.statusLine);
    this.list.append(this.empty, this.working);
  }

  focusInput(): void {
    if (!this.input.disabled) this.input.focus();
  }

  // ---------- messages from the extension ----------

  handle(msg: ToWebview): void {
    switch (msg.type) {
      case "chat:info":
        this.setInfo(msg.info);
        break;
      case "chat:history":
        this.model.reset(msg.messages);
        this.renderAll();
        break;
      case "chat:event":
        for (const key of this.model.apply(msg.event)) this.schedule(key);
        if (msg.event?.type === "message_start" || msg.event?.type === "message_end") this.syncNodes();
        break;
      case "chat:dialog":
        this.showDialog(msg.dialog);
        break;
      case "chat:dialogClosed":
        this.dialogs.querySelector(`[data-dialog="${CSS.escape(msg.id)}"]`)?.remove();
        break;
      case "chat:notice":
        this.notice(msg.text, msg.level);
        break;
      case "chat:insert":
        this.insertText(msg.text, msg.replace);
        break;
      case "chat:files":
        if (msg.requestId === this.fileRequest) this.showFiles(msg.files);
        break;
      case "chat:focusModel":
        this.modelSelect.focus();
        break;
    }
  }

  private setInfo(info: ChatInfo): void {
    this.info = info;
    this.title.textContent = info.sessionName || (info.phase === "starting" ? "Starting Free Pi…" : "New chat");
    this.title.title = info.sessionId ? `Session ${info.sessionId}` : "";
    this.subtitle.textContent = info.model ? info.model.name : "";

    this.banner.replaceChildren();
    if (info.phase === "starting") {
      const row = el("div", "my-2 flex items-center gap-2 p-2 rounded-md bg-surface-container text-body-sm text-on-surface-variant");
      row.append(spinner(14), el("span", "", "Starting Free Pi… signing in and loading models."));
      this.banner.append(row);
    } else if (info.phase === "closed") {
      const card = el("div", "my-2 p-3 rounded-md border border-outline-variant bg-surface-container flex flex-col gap-2");
      card.append(el("div", "text-body-sm text-on-surface", info.error ?? "Free Pi is not running."));
      const actions = el("div", "flex flex-wrap gap-2");
      actions.append(
        button("Start new chat", "primary", () => send({ type: "newChat" }), undefined, "plus"),
        button("Use terminal instead", "secondary", () => send({ type: "setBackend", backend: "terminal" }), undefined, "terminal"),
      );
      card.append(actions);
      this.banner.append(card);
    }

    const ready = info.phase === "ready";
    this.input.disabled = !ready;
    this.sendButton.disabled = !ready;
    this.input.placeholder = info.streaming ? "Steer Free Pi: it reads this before its next step…" : "Ask Free Pi anything…";
    this.sendButton.title = info.streaming ? "Send now (Free Pi reads it before its next step)" : "Send (Enter)";
    this.stopButton.style.display = info.streaming ? "" : "none";
    this.working.style.display = info.streaming ? "flex" : "none";

    this.renderModels(info);
    this.renderWidgets(info);
    this.renderStatus(info);
    this.renderEmpty();
  }

  private renderModels(info: ChatInfo): void {
    const current = info.model ? `${info.model.provider}\u0000${info.model.id}` : "";
    const groups = new Map<string, HTMLOptGroupElement>();
    const options: HTMLElement[] = [];
    for (const m of info.models) {
      let group = groups.get(m.provider);
      if (!group) {
        group = el("optgroup");
        group.label = m.provider;
        groups.set(m.provider, group);
        options.push(group);
      }
      const o = el("option", "", m.name);
      o.value = `${m.provider}\u0000${m.id}`;
      group.append(o);
    }
    if (info.model && !info.models.some((m) => m.provider === info.model!.provider && m.id === info.model!.id)) {
      const o = el("option", "", info.model.name);
      o.value = current;
      options.unshift(o);
    }
    this.modelSelect.replaceChildren(...options);
    this.modelSelect.value = current;
    this.modelSelect.title = info.model ? `Model: ${info.model.name}` : "Model";
    this.modelSelect.style.display = options.length ? "" : "none";

    const levels = info.thinkingLevels.length ? info.thinkingLevels : info.thinkingLevel ? [info.thinkingLevel] : [];
    this.thinkingSelect.replaceChildren(
      ...levels.map((l) => {
        const o = el("option", "", l === "off" ? "no thinking" : `think: ${l}`);
        o.value = l;
        return o;
      }),
    );
    if (info.thinkingLevel) this.thinkingSelect.value = info.thinkingLevel;
    this.thinkingSelect.style.display = levels.length > 1 ? "" : "none";
  }

  private renderWidgets(info: ChatInfo): void {
    const above: HTMLElement[] = [];
    const below: HTMLElement[] = [];
    for (const [key, widget] of Object.entries(info.widgets)) {
      const lines = widget.lines.map((l) => l.replace(/\s+$/, ""));
      const signature = `${key}\u0000${lines.join("\n")}`;
      if (this.dismissed.has(signature)) continue;
      const isAd = key.startsWith("freepi-ad");
      const box = el("div", `relative my-1 px-2 py-1.5 ${isAd ? "" : "pr-7"} rounded-md border border-outline-variant bg-surface-container-low`);
      box.dataset.widget = key;
      // Notes are rendered by the CLI at a fixed width; rejoin them so they wrap to the sidebar.
      box.append(...(PROSE_WIDGETS.has(key) ? [ansiLine(lines.map((l) => l.trim()).join(" "))] : lines.map(ansiLine)));
      if (!isAd) {
        const close = iconButton("x", "Dismiss", () => {
          this.dismissed.add(signature);
          box.remove();
        });
        close.classList.add("absolute", "top-1", "right-1");
        box.append(close);
      }
      (widget.placement === "belowEditor" ? below : above).push(box);
    }
    this.widgetsAbove.replaceChildren(...above);
    this.widgetsBelow.replaceChildren(...below);
  }

  private renderStatus(info: ChatInfo): void {
    const parts = Object.values(info.statuses).map(stripAnsi).filter((s) => s.trim());
    const s = info.stats;
    if (s?.tokens) parts.push(`${s.tokens >= 1000 ? `${(s.tokens / 1000).toFixed(1)}k` : s.tokens} tokens`);
    const nodes: HTMLElement[] = parts.map((p) => el("span", "", p));
    if (typeof s?.contextPercent === "number") {
      const pct = Math.max(0, Math.min(100, Math.round(s.contextPercent)));
      const meter = el("span", "inline-flex items-center gap-1");
      meter.title = `Context window ${pct}% used`;
      const bar = el("span", "inline-block w-10 h-1 rounded-full bg-surface-container-highest overflow-hidden");
      const fill = el("span", `block h-full ${pct > 80 ? "bg-error" : "bg-primary"}`);
      fill.style.width = `${pct}%`;
      bar.append(fill);
      meter.append(bar, el("span", "", `context ${pct}%`));
      nodes.push(meter);
    }
    this.statusLine.replaceChildren(...nodes);
  }

  // Welcome screen for a ready chat with no messages yet.
  private renderEmpty(): void {
    const show = this.info?.phase === "ready" && this.model.visible().length === 0;
    this.empty.className = show ? "flex flex-1 flex-col items-center justify-center gap-3 px-2 py-8 text-center" : "hidden";
    if (!show || this.empty.childElementCount) return;
    const logo = el("div", "w-10 h-10 rounded-xl flex items-center justify-center bg-primary-container text-on-primary");
    logo.append(icon("pi", 22));
    const chips = el("div", "flex flex-col gap-1.5 w-full max-w-[300px]");
    for (const s of SUGGESTIONS) {
      const chip = button(s, "secondary", () => this.insertText(s, true), undefined, "sparkle");
      chip.classList.remove("justify-center");
      chip.classList.add("w-full", "justify-start", "text-left");
      chips.append(chip);
    }
    this.empty.append(
      logo,
      el("div", "text-headline text-on-surface", "What should Free Pi do?"),
      el("div", "text-body-sm text-on-surface-variant", "It can read, edit and run code in this folder."),
      chips,
    );
  }

  // ---------- rendering messages ----------

  private renderAll(): void {
    for (const node of this.nodes.values()) node.remove();
    this.list.querySelectorAll(".chat-notice").forEach((n) => n.remove());
    this.nodes.clear();
    this.pending.clear();
    this.syncNodes();
    this.scrollToEnd(true);
  }

  // Adds nodes for new visible messages in order; existing nodes are updated through schedule().
  private syncNodes(): void {
    const visible = this.model.visible();
    const keep = new Set(visible.map((m) => m.key));
    for (const [key, node] of this.nodes) {
      if (!keep.has(key)) {
        node.remove();
        this.nodes.delete(key);
      }
    }
    for (const m of visible) {
      if (!this.nodes.has(m.key)) {
        const node = this.renderMessage(m);
        this.nodes.set(m.key, node);
        this.list.insertBefore(node, this.working);
      }
    }
    // A step loses its Copy/commit actions once the next step of the same turn arrives.
    for (const m of visible) {
      const node = this.nodes.get(m.key);
      if (m.role === "assistant" && node && node.dataset.final !== String(this.isTurnEnd(m))) this.schedule(m.key);
    }
    this.renderEmpty();
    this.scrollToEnd();
  }

  private schedule(key: number): void {
    this.pending.add(key);
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const stick = this.nearBottom();
      for (const k of this.pending) {
        const m = this.model.messages.find((x) => x.key === k);
        const old = this.nodes.get(k);
        if (!m || !old) continue;
        const fresh = this.renderMessage(m, old);
        old.replaceWith(fresh);
        this.nodes.set(k, fresh);
      }
      this.pending.clear();
      if (stick) this.scrollToEnd(true);
      this.updateJump();
    });
  }

  // The last assistant message before the next user message ends a turn; only it gets Copy/commit actions.
  private isTurnEnd(m: ChatMessage): boolean {
    const visible = this.model.visible();
    const next = visible[visible.findIndex((x) => x.key === m.key) + 1];
    return !m.streaming && m.message?.stopReason !== "toolUse" && (!next || next.role !== "assistant");
  }

  private continuesTurn(m: ChatMessage): boolean {
    const visible = this.model.visible();
    const i = visible.findIndex((x) => x.key === m.key);
    return i > 0 && visible[i - 1].role === "assistant";
  }

  private renderMessage(m: ChatMessage, previous?: HTMLElement): HTMLElement {
    const msg = m.message;
    if (m.role === "user") {
      const wrap = el("div", "group self-end max-w-[88%] flex flex-col items-end gap-0.5");
      const bubble = el("div", "px-3 py-2 rounded-2xl rounded-br-md bg-surface-container-high text-body text-on-surface whitespace-pre-wrap break-words");
      const text = textOf(msg.content);
      bubble.textContent = text;
      bubble.append(...images(msg.content));
      wrap.append(bubble);
      if (!m.streaming && text) {
        const actions = el("div", "msg-actions flex gap-0.5");
        actions.append(
          iconButton("copy", "Copy message", () => send({ type: "chat:copy", text })),
          iconButton("fork", "Fork from here: a new session before this message, ready to edit", () => {
            const index = this.model.visible().filter((x) => x.role === "user").findIndex((x) => x.key === m.key);
            send({ type: "chat:fork", index, text });
          }),
        );
        wrap.append(actions);
      }
      return wrap;
    }
    if (m.role === "assistant") return this.renderAssistant(m, previous);
    if (m.role === "custom") {
      const node = el("div", "px-2.5 py-1.5 rounded-md border-l-2 border-primary bg-surface-container-low text-body-sm md");
      node.innerHTML = renderMarkdown(textOf(msg.content));
      return node;
    }
    if (m.role === "compactionSummary" || m.role === "branchSummary") {
      const d = el("details", "fold text-label text-on-surface-variant");
      const summary = el("summary", "inline-flex items-center gap-1 cursor-pointer select-none hover:text-on-surface");
      summary.append(icon("chevron", 12, "fold-chevron"), icon("compact", 12), el("span", "", m.role === "compactionSummary" ? "Earlier conversation was compacted" : "Summary of another branch"));
      const body = el("div", "md text-body-sm mt-1 pl-4");
      body.innerHTML = renderMarkdown(String(msg.summary ?? ""));
      d.append(summary, body);
      return d;
    }
    if (m.role === "bashExecution") {
      const card = el("div", "rounded-md border border-outline-variant bg-surface-container-low text-body-sm overflow-hidden");
      card.append(el("div", "px-2 py-1 font-code text-label", `$ ${msg.command ?? ""}`), el("pre", "px-2 pb-2 font-code text-label whitespace-pre-wrap max-h-60 overflow-auto", String(msg.output ?? "")));
      return card;
    }
    return el("div", "text-label text-on-surface-variant", `[${m.role}]`);
  }

  private renderAssistant(m: ChatMessage, previous?: HTMLElement): HTMLElement {
    const msg = m.message;
    const node = el("div", `group flex flex-col gap-1.5 text-body text-on-surface ${this.continuesTurn(m) ? "-mt-1.5" : ""}`);
    const final = this.isTurnEnd(m);
    node.dataset.final = String(final);
    const openDetails = new Set([...(previous?.querySelectorAll("details[open][data-key]") ?? [])].map((d) => (d as HTMLElement).dataset.key));
    const blocks: any[] = Array.isArray(msg.content) ? msg.content : [];
    blocks.forEach((block, i) => {
      if (!block) return;
      const live = m.streaming && i === blocks.length - 1;
      if (block.type === "text" && block.text) {
        const div = el("div", "md break-words");
        div.innerHTML = renderMarkdown(block.text);
        node.append(div);
      } else if (block.type === "thinking" && (block.thinking || live)) {
        const d = el("details", "fold text-body-sm text-on-surface-variant");
        d.dataset.key = `t${i}`;
        d.open = openDetails.has(`t${i}`);
        const summary = el("summary", "inline-flex items-center gap-1 cursor-pointer select-none hover:text-on-surface");
        summary.append(icon("chevron", 12, "fold-chevron"), live ? spinner(11) : icon("sparkle", 12), el("span", live ? "shimmer" : "", live ? "Thinking…" : "Thought process"));
        const body = el("div", "md mt-1 ml-1.5 pl-3 border-l border-outline-variant");
        body.innerHTML = renderMarkdown(block.thinking || "");
        d.append(summary, body);
        node.append(d);
      } else if (block.type === "toolCall") {
        node.append(this.renderTool(block, openDetails.has(`c${block.id}`)));
      }
    });
    if (msg.stopReason === "error" && msg.errorMessage) {
      const err = el("div", "flex items-start gap-1.5 px-2 py-1.5 rounded-md bg-error-container/40 text-body-sm text-error");
      err.append(icon("x", 12, "mt-1"), el("span", "break-words", msg.errorMessage));
      node.append(err);
    }
    if (msg.stopReason === "aborted") node.append(el("div", "text-label text-on-surface-variant", "Stopped."));

    const text = textOf(blocks);
    if (final && text) {
      const actions = el("div", "msg-actions flex items-center gap-0.5");
      actions.append(
        iconButton("copy", "Copy answer", () => send({ type: "chat:copy", text })),
        iconButton("commit", "Use as commit message", () => send({ type: "chat:toCommit", text })),
      );
      if (msg.model) actions.append(el("span", "ml-1 text-label text-on-surface-variant", msg.model));
      node.append(actions);
    }
    return node;
  }

  private renderTool(block: any, open: boolean): HTMLElement {
    const run: ToolRun = this.model.tools.get(block.id) ?? { id: block.id, name: block.name, args: block.arguments ?? {}, status: "pending" };
    if ((!run.args || !Object.keys(run.args).length) && block.arguments) run.args = block.arguments;
    const failed = run.status === "error";
    const d = el("details", `fold rounded-md border ${failed ? "border-error/60" : "border-outline-variant"} bg-surface-container-low overflow-hidden`);
    d.dataset.key = `c${block.id}`;
    d.open = open;

    const summary = el("summary", "flex items-center gap-1.5 px-2 py-1 cursor-pointer select-none text-body-sm hover:bg-hover");
    const status =
      run.status === "running" || run.status === "pending"
        ? spinner(12)
        : failed
          ? icon("x", 12, "text-error")
          : icon("check", 12, "text-on-surface-variant");
    summary.append(icon("chevron", 11, "fold-chevron text-on-surface-variant"), icon(toolIcon(run.name ?? ""), 12, "text-on-surface-variant"), el("span", "font-headline shrink-0", run.name ?? "tool"));
    const what = summarize(run);
    const path = run.args?.path ?? run.args?.file_path;
    const target = el("span", `min-w-0 flex-1 truncate font-code text-label ${typeof path === "string" ? "text-primary hover:underline" : "text-on-surface-variant"}`, what);
    if (typeof path === "string") {
      target.title = `Open ${path}`;
      target.addEventListener("click", (e) => {
        e.preventDefault();
        send({ type: "chat:openFile", path });
      });
    }
    summary.append(target);
    if (run.durationMs && run.durationMs >= 1000) summary.append(el("span", "text-label text-on-surface-variant", `${(run.durationMs / 1000).toFixed(1)}s`));
    summary.append(status);
    d.append(summary);

    const body = el("div", "px-2 pb-2 pt-1 text-label border-t border-outline-variant");
    const patch = run.result?.details?.patch ?? run.result?.details?.diff;
    if (run.name === "edit" && typeof patch === "string") {
      body.append(this.renderDiff(patch));
    } else if (run.name === "write" && typeof run.args?.content === "string") {
      body.append(el("pre", "font-code whitespace-pre-wrap max-h-60 overflow-auto", run.args.content.slice(0, MAX_RESULT_CHARS)));
    } else if (run.name === "bash" && typeof run.args?.command === "string") {
      body.append(el("pre", "font-code whitespace-pre-wrap text-on-surface", `$ ${run.args.command}`));
    }
    const output = resultText(run.result ?? run.partial);
    if (output && run.name !== "edit") body.append(el("pre", `font-code whitespace-pre-wrap max-h-72 overflow-auto ${failed ? "text-error" : "text-on-surface-variant"}`, output));
    else if (output && failed) body.append(el("pre", "font-code whitespace-pre-wrap text-error", output));
    body.append(...images(run.result?.content));
    if (!body.childElementCount) body.append(el("pre", "font-code whitespace-pre-wrap text-on-surface-variant", JSON.stringify(run.args ?? {}, null, 2).slice(0, 2000)));
    d.append(body);
    return d;
  }

  private renderDiff(patch: string): HTMLElement {
    const pre = el("pre", "font-code whitespace-pre-wrap max-h-72 overflow-auto rounded");
    for (const line of patch.split("\n").slice(0, 400)) {
      const cls = line.startsWith("+") && !line.startsWith("+++") ? "diff-add" : line.startsWith("-") && !line.startsWith("---") ? "diff-del" : line.startsWith("@@") ? "text-primary" : "text-on-surface-variant";
      pre.append(el("div", `px-1 ${cls}`, line || " "));
    }
    return pre;
  }

  private onListClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    const link = target.closest("a[data-href]") as HTMLAnchorElement | null;
    if (link) {
      e.preventDefault();
      const href = link.dataset.href ?? "";
      if (isSafeLink(href)) send({ type: "chat:openLink", url: href });
      else if (href && !/^[a-z]+:/i.test(href)) send({ type: "chat:openFile", path: href.replace(/#L?(\d+).*$/, "") });
      return;
    }
    const copy = target.closest(".md-copy") as HTMLElement | null;
    if (copy) {
      const code = copy.closest(".md-code")?.querySelector("code")?.textContent ?? "";
      send({ type: "chat:copy", text: code });
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy"), 1200);
    }
  }

  private notice(text: string, level: "info" | "warning" | "error"): void {
    const color = level === "error" ? "text-error" : level === "warning" ? "text-tertiary" : "text-on-surface-variant";
    const node = el("div", `chat-notice self-center max-w-full px-2.5 py-0.5 rounded-full bg-surface-container text-label ${color} whitespace-pre-wrap text-center`, text);
    const stick = this.nearBottom();
    this.list.insertBefore(node, this.working);
    if (stick) this.scrollToEnd(true);
  }

  private nearBottom(): boolean {
    return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80;
  }

  private scrollToEnd(force = false): void {
    if (force || this.nearBottom()) this.list.scrollTop = this.list.scrollHeight;
    this.updateJump();
  }

  private updateJump(): void {
    this.jump.style.display = this.nearBottom() ? "none" : "flex";
  }

  // ---------- dialogs ----------

  private showDialog(d: DialogRequest): void {
    const card = el("div", "p-2.5 rounded-lg border border-primary bg-surface-container flex flex-col gap-2 shadow-lg");
    card.dataset.dialog = d.id;
    card.setAttribute("role", "dialog");
    const [question, ...details] = (d.title ?? "Free Pi asks").split("\n");
    const head = el("div", "flex items-start gap-1.5");
    head.append(icon("sparkle", 13, "mt-0.5 text-primary"), el("div", "text-body-sm font-headline text-on-surface whitespace-pre-wrap", question));
    card.append(head);
    const extra = [...details.map((l) => l.trim()), d.message?.trim() ?? ""].filter(Boolean).join("\n");
    if (extra) card.append(el("div", "text-body-sm text-on-surface-variant whitespace-pre-wrap", extra));

    let answered = false;
    const respond = (response: DialogResponse, customText?: string) => {
      if (answered) return;
      answered = true;
      card.classList.add("opacity-60", "pointer-events-none");
      send({ type: "chat:dialogResponse", id: d.id, response, ...(customText ? { customText } : {}) });
    };
    const textRow = (placeholder: string, submit: (text: string) => void, multiline: boolean, prefill = "") => {
      const row = el("div", "flex items-end gap-1 px-2 py-1 rounded-md bg-surface-container-lowest border border-outline-variant focus-within:border-primary");
      const field = multiline ? el("textarea") : el("input");
      field.className = "flex-1 min-w-0 bg-transparent text-body-sm text-on-surface outline-none placeholder:text-on-surface-variant resize-none";
      field.placeholder = placeholder;
      field.value = prefill;
      if (field instanceof HTMLTextAreaElement) field.rows = 4;
      const go = () => {
        if (field.value.trim()) submit(field.value);
      };
      field.addEventListener("keydown", (e: Event) => {
        const k = e as KeyboardEvent;
        if (k.key === "Enter" && !k.shiftKey && !(field instanceof HTMLTextAreaElement && d.method === "editor")) {
          k.preventDefault();
          go();
        }
      });
      const sendBtn = iconButton("send", "Send answer", go);
      sendBtn.className = "inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary-container text-on-primary hover:opacity-90 focus-ring";
      row.append(field, sendBtn);
      return { row, field };
    };
    const minorRow = el("div", "flex flex-wrap items-center gap-1");

    if (d.method === "select") {
      const minor = new Set(d.minorOptions ?? []);
      const main = (d.options ?? []).filter((o) => o !== d.freeTextOption && !minor.has(o));
      const options = el("div", "flex flex-col gap-1");
      // No option is pre-highlighted: Free Pi shuffles ask_user options on purpose.
      main.forEach((option, i) => {
        const b = button("", "secondary", () => respond({ value: option }));
        b.classList.remove("justify-center");
        b.classList.add("w-full", "justify-start", "text-left");
        b.append(el("span", "shrink-0 w-4 h-4 inline-flex items-center justify-center rounded text-label bg-surface-container-highest text-on-surface-variant", String(i + 1)), el("span", "flex-1", option));
        options.append(b);
      });
      card.append(options);
      if (d.freeTextOption) {
        const { row } = textRow("Or type your own answer…", (text) => respond({ value: d.freeTextOption! }, text), false);
        card.append(row);
      }
      for (const option of d.options ?? []) if (minor.has(option)) minorRow.append(button(option, "ghost", () => respond({ value: option })));
      minorRow.append(button("Skip", "ghost", () => respond({ cancelled: true }), "Dismiss without answering"));
      card.append(minorRow);
      // 1-9 picks an option while the card has focus.
      card.tabIndex = -1;
      card.addEventListener("keydown", (e) => {
        const n = Number(e.key);
        if (e.target === card && n >= 1 && n <= main.length) respond({ value: main[n - 1] });
      });
    } else if (d.method === "confirm") {
      const actions = el("div", "flex gap-1.5");
      actions.append(button("Yes", "primary", () => respond({ confirmed: true })), button("No", "secondary", () => respond({ confirmed: false })));
      card.append(actions);
    } else {
      const { row, field } = textRow(d.placeholder || "Type your answer…", (text) => respond({ value: text }), d.method === "editor", d.prefill ?? "");
      card.append(row);
      minorRow.append(button("Skip", "ghost", () => respond({ cancelled: true }), "Dismiss without answering"));
      card.append(minorRow);
      setTimeout(() => field.focus(), 0);
    }
    this.dialogs.append(card);
    this.scrollToEnd();
  }

  // ---------- input ----------

  private autosize(): void {
    this.input.style.height = "auto";
    this.input.style.height = `${Math.min(this.input.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  }

  private submit(): void {
    if (!this.info || this.info.phase !== "ready") return;
    const text = this.input.value;
    if (!text.trim() && !this.images.length) return;
    send({ type: "chat:send", text, images: this.images });
    if (text.trim()) this.sent.push(text);
    this.historyIndex = -1;
    this.input.value = "";
    this.images = [];
    this.renderAttachments();
    this.hidePopup();
    this.autosize();
    this.scrollToEnd(true);
  }

  private insertText(text: string, replace?: boolean): void {
    if (replace) this.input.value = text;
    else {
      const { selectionStart: s, selectionEnd: e, value } = this.input;
      const before = value.slice(0, s);
      const pad = before && !/\s$/.test(before) ? " " : "";
      this.input.value = before + pad + text + value.slice(e);
      const pos = (before + pad + text).length;
      this.input.setSelectionRange(pos, pos);
    }
    this.autosize();
    this.input.focus();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.popup.classList.contains("hidden")) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        this.popupIndex = (this.popupIndex + (e.key === "ArrowDown" ? 1 : -1) + this.popupItems.length) % this.popupItems.length;
        this.renderPopup();
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        this.popupItems[this.popupIndex]?.apply();
        return;
      }
      if (e.key === "Escape") {
        this.hidePopup();
        return;
      }
    }
    // Up/Down on an empty (or recalled) single-line input walks through earlier messages.
    const recall = this.input.value === "" || (this.historyIndex >= 0 && this.input.value === this.sent[this.historyIndex]);
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && this.sent.length && recall) {
      e.preventDefault();
      const next = e.key === "ArrowUp" ? (this.historyIndex < 0 ? this.sent.length - 1 : Math.max(0, this.historyIndex - 1)) : this.historyIndex < 0 ? -1 : this.historyIndex + 1;
      this.historyIndex = next >= this.sent.length ? -1 : next;
      this.input.value = this.historyIndex < 0 ? "" : this.sent[this.historyIndex];
      this.autosize();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      this.submit();
    } else if (e.key === "Escape" && this.info?.streaming) {
      send({ type: "chat:abort" });
    }
  }

  private onInput(): void {
    if (this.historyIndex >= 0 && this.input.value !== this.sent[this.historyIndex]) this.historyIndex = -1;
    const value = this.input.value;
    const caret = this.input.selectionStart;
    const before = value.slice(0, caret);

    const slash = /^\/([\w:-]*)$/.exec(before);
    if (slash) {
      const q = slash[1].toLowerCase();
      const all = [...LOCAL_COMMANDS, ...(this.info?.commands ?? [])];
      const seen = new Set<string>();
      this.popupItems = all
        .filter((c) => !seen.has(c.name) && seen.add(c.name) && c.name.toLowerCase().includes(q))
        .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)))
        .slice(0, 40)
        .map((c) => ({
          label: `/${c.name}`,
          detail: c.description,
          apply: () => {
            this.input.value = `/${c.name} ` + value.slice(caret);
            this.input.setSelectionRange(c.name.length + 2, c.name.length + 2);
            this.hidePopup();
          },
        }));
      this.popupIndex = 0;
      this.renderPopup();
      return;
    }

    const at = /(?:^|\s)@([^\s@]*)$/.exec(before);
    if (at) {
      clearTimeout(this.fileTimer);
      const query = at[1];
      this.fileTimer = window.setTimeout(() => send({ type: "chat:searchFiles", requestId: ++this.fileRequest, query }), 150);
      return;
    }
    this.hidePopup();
  }

  private showFiles(files: string[]): void {
    const caret = this.input.selectionStart;
    const value = this.input.value;
    const at = /(?:^|\s)@([^\s@]*)$/.exec(value.slice(0, caret));
    if (!at) return;
    const start = caret - at[1].length - 1;
    this.popupItems = files.map((f) => ({
      label: f,
      apply: () => {
        const ref = /\s/.test(f) ? `@"${f}" ` : `@${f} `;
        this.input.value = value.slice(0, start) + ref + value.slice(caret);
        const pos = start + ref.length;
        this.input.setSelectionRange(pos, pos);
        this.hidePopup();
        this.input.focus();
      },
    }));
    this.popupIndex = 0;
    this.renderPopup();
  }

  private renderPopup(): void {
    if (!this.popupItems.length) return this.hidePopup();
    this.popup.classList.remove("hidden");
    this.popup.replaceChildren(
      ...this.popupItems.map((item, i) => {
        const row = el("div", `flex items-baseline gap-2 px-2 py-1 cursor-pointer text-body-sm ${i === this.popupIndex ? "bg-hover" : ""}`);
        row.append(el("span", "shrink-0 text-on-surface font-code", item.label));
        if (item.detail) row.append(el("span", "truncate text-label text-on-surface-variant", item.detail));
        row.addEventListener("mousedown", (e) => {
          e.preventDefault();
          item.apply();
        });
        return row;
      }),
    );
    (this.popup.children[this.popupIndex] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  }

  private hidePopup(): void {
    this.popup.classList.add("hidden");
    this.popupItems = [];
  }

  private onPaste(e: ClipboardEvent): void {
    const files = [...(e.clipboardData?.items ?? [])]
      .filter((i) => i.kind === "file" && i.type.startsWith("image/"))
      .map((i) => i.getAsFile())
      .filter((f): f is File => !!f);
    if (!files.length) return;
    e.preventDefault();
    this.addImages(files);
  }

  private addImages(files: File[]): void {
    for (const file of files.filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type))) {
      const reader = new FileReader();
      reader.onload = () => {
        const [, data] = String(reader.result).split(",", 2);
        this.images.push({ data, mimeType: file.type, name: file.name || "pasted image" });
        this.renderAttachments();
      };
      reader.readAsDataURL(file);
    }
  }

  private renderAttachments(): void {
    this.attachments.className = this.images.length ? "flex flex-wrap gap-1.5 pt-0.5" : "hidden";
    this.attachments.replaceChildren(
      ...this.images.map((img, i) => {
        const chip = el("span", "relative");
        const thumb = el("img", "h-10 w-10 object-cover rounded-md border border-outline-variant");
        thumb.src = `data:${img.mimeType};base64,${img.data}`;
        thumb.title = img.name ?? "image";
        const remove = iconButton("x", "Remove image", () => {
          this.images.splice(i, 1);
          this.renderAttachments();
        });
        remove.className = "absolute -top-1.5 -right-1.5 w-4 h-4 inline-flex items-center justify-center rounded-full bg-surface-container-highest text-on-surface border border-outline-variant";
        chip.append(thumb, remove);
        return chip;
      }),
    );
  }
}
