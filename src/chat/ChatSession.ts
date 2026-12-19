import * as path from "path";
import * as vscode from "vscode";
import { normalizeCwd } from "../cli/FreePiPaths";
import { BRIDGE_TESTED_VERSIONS, isBridgeTested } from "../cli/FreePiVersion";
import type { FreePiController } from "../FreePiController";
import { bridgeSpawnSpec, RpcProcess, RpcResponse, UiRequest } from "../rpc/RpcProcess";
import { stripAnsi } from "../shared/ansi";
import type { ChatInfo, CommandInfo, DialogRequest, DialogResponse, ImageAttachment, ModelInfo, ToWebview } from "../shared/protocol";

export type ChatTarget = { kind: "new" } | { kind: "resume"; sessionId: string; file: string };

const DIALOGS = new Set(["select", "confirm", "input", "editor"]);
const FREE_TEXT_OPTION = /^something else\b|\(type it\)$/i;
const MINOR_OPTION = /^(compare pros and cons|let the agent decide)$/i;
const FREE_TEXT_WINDOW_MS = 15000;
const TERMINAL_ONLY = new Set(["login", "logout", "import", "bug", "settings", "tree", "hotkeys", "scoped-models", "trust", "reload", "share", "changelog"]);

function toModel(m: any): ModelInfo | undefined {
  if (!m?.id) return undefined;
  return { provider: m.provider, id: m.id, name: m.name ?? m.id, reasoning: m.reasoning, input: m.input };
}

// One native chat: a free-pi-cli process behind the experimental RPC bridge, for one workspace folder.
export class ChatSession implements vscode.Disposable {
  private rpc?: RpcProcess;
  private cwd?: string;
  private stderrTail: string[] = [];
  // A typed answer waiting for the input dialog that follows "Something else (type it)".
  private pendingFreeText?: { text: string; until: number };
  private readonly dialogs = new Map<string, DialogRequest>();
  private readonly emitter = new vscode.EventEmitter<ToWebview>();
  readonly onDidPost = this.emitter.event;
  private info: ChatInfo = this.emptyInfo("closed");

  constructor(
    private readonly controller: FreePiController,
    private readonly extensionUri: vscode.Uri,
  ) {}

  get active(): boolean {
    return this.info.phase !== "closed";
  }

  get sessionId(): string | undefined {
    return this.info.sessionId;
  }

  get folder(): string | undefined {
    return this.cwd;
  }

  private emptyInfo(phase: ChatInfo["phase"], error?: string): ChatInfo {
    return { phase, error, models: [], thinkingLevels: [], commands: [], streaming: false, statuses: {}, widgets: {} };
  }

  private post(msg: ToWebview): void {
    this.emitter.fire(msg);
  }

  private postInfo(): void {
    this.post({ type: "chat:info", info: this.info });
  }

  // ---------- lifecycle ----------

  async open(cwd: string, target: ChatTarget): Promise<boolean> {
    cwd = normalizeCwd(cwd);
    this.post({ type: "chat:show" });
    try {
      if (!this.rpc?.running || this.cwd !== cwd) {
        await this.stop();
        this.info = this.emptyInfo("starting");
        this.post({ type: "chat:history", messages: [] });
        this.postInfo();
        const args = target.kind === "resume" ? ["--session", target.sessionId] : ["--new"];
        if (!(await this.start(cwd, args))) return false;
      } else {
        if (this.info.streaming) await this.request({ type: "abort" });
        const r =
          target.kind === "new"
            ? await this.request({ type: "new_session" })
            : await this.request({ type: "switch_session", sessionPath: target.file });
        if (r.data?.cancelled) {
          this.notice("Free Pi cancelled the session switch.", "warning");
          return false;
        }
      }
      await this.sync(true);
      return true;
    } catch (err) {
      this.fail((err as Error).message);
      return false;
    }
  }

