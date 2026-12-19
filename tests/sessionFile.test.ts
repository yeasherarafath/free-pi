import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRenameEntry, parseSessionText, sessionTitle } from "../src/sessions/sessionFile";

const lines = [
  { type: "session", version: 3, id: "abc-123", timestamp: "2026-12-01T10:00:00.000Z", cwd: "E:\\proj" },
  { type: "model_change", id: "m1", parentId: null, timestamp: "t", provider: "free-pi", modelId: "deepseek-v4-flash" },
  { type: "message", id: "s1", parentId: "m1", timestamp: "t", message: { role: "system", content: "" } },
  { type: "message", id: "u1", parentId: "s1", timestamp: "t", message: { role: "user", content: [{ type: "text", text: "Fix   the\nbug" }] } },
  { type: "message", id: "a1", parentId: "u1", timestamp: "t", message: { role: "assistant", content: [{ type: "text", text: '"message":{"role":"user"' }] } },
  { type: "message", id: "u2", parentId: "a1", timestamp: "t", message: { role: "user", content: "second" } },
  { type: "session_info", id: "n1", parentId: "u2", timestamp: "t", name: "Bug hunt" },
];
const text = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";

test("parseSessionText reads header, first message, count, model and name", () => {
  const s = parseSessionText(text)!;
  assert.equal(s.id, "abc-123");
  assert.equal(s.cwd, "E:\\proj");
  assert.equal(s.created, "2026-12-01T10:00:00.000Z");
  assert.equal(s.firstMessage, "Fix the bug");
  assert.equal(s.userMessages, 2);
  assert.equal(s.model, "deepseek-v4-flash");
  assert.equal(s.name, "Bug hunt");
  assert.equal(sessionTitle(s), "Bug hunt");
});

test("parseSessionText rejects files without a session header", () => {
  assert.equal(parseSessionText('{"type":"message"}\n'), null);
  assert.equal(parseSessionText("not json"), null);
});

test("sessionTitle falls back to first message, then placeholder", () => {
  assert.equal(sessionTitle({ firstMessage: "hello" }), "hello");
  assert.equal(sessionTitle({ firstMessage: "" }), "(empty session)");
});

test("buildRenameEntry chains to the last entry and keeps the file line-terminated", () => {
  const appended = buildRenameEntry(text, "New name", new Date("2026-12-19T00:00:00.000Z"));
  assert.ok(appended.endsWith("\n") && !appended.startsWith("\n"));
  const entry = JSON.parse(appended);
  assert.equal(entry.type, "session_info");
  assert.equal(entry.parentId, "n1");
  assert.equal(entry.name, "New name");
  assert.match(entry.id, /^[0-9a-f]{8}$/);
  assert.equal(parseSessionText(text + appended)!.name, "New name");

  const headerOnly = JSON.stringify(lines[0]);
  const first = buildRenameEntry(headerOnly, "x");
  assert.ok(first.startsWith("\n"));
  assert.equal(JSON.parse(first.trim()).parentId, null);
});
