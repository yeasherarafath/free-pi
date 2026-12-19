// Stand-in for pi's InteractiveMode: free-pi-cli builds the runtime exactly as for its terminal UI,
// then `run()` serves it over pi's RPC protocol instead.
import { inert, wrapUiContext } from "./widgets";

const REAL = new URL(import.meta.url).searchParams.get("real") ?? "";
const WIDGET_WIDTH = Number(process.env.FREEPI_BRIDGE_WIDGET_WIDTH) || 60;
const pi: any = await import(REAL);

let interactive = false;

// free-pi-cli decides "is there a user to ask?" from stdin/stdout being TTYs; without this its ask_user
// questions and other prompts are skipped under the bridge. Its own readline prompts (consent, sign-in,
// trust) run before the first ProjectTrustStore is built, so stdin is only marked once they are done.
function markInteractive(): void {
  if (interactive) return;
  interactive = true;
  Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
  Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
  process.stderr.write(`[freepi-bridge] interactive (stdin tty: ${process.stdin.isTTY})\n`);
}

export const ProjectTrustStore = class extends pi.ProjectTrustStore {
  constructor(...args: any[]) {
    super(...args);
    markInteractive();
  }
};

function log(message: string): void {
  process.stderr.write(`[freepi-bridge] ${message}\n`);
}

export class InteractiveMode {
  private readonly runtime: any;

  constructor(runtime: any, _options?: unknown) {
    this.runtime = runtime;
    return new Proxy(this, {
      get(target, prop, receiver) {
        if (prop in target) return Reflect.get(target, prop, receiver);
        if (prop === "then" || typeof prop === "symbol") return undefined;
        if (prop === "session") return target.runtime.session;
        return inert();
      },
    });
  }

  showWarning(message: string): void {
    log(message);
  }

  async handleClearCommand(): Promise<void> {
    await this.runtime.newSession?.();
  }

  async run(): Promise<void> {
    markInteractive();
    (globalThis as any).__freepiBridge?.restoreStdout();
    pi.initTheme?.();

    // pi's extension runner always re-adds ui.custom(), which RPC mode can only answer with "undefined".
    // Without it, free-pi-cli asks through select dialogs instead (ask_user side-by-side, free-model offer).
    const runner = pi.ExtensionRunner?.prototype;
    if (runner && !runner.__freepiBridgePatched) {
      const wrap = runner.wrapUIPromptContext;
      runner.wrapUIPromptContext = function (this: unknown, ui: unknown) {
        const wrapped = wrap.call(this, ui);
        delete wrapped.custom;
        return wrapped;
      };
      runner.__freepiBridgePatched = true;
    }

    const proto = pi.AgentSession?.prototype;
    if (proto && !proto.__freepiBridgePatched) {
      const original = proto.bindExtensions;
      proto.bindExtensions = function (this: unknown, opts: any) {
        const uiContext = opts?.uiContext ? wrapUiContext(opts.uiContext, WIDGET_WIDTH, log) : undefined;
        return original.call(this, uiContext ? { ...opts, uiContext } : opts);
      };
      proto.__freepiBridgePatched = true;
    }

    log(`rpc mode ready (session ${this.runtime.session?.sessionId ?? "?"})`);
    await pi.runRpcMode(this.runtime);
  }
}
