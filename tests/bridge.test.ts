import { test } from "node:test";
import assert from "node:assert/strict";
import { inert, wrapUiContext } from "../src/bridge/widgets";
import { BRIDGE_TESTED_VERSIONS, isBridgeTested } from "../src/cli/FreePiVersion";

test("wrapUiContext renders component factories to lines and passes everything else through", () => {
  const calls: any[] = [];
  let painted = 0;
  const theme = { fg: (_c: string, s: string) => `\x1b[2m${s}\x1b[22m` };
  const ui = { theme, setWidget: (...args: any[]) => calls.push(args), notify: () => "n" };
  // Same shape as free-pi-cli's adWidget(): (tui, theme) => { render(width) }
  const adWidget = (tui: any, th: typeof theme) => ({
    render: (width: number) => {
      painted++;
      tui.requestRender();
      return [` ${th.fg("dim", `\x1b]8;;https://ad.example/click\x1b\\AD ▚ Try X\x1b]8;;\x1b\\`)} (${width})`];
    },
    dispose() {},
  });
  const wrapped = wrapUiContext(ui, 60, () => {});
  wrapped.setWidget("freepi-ad", adWidget, { placement: "belowEditor" });
  wrapped.setWidget("freepi-ad", undefined);
  wrapped.setWidget("plain", ["a", "b"]);
  assert.equal(painted, 1);
  assert.equal(calls[0][0], "freepi-ad");
  assert.match(calls[0][1][0], /https:\/\/ad\.example\/click.*AD ▚ Try X.*\(60\)/);
  assert.deepEqual(calls[0][2], { placement: "belowEditor" });
  assert.deepEqual(calls[1], ["freepi-ad", undefined, undefined]);
  assert.deepEqual(calls[2], ["plain", ["a", "b"], undefined]);
  assert.equal(wrapped.notify(), "n");
});

test("wrapUiContext hides custom() so free-pi-cli falls back to select dialogs", () => {
  const wrapped = wrapUiContext({ setWidget() {}, custom: async () => "x", select: async () => "a" } as any, 60, () => {});
  assert.equal(typeof wrapped.custom, "undefined");
  assert.equal(typeof wrapped.select, "function");
});

test("wrapUiContext drops a factory that throws instead of crashing", () => {
  const logs: string[] = [];
  const calls: any[] = [];
  const wrapped = wrapUiContext({ setWidget: (...a: any[]) => calls.push(a) }, 60, (m) => logs.push(m));
  wrapped.setWidget("bad", () => {
    throw new Error("boom");
  });
  assert.equal(calls.length, 0);
  assert.match(logs[0], /bad: boom/);
});

test("inert absorbs calls, property chains and coercion, and is not thenable", async () => {
  const x = inert();
  assert.equal(typeof x.a.b.c(1, 2).d, "function");
  assert.equal(x.then, undefined);
  assert.equal(`${x.width}`, "");
  assert.equal(x.columns + 1, 1);
  assert.equal(await Promise.resolve(42), 42);
  new x.Component();
});

test("bridge runs only on tested free-pi-cli versions", () => {
  assert.ok(BRIDGE_TESTED_VERSIONS.includes("0.6.41"));
  assert.equal(isBridgeTested("0.6.41"), true);
  assert.equal(isBridgeTested("0.6.42"), false);
});
