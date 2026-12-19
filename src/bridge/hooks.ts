// Module hooks: when free-pi-cli's bundle imports pi-coding-agent, hand it a shim whose
// InteractiveMode runs pi's RPC mode. Everything else is the real module.
const TARGET = "@earendil-works/pi-coding-agent";
const SHIM = new URL("./pi-coding-agent-shim.mjs", import.meta.url).href;
const MODE = new URL("./mode.mjs", import.meta.url).href;
const FREE_PI_DIST = /\/free-pi-cli\/dist\//;

type Resolve = (specifier: string, context: { parentURL?: string }) => Promise<{ url: string; format?: string | null }>;
type Load = (url: string, context: unknown) => Promise<{ format?: string | null; source?: unknown }>;

export async function resolve(specifier: string, context: { parentURL?: string }, next: Resolve) {
  if (specifier === TARGET && context.parentURL && FREE_PI_DIST.test(context.parentURL)) {
    const real = await next(specifier, context);
    return { url: `${SHIM}?real=${encodeURIComponent(real.url)}`, format: "module", shortCircuit: true };
  }
  return next(specifier, context);
}

export async function load(url: string, context: unknown, next: Load) {
  if (url.startsWith(`${SHIM}?`)) {
    const real = new URL(url).searchParams.get("real") ?? "";
    // An explicit export shadows the same name from `export *`.
    const source =
      `export * from ${JSON.stringify(real)};\n` +
      `export { InteractiveMode, ProjectTrustStore } from ${JSON.stringify(`${MODE}?real=${encodeURIComponent(real)}`)};\n`;
    return { format: "module", source, shortCircuit: true };
  }
  return next(url, context);
}