  private async start(cwd: string, args: string[]): Promise<boolean> {
    const handle = await this.controller.ensureHandle();
    if (!handle) {
      this.fail("free-pi-cli is not available.");
      return false;
    }
    if (!isBridgeTested(handle.version)) {
      this.fail(`Native chat is tested only with free-pi-cli ${BRIDGE_TESTED_VERSIONS.join(", ")}; you have ${handle.version}. Use the terminal chat.`);
      return false;
    }
    const register = vscode.Uri.joinPath(this.extensionUri, "dist", "bridge", "register.mjs").fsPath;
    const rpc = new RpcProcess(bridgeSpawnSpec(handle, register, cwd, args));
    this.rpc = rpc;
    this.cwd = cwd;
    this.stderrTail = [];
    const log = this.controller.log;

    rpc.on("stderr", (text: string) => {
      const clean = stripAnsi(text).trim();
      if (!clean) return;
      log.info(`[chat] ${clean}`);
      this.stderrTail = [...this.stderrTail, ...clean.split("\n")].slice(-8);
    });
    rpc.on("noise", (line: string) => log.info(`[chat stdout] ${line}`));
    rpc.on("event", (event: any) => this.onEvent(event));
    rpc.on("ui", (req: UiRequest) => this.onUi(req));
    rpc.on("exit", (code: number) => {
      if (this.rpc !== rpc) return;
      this.rpc = undefined;
      this.dialogs.clear();
      const tail = this.stderrTail.filter((l) => !l.startsWith("[freepi-bridge]")).slice(-3).join(" ");
      this.fail(code === 0 ? "Free Pi stopped." : `Free Pi exited (code ${code}). ${tail}`.trim());
    });

    rpc.start();
    const state = await rpc.request({ type: "get_state" }, 120000);
    if (!state.success) throw new Error(state.error ?? "Free Pi did not start");
    return true;
  }

  async stop(): Promise<void> {
    const rpc = this.rpc;
    this.rpc = undefined;
    this.dialogs.clear();
    if (rpc) await rpc.stop();
    if (this.info.phase !== "closed") {
      this.info = this.emptyInfo("closed");
      this.postInfo();
    }
  }

  private fail(message: string): void {
    this.info = { ...this.info, phase: "closed", streaming: false, error: message };
    this.postInfo();
  }

  private request(command: { type: string; [key: string]: unknown }, timeoutMs?: number): Promise<RpcResponse> {
    if (!this.rpc?.running) return Promise.reject(new Error("Free Pi is not running"));
    return this.rpc.request(command, timeoutMs);
  }

  // Pulls state, history, models, levels and commands; history only when the conversation changed.
  async sync(withHistory: boolean): Promise<void> {
    const state = await this.request({ type: "get_state" });
    const d = state.data ?? {};
    const [levels, models, commands, messages] = await Promise.all([
      this.request({ type: "get_available_thinking_levels" }),
      this.info.models.length ? Promise.resolve(undefined) : this.request({ type: "get_available_models" }),
      this.info.commands.length ? Promise.resolve(undefined) : this.request({ type: "get_commands" }),
      withHistory ? this.request({ type: "get_messages" }) : Promise.resolve(undefined),
    ]);
    this.info = {
      ...this.info,
      phase: "ready",
      error: undefined,
      sessionId: d.sessionId,
      sessionName: d.sessionName,
      model: toModel(d.model),
      thinkingLevel: d.thinkingLevel,
      streaming: Boolean(d.isStreaming),
      thinkingLevels: levels.data?.levels ?? [],
      models: models ? (models.data?.models ?? []).map(toModel).filter(Boolean) : this.info.models,
      commands: commands
        ? (commands.data?.commands ?? []).map((c: CommandInfo) => ({ name: c.name, description: c.description }))
        : this.info.commands,
    };
    if (messages) this.post({ type: "chat:history", messages: messages.data?.messages ?? [] });
    this.postInfo();
    void this.refreshStats();
  }

  private async refreshStats(): Promise<void> {
    try {
      const r = await this.request({ type: "get_session_stats" });
      const s = r.data ?? {};
      const ctx = s.contextUsage ?? {};
      this.info = {
        ...this.info,
        stats: {
          tokens: s.tokens?.total,
          cost: s.cost,
          contextPercent: typeof ctx.percent === "number" ? ctx.percent : ctx.tokens && ctx.contextWindow ? (100 * ctx.tokens) / ctx.contextWindow : undefined,
        },
      };
      this.postInfo();
    } catch {
      // stats are optional
    }
  }

