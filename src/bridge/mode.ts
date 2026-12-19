// Stand-in for pi's InteractiveMode: free-pi-cli builds the runtime exactly as for its terminal UI,
// then `run()` serves it over pi's RPC protocol instead.
import { inert, wrapUiContext } from "./widgets";

const REAL = new URL(import.meta.url).searchParams.get("real") ?? "";
const WIDGET_WIDTH = Number(process.env.FREEPI_BRIDGE_WIDGET_WIDTH) || 60;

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
    const pi = await import(REAL);
    (globalThis as any).__freepiBridge?.restoreStdout();
    pi.initTheme?.();

    const proto = pi.AgentSession?.prototype;
    if (proto && !proto.__freepiBridgePatched) {
      const original = proto.bindExtensions;
      proto.bindExtensions = function (this: unknown, opts: any) {
        const uiContext = opts?.uiContext ? wrapUiContext(opts.uiContext, WIDGET_WIDTH, log) : undefined;
        return original.call(this, uiContext ? { ...opts, uiContext } : opts);
      };
      proto.__freepiBridgePatched = true;
    }

    // The client shows the ad, so let free-pi count the impression as it does in a terminal.
    Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });

    log(`rpc mode ready (session ${this.runtime.session?.sessionId ?? "?"})`);
    await pi.runRpcMode(this.runtime);
  }
}
