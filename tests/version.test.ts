import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersions, meetsMinimum, MIN_CLI_VERSION, parseVersion } from "../src/cli/FreePiVersion";

test("parseVersion reads free-pi-cli --version output", () => {
  assert.equal(parseVersion("free-pi-cli 0.6.41\n"), "0.6.41");
  assert.equal(parseVersion("no version here"), null);
});

test("compareVersions orders numerically, not lexically", () => {
  assert.equal(compareVersions("0.6.41", "0.6.9"), 1);
  assert.equal(compareVersions("0.6.32", "0.6.41"), -1);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
  assert.equal(compareVersions("1.0", "1.0.0"), 0);
});

test("meetsMinimum enforces 0.6.41", () => {
  assert.equal(MIN_CLI_VERSION, "0.6.41");
  assert.equal(meetsMinimum("0.6.32"), false);
  assert.equal(meetsMinimum("0.6.41"), true);
  assert.equal(meetsMinimum("0.7.0"), true);
});