  // Replays everything a freshly loaded webview needs.
  async replay(): Promise<void> {
    this.postInfo();
    if (this.rpc?.running && this.info.phase === "ready") {
      const messages = await this.request({ type: "get_messages" }).catch(() => undefined);
      if (messages) this.post({ type: "chat:history", messages: messages.data?.messages ?? [] });
      for (const dialog of this.dialogs.values()) this.post({ type: "chat:dialog", dialog });
    }
  }

  // ---------- events from Free Pi ----------

  private onEvent(event: any): void {
    switch (event.type) {
      case "agent_start":
        this.info = { ...this.info, streaming: true };
        this.postInfo();
        break;
      case "agent_settled":
        // An aborted run cancels any question it was waiting on.
        if (event.aborted) for (const id of [...this.dialogs.keys()]) this.closeDialog(id);
        this.info = { ...this.info, streaming: false };
        this.postInfo();
        void this.refreshStats();
        break;
      case "session_info_changed":
        this.info = { ...this.info, sessionName: event.name };
        this.postInfo();
        break;
      case "thinking_level_changed":
        this.info = { ...this.info, thinkingLevel: event.level };
        this.postInfo();
        break;
      case "auto_retry_start":
        this.notice(`Retrying (${event.attempt}/${event.maxAttempts}): ${event.errorMessage ?? ""}`, "warning");
        break;
      case "auto_retry_end":
        if (!event.success) this.notice(`Request failed: ${event.finalError ?? "unknown error"}`, "error");
        break;
      case "compaction_start":
        this.notice("Compacting the conversation…", "info");
        break;
      case "compaction_end":
        if (event.errorMessage) this.notice(`Compaction failed: ${event.errorMessage}`, "error");
        else if (event.result) void this.sync(true);
        break;
      case "extension_error":
        this.controller.log.error(`[chat] extension error in ${event.extensionPath} (${event.event}): ${event.error}`);
        break;
    }
    this.post({ type: "chat:event", event });
  }

  private onUi(req: UiRequest): void {
    if (DIALOGS.has(req.method)) {
      if (req.method === "input" && this.pendingFreeText) {
        const pending = this.pendingFreeText;
        this.pendingFreeText = undefined;
        if (Date.now() < pending.until) {
          this.rpc?.respondUi(req.id, { value: pending.text });
          return;
        }
      }
      const options = Array.isArray(req.options) ? req.options.map((o) => stripAnsi(String(o))) : undefined;
      const dialog: DialogRequest = {
        id: req.id,
        method: req.method as DialogRequest["method"],
        title: typeof req.title === "string" ? stripAnsi(req.title) : undefined,
        message: typeof req.message === "string" ? stripAnsi(req.message) : undefined,
        options,
        freeTextOption: req.method === "select" ? options?.find((o) => FREE_TEXT_OPTION.test(o)) : undefined,
        minorOptions: req.method === "select" ? options?.filter((o) => MINOR_OPTION.test(o)) : undefined,
        placeholder: typeof req.placeholder === "string" ? req.placeholder : undefined,
        prefill: typeof req.prefill === "string" ? req.prefill : undefined,
        timeoutMs: typeof req.timeout === "number" && req.timeout > 0 ? req.timeout : undefined,
      };
      this.dialogs.set(req.id, dialog);
      this.post({ type: "chat:dialog", dialog });
      // pi answers a timed-out dialog with its default by itself; just close the card.
      if (dialog.timeoutMs) setTimeout(() => this.closeDialog(req.id), dialog.timeoutMs);
      return;
    }
    switch (req.method) {
      case "notify": {
        const level = req.notifyType === "error" ? "error" : req.notifyType === "warning" ? "warning" : "info";
        this.notice(stripAnsi(String(req.message ?? "")), level);
        break;
      }
      case "setStatus": {
        const statuses = { ...this.info.statuses };
        const key = String(req.statusKey);
        if (typeof req.statusText === "string" && stripAnsi(req.statusText).trim()) statuses[key] = req.statusText;
        else delete statuses[key];
        this.info = { ...this.info, statuses };
        this.postInfo();
        break;
      }
      case "setWidget": {
        const widgets = { ...this.info.widgets };
        const key = String(req.widgetKey);
        if (Array.isArray(req.widgetLines) && req.widgetLines.length) {
          widgets[key] = { lines: req.widgetLines.map(String), placement: typeof req.widgetPlacement === "string" ? req.widgetPlacement : undefined };
        } else delete widgets[key];
        this.info = { ...this.info, widgets };
        this.postInfo();
        break;
      }
      case "set_editor_text":
        this.post({ type: "chat:insert", text: String(req.text ?? ""), replace: true });
        break;
    }
  }

