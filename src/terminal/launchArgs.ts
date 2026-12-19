export type ImportSource = "claude" | "codex" | "opencode";

export type LaunchKind =
  | { kind: "new"; model?: string }
  | { kind: "continue" }
  | { kind: "resume"; sessionId: string }
  | { kind: "import"; source?: ImportSource }
  | { kind: "redeem"; code: string }
  | { kind: "signIn"; deviceLogin: boolean }
  | { kind: "logout" }
  | { kind: "mcpLogin"; server: string };

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,79}$/;
const MODEL_ID = /^[\w.\/:@+][\w.\/:@+-]{0,119}$/;
const REDEEM_CODE = /^[A-Za-z0-9][A-Za-z0-9-]{3,63}$/;
const MCP_SERVER = /^[\w.][\w.-]{0,63}$/;

export const isValidSessionId = (v: string) => SESSION_ID.test(v);
export const isValidModelId = (v: string) => MODEL_ID.test(v);
export const isValidRedeemCode = (v: string) => REDEEM_CODE.test(v);
export const isValidMcpServerName = (v: string) => MCP_SERVER.test(v);

export function buildLaunchArgs(launch: LaunchKind): string[] {
  switch (launch.kind) {
    case "new":
      if (launch.model && !isValidModelId(launch.model)) throw new Error(`Invalid model id: ${launch.model}`);
      return launch.model ? ["--new", "--model", launch.model] : ["--new"];
    case "continue":
      return ["--continue"];
    case "resume":
      if (!isValidSessionId(launch.sessionId)) throw new Error(`Invalid session id: ${launch.sessionId}`);
      return ["--session", launch.sessionId];
    case "import":
      return launch.source ? ["--import", launch.source] : ["--import"];
    case "redeem":
      if (!isValidRedeemCode(launch.code)) throw new Error("Invalid credit code");
      return ["--redeem", launch.code];
    case "signIn":
      return launch.deviceLogin ? ["--device-login"] : [];
    case "logout":
      return ["logout"];
    case "mcpLogin":
      if (!isValidMcpServerName(launch.server)) throw new Error(`Invalid MCP server name: ${launch.server}`);
      return ["mcp", "login", launch.server];
  }
}

// Splits a command line on whitespace, honoring "double" and 'single' quotes.
export function splitArgs(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: string | undefined;
  let started = false;
  for (const ch of line) {
    if (quote) {
      if (ch === quote) quote = undefined;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started) out.push(current);
      current = "";
      started = false;
    } else {
      current += ch;
      started = true;
    }
  }
  if (started) out.push(current);
  return out;
}

export type McpAddSpec =
  | { server: string; local: boolean; transport: "http"; url: string }
  | { server: string; local: boolean; transport: "stdio"; commandLine: string };

export function buildMcpAddArgs(spec: McpAddSpec): string[] {
  if (!isValidMcpServerName(spec.server)) throw new Error(`Invalid MCP server name: ${spec.server}`);
  const base = ["mcp", "add", spec.server, ...(spec.local ? ["-l"] : [])];
  if (spec.transport === "http") {
    if (!/^https?:\/\//i.test(spec.url)) throw new Error("URL must start with http:// or https://");
    return [...base, "--url", spec.url];
  }
  const command = splitArgs(spec.commandLine);
  if (!command.length) throw new Error("Command is empty");
  return [...base, "--", ...command];
}

export function buildMcpRemoveArgs(server: string, local: boolean): string[] {
  if (!isValidMcpServerName(server)) throw new Error(`Invalid MCP server name: ${server}`);
  return ["mcp", "remove", server, ...(local ? ["-l"] : [])];
}

export function formatMention(relPath: string, lines?: { start: number; end: number }): string {
  const p = relPath.replace(/\\/g, "/");
  const ref = /\s/.test(p) ? `@"${p}"` : `@${p}`;
  if (!lines) return `${ref} `;
  return lines.start === lines.end ? `${ref}:${lines.start} ` : `${ref}:${lines.start}-${lines.end} `;
}
