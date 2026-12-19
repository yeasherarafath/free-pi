import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLaunchArgs, buildMcpAddArgs, buildMcpRemoveArgs, formatMention, splitArgs } from "../src/terminal/launchArgs";

test("buildLaunchArgs maps each launch to free-pi-cli flags", () => {
  assert.deepEqual(buildLaunchArgs({ kind: "new" }), ["--new"]);
  assert.deepEqual(buildLaunchArgs({ kind: "new", model: "deepseek-v4-flash" }), ["--new", "--model", "deepseek-v4-flash"]);
  assert.deepEqual(buildLaunchArgs({ kind: "continue" }), ["--continue"]);
  assert.deepEqual(buildLaunchArgs({ kind: "resume", sessionId: "01a253c0-6e42-723f" }), ["--session", "01a253c0-6e42-723f"]);
  assert.deepEqual(buildLaunchArgs({ kind: "import", source: "opencode" }), ["--import", "opencode"]);
  assert.deepEqual(buildLaunchArgs({ kind: "import" }), ["--import"]);
  assert.deepEqual(buildLaunchArgs({ kind: "redeem", code: "FREEPI-AB12-CD34" }), ["--redeem", "FREEPI-AB12-CD34"]);
  assert.deepEqual(buildLaunchArgs({ kind: "signIn", deviceLogin: true }), ["--device-login"]);
  assert.deepEqual(buildLaunchArgs({ kind: "signIn", deviceLogin: false }), []);
  assert.deepEqual(buildLaunchArgs({ kind: "logout" }), ["logout"]);
  assert.deepEqual(buildLaunchArgs({ kind: "mcpLogin", server: "github" }), ["mcp", "login", "github"]);
});

test("buildLaunchArgs rejects values that are not ids", () => {
  assert.throws(() => buildLaunchArgs({ kind: "resume", sessionId: "--new" }));
  assert.throws(() => buildLaunchArgs({ kind: "resume", sessionId: "a b" }));
  assert.throws(() => buildLaunchArgs({ kind: "new", model: "--continue" }));
  assert.throws(() => buildLaunchArgs({ kind: "redeem", code: "--ref" }));
  assert.throws(() => buildLaunchArgs({ kind: "mcpLogin", server: "-l" }));
  assert.throws(() => buildLaunchArgs({ kind: "redeem", code: "x; rm -rf" }));
  assert.throws(() => buildLaunchArgs({ kind: "new", model: "a b" }));
  assert.throws(() => buildLaunchArgs({ kind: "mcpLogin", server: "../x y" }));
});

test("splitArgs honors quotes", () => {
  assert.deepEqual(splitArgs('npx -y "@scope/pkg" --dir "C:\\My Files" \'\''), ["npx", "-y", "@scope/pkg", "--dir", "C:\\My Files", ""]);
  assert.deepEqual(splitArgs("   "), []);
});

test("buildMcpAddArgs builds stdio and http forms", () => {
  assert.deepEqual(buildMcpAddArgs({ server: "fs", local: false, transport: "stdio", commandLine: "npx -y server ." }), ["mcp", "add", "fs", "--", "npx", "-y", "server", "."]);
  assert.deepEqual(buildMcpAddArgs({ server: "api", local: true, transport: "http", url: "https://x.dev/mcp" }), ["mcp", "add", "api", "-l", "--url", "https://x.dev/mcp"]);
  assert.throws(() => buildMcpAddArgs({ server: "api", local: false, transport: "http", url: "file:///etc" }));
  assert.throws(() => buildMcpAddArgs({ server: "fs", local: false, transport: "stdio", commandLine: "  " }));
  assert.deepEqual(buildMcpRemoveArgs("fs", true), ["mcp", "remove", "fs", "-l"]);
});

test("formatMention produces @path references", () => {
  assert.equal(formatMention("src\\a.ts"), "@src/a.ts ");
  assert.equal(formatMention("src/a.ts", { start: 3, end: 3 }), "@src/a.ts:3 ");
  assert.equal(formatMention("src/a.ts", { start: 3, end: 9 }), "@src/a.ts:3-9 ");
  assert.equal(formatMention("my dir/a.ts"), '@"my dir/a.ts" ');
});
