import { isSafeLink, parseAnsi, stripAnsi } from "../shared/ansi";
import { ChatMessage, ChatModel, textOf, ToolRun } from "../shared/chatModel";
import type { ChatInfo, DialogRequest, DialogResponse, ImageAttachment, ToWebview } from "../shared/protocol";
import { button, el, send } from "./dom";
import { renderMarkdown } from "./markdown";

const MAX_RESULT_CHARS = 6000;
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
      const img = el("img", "max-w-full rounded border border-outline-variant mt-1");
      img.src = `data:${b.mimeType};base64,${b.data}`;
      return img;
    });
}

function ansiLine(line: string): HTMLElement {
  const row = el("div", "whitespace-pre-wrap break-words");
  for (const seg of parseAnsi(line)) {
    const node = seg.href && isSafeLink(seg.href) ? el("a", "text-primary underline cursor-pointer", seg.text) : el("span", "", seg.text);
    if (seg.dim) node.classList.add("opacity-70");
    if (seg.bold) node.classList.add("font-headline");
    if (seg.href && isSafeLink(seg.href)) {
      const href = seg.href;
      node.title = href;
      node.addEventListener("click", (e) => {
        e.preventDefault();
        send({ type: "chat:openLink", url: href });
      });
    }
    row.append(node);
  }
  return row;
}

export class ChatView {
  readonly root = el("div", "flex flex-col h-screen");
  private readonly model = new ChatModel();
  private info?: ChatInfo;
  private readonly nodes = new Map<number, HTMLElement>();
  private readonly pending = new Set<number>();
  private frame = 0;

  private readonly title = el("div", "flex-1 truncate text-body-sm text-on-surface");
  private readonly list = el("div", "flex-1 overflow-y-auto px-3 py-2 flex flex-col gap-3");
  private readonly banner = el("div", "px-3");
  private readonly dialogs = el("div", "flex flex-col gap-2 px-3");
  private readonly widgetsAbove = el("div", "px-3 text-label text-on-surface-variant");
  private readonly widgetsBelow = el("div", "px-3 text-label text-on-surface-variant");
  private readonly input = el("textarea", "w-full resize-none bg-transparent text-body text-on-surface outline-none placeholder:text-on-surface-variant");
  private readonly attachments = el("div", "flex flex-wrap gap-1");
  private readonly popup = el("div", "hidden absolute left-0 right-0 bottom-full mb-1 max-h-56 overflow-y-auto rounded-md border border-outline-variant bg-surface-container-highest shadow z-10");
  private readonly modelSelect = el("select", "min-w-0 flex-1 truncate px-1 py-0.5 rounded bg-surface-container-lowest text-label text-on-surface border border-outline-variant");
  private readonly thinkingSelect = el("select", "px-1 py-0.5 rounded bg-surface-container-lowest text-label text-on-surface border border-outline-variant");
  private readonly sendButton: HTMLButtonElement;
  private readonly stopButton: HTMLButtonElement;
  private readonly statusLine = el("div", "px-3 pb-1 flex flex-wrap gap-x-2 text-label text-on-surface-variant");
  private images: ImageAttachment[] = [];
  private readonly dismissed = new Set<string>();
  private popupItems: { label: string; detail?: string; apply: () => void }[] = [];
  private popupIndex = 0;
  private fileRequest = 0;
  private fileTimer?: number;

