import { test } from "node:test";
import assert from "node:assert/strict";
import { RpcProcess } from "../src/rpc/RpcProcess";

// A stand-in for pi's RPC mode: answers get_state, asks one confirm, echoes the UI answer as an event.
const STUB = `
process.stdout.write("startup noise\\n");
process.stdout.write(JSON.stringify({ type: "extension_ui_request", id: "ui-1", method: "confirm", title: "Use credits?" }) + "\\n");
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const cmd = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (cmd.type === "get_state") process.stdout.write(JSON.stringify({ id: cmd.id, type: "response", command: "get_state", success: true, data: { model: { id: "particle" } } }) + "\\n");
    else if (cmd.type === "extension_ui_response") process.stdout.write(JSON.stringify({ type: "ui_echo", id: cmd.id, confirmed: cmd.confirmed }) + "\\n");
  }
});
process.stdin.on("end", () => process.exit(0));
`;

test("RpcProcess correlates responses, surfaces UI requests and events, and stops cleanly", async () => {
  const rpc = new RpcProcess({ command: process.execPath, args: ["-e", STUB], cwd: process.cwd() });
  const noise: string[] = [];
  const events: any[] = [];
  rpc.on("noise", (l) => noise.push(l));
  rpc.on("event", (e) => events.push(e));
  const ui = new Promise<any>((resolve) => rpc.once("ui", resolve));
  rpc.start();

  const state = await rpc.request({ type: "get_state" });
  assert.equal(state.success, true);
  assert.equal(state.data.model.id, "particle");
  assert.match(state.id!, /^vsc-\d+$/);

  const req = await ui;
  assert.equal(req.method, "confirm");
  rpc.respondUi(req.id, { confirmed: true });
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(events, [{ type: "ui_echo", id: "ui-1", confirmed: true }]);
  assert.deepEqual(noise, ["startup noise"]);

  await rpc.stop();
  assert.equal(rpc.running, false);
  await assert.rejects(rpc.request({ type: "get_state" }), /not running/);
});

test("RpcProcess rejects pending requests when the process dies", async () => {
  const rpc = new RpcProcess({ command: process.execPath, args: ["-e", "setTimeout(() => process.exit(3), 100)"], cwd: process.cwd() });
  rpc.start();
  await assert.rejects(rpc.request({ type: "get_state" }), /exited \(code 3\)/);
});
