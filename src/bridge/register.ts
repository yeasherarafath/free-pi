// Experimental, unofficial bridge: `node --import <dist/bridge/register.mjs> <free-pi-cli>/dist/index.js ...`
// runs free-pi-cli with pi's RPC mode instead of its terminal UI. See PLAN.md, Phase 2a.
import { register } from "node:module";

// stdout carries only JSONL records. Until pi's RPC mode takes stdout over, startup text goes to stderr.
const originalWrite = process.stdout.write;
process.stdout.write = ((chunk: unknown, encoding?: unknown, callback?: unknown) =>
  (process.stderr.write as (...args: unknown[]) => boolean)(chunk, encoding, callback)) as typeof process.stdout.write;

(globalThis as { __freepiBridge?: { restoreStdout(): void } }).__freepiBridge = {
  restoreStdout: () => {
    process.stdout.write = originalWrite;
  },
};

process.env.FREEPI_NO_AUTO_UPDATE ??= "1";
register("./hooks.mjs", import.meta.url);