  constructor(private readonly onBack: () => void) {
    const header = el("div", "flex items-center gap-1 px-2 py-1 border-b border-outline-variant");
    header.append(
      button("←", "icon", () => this.onBack(), "Back to sessions"),
      this.title,
      button("+", "icon", () => send({ type: "newChat" }), "New chat"),
      button("⇲", "icon", () => send({ type: "chat:compact" }), "Compact context"),
      button(">_", "icon", () => send({ type: "chat:openTerminal" }), "Open this session in the terminal"),
    );

    this.input.rows = 3;
    this.input.placeholder = "Ask Free Pi…  (/ commands, @ files, paste images)";
    this.input.addEventListener("keydown", (e) => this.onKey(e));
    this.input.addEventListener("input", () => this.onInput());
    this.input.addEventListener("paste", (e) => this.onPaste(e));

    this.sendButton = button("Send", "primary", () => this.submit(), "Send (Enter)");
    this.stopButton = button("Stop", "secondary", () => send({ type: "chat:abort" }), "Stop the current run");
    this.modelSelect.title = "Model";
    this.modelSelect.addEventListener("change", () => {
      const [provider, id] = this.modelSelect.value.split("\u0000");
      send({ type: "chat:setModel", provider, id });
    });
    this.thinkingSelect.title = "Thinking level";
    this.thinkingSelect.addEventListener("change", () => send({ type: "chat:setThinking", level: this.thinkingSelect.value }));

    const box = el("div", "relative mx-3 mb-1 p-2 rounded-md border border-outline-variant bg-surface-container-lowest flex flex-col gap-1");
    const controls = el("div", "flex items-center gap-1");
    controls.append(this.modelSelect, this.thinkingSelect, this.stopButton, this.sendButton);
    box.append(this.popup, this.attachments, this.input, controls);

    this.list.addEventListener("click", (e) => this.onListClick(e));
    this.root.append(header, this.list, this.banner, this.dialogs, this.widgetsAbove, box, this.widgetsBelow, this.statusLine);
  }

  focusInput(): void {
    this.input.focus();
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

    this.banner.replaceChildren();
    if (info.phase === "starting") {
      this.banner.append(el("div", "my-2 p-2 rounded bg-surface-container text-body-sm text-on-surface-variant", "Starting Free Pi… this can take a few seconds."));
    } else if (info.phase === "closed") {
      const card = el("div", "my-2 p-2 rounded border border-outline-variant bg-surface-container flex flex-col gap-2");
      card.append(el("div", "text-body-sm text-on-surface", info.error ?? "Free Pi is not running."));
      const actions = el("div", "flex gap-2");
      actions.append(button("New chat", "primary", () => send({ type: "newChat" })), button("Use terminal", "secondary", () => send({ type: "setBackend", backend: "terminal" })));
      card.append(actions);
      this.banner.append(card);
    }

    const ready = info.phase === "ready";
    this.input.disabled = !ready;
    this.sendButton.disabled = !ready;
    this.sendButton.textContent = info.streaming ? "Steer" : "Send";
    this.sendButton.title = info.streaming ? "Send now; Free Pi reads it before its next step" : "Send (Enter)";
    this.stopButton.style.display = info.streaming ? "" : "none";

    this.renderModels(info);
    this.renderWidgets(info);
    this.renderStatus(info);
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
    this.modelSelect.title = info.model?.name ?? "Model";

    const levels = info.thinkingLevels.length ? info.thinkingLevels : info.thinkingLevel ? [info.thinkingLevel] : [];
    this.thinkingSelect.replaceChildren(
      ...levels.map((l) => {
        const o = el("option", "", `thinking: ${l}`);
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
      const box = el("div", "relative my-1 p-1.5 pr-6 rounded border border-outline-variant bg-surface-container-low");
      box.dataset.widget = key;
      // Notes are rendered by the CLI at a fixed width; rejoin them so they wrap to the sidebar.
      box.append(...(PROSE_WIDGETS.has(key) ? [ansiLine(lines.map((l) => l.trim()).join(" "))] : lines.map(ansiLine)));
      if (!key.startsWith("freepi-ad")) {
        const close = button("×", "icon", () => {
          this.dismissed.add(signature);
          box.remove();
        }, "Dismiss");
        close.classList.add("absolute", "top-0.5", "right-0.5");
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
    if (typeof s?.contextPercent === "number") parts.push(`context ${Math.round(s.contextPercent)}%`);
    this.statusLine.replaceChildren(...parts.map((p) => el("span", "", p)));
  }

  // ---------- rendering messages ----------

  private renderAll(): void {
    this.nodes.clear();
    this.pending.clear();
    this.list.replaceChildren();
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
        this.list.append(node);
      }
    }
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
    });
  }

