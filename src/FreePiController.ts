import * as path from "path";
import * as vscode from "vscode";
import { ChatSession } from "./chat/ChatSession";
import { execFileResult, ExecResult } from "./cli/exec";
import { CliHandle, FreePiLocator } from "./cli/FreePiLocator";
import { agentDir, isSignedIn, normalizeCwd, sessionsRoot, willPromptForTrust } from "./cli/FreePiPaths";
import { SLASH_COMMANDS } from "./features/slashCommands";
import { SessionSummary, sessionTitle } from "./sessions/sessionFile";
import { SessionStore } from "./sessions/SessionStore";
import type { Backend, CliStatus, FolderItem, ViewState } from "./shared/protocol";
import { buildLaunchArgs, ImportSource, isValidRedeemCode, LaunchKind } from "./terminal/launchArgs";
import { ChatTerminal, TerminalManager, TerminalSettings } from "./terminal/TerminalManager";

const INSTALL_COMMAND = "npm install -g free-pi-cli@latest";
const FOLDER_KEY = "freepi-chat.folder";

export class FreePiController implements vscode.Disposable {
  private readonly locator: FreePiLocator;
  private readonly store = new SessionStore();
  readonly terminals: TerminalManager;
  readonly chat: ChatSession;
  private handle?: CliHandle;
  private cli: CliStatus = { state: "checking" };
  private signedIn = isSignedIn();
  private sessions: SessionSummary[] = [];
  private checking?: Promise<CliStatus>;
  private refreshTimer?: NodeJS.Timeout;
  private readonly changed = new vscode.EventEmitter<void>();
  private readonly disposables: vscode.Disposable[] = [];
  readonly onDidChange = this.changed.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    readonly log: vscode.LogOutputChannel,
  ) {
    this.locator = new FreePiLocator((msg) => log.info(msg));
    this.terminals = new TerminalManager(vscode.Uri.joinPath(context.extensionUri, "media", "activity.svg"), () =>
      this.terminalSettings(),
    );
    this.chat = new ChatSession(this, context.extensionUri);

    const sessionWatcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(sessionsRoot()), "**/*.jsonl"),
    );
    const authWatcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(agentDir()), "credentials.json"),
    );
    const onSessions = () => this.scheduleRefresh();
    const onAuth = () => this.updateSignedIn();

    this.disposables.push(
      this.terminals,
      this.chat,
      this.chat.onDidPost((msg) => {
        if (msg.type === "chat:info") this.changed.fire();
      }),
      this.changed,
      sessionWatcher,
      authWatcher,
      sessionWatcher.onDidCreate(onSessions),
      sessionWatcher.onDidChange(onSessions),
      sessionWatcher.onDidDelete(onSessions),
      authWatcher.onDidCreate(onAuth),
      authWatcher.onDidChange(onAuth),
      authWatcher.onDidDelete(onAuth),
      this.terminals.onDidChange(() => this.changed.fire()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.scheduleRefresh()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("freepi-chat.cliPath")) void this.checkCli();
        if (e.affectsConfiguration("freepi-chat.backend")) {
          if (this.backend() === "terminal") void this.chat.stop();
          this.changed.fire();
        }
      }),
    );
  }

  // ---------- state ----------

  private config() {
    return vscode.workspace.getConfiguration("freepi-chat");
  }

  private terminalSettings(): TerminalSettings {
    const c = this.config();
    return {
      location: c.get<"editor" | "panel">("terminalLocation", "editor"),
      deviceLogin: c.get<boolean>("deviceLogin", false),
      startupDelayMs: c.get<number>("startupDelayMs", 5000),
    };
  }

  folders(): FolderItem[] {
    return (vscode.workspace.workspaceFolders ?? []).map((f) => ({ name: f.name, path: normalizeCwd(f.uri.fsPath) }));
  }

  currentCwd(): string | undefined {
    const folders = this.folders();
    const saved = this.context.workspaceState.get<string>(FOLDER_KEY);
    return folders.find((f) => f.path === saved)?.path ?? folders[0]?.path;
  }

  cwdFor(uri?: vscode.Uri): string | undefined {
    const folder = uri && vscode.workspace.getWorkspaceFolder(uri);
    return folder ? normalizeCwd(folder.uri.fsPath) : this.currentCwd();
  }

  backend(): Backend {
    return this.config().get<string>("backend", "terminal") === "native" ? "native" : "terminal";
  }

  async setBackend(backend: Backend): Promise<void> {
    await this.config().update("backend", backend, vscode.ConfigurationTarget.Global);
  }

  state(): ViewState {
    const open = new Set(this.terminals.openSessionIds());
    if (this.chat.active && this.chat.sessionId) open.add(this.chat.sessionId);
    return {
      cli: this.cli,
      signedIn: this.signedIn,
      folders: this.folders(),
      folder: this.currentCwd(),
      backend: this.backend(),
      chatActive: this.chat.active,
      sessions: this.sessions.map((s) => ({
        id: s.id,
        title: sessionTitle(s),
        modified: s.modified,
        userMessages: s.userMessages,
        model: s.model,
        open: open.has(s.id),
      })),
    };
  }

  private updateSignedIn(): void {
    const next = isSignedIn();
    if (next !== this.signedIn) {
      this.signedIn = next;
      this.changed.fire();
    }
  }

  // ---------- CLI ----------

  checkCli(): Promise<CliStatus> {
    if (this.checking) return this.checking;
    this.cli = { state: "checking" };
    this.changed.fire();
    this.checking = this.locator
      .locate(this.config().get<string>("cliPath", ""))
      .then(({ status, handle }) => {
        this.cli = status;
        this.handle = handle;
        this.updateSignedIn();
        this.changed.fire();
        return status;
      })
      .finally(() => (this.checking = undefined));
    return this.checking;
  }

  async ensureHandle(): Promise<CliHandle | undefined> {
    if (this.handle) return this.handle;
    const status = await this.checkCli();
    if (this.handle) return this.handle;
    await this.reportCliStatus(status);
    return undefined;
  }

  async reportCliStatus(status: CliStatus = this.cli): Promise<void> {
    if (status.state === "ok") {
      void vscode.window.showInformationMessage(`free-pi-cli ${status.version} found at ${status.command}`);
      return;
    }
    if (status.state === "checking") return;
    if (status.state === "error") {
      const pick = await vscode.window.showErrorMessage(
        `free-pi-cli is installed but could not be run: ${status.message}`,
        "Reload Window",
        "Show Log",
      );
      if (pick === "Reload Window") await vscode.commands.executeCommand("workbench.action.reloadWindow");
      if (pick === "Show Log") this.log.show();
      return;
    }
    const message =
      status.state === "outdated"
        ? `free-pi-cli ${status.version} is too old. Version ${status.min} or newer is required.`
        : "free-pi-cli was not found.";
    const action = status.state === "outdated" ? "Update" : "Install";
    if ((await vscode.window.showWarningMessage(message, action)) === action) this.installCli();
  }

  installCli(): void {
    // cmd.exe on Windows avoids PowerShell's execution policy blocking npm.ps1.
    const terminal = vscode.window.createTerminal({
      name: "Free Pi: Install",
      shellPath: process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : undefined,
    });
    terminal.show();
    terminal.sendText(INSTALL_COMMAND);
  }

  async runCli(args: string[], cwd?: string): Promise<ExecResult | undefined> {
    const handle = await this.ensureHandle();
    if (!handle) return undefined;
    this.log.info(`run: free-pi-cli ${args.join(" ")}`);
    return execFileResult(handle.node, [handle.entry, ...args], { cwd, timeout: 120000 });
  }

  // ---------- sessions ----------

  private scheduleRefresh(): void {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => void this.refreshSessions(), 300);
  }

  async refreshSessions(): Promise<void> {
    const cwd = this.currentCwd();
    this.sessions = cwd ? await this.store.list(cwd) : [];
    if (cwd) this.terminals.associate(cwd, this.sessions);
    this.changed.fire();
  }

  selectFolder(folder: string): void {
    void this.context.workspaceState.update(FOLDER_KEY, folder);
    void this.refreshSessions();
  }

  private session(id: string): SessionSummary | undefined {
    return this.sessions.find((s) => s.id === id);
  }

  async pickSession(): Promise<void> {
    await this.refreshSessions();
    const pick = await vscode.window.showQuickPick(
      this.sessions.map((s) => ({
        label: sessionTitle(s),
        description: new Date(s.modified).toLocaleString(),
        detail: `${s.userMessages} messages${s.model ? ` · ${s.model}` : ""}`,
        id: s.id,
      })),
      { placeHolder: "Resume a Free Pi session", matchOnDetail: true },
    );
    if (pick) await this.resume(pick.id);
  }

  async rename(id: string): Promise<void> {
    const s = this.session(id);
    if (!s) return;
    const name = (await vscode.window.showInputBox({ prompt: "Session name", value: s.name ?? "" }))?.trim();
    if (!name) return;
    if (this.chat.active && this.chat.sessionId === id) {
      await this.chat.send(`/name ${name.replace(/[\r\n]+/g, " ")}`);
      return;
    }
    const running = this.terminals.forSession(id);
    if (running) {
      // The running CLI owns the file; let it write the name.
      running.terminal.show();
      running.terminal.sendText(`/name ${name.replace(/[\r\n]+/g, " ")}`, true);
      return;
    }
    await this.store.rename(s.file, name.replace(/[\r\n]+/g, " "));
    await this.refreshSessions();
  }

  async deleteSession(id: string): Promise<void> {
    const s = this.session(id);
    if (!s) return;
    if (this.terminals.openSessionIds().includes(id) || (this.chat.active && this.chat.sessionId === id)) {
      void vscode.window.showWarningMessage("Close this session's Free Pi chat before deleting it.");
      return;
    }
    const ok = await vscode.window.showWarningMessage(
      `Delete session "${sessionTitle(s)}"?`,
      { modal: true, detail: "The session file is moved to the trash when possible." },
      "Delete",
    );
    if (ok !== "Delete") return;
    await vscode.workspace.fs.delete(vscode.Uri.file(s.file), { useTrash: true });
    await this.refreshSessions();
  }

  async exportSession(id: string): Promise<void> {
    const s = this.session(id);
    if (!s) return;
    const base = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(path.dirname(s.file));
    const target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(base, path.basename(s.file)),
      filters: { "Session JSONL": ["jsonl"] },
    });
    if (!target) return;
    await vscode.workspace.fs.copy(vscode.Uri.file(s.file), target, { overwrite: true });
    void vscode.window.showInformationMessage(`Session exported to ${target.fsPath}`);
  }

  // ---------- launching ----------

  private async launch(launch: LaunchKind, opts: { cwd?: string; title?: string; sessionId?: string; chat?: boolean } = {}): Promise<ChatTerminal | undefined> {
    const handle = await this.ensureHandle();
    if (!handle) return undefined;
    const cwd = opts.cwd ?? this.currentCwd();
    if (!cwd) {
      void vscode.window.showWarningMessage("Open a folder first: Free Pi works on the files of a project folder.");
      return undefined;
    }
    return this.terminals.launch(handle, cwd, buildLaunchArgs(launch), opts);
  }

  // Native chat needs a signed-in CLI: consent and sign-in only work in a terminal.
  private async nativeReady(): Promise<boolean> {
    if (this.backend() !== "native") return false;
    if (this.signedIn) return true;
    const pick = await vscode.window.showWarningMessage("Sign in to Free Pi in the terminal once before using the native chat.", "Sign In");
    if (pick) await this.signIn();
    return false;
  }

  private async focusView(): Promise<void> {
    await vscode.commands.executeCommand("freepi-chat.chatView.focus");
  }

  async newChat(cwd?: string): Promise<ChatTerminal | undefined> {
    if (await this.nativeReady()) {
      const dir = cwd ?? this.currentCwd();
      if (!dir) {
        void vscode.window.showWarningMessage("Open a folder first: Free Pi works on the files of a project folder.");
        return undefined;
      }
      await this.focusView();
      await this.chat.open(dir, { kind: "new" });
      return undefined;
    }
    const model = this.config().get<string>("defaultModel", "").trim() || undefined;
    return this.launch({ kind: "new", model }, { cwd });
  }

  async continueLast(): Promise<void> {
    if (await this.nativeReady()) {
      await this.refreshSessions();
      const latest = this.sessions[0];
      if (latest) await this.resume(latest.id);
      else await this.newChat();
      return;
    }
    await this.launch({ kind: "continue" });
  }

  async resume(id: string): Promise<void> {
    if (this.terminals.focusSession(id)) return;
    const s = this.session(id);
    const cwd = this.currentCwd();
    if (s && cwd && (await this.nativeReady())) {
      await this.focusView();
      await this.chat.open(cwd, { kind: "resume", sessionId: id, file: s.file });
      return;
    }
    await this.launch({ kind: "resume", sessionId: id }, { sessionId: id, title: s ? `Free Pi: ${sessionTitle(s).slice(0, 30)}` : undefined });
  }

  async resumeInTerminal(id: string, cwd: string): Promise<void> {
    await this.launch({ kind: "resume", sessionId: id }, { cwd, sessionId: id });
  }

  async importSession(): Promise<void> {
    const pick = await vscode.window.showQuickPick(
      [
        { label: "Claude Code", source: "claude" as ImportSource },
        { label: "Codex", source: "codex" as ImportSource },
        { label: "OpenCode", source: "opencode" as ImportSource },
        { label: "Choose in Free Pi", source: undefined },
      ],
      { placeHolder: "Continue a session from another agent in this folder" },
    );
    if (pick) await this.launch({ kind: "import", source: pick.source });
  }

  async redeem(): Promise<void> {
    const code = (
      await vscode.window.showInputBox({
        prompt: "Free Pi credit code",
        placeHolder: "FREEPI-XXXX-XXXX",
        validateInput: (v) => (isValidRedeemCode(v.trim()) ? undefined : "Letters, digits and dashes only"),
      })
    )?.trim();
    if (code) await this.launch({ kind: "redeem", code });
  }

  async signIn(): Promise<void> {
    await this.launch({ kind: "signIn", deviceLogin: this.terminalSettings().deviceLogin }, { title: "Free Pi: Sign in" });
  }

  async signOut(): Promise<void> {
    const ok = await vscode.window.showWarningMessage(
      "Sign out of Free Pi?",
      { modal: true, detail: "This ends your Free Pi sign-in on every device, then removes the token stored on this computer." },
      "Sign Out",
    );
    if (ok === "Sign Out") await this.launch({ kind: "logout" }, { title: "Free Pi: Sign out", chat: false });
  }

  async mcpLogin(server: string, cwd?: string): Promise<void> {
    await this.launch({ kind: "mcpLogin", server }, { cwd, title: `Free Pi: MCP ${server}`, chat: false });
  }

  // ---------- talking to a running chat ----------

  async sendToChat(text: string, opts: { execute: boolean; cwd?: string }): Promise<void> {
    if (this.backend() === "native" && this.signedIn) {
      await this.focusView();
      const cwd = opts.cwd ?? this.currentCwd();
      if (!this.chat.active || (cwd && this.chat.folder !== normalizeCwd(cwd))) {
        if (!cwd || !(await this.chat.open(cwd, { kind: "new" }))) return;
      }
      if (opts.execute) await this.chat.send(text);
      else this.chat.insert(text);
      return;
    }
    const existing = this.terminals.target(opts.cwd);
    if (existing) {
      await existing.ready;
      existing.terminal.show();
      existing.terminal.sendText(text, opts.execute);
      return;
    }
    const entry = await this.newChat(opts.cwd);
    if (!entry) return;
    // Consent, sign-in and the trust prompt read stdin; typed text would answer them.
    if (!this.signedIn || willPromptForTrust(entry.cwd)) {
      await vscode.env.clipboard.writeText(text);
      void vscode.window.showInformationMessage(
        "Free Pi is starting. Finish the prompts in the terminal, then paste: the text is on your clipboard.",
      );
      return;
    }
    await entry.ready;
    entry.terminal.sendText(text, opts.execute);
  }

  async slash(name?: string): Promise<void> {
    if (name) {
      await this.sendToChat(`/${name}`, { execute: true });
      return;
    }
    const pick = await vscode.window.showQuickPick(
      SLASH_COMMANDS.map((c) => ({
        label: `/${c.name}`,
        description: c.args ?? "",
        detail: c.description,
        command: c,
      })),
      { placeHolder: "Free Pi command", matchOnDetail: true },
    );
    if (!pick) return;
    // Commands with arguments are typed but not sent, so the arguments can be added.
    await this.sendToChat(pick.command.args ? `/${pick.command.name} ` : `/${pick.command.name}`, {
      execute: !pick.command.args,
    });
  }

  async menu(): Promise<void> {
    type Item = vscode.QuickPickItem & { run?: () => unknown };
    const native = this.backend() === "native";
    const items: Item[] = [
      native
        ? { label: "$(terminal) Use Terminal Chat", description: "default", run: () => this.setBackend("terminal") }
        : { label: "$(comment-discussion) Use Native Chat", description: "experimental", run: () => this.setBackend("native") },
      { label: "$(add) New Chat", run: () => this.newChat() },
      { label: "$(history) Continue Last Session", run: () => this.continueLast() },
      { label: "$(list-unordered) Resume Session…", run: () => this.pickSession() },
      { label: "$(terminal) Run Slash Command…", run: () => this.slash() },
      { label: "", kind: vscode.QuickPickItemKind.Separator },
      { label: "$(graph) Usage", run: () => this.slash("usage") },
      { label: "$(credit-card) Buy Credits", run: () => this.slash("buy-credits") },
      { label: "$(gift) Redeem Credit Code…", run: () => this.redeem() },
      { label: "$(person-add) Invite Friends", run: () => this.slash("invite") },
      { label: "", kind: vscode.QuickPickItemKind.Separator },
      { label: "$(cloud-download) Import Session…", run: () => this.importSession() },
      { label: "$(plug) Manage MCP Servers…", run: () => vscode.commands.executeCommand("freepi-chat.manageMcp") },
      { label: "$(check) Check CLI Installation", run: () => this.checkCli().then((s) => this.reportCliStatus(s)) },
      { label: "$(output) Show Log", run: () => this.log.show() },
      this.signedIn
        ? { label: "$(sign-out) Sign Out…", run: () => this.signOut() }
        : { label: "$(sign-in) Sign In", run: () => this.signIn() },
    ];
    const pick = await vscode.window.showQuickPick(items, { placeHolder: "Free Pi" });
    await pick?.run?.();
  }

  dispose(): void {
    clearTimeout(this.refreshTimer);
    this.disposables.forEach((d) => d.dispose());
  }
}
