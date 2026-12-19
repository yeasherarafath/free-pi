import { ChildProcess, execFile, spawn } from "child_process";
import { EventEmitter } from "events";
import { pathToFileURL } from "url";
import type { CliHandle } from "../cli/FreePiLocator";
import { encodeJsonl, JsonlDecoder } from "./jsonl";

export interface RpcResponse {
  id?: string;
  type: "response";
  command: string;
  success: boolean;
  data?: any;
  error?: string;
}

export interface UiRequest {
  type: "extension_ui_request";
  id: string;
  method: string;
  [key: string]: unknown;
}

export type UiResponse = { value: string } | { confirmed: boolean } | { cancelled: true };

export interface SpawnSpec {
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

export function bridgeSpawnSpec(handle: CliHandle, registerPath: string, cwd: string, cliArgs: string[]): SpawnSpec {
  return {
    command: handle.node,
    args: ["--import", pathToFileURL(registerPath).href, handle.entry, ...cliArgs],
    cwd,
    env: { ...process.env, FREEPI_NO_AUTO_UPDATE: "1" },
  };
}

// Events: "event" (session event record), "ui" (UiRequest), "stderr" (text), "noise" (non-JSON stdout line), "exit" (code).
export class RpcProcess extends EventEmitter {
  private child?: ChildProcess;
  private nextId = 0;
  private readonly pending = new Map<string, { resolve(r: RpcResponse): void; reject(e: Error): void; timer: NodeJS.Timeout }>();
  private exited = false;

  constructor(private readonly spec: SpawnSpec) {
    super();
  }

  get running(): boolean {
    return this.child !== undefined && !this.exited;
  }

  start(): void {
    const child = spawn(this.spec.command, this.spec.args, {
      cwd: this.spec.cwd,
      env: this.spec.env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;

    const decoder = new JsonlDecoder(
      (record) => this.onRecord(record),
      (line) => this.emit("noise", line),
    );
    // TextDecoder (not stream.setEncoding) so multi-byte characters split across chunks decode correctly
    // without depending on Node's string_decoder.
    const out = new TextDecoder("utf-8");
    const err = new TextDecoder("utf-8");
    child.stdout!.on("data", (chunk: Buffer) => decoder.push(out.decode(chunk, { stream: true })));
    child.stdout!.on("end", () => {
      decoder.push(out.decode());
      decoder.end();
    });
    child.stderr!.on("data", (chunk: Buffer) => this.emit("stderr", err.decode(chunk, { stream: true })));
    child.stdin!.on("error", () => {});
    child.on("error", (err) => this.finish(err));
    child.on("exit", (code) => this.finish(undefined, code));
  }

  request(command: { type: string; [key: string]: unknown }, timeoutMs = 60000): Promise<RpcResponse> {
    if (!this.running) return Promise.reject(new Error("Free Pi RPC process is not running"));
    const id = `vsc-${++this.nextId}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Free Pi did not answer ${command.type} in ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child!.stdin!.write(encodeJsonl({ ...command, id }));
    });
  }

  respondUi(id: string, response: UiResponse): void {
    if (this.running) this.child!.stdin!.write(encodeJsonl({ type: "extension_ui_response", id, ...response }));
  }

  // Closing stdin asks pi to shut down; the process tree is killed if it does not.
  async stop(graceMs = 3000): Promise<void> {
    if (!this.running) return;
    this.child!.stdin!.end();
    const exited = new Promise<void>((resolve) => this.once("exit", () => resolve()));
    const timedOut = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), graceMs));
    if ((await Promise.race([exited.then(() => false), timedOut])) && this.running) this.killTree();
  }

  killTree(): void {
    const pid = this.child?.pid;
    if (!pid || this.exited) return;
    if (process.platform === "win32") execFile("taskkill", ["/F", "/T", "/PID", String(pid)], () => {});
    else this.child!.kill("SIGTERM");
  }

  private onRecord(record: any): void {
    if (record.type === "response" && typeof record.id === "string" && this.pending.has(record.id)) {
      const entry = this.pending.get(record.id)!;
      this.pending.delete(record.id);
      clearTimeout(entry.timer);
      entry.resolve(record as RpcResponse);
    } else if (record.type === "extension_ui_request") {
      this.emit("ui", record as UiRequest);
    } else {
      this.emit("event", record);
    }
  }

  private finish(err?: Error, code?: number | null): void {
    if (this.exited) return;
    this.exited = true;
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(err ?? new Error(`Free Pi exited (code ${code ?? "?"})`));
    }
    this.pending.clear();
    this.emit("exit", err ? -1 : code ?? 0);
  }
}
