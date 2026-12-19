import { randomBytes } from "crypto";
import * as path from "path";
import * as vscode from "vscode";
import type { FreePiController } from "../FreePiController";
import { isSafeLink } from "../shared/ansi";
import type { FromWebview, ToWebview } from "../shared/protocol";

interface GitApi {
  repositories: { rootUri: vscode.Uri; inputBox: { value: string } }[];
}

export class ChatViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewId = "freepi-chat.chatView";

  private view?: vscode.WebviewView;
  private readonly subscriptions: vscode.Disposable[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly controller: FreePiController,
  ) {
    this.subscriptions = [
      controller.onDidChange(() => this.pushState()),
      controller.chat.onDidPost((msg) => this.post(msg)),
    ];
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
    };
    view.webview.html = this.getHtml(view.webview);
    view.webview.onDidReceiveMessage((msg: FromWebview) => void this.onMessage(msg));
    view.onDidChangeVisibility(() => {
      if (view.visible) void this.controller.refreshSessions();
    });
    view.onDidDispose(() => (this.view = undefined));
  }

  private pushState(): void {
    this.post({ type: "state", state: this.controller.state() });
  }

  private async onMessage(msg: FromWebview): Promise<void> {
    const c = this.controller;
    const chat = c.chat;
    try {
      switch (msg.type) {
        case "ready":
          this.pushState();
          await chat.replay();
          await c.refreshSessions();
          break;
        case "recheckCli":
          await c.checkCli();
          break;
        case "installCli":
          c.installCli();
          break;
        case "newChat":
          await c.newChat();
          break;
        case "continueLast":
          await c.continueLast();
          break;
        case "resume":
          await c.resume(msg.id);
          break;
        case "rename":
          await c.rename(msg.id);
          break;
        case "delete":
          await c.deleteSession(msg.id);
          break;
        case "export":
          await c.exportSession(msg.id);
          break;
        case "selectFolder":
          c.selectFolder(msg.path);
          break;
        case "slash":
          await c.slash(msg.name);
          break;
        case "signIn":
          await c.signIn();
          break;
        case "menu":
          await c.menu();
          break;
        case "refresh":
          await c.refreshSessions();
          break;
        case "reloadWindow":
          await vscode.commands.executeCommand("workbench.action.reloadWindow");
          break;
        case "showLog":
          c.log.show();
          break;
        case "setBackend":
          await c.setBackend(msg.backend);
          break;
        case "chat:send":
          await chat.send(msg.text, msg.images);
          break;
        case "chat:abort":
          await chat.abort();
          break;
        case "chat:setModel":
          await chat.setModel(msg.provider, msg.id);
          break;
        case "chat:setThinking":
          await chat.setThinking(msg.level);
          break;
        case "chat:dialogResponse":
          chat.respondDialog(msg.id, msg.response, msg.customText);
          break;
        case "chat:openTerminal":
          await chat.openInTerminal();
          break;
        case "chat:compact":
          await chat.compact();
          break;
        case "chat:fork":
          await chat.forkFrom(msg.index, msg.text);
          break;
        case "chat:clone":
          await chat.clone();
          break;
        case "chat:openLink":
          if (isSafeLink(msg.url)) await vscode.env.openExternal(vscode.Uri.parse(msg.url));
          break;
        case "chat:openFile":
          await this.openFile(msg.path, msg.line);
          break;
        case "chat:copy":
          await vscode.env.clipboard.writeText(msg.text);
          break;
        case "chat:toCommit":
          await this.toCommitBox(msg.text);
          break;
        case "chat:searchFiles":
          this.post({ type: "chat:files", requestId: msg.requestId, files: await this.searchFiles(msg.query) });
          break;
      }
    } catch (err) {
      c.log.error(`webview ${msg.type}: ${(err as Error).stack ?? err}`);
      void vscode.window.showErrorMessage(`Free Pi: ${(err as Error).message}`);
    }
  }

  private async openFile(file: string, line?: number): Promise<void> {
    const uri = vscode.Uri.file(this.controller.chat.resolvePath(file));
    const editor = await vscode.window.showTextDocument(uri, { preview: true });
    if (line && line > 0) {
      const pos = new vscode.Position(line - 1, 0);
      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    }
  }

  private async toCommitBox(text: string): Promise<void> {
    const git = vscode.extensions.getExtension<{ getAPI(v: 1): GitApi }>("vscode.git");
    const api = git && (git.isActive ? git.exports : await git.activate()).getAPI(1);
    const folder = this.controller.chat.folder ?? this.controller.currentCwd();
    const repo =
      api?.repositories.find((r) => folder && path.relative(r.rootUri.fsPath, folder).split(path.sep)[0] !== "..") ??
      api?.repositories[0];
    const message = text.replace(/^```[\w-]*\n?|\n?```$/g, "").trim();
    if (!repo) {
      await vscode.env.clipboard.writeText(message);
      void vscode.window.showInformationMessage("No git repository found; the message is on your clipboard.");
      return;
    }
    repo.inputBox.value = message;
    await vscode.commands.executeCommand("workbench.view.scm");
  }

  private async searchFiles(query: string): Promise<string[]> {
    const cwd = this.controller.chat.folder ?? this.controller.currentCwd();
    if (!cwd) return [];
    const q = query.replace(/[*?{}[\]!\\]/g, "").trim();
    const base = vscode.Uri.file(cwd);
    const uris = await vscode.workspace.findFiles(
      new vscode.RelativePattern(base, q ? `**/*${q}*` : "**/*"),
      "**/{node_modules,.git,dist,out,vendor}/**",
      30,
    );
    return uris.map((u) => path.relative(cwd, u.fsPath).replace(/\\/g, "/")).sort((a, b) => a.length - b.length);
  }

  private post(msg: ToWebview): void {
    void this.view?.webview.postMessage(msg);
  }

  private getHtml(webview: vscode.Webview): string {
    const dist = vscode.Uri.joinPath(this.extensionUri, "dist");
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(dist, "webview.js"));
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(dist, "webview.css"));
    const nonce = randomBytes(16).toString("base64");

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${cssUri}">
<title>Free Pi Chat</title>
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  dispose(): void {
    this.subscriptions.forEach((s) => s.dispose());
  }
}