  private notice(text: string, level: "info" | "warning" | "error"): void {
    if (!text.trim()) return;
    this.post({ type: "chat:notice", text, level });
    if (level === "error") void vscode.window.showErrorMessage(`Free Pi: ${text}`);
  }

  // ---------- actions from the webview ----------

  // customText: a typed answer to a select that offers "Something else (type it)". That option is picked
  // and the typed text answers the input dialog Free Pi opens next.
  respondDialog(id: string, response: DialogResponse, customText?: string): void {
    const dialog = this.dialogs.get(id);
    if (!dialog) return;
    const text = customText?.trim();
    if (text && dialog.method === "select" && dialog.freeTextOption) {
      this.pendingFreeText = { text, until: Date.now() + FREE_TEXT_WINDOW_MS };
      this.rpc?.respondUi(id, { value: dialog.freeTextOption });
    } else {
      this.rpc?.respondUi(id, response);
    }
    this.closeDialog(id);
  }

  private closeDialog(id: string): void {
    if (this.dialogs.delete(id)) this.post({ type: "chat:dialogClosed", id });
  }

  async send(text: string, images: ImageAttachment[] = []): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed && !images.length) return;
    if (trimmed.startsWith("/") && !images.length && (await this.builtin(trimmed))) return;

    const payload: Record<string, unknown> = { message: text };
    if (images.length) payload.images = images.map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType }));
    const r = this.info.streaming
      ? await this.request({ type: "prompt", ...payload, streamingBehavior: "steer" })
      : await this.request({ type: "prompt", ...payload });
    if (!r.success) this.notice(r.error ?? "Free Pi rejected the message.", "error");
  }

  // Commands that pi's terminal UI implements itself, mapped to RPC or to the extension.
  private async builtin(line: string): Promise<boolean> {
    const [cmd, ...rest] = line.slice(1).split(/\s+/);
    const arg = rest.join(" ").trim();
    switch (cmd) {
      case "new":
        if (this.cwd) await this.open(this.cwd, { kind: "new" });
        return true;
      case "compact":
        await this.compact(arg || undefined);
        return true;
      case "name":
        if (arg) await this.request({ type: "set_session_name", name: arg });
        else this.notice(`Session name: ${this.info.sessionName ?? "(none)"}`, "info");
        return true;
      case "model":
        this.post({ type: "chat:focusModel" });
        return true;
      case "thinking":
        if (arg) await this.setThinking(arg);
        return true;
      case "session":
        await this.refreshStats();
        this.notice(`Session ${this.info.sessionId ?? "?"} · ${this.info.stats?.tokens?.toLocaleString() ?? "?"} tokens`, "info");
        return true;
      case "copy": {
        const r = await this.request({ type: "get_last_assistant_text" });
        if (typeof r.data?.text === "string") await vscode.env.clipboard.writeText(r.data.text);
        return true;
      }
      case "export": {
        const r = await this.request({ type: "export_html", ...(arg ? { outputPath: arg } : {}) });
        const file = r.data?.path;
        if (typeof file === "string") void vscode.env.openExternal(vscode.Uri.file(file));
        else this.notice(r.error ?? "Export failed.", "error");
        return true;
      }
      case "resume":
        this.notice("Pick a session from the list (back arrow).", "info");
        return true;
      case "fork":
        await this.pickFork();
        return true;
      case "clone":
        await this.clone();
        return true;
      case "quit":
      case "exit":
        await this.stop();
        return true;
    }
    if (TERMINAL_ONLY.has(cmd)) {
      const pick = await vscode.window.showInformationMessage(`/${cmd} is only available in the terminal chat.`, "Open This Session in Terminal");
      if (pick) await this.openInTerminal();
      return true;
    }
    return false;
  }

  // ---------- fork / clone ----------

  private async forkMessages(): Promise<{ entryId: string; text: string }[]> {
    const r = await this.request({ type: "get_fork_messages" });
    return Array.isArray(r.data?.messages) ? r.data.messages : [];
  }

  // index: position among the visible user messages; the text must match so the right entry is used.
  async forkFrom(index: number, text: string): Promise<void> {
    const norm = (s: string) => s.replace(/\s+/g, " ").trim();
    const list = await this.forkMessages();
    const same = list.filter((m) => norm(m.text) === norm(text));
    const pick = same.length === 1 ? same[0] : list[index] && norm(list[index].text) === norm(text) ? list[index] : same[0];
    if (!pick) {
      this.notice("Could not find that message on the current branch.", "warning");
      return;
    }
    await this.fork(pick.entryId);
  }

  private async pickFork(): Promise<void> {
    const list = await this.forkMessages();
    if (!list.length) {
      this.notice("There is no earlier message to fork from.", "info");
      return;
    }
    const pick = await vscode.window.showQuickPick(
      list.map((m, i) => ({ label: m.text.replace(/\s+/g, " ").slice(0, 120) || "(empty)", description: `#${i + 1}`, entryId: m.entryId })).reverse(),
      { placeHolder: "Fork a new session from this message" },
    );
    if (pick) await this.fork(pick.entryId);
  }

  private async fork(entryId: string): Promise<void> {
    if (this.info.streaming) await this.request({ type: "abort" });
    const r = await this.request({ type: "fork", entryId });
    if (!r.success || r.data?.cancelled) {
      this.notice(r.error ?? "Free Pi cancelled the fork.", "warning");
      return;
    }
    await this.sync(true);
    if (typeof r.data?.text === "string") this.post({ type: "chat:insert", text: r.data.text, replace: true });
    this.notice("Forked into a new session. Edit the message and send it.", "info");
  }

  async clone(): Promise<void> {
    const r = await this.request({ type: "clone" });
    if (!r.success || r.data?.cancelled) {
      this.notice(r.error ?? "Free Pi cancelled the clone.", "warning");
      return;
    }
    await this.sync(true);
    this.notice("Cloned into a new session.", "info");
  }

  async abort(): Promise<void> {
    await this.request({ type: "abort" });
  }

  async compact(instructions?: string): Promise<void> {
    const r = await this.request({ type: "compact", ...(instructions ? { customInstructions: instructions } : {}) }, 600000);
    if (!r.success) this.notice(r.error ?? "Compaction failed.", "error");
  }

  async setModel(provider: string, id: string): Promise<void> {
    const r = await this.request({ type: "set_model", provider, modelId: id });
    if (!r.success) {
      this.notice(r.error ?? "Could not switch model.", "error");
      return;
    }
    await this.sync(false);
  }

  async setThinking(level: string): Promise<void> {
    const r = await this.request({ type: "set_thinking_level", level });
    if (!r.success) this.notice(r.error ?? "Could not set thinking level.", "error");
    else this.info = { ...this.info, thinkingLevel: level };
    this.postInfo();
  }

  // Hands the session to the terminal chat; the native process is stopped so only one process writes the file.
  async openInTerminal(): Promise<void> {
    const id = this.info.sessionId;
    const cwd = this.cwd;
    await this.stop();
    if (id && cwd) await this.controller.resumeInTerminal(id, cwd);
  }

  insert(text: string): void {
    this.post({ type: "chat:insert", text });
  }

  resolvePath(p: string): string {
    return path.isAbsolute(p) || !this.cwd ? p : path.join(this.cwd, p);
  }

  dispose(): void {
    this.rpc?.killTree();
    this.rpc = undefined;
    this.emitter.dispose();
  }
}
