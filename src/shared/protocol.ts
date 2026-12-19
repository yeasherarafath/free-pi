export type CliStatus =
  | { state: "checking" }
  | { state: "missing" }
  | { state: "outdated"; version: string; min: string; command: string }
  | { state: "ok"; version: string; command: string };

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

export interface ViewState {
  cli: CliStatus;
  signedIn: boolean;
  folders: FolderItem[];
  folder?: string;
  sessions: SessionItem[];
}

export type ToWebview = { type: "state"; state: ViewState };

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
  | { type: "refresh" };
