import { randomBytes } from "crypto";

export interface SessionSummary {
  id: string;
  file: string;
  cwd: string;
  created: string;
  modified: number;
  name?: string;
  firstMessage: string;
  userMessages: number;
  model?: string;
  parentSession?: string;
}

export type ParsedSession = Omit<SessionSummary, "file" | "modified">;

const MAX_PREVIEW = 200;

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b): b is { type: "text"; text: string } => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join(" ");
}

function tryParse(line: string): any {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

// Session files can be many MB, so only lines that can matter are JSON-parsed.
export function parseSessionText(text: string): ParsedSession | null {
  const lines = text.split("\n");
  const header = tryParse(lines[0] ?? "");
  if (header?.type !== "session" || typeof header.id !== "string") return null;

  const result: ParsedSession = {
    id: header.id,
    cwd: typeof header.cwd === "string" ? header.cwd : "",
    created: typeof header.timestamp === "string" ? header.timestamp : "",
    firstMessage: "",
    userMessages: 0,
    ...(typeof header.parentSession === "string" ? { parentSession: header.parentSession } : {}),
  };

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('{"type":"session_info"')) {
      const e = tryParse(line);
      if (typeof e?.name === "string") result.name = e.name || undefined;
    } else if (line.startsWith('{"type":"model_change"')) {
      const e = tryParse(line);
      if (typeof e?.modelId === "string") result.model = e.modelId;
    } else if (line.startsWith('{"type":"message"') && line.includes('"message":{"role":"user"')) {
      const e = tryParse(line);
      if (e?.message?.role !== "user") continue;
      result.userMessages++;
      if (!result.firstMessage) {
        result.firstMessage = textOf(e.message.content).replace(/\s+/g, " ").trim().slice(0, MAX_PREVIEW);
      }
    }
  }
  return result;
}

export function sessionTitle(s: Pick<SessionSummary, "name" | "firstMessage">): string {
  return s.name || s.firstMessage || "(empty session)";
}

// Appends a pi `session_info` entry (what `/name` writes) chained to the current last entry.
export function buildRenameEntry(text: string, name: string, now: Date = new Date()): string {
  const lines = text.split("\n").filter((l) => l.trim());
  const last = tryParse(lines[lines.length - 1] ?? "");
  const parentId = last && last.type !== "session" && typeof last.id === "string" ? last.id : null;
  const entry = {
    type: "session_info",
    id: randomBytes(4).toString("hex"),
    parentId,
    timestamp: now.toISOString(),
    name,
  };
  return (text.endsWith("\n") || text.length === 0 ? "" : "\n") + JSON.stringify(entry) + "\n";
}
