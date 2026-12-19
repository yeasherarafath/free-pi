import * as vscode from "vscode";
import type { CliHandle } from "../cli/FreePiLocator";
import { normalizeCwd } from "../cli/FreePiPaths";
import type { SessionSummary } from "../sessions/sessionFile";

export interface TerminalSettings {
  location: "editor" | "panel";
  deviceLogin: boolean;
  startupDelayMs: number;
}

export interface ChatTerminal {
  terminal: vscode.Terminal;
  cwd: string;
  sessionId?: string;
  startedAt: number;
  ready: Promise<void>;
  // false for one-shot commands (logout, mcp login) that are not chat sessions
  chat: boolean;
}

export class TerminalManager implements vscode.Disposable {
  private readonly entries = new Map<vscode.Terminal, ChatTerminal>();
  private last?: vscode.Terminal;
  private readonly changed = new vscode.EventEmitter<void>();
  private readonly disposables: vscode.Disposable[] = [];
  readonly onDidChange = this.changed.event;

  constructor(
    private readonly iconPath: vscode.Uri,
    private readonly settings: () => TerminalSettings,
  ) {
    this.disposables.push(
      vscode.window.onDidCloseTerminal((t) => {
        if (this.entries.delete(t)) this.changed.fire();
        if (this.last === t) this.last = undefined;
      }),
      vscode.window.onDidChangeActiveTerminal((t) => {
        if (t && this.entries.get(t)?.chat) this.last = t;
      }),
    );
  }

  launch(handle: CliHandle, cwd: string, args: string[], opts: { title?: string; sessionId?: string; chat?: boolean } = {}): ChatTerminal {
    const settings = this.settings();
    const remote = vscode.env.remoteName !== undefined;
    const location: vscode.TerminalOptions["location"] =
      settings.location === "panel"
        ? vscode.TerminalLocation.Panel
        : vscode.window.activeTextEditor
          ? { viewColumn: vscode.ViewColumn.Beside }
          : vscode.TerminalLocation.Editor;

    const terminal = vscode.window.createTerminal({
      name: opts.title ?? "Free Pi",
      shellPath: handle.node,
      shellArgs: [handle.entry, ...args],
      cwd: normalizeCwd(cwd),
      iconPath: this.iconPath,
      location,
      env: settings.deviceLogin || remote ? { FREEPI_DEVICE_LOGIN: "1" } : {},
    });
    terminal.show();

    const entry: ChatTerminal = {
      terminal,
      cwd: normalizeCwd(cwd),
      sessionId: opts.sessionId,
      startedAt: Date.now(),
      ready: new Promise((resolve) => setTimeout(resolve, settings.startupDelayMs)),
      chat: opts.chat !== false,
    };
    this.entries.set(terminal, entry);
    if (entry.chat) this.last = terminal;
    this.changed.fire();
    return entry;
  }

  forSession(sessionId: string): ChatTerminal | undefined {
    return [...this.entries.values()].find((e) => e.sessionId === sessionId);
  }

  focusSession(sessionId: string): boolean {
    const entry = this.forSession(sessionId);
    entry?.terminal.show();
    return entry !== undefined;
  }

  openSessionIds(): string[] {
    return [...this.entries.values()].flatMap((e) => (e.sessionId ? [e.sessionId] : []));
  }

  // The focused Free Pi terminal, else the one used most recently.
  target(cwd?: string): ChatTerminal | undefined {
    const active = vscode.window.activeTerminal && this.entries.get(vscode.window.activeTerminal);
    if (active?.chat && (!cwd || active.cwd === normalizeCwd(cwd))) return active;
    const last = this.last && this.entries.get(this.last);
    if (last && (!cwd || last.cwd === normalizeCwd(cwd))) return last;
    if (!cwd) return undefined;
    return [...this.entries.values()].reverse().find((e) => e.chat && e.cwd === normalizeCwd(cwd));
  }

  // New sessions get their id only once the CLI writes the file; match them to launches without one.
  associate(cwd: string, sessions: SessionSummary[]): void {
    const known = new Set(this.openSessionIds());
    const pending = [...this.entries.values()]
      .filter((e) => e.chat && !e.sessionId && e.cwd === normalizeCwd(cwd))
      .sort((a, b) => a.startedAt - b.startedAt);
    if (!pending.length) return;
    const fresh = sessions
      .filter((s) => !known.has(s.id) && Date.parse(s.created) >= pending[0].startedAt - 2000)
      .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
    let changed = false;
    for (const entry of pending) {
      const match = fresh.shift();
      if (!match) break;
      entry.sessionId = match.id;
      changed = true;
    }
    if (changed) this.changed.fire();
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.changed.dispose();
  }
}