  private renderMessage(m: ChatMessage, previous?: HTMLElement): HTMLElement {
    const msg = m.message;
    if (m.role === "user") {
      const wrap = el("div", "group self-end max-w-[90%] flex flex-col items-end gap-0.5");
      const bubble = el("div", "px-3 py-2 rounded-lg bg-surface-container-high text-body text-on-surface whitespace-pre-wrap break-words");
      const text = textOf(msg.content);
      bubble.textContent = text;
      bubble.append(...images(msg.content));
      wrap.append(bubble);
      if (!m.streaming && text) {
        const actions = el("div", "invisible group-hover:visible group-focus-within:visible flex gap-0.5");
        actions.append(
          button("Copy", "ghost", () => send({ type: "chat:copy", text })),
          button("Fork from here", "ghost", () => {
            const index = this.model.visible().filter((x) => x.role === "user").findIndex((x) => x.key === m.key);
            send({ type: "chat:fork", index, text });
          }, "Start a new session from before this message, with the message ready to edit"),
        );
        wrap.append(actions);
      }
      return wrap;
    }
    if (m.role === "assistant") return this.renderAssistant(m, previous);
    if (m.role === "custom") {
      const node = el("div", "px-2 py-1.5 rounded border-l-2 border-primary bg-surface-container-low text-body-sm md");
      node.innerHTML = renderMarkdown(textOf(msg.content));
      return node;
    }
    if (m.role === "compactionSummary" || m.role === "branchSummary") {
      const d = el("details", "text-label text-on-surface-variant");
      d.append(el("summary", "cursor-pointer", m.role === "compactionSummary" ? "Earlier conversation was compacted" : "Summary of another branch"));
      const body = el("div", "md text-body-sm mt-1");
      body.innerHTML = renderMarkdown(String(msg.summary ?? ""));
      d.append(body);
      return d;
    }
    if (m.role === "bashExecution") {
      const card = el("div", "rounded border border-outline-variant bg-surface-container-low text-body-sm");
      card.append(el("div", "px-2 py-1 font-code", `$ ${msg.command ?? ""}`), el("pre", "px-2 pb-2 font-code text-label whitespace-pre-wrap max-h-60 overflow-auto", String(msg.output ?? "")));
      return card;
    }
    return el("div", "text-label text-on-surface-variant", `[${m.role}]`);
  }

  private renderAssistant(m: ChatMessage, previous?: HTMLElement): HTMLElement {
    const msg = m.message;
    const node = el("div", "flex flex-col gap-1.5 text-body text-on-surface");
    const openDetails = new Set(
      [...(previous?.querySelectorAll("details[open][data-key]") ?? [])].map((d) => (d as HTMLElement).dataset.key),
    );
    const blocks: any[] = Array.isArray(msg.content) ? msg.content : [];
    blocks.forEach((block, i) => {
      if (!block) return;
      if (block.type === "text" && block.text) {
        const div = el("div", "md break-words");
        div.innerHTML = renderMarkdown(block.text);
        node.append(div);
      } else if (block.type === "thinking" && (block.thinking || m.streaming)) {
        const d = el("details", "text-body-sm text-on-surface-variant");
        d.dataset.key = `t${i}`;
        d.open = openDetails.has(`t${i}`) || (m.streaming && i === blocks.length - 1);
        d.append(el("summary", "cursor-pointer select-none", m.streaming && i === blocks.length - 1 ? "Thinking…" : "Thinking"));
        const body = el("div", "md mt-1 pl-2 border-l border-outline-variant");
        body.innerHTML = renderMarkdown(block.thinking || "");
        d.append(body);
        node.append(d);
      } else if (block.type === "toolCall") {
        node.append(this.renderTool(block, openDetails.has(`c${block.id}`)));
      }
    });
    if (m.streaming && !blocks.length) node.append(el("div", "text-body-sm text-on-surface-variant", "…"));
    if (msg.stopReason === "error" && msg.errorMessage) node.append(el("div", "text-body-sm text-error", msg.errorMessage));
    if (msg.stopReason === "aborted") node.append(el("div", "text-label text-on-surface-variant", "Stopped."));

    const text = textOf(blocks);
    if (!m.streaming && text) {
      const actions = el("div", "flex gap-1");
      actions.append(
        button("Copy", "ghost", () => send({ type: "chat:copy", text })),
        button("Use as commit message", "ghost", () => send({ type: "chat:toCommit", text })),
      );
      if (msg.model) actions.append(el("span", "ml-auto text-label text-on-surface-variant", msg.model));
      node.append(actions);
    }
    return node;
  }

