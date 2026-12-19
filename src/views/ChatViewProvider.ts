import { randomBytes } from "crypto";
import * as vscode from "vscode";
import type { FreePiController } from "../FreePiController";
import type { FromWebview, ToWebview } from "../shared/protocol";

export class ChatViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewId = "freepi-chat.chatView";

  private view?: vscode.WebviewView;
  private readonly subscription: vscode.Disposable;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly controller: FreePiController,
  ) {
    this.subscription = controller.onDidChange(() => this.pushState());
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
    try {
      switch (msg.type) {
        case "ready":
          this.pushState();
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
      }
    } catch (err) {
      c.log.error(`webview ${msg.type}: ${(err as Error).stack ?? err}`);
      void vscode.window.showErrorMessage(`Free Pi: ${(err as Error).message}`);
    }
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
    this.subscription.dispose();
  }
}
