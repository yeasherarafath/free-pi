import * as vscode from "vscode";
import { BRIDGE_TESTED_VERSIONS, isBridgeTested } from "../cli/FreePiVersion";
import type { FreePiController } from "../FreePiController";
import { bridgeSpawnSpec, RpcProcess } from "../rpc/RpcProcess";

const strip = (s: string) => s.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;]*m/g, "");

// Starts free-pi-cli through the experimental RPC bridge, reads state, models and commands, then stops it.
// No prompt is sent, so no credits are used and no session file is written.
export async function testBridge(controller: FreePiController, extensionUri: vscode.Uri): Promise<void> {
  const handle = await controller.ensureHandle();
  if (!handle) return;
  if (!isBridgeTested(handle.version)) {
    void vscode.window.showWarningMessage(
      `The experimental RPC bridge is tested only with free-pi-cli ${BRIDGE_TESTED_VERSIONS.join(", ")}; you have ${handle.version}.`,
    );
    return;
  }
  const cwd = controller.currentCwd();
  if (!cwd) {
    void vscode.window.showWarningMessage("Open a folder first.");
    return;
  }

  const log = controller.log;
  const register = vscode.Uri.joinPath(extensionUri, "dist", "bridge", "register.mjs").fsPath;
  const rpc = new RpcProcess(bridgeSpawnSpec(handle, register, cwd, ["--new"]));
  const status: Record<string, string> = {};
  rpc.on("stderr", (t: string) => log.info(`[bridge stderr] ${strip(t).trim()}`));
  rpc.on("noise", (line: string) => log.info(`[bridge stdout] ${line}`));
  rpc.on("ui", (req) => {
    if (req.method === "setStatus" && typeof req.statusKey === "string") {
      if (typeof req.statusText === "string") status[req.statusKey] = strip(req.statusText);
      else delete status[req.statusKey];
    }
    // No dialogs are expected before a prompt; answer any as cancelled so startup never blocks.
    if (["select", "confirm", "input", "editor"].includes(req.method)) rpc.respondUi(req.id, { cancelled: true });
  });

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "Testing the experimental Free Pi RPC bridge…" },
    async () => {
      try {
        rpc.start();
        const state = await rpc.request({ type: "get_state" }, 90000);
        if (!state.success) throw new Error(state.error ?? "get_state failed");
        const models = await rpc.request({ type: "get_available_models" });
        const commands = await rpc.request({ type: "get_commands" });
        const modelCount = models.data?.models?.length ?? 0;
        const commandNames: string[] = (commands.data?.commands ?? []).map((c: { name: string }) => c.name);
        log.info(`[bridge] model: ${state.data?.model?.provider}/${state.data?.model?.id}, thinking: ${state.data?.thinkingLevel}`);
        log.info(`[bridge] ${modelCount} models; ${commandNames.length} commands: ${commandNames.join(" ")}`);
        log.info(`[bridge] status: ${JSON.stringify(status)}`);
        void vscode.window.showInformationMessage(
          `Free Pi RPC bridge works: ${state.data?.model?.id ?? "?"}, ${modelCount} models, ${commandNames.length} commands${status["freepi-credits"] ? `, ${status["freepi-credits"]}` : ""}.`,
        );
      } catch (err) {
        log.error(`[bridge] ${(err as Error).message}`);
        void vscode.window.showErrorMessage(`Free Pi RPC bridge failed: ${(err as Error).message}. See Free Pi: Show Log.`);
      } finally {
        await rpc.stop();
      }
    },
  );
}