  private renderTool(block: any, open: boolean): HTMLElement {
    const run: ToolRun = this.model.tools.get(block.id) ?? { id: block.id, name: block.name, args: block.arguments ?? {}, status: "pending" };
    if ((!run.args || !Object.keys(run.args).length) && block.arguments) run.args = block.arguments;
    const d = el("details", "rounded border border-outline-variant bg-surface-container-low");
    d.dataset.key = `c${block.id}`;
    d.open = open;

    const icon = { pending: "○", running: "◌", done: "✓", error: "✗" }[run.status];
    const summary = el("summary", "flex items-center gap-1.5 px-2 py-1 cursor-pointer select-none text-body-sm");
    summary.append(
      el("span", run.status === "error" ? "text-error" : run.status === "done" ? "text-primary" : "text-on-surface-variant", icon),
      el("span", "font-headline", run.name ?? "tool"),
    );
    const what = summarize(run);
    const path = run.args?.path ?? run.args?.file_path;
    const target = el("span", `truncate text-on-surface-variant font-code text-label ${typeof path === "string" ? "underline cursor-pointer" : ""}`, what);
    if (typeof path === "string") {
      target.title = `Open ${path}`;
      target.addEventListener("click", (e) => {
        e.preventDefault();
        send({ type: "chat:openFile", path });
      });
    }
    summary.append(target);
    if (run.durationMs) summary.append(el("span", "ml-auto text-label text-on-surface-variant", `${(run.durationMs / 1000).toFixed(1)}s`));
    d.append(summary);

    const body = el("div", "px-2 pb-2 text-label");
    const patch = run.result?.details?.patch ?? run.result?.details?.diff;
    if (run.name === "edit" && typeof patch === "string") {
      body.append(this.renderDiff(patch));
    } else if (run.name === "write" && typeof run.args?.content === "string") {
      body.append(el("pre", "font-code whitespace-pre-wrap max-h-60 overflow-auto", run.args.content.slice(0, MAX_RESULT_CHARS)));
    } else if (run.name === "bash" && typeof run.args?.command === "string") {
      body.append(el("pre", "font-code whitespace-pre-wrap text-on-surface", `$ ${run.args.command}`));
    }
    const output = resultText(run.result ?? run.partial);
    if (output && run.name !== "edit") body.append(el("pre", "font-code whitespace-pre-wrap max-h-72 overflow-auto text-on-surface-variant", output));
    else if (output && run.status === "error") body.append(el("pre", "font-code whitespace-pre-wrap text-error", output));
    body.append(...images(run.result?.content));
    if (!body.childElementCount) body.append(el("pre", "font-code whitespace-pre-wrap text-on-surface-variant", JSON.stringify(run.args ?? {}, null, 2).slice(0, 2000)));
    d.append(body);
    return d;
  }

