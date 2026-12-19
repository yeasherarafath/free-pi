import * as fs from "fs";
import * as path from "path";
import { agentDir, normalizeCwd, sessionDir } from "../cli/FreePiPaths";
import { buildRenameEntry, parseSessionText, SessionSummary } from "./sessionFile";

interface CacheEntry {
  mtimeMs: number;
  size: number;
  summary: SessionSummary | null;
}

export class SessionStore {
  private cache = new Map<string, CacheEntry>();

  constructor(private readonly agent: string = agentDir()) {}

  // Sessions started by VS Code with a lower-case drive letter land in a second folder; read both.
  private dirsFor(cwd: string): string[] {
    const dirs = new Set([sessionDir(normalizeCwd(cwd), this.agent), sessionDir(cwd, this.agent)]);
    if (process.platform === "win32" && /^[A-Z]:/.test(cwd)) {
      dirs.add(sessionDir(cwd[0].toLowerCase() + cwd.slice(1), this.agent));
    }
    return [...dirs];
  }

  async list(cwd: string): Promise<SessionSummary[]> {
    // On case-insensitive file systems both spellings can be the same folder.
    const files = new Map<string, string>();
    for (const dir of this.dirsFor(cwd)) {
      try {
        const real = await fs.promises.realpath(dir);
        for (const name of await fs.promises.readdir(real)) {
          if (!name.endsWith(".jsonl")) continue;
          const file = path.join(real, name);
          files.set(process.platform === "win32" ? file.toLowerCase() : file, file);
        }
      } catch {
        // folder does not exist until the first session in this project
      }
    }

    const summaries = await Promise.all([...files.values()].map((f) => this.read(f)));
    return summaries
      .filter((s): s is SessionSummary => s !== null)
      .sort((a, b) => b.modified - a.modified);
  }

  private async read(file: string): Promise<SessionSummary | null> {
    try {
      const stat = await fs.promises.stat(file);
      const cached = this.cache.get(file);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.summary;
      const parsed = parseSessionText(await fs.promises.readFile(file, "utf8"));
      const summary = parsed ? { ...parsed, file, modified: stat.mtimeMs } : null;
      this.cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, summary });
      return summary;
    } catch {
      this.cache.delete(file);
      return null;
    }
  }

  async find(cwd: string, id: string): Promise<SessionSummary | undefined> {
    return (await this.list(cwd)).find((s) => s.id === id);
  }

  async rename(file: string, name: string): Promise<void> {
    const text = await fs.promises.readFile(file, "utf8");
    await fs.promises.appendFile(file, buildRenameEntry(text, name), "utf8");
  }
}
