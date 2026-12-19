import * as vscode from "vscode";
import { testBridge } from "./features/BridgeCheck";
import { generateCommitMessage } from "./features/CommitMessage";
import { manageMcp } from "./features/Mcp";
import { registerMentions } from "./features/Mentions";
import { FreePiController } from "./FreePiController";
import { ChatViewProvider } from "./views/ChatViewProvider";

// The returned object is used only by the integration tests (tests/integration).
export interface FreePiApi {
  controller: FreePiController;
}

export function activate(context: vscode.ExtensionContext): FreePiApi {
  const log = vscode.window.createOutputChannel("Free Pi", { log: true });
  const controller = new FreePiController(context, log);
  const view = new ChatViewProvider(context.extensionUri, controller);

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = "free-pi.menu";
  const updateStatus = () => {
    const { cli, signedIn } = controller.state();
    if (cli.state === "ok" && signedIn) {
      status.text = "$(sparkle) Free Pi";
      status.tooltip = `free-pi-cli ${cli.version}`;
      status.backgroundColor = undefined;
    } else {
      status.text = cli.state === "checking" ? "$(sync~spin) Free Pi" : "$(warning) Free Pi";
      status.tooltip =
        cli.state === "missing" ? "free-pi-cli not found" : cli.state === "error" ? `free-pi-cli could not be run: ${cli.message}` : cli.state === "outdated" ? `free-pi-cli ${cli.version} is too old` : cli.state === "ok" ? "Not signed in" : "Checking free-pi-cli…";
      status.backgroundColor = cli.state === "checking" ? undefined : new vscode.ThemeColor("statusBarItem.warningBackground");
    }
    status.show();
  };

  const command = (id: string, run: (...args: any[]) => unknown) =>
    vscode.commands.registerCommand(id, async (...args: any[]) => {
      try {
        await run(...args);
      } catch (err) {
        log.error(`${id}: ${(err as Error).stack ?? err}`);
        void vscode.window.showErrorMessage(`Free Pi: ${(err as Error).message}`);
      }
    });

  context.subscriptions.push(
    log,
    controller,
    view,
    status,
    controller.onDidChange(updateStatus),
    vscode.window.registerWebviewViewProvider(ChatViewProvider.viewId, view, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    command("free-pi.focus", () => vscode.commands.executeCommand(`${ChatViewProvider.viewId}.focus`)),
    command("free-pi.showLog", () => log.show()),
    command("free-pi.checkCli", async () => controller.reportCliStatus(await controller.checkCli())),
    command("free-pi.menu", () => controller.menu()),
    command("free-pi.newChat", () => controller.newChat()),
    command("free-pi.continueLast", () => controller.continueLast()),
    command("free-pi.resumeSession", () => controller.pickSession()),
    command("free-pi.refreshSessions", () => controller.refreshSessions()),
    command("free-pi.slashCommand", () => controller.slash()),
    command("free-pi.importSession", () => controller.importSession()),
    command("free-pi.redeem", () => controller.redeem()),
    command("free-pi.signIn", () => controller.signIn()),
    command("free-pi.signOut", () => controller.signOut()),
    command("free-pi.manageMcp", () => manageMcp(controller)),
    command("free-pi.generateCommitMessage", (scm?: { rootUri?: vscode.Uri }) => generateCommitMessage(controller, scm)),
    command("free-pi.testBridge", () => testBridge(controller, context.extensionUri)),
    ...registerMentions(controller),
  );

  updateStatus();
  void controller.checkCli();
  void controller.refreshSessions();
  return { controller };
}

export function deactivate(): void {}
