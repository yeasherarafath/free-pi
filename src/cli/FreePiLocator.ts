import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { CliStatus } from "../shared/protocol";
import { execFileResult } from "./exec";
import { MIN_CLI_VERSION, meetsMinimum, parseVersion } from "./FreePiVersion";

const BIN = "free-pi-cli";
const isWin = process.platform === "win32";

// The CLI is always started as `node <entry> ...` so no shell quoting is ever involved.
export interface CliHandle {
  node: string;
  entry: string;
  version: string;
}

export interface LocateResult {
  status: CliStatus;
  handle?: CliHandle;
}

async function which(name: string): Promise<string[]> {
  try {
    if (isWin) {
      const r = await execFileResult(process.env.ComSpec || "cmd.exe", ["/d", "/c", `where ${name}`]);
      return r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    }
    const r = await execFileResult(process.env.SHELL || "/bin/sh", ["-lc", `command -v ${name}`]);
    return r.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function knownLocations(): string[] {
  if (isWin) {
    const roaming = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
    return [path.join(roaming, "npm", `${BIN}.cmd`)];
  }
  return ["/usr/local/bin/" + BIN, "/opt/homebrew/bin/" + BIN, path.join(os.homedir(), ".npm-global", "bin", BIN)];
}

export function entryFromCommand(command: string): string | null {
  if (/\.m?js$/i.test(command)) return fs.existsSync(command) ? command : null;
  if (isWin) {
    const entry = path.join(path.dirname(command), "node_modules", BIN, "dist", "index.js");
    return fs.existsSync(entry) ? entry : null;
  }
  try {
    const real = fs.realpathSync(command);
    return /\.m?js$/i.test(real) ? real : null;
  } catch {
    return null;
  }
}

async function resolveNode(command: string): Promise<string> {
  if (isWin) {
    const local = path.join(path.dirname(command), "node.exe");
    if (fs.existsSync(local)) return local;
    const found = (await which("node")).find((p) => /\.exe$/i.test(p));
    return found ?? "node";
  }
  return (await which("node"))[0] ?? "node";
}

export class FreePiLocator {
  constructor(private readonly log: (msg: string) => void) {}

  async locate(configured: string): Promise<LocateResult> {
    const candidates: string[] = [];
    if (configured.trim()) candidates.push(configured.trim());
    candidates.push(...knownLocations().filter((p) => fs.existsSync(p)));
    const onPath = await which(BIN);
    candidates.push(...(isWin ? onPath.filter((p) => /\.cmd$/i.test(p)) : onPath));

    let failure: { command: string; message: string } | undefined;
    for (const command of [...new Set(candidates)]) {
      const entry = entryFromCommand(command);
      if (!entry) {
        this.log(`locate: no JS entry for ${command}`);
        continue;
      }
      const node = await resolveNode(command);
      try {
        const r = await execFileResult(node, [entry, "--version"]);
        const version = parseVersion(r.stdout + r.stderr);
        if (!version) {
          this.log(`locate: ${entry} gave no version (exit ${r.code}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
          failure ??= { command, message: (r.stderr || r.stdout).trim().split("\n").slice(-1)[0] || `exit code ${r.code}` };
          continue;
        }
        this.log(`locate: ${node} ${entry} -> ${version}`);
        if (!meetsMinimum(version)) {
          return { status: { state: "outdated", version, min: MIN_CLI_VERSION, command } };
        }
        return { status: { state: "ok", version, command }, handle: { node, entry, version } };
      } catch (err) {
        this.log(`locate: ${command} failed: ${(err as Error).stack ?? err}`);
        failure ??= { command, message: (err as Error).message };
      }
    }
    // Installed but could not be run is not the same as "not installed".
    if (failure) return { status: { state: "error", ...failure } };
    return { status: { state: "missing" } };
  }
}
