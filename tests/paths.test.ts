import { test } from "node:test";
import assert from "node:assert/strict";
import * as path from "path";
import { agentDir, normalizeCwd, sessionDir, sessionDirName } from "../src/cli/FreePiPaths";

test("sessionDirName matches free-pi-cli on Windows paths", () => {
  assert.equal(sessionDirName("C:\\Users\\User", path.win32), "--C--Users-User--");
  assert.equal(
    sessionDirName("E:\\laragon\\www\\Auto-Gmail-Creator\\cabex-fx-live", path.win32),
    "--E--laragon-www-Auto-Gmail-Creator-cabex-fx-live--",
  );
});

test("sessionDirName matches free-pi-cli on POSIX paths", () => {
  assert.equal(sessionDirName("/home/me/project", path.posix), "--home-me-project--");
});

test("sessionDir nests under the agent sessions folder", () => {
  const agent = agentDir("/home/me", path.posix);
  assert.equal(agent, "/home/me/.free-pi/agent");
  assert.equal(sessionDir("/home/me/project", agent, path.posix), "/home/me/.free-pi/agent/sessions/--home-me-project--");
});

test("normalizeCwd upper-cases Windows drive letters only", () => {
  assert.equal(normalizeCwd("e:\\laragon\\www", "win32"), "E:\\laragon\\www");
  assert.equal(normalizeCwd("E:\\x", "win32"), "E:\\x");
  assert.equal(normalizeCwd("/home/me", "linux"), "/home/me");
  assert.equal(normalizeCwd("e:\\x", "linux"), "e:\\x");
});
