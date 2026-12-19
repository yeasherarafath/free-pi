export type CliStatus =
  | { state: "checking" }
  | { state: "missing" }
  | { state: "outdated"; version: string; min: string; command: string }
  | { state: "ok"; version: string; command: string }
  | { state: "error"; message: string; command: string };

export interface SessionItem {
  id: string;
  title: string;
  modified: number;
  userMessages: number;
  model?: string;
  open: boolean;
}

export interface FolderItem {
  name: string;
  path: string;
}

export type Backend = "terminal" | "native";

export interface ViewState {
  cli: CliStatus;
  signedIn: boolean;
  folders: FolderItem[];
  folder?: string;
  sessions: SessionItem[];
  backend: Backend;
  chatActive: boolean;
}

// ---------- native chat ----------

export interface ModelInfo {
  provider: string;
  id: string;
  name: string;
  reasoning?: boolean;
  input?: string[];
}

export interface CommandInfo {
  name: string;
  description?: string;
}

export interface ChatInfo {
  phase: "starting" | "ready" | "closed";
  error?: string;
  sessionId?: string;
  sessionName?: string;
  model?: ModelInfo;
  models: ModelInfo[];
  thinkingLevel?: string;
  thinkingLevels: string[];
  commands: CommandInfo[];
  streaming: boolean;
  statuses: Record<string, string>;
  widgets: Record<string, { lines: string[]; placement?: string }>;
  stats?: { tokens?: number; contextPercent?: number; cost?: number };
}

export interface ImageAttachment {
  data: string;
  mimeType: string;
  name?: string;
}

export type DialogRequest = {
  id: string;
  method: "select" | "confirm" | "input" | "editor";
  title?: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  timeoutMs?: number;
  // select only: the option that leads to a typed answer ("Something else (type it)")
  freeTextOption?: string;
  // select only: options shown as small links ("Compare pros and cons", "Let the agent decide")
  minorOptions?: string[];
};

export type DialogResponse = { value: string } | { confirmed: boolean } | { cancelled: true };

export type ToWebview =
  | { type: "state"; state: ViewState }
  | { type: "chat:info"; info: ChatInfo }
  | { type: "chat:history"; messages: any[] }
  | { type: "chat:event"; event: any }
  | { type: "chat:dialog"; dialog: DialogRequest }
  | { type: "chat:dialogClosed"; id: string }
  | { type: "chat:notice"; text: string; level: "info" | "warning" | "error" }
  | { type: "chat:insert"; text: string; replace?: boolean }
  | { type: "chat:files"; requestId: number; files: string[] }
  | { type: "chat:show" }
  | { type: "chat:focusModel" };

export type FromWebview =
  | { type: "ready" }
  | { type: "recheckCli" }
  | { type: "installCli" }
  | { type: "newChat" }
  | { type: "continueLast" }
  | { type: "resume"; id: string }
  | { type: "rename"; id: string }
  | { type: "delete"; id: string }
  | { type: "export"; id: string }
  | { type: "selectFolder"; path: string }
  | { type: "slash"; name?: string }
  | { type: "signIn" }
  | { type: "menu" }
  | { type: "refresh" }
  | { type: "reloadWindow" }
  | { type: "showLog" }
  | { type: "setBackend"; backend: Backend }
  | { type: "chat:send"; text: string; images: ImageAttachment[] }
  | { type: "chat:abort" }
  | { type: "chat:setModel"; provider: string; id: string }
  | { type: "chat:setThinking"; level: string }
  | { type: "chat:dialogResponse"; id: string; response: DialogResponse; customText?: string }
  | { type: "chat:openTerminal" }
  | { type: "chat:openLink"; url: string }
  | { type: "chat:openFile"; path: string; line?: number }
  | { type: "chat:copy"; text: string }
  | { type: "chat:toCommit"; text: string }
  | { type: "chat:searchFiles"; requestId: number; query: string }
  | { type: "chat:compact" }
  | { type: "chat:fork"; index: number; text: string }
  | { type: "chat:clone" };
