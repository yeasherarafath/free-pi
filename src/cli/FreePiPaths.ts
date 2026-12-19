import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export function agentDir(home: string = os.homedir(), p: path.PlatformPath = path): string {
  return p.join(home, ".free-pi", "agent");
}

export function credentialsPath(agent: string = agentDir(), p: path.PlatformPath = path): string {
  return p.join(agent, "credentials.json");
}

export function sessionsRoot(agent: string = agentDir(), p: path.PlatformPath = path): string {
  return p.join(agent, "sessions");
}

// VS Code reports "e:\\x" while a shell reports "E:\\x". free-pi-cli keys sessions and trust
// by the literal cwd, so always launch with an upper-case drive letter.
export function normalizeCwd(cwd: string, platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" && /^[a-z]:/.test(cwd) ? cwd[0].toUpperCase() + cwd.slice(1) : cwd;
}

// Mirrors getSessionDir() in free-pi-cli's pi-launch.ts.
export function sessionDirName(cwd: string, p: path.PlatformPath = path): string {
  const resolved = p.resolve(cwd);
  return `--${resolved.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
}

export function sessionDir(cwd: string, agent: string = agentDir(), p: path.PlatformPath = path): string {
  return p.join(sessionsRoot(agent, p), sessionDirName(cwd, p));
}

export function isSignedIn(agent: string = agentDir()): boolean {
  try {
    const creds = JSON.parse(fs.readFileSync(credentialsPath(agent), "utf8"));
    return typeof creds?.token === "string" && creds.token.length > 0;
  } catch {
    return false;
  }
}

export function savedTrust(cwd: string, agent: string = agentDir()): boolean | undefined {
  try {
    const store = JSON.parse(fs.readFileSync(path.join(agent, "trust.json"), "utf8"));
    const value = store?.[path.resolve(normalizeCwd(cwd))];
    return typeof value === "boolean" ? value : undefined;
  } catch {
    return undefined;
  }
}

// Mirrors decideProjectTrust(): the CLI asks only when nothing is saved and the folder has project resources.
export function willPromptForTrust(cwd: string, agent: string = agentDir()): boolean {
  if (savedTrust(cwd, agent) !== undefined) return false;
  return fs.existsSync(path.join(cwd, ".pi")) || fs.existsSync(path.join(cwd, ".agents", "skills"));
}
