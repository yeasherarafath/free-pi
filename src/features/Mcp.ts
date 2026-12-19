import * as vscode from "vscode";
import type { FreePiController } from "../FreePiController";
import { buildMcpAddArgs, buildMcpRemoveArgs, isValidMcpServerName } from "../terminal/launchArgs";

interface McpServer {
  name: string;
  scope: string;
  enabled?: boolean;
  exposure?: string;
  transport?: string;
  state?: string;
  tools?: string[];
  error?: string;
}

interface McpList {
  servers: McpServer[];
  errors: unknown[];
}

function parseList(stdout: string): McpList | undefined {
  try {
    const data = JSON.parse(stdout);
    return Array.isArray(data?.servers) ? { servers: data.servers, errors: data.errors ?? [] } : undefined;
  } catch {
    return undefined;
  }
}

async function runAndReport(controller: FreePiController, args: string[], cwd: string | undefined, done: string): Promise<boolean> {
  const result = await controller.runCli(args, cwd);
  if (!result) return false;
  controller.log.info(`mcp ${args.slice(1).join(" ")} exit ${result.code}\n${result.stdout}${result.stderr}`);
  if (result.code === 0) {
    // e.g. a project server in an untrusted folder: added, but ignored until the folder is trusted.
    const warning = `${result.stdout}\n${result.stderr}`.split("\n").find((l) => /not trusted|ignored/i.test(l));
    if (warning) void vscode.window.showWarningMessage(`${done} ${warning.trim()}`);
    else void vscode.window.showInformationMessage(done);
    return true;
  }
  const detail = (result.stderr || result.stdout).trim().split("\n").slice(-3).join(" ");
  void vscode.window.showErrorMessage(`free-pi-cli mcp failed: ${detail}`);
  return false;
}

async function addServer(controller: FreePiController, cwd: string | undefined): Promise<void> {
  const server = (
    await vscode.window.showInputBox({
      prompt: "MCP server name",
      validateInput: (v) => (isValidMcpServerName(v.trim()) ? undefined : "Letters, digits, dot, dash and underscore only"),
    })
  )?.trim();
  if (!server) return;

  const transport = await vscode.window.showQuickPick(
    [
      { label: "Command (stdio)", value: "stdio" as const },
      { label: "URL (Streamable HTTP)", value: "http" as const },
    ],
    { placeHolder: "How does the server run?" },
  );
  if (!transport) return;

  const value = (
    await vscode.window.showInputBox(
      transport.value === "http"
        ? { prompt: "Server URL", placeHolder: "https://example.com/mcp" }
        : { prompt: "Command and arguments", placeHolder: "npx -y @modelcontextprotocol/server-filesystem ." },
    )
  )?.trim();
  if (!value) return;

  const scope = await vscode.window.showQuickPick(
    [
      { label: "Global", description: "~/.free-pi/agent/mcp.json", local: false },
      { label: "This project", description: ".pi/mcp.json (used only in trusted projects)", local: true },
    ],
    { placeHolder: "Where to save it?" },
  );
  if (!scope) return;

  let args: string[];
  try {
    args =
      transport.value === "http"
        ? buildMcpAddArgs({ server, local: scope.local, transport: "http", url: value })
        : buildMcpAddArgs({ server, local: scope.local, transport: "stdio", commandLine: value });
  } catch (err) {
    void vscode.window.showErrorMessage((err as Error).message);
    return;
  }
  await runAndReport(controller, args, cwd, `MCP server "${server}" added.`);
}

async function serverActions(controller: FreePiController, server: McpServer, cwd: string | undefined): Promise<void> {
  const local = server.scope !== "global";
  const action = await vscode.window.showQuickPick(
    [
      { label: "$(sign-in) Sign in (OAuth)", id: "login" },
      { label: "$(sign-out) Sign out (delete stored OAuth credentials)", id: "logout" },
      { label: "$(trash) Remove", id: "remove" },
      ...(server.tools?.length ? [{ label: `$(tools) Tools (${server.tools.length})`, id: "tools" }] : []),
    ],
    { placeHolder: `${server.name} — ${server.state ?? "unknown"}` },
  );
  if (!action) return;

  if (action.id === "login") {
    await controller.mcpLogin(server.name, cwd);
  } else if (action.id === "logout") {
    await runAndReport(controller, ["mcp", "logout", server.name], cwd, `Signed out of "${server.name}".`);
  } else if (action.id === "remove") {
    const ok = await vscode.window.showWarningMessage(`Remove MCP server "${server.name}"?`, { modal: true }, "Remove");
    if (ok === "Remove") await runAndReport(controller, buildMcpRemoveArgs(server.name, local), cwd, `MCP server "${server.name}" removed.`);
  } else if (action.id === "tools") {
    await vscode.window.showQuickPick(server.tools ?? [], { placeHolder: `Tools from ${server.name}` });
  }
}

export async function manageMcp(controller: FreePiController): Promise<void> {
  const cwd = controller.currentCwd();
  const result = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "Checking MCP servers…" },
    () => controller.runCli(["mcp", "list", "--json"], cwd),
  );
  if (!result) return;
  const list = parseList(result.stdout);
  if (!list) {
    controller.log.error(`mcp list output was not JSON:\n${result.stdout}${result.stderr}`);
    void vscode.window.showErrorMessage("Could not read the MCP server list. See Free Pi: Show Log.");
    return;
  }

  type Item = vscode.QuickPickItem & { server?: McpServer; add?: boolean };
  const items: Item[] = [
    { label: "$(add) Add MCP server…", add: true },
    ...list.servers.map((s) => ({
      label: `${s.state === "connected" ? "$(pass-filled)" : "$(circle-slash)"} ${s.name}`,
      description: `${s.scope}${s.enabled === false ? " · disabled" : ""}${s.exposure ? ` · ${s.exposure}` : ""}`,
      detail: s.error ?? `${s.state ?? "unknown"} · ${s.tools?.length ?? 0} tools`,
      server: s,
    })),
  ];
  const pick = await vscode.window.showQuickPick(items, { placeHolder: "Free Pi MCP servers" });
  if (pick?.add) await addServer(controller, cwd);
  else if (pick?.server) await serverActions(controller, pick.server, cwd);
}