  private renderDiff(patch: string): HTMLElement {
    const pre = el("pre", "font-code whitespace-pre-wrap max-h-72 overflow-auto");
    for (const line of patch.split("\n").slice(0, 400)) {
      const cls = line.startsWith("+") && !line.startsWith("+++") ? "diff-add" : line.startsWith("-") && !line.startsWith("---") ? "diff-del" : line.startsWith("@@") ? "text-primary" : "text-on-surface-variant";
      pre.append(el("div", cls, line || " "));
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
    if (target.classList.contains("md-copy")) {
      const code = target.closest(".md-code")?.querySelector("code")?.textContent ?? "";
      send({ type: "chat:copy", text: code });
      target.textContent = "Copied";
      setTimeout(() => (target.textContent = "Copy"), 1200);
    }
  }

  private notice(text: string, level: "info" | "warning" | "error"): void {
    const color = level === "error" ? "text-error" : level === "warning" ? "text-tertiary" : "text-on-surface-variant";
    const node = el("div", `text-label ${color} whitespace-pre-wrap`, text);
    const stick = this.nearBottom();
    this.list.append(node);
    if (stick) this.scrollToEnd(true);
  }

  private nearBottom(): boolean {
    return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80;
  }

  private scrollToEnd(force = false): void {
    if (force || this.nearBottom()) this.list.scrollTop = this.list.scrollHeight;
  }

  // ---------- dialogs ----------

  private showDialog(d: DialogRequest): void {
    const card = el("div", "p-2 rounded-md border border-primary bg-surface-container flex flex-col gap-2");
    card.dataset.dialog = d.id;
    if (d.title) card.append(el("div", "text-body-sm text-on-surface whitespace-pre-wrap", d.title));
    if (d.message) card.append(el("div", "text-body-sm text-on-surface-variant whitespace-pre-wrap", d.message));
    const respond = (response: DialogResponse) => send({ type: "chat:dialogResponse", id: d.id, response });
    const actions = el("div", "flex flex-wrap gap-1.5");

    if (d.method === "select") {
      for (const option of d.options ?? []) actions.append(button(option, "secondary", () => respond({ value: option })));
      actions.append(button("Cancel", "ghost", () => respond({ cancelled: true })));
    } else if (d.method === "confirm") {
      actions.append(button("Yes", "primary", () => respond({ confirmed: true })), button("No", "secondary", () => respond({ confirmed: false })));
    } else {
      const field = d.method === "editor" ? el("textarea", "") : el("input", "");
      field.className = "w-full px-2 py-1 rounded bg-surface-container-lowest text-body-sm text-on-surface border border-outline-variant";
      if (field instanceof HTMLInputElement) field.placeholder = d.placeholder ?? "";
      if (field instanceof HTMLTextAreaElement) field.rows = 6;
      field.value = d.prefill ?? "";
      field.addEventListener("keydown", (e: Event) => {
        if ((e as KeyboardEvent).key === "Enter" && field instanceof HTMLInputElement) respond({ value: field.value });
      });
      card.append(field);
      actions.append(button("OK", "primary", () => respond({ value: field.value })), button("Cancel", "ghost", () => respond({ cancelled: true })));
      setTimeout(() => field.focus(), 0);
    }
    card.append(actions);
    this.dialogs.append(card);
  }

  // ---------- input ----------

  private submit(): void {
    if (!this.info || this.info.phase !== "ready") return;
    const text = this.input.value;
    if (!text.trim() && !this.images.length) return;
    send({ type: "chat:send", text, images: this.images });
    this.input.value = "";
    this.images = [];
    this.renderAttachments();
    this.hidePopup();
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
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      this.submit();
    } else if (e.key === "Escape" && this.info?.streaming) {
      send({ type: "chat:abort" });
    }
  }

  private onInput(): void {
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
        const row = el("div", `px-2 py-1 cursor-pointer text-body-sm ${i === this.popupIndex ? "bg-hover" : ""}`);
        row.append(el("span", "text-on-surface font-code", item.label));
        if (item.detail) row.append(el("span", "ml-2 text-label text-on-surface-variant", item.detail));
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
    const files = [...(e.clipboardData?.items ?? [])].filter((i) => i.kind === "file" && i.type.startsWith("image/")).map((i) => i.getAsFile()).filter((f): f is File => !!f);
    if (!files.length) return;
    e.preventDefault();
    for (const file of files) {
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
    this.attachments.replaceChildren(
      ...this.images.map((img, i) => {
        const chip = el("span", "flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-container-high text-label");
        const thumb = el("img", "h-6 rounded");
        thumb.src = `data:${img.mimeType};base64,${img.data}`;
        chip.append(
          thumb,
          button("×", "ghost", () => {
            this.images.splice(i, 1);
            this.renderAttachments();
          }, "Remove image"),
        );
        return chip;
      }),
    );
  }
}
