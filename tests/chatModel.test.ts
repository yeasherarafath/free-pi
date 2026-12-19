import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatModel, textOf } from "../src/shared/chatModel";

const assistantStart = { role: "assistant", content: [], stopReason: "pending" };

test("ChatModel rebuilds a streamed answer with thinking, text and a tool call", () => {
  const m = new ChatModel();
  m.apply({ type: "message_start", message: { role: "system", content: "" } });
  m.apply({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "hi" }] } });
  m.apply({ type: "message_end", message: { role: "user", content: [{ type: "text", text: "hi" }] } });
  const [key] = m.apply({ type: "message_start", message: assistantStart });
  const upd = (e: any) => m.apply({ type: "message_update", assistantMessageEvent: e });
  upd({ type: "thinking_start", contentIndex: 0 });
  upd({ type: "thinking_delta", contentIndex: 0, delta: "let me " });
  upd({ type: "thinking_delta", contentIndex: 0, delta: "see" });
  upd({ type: "text_start", contentIndex: 1 });
  assert.deepEqual(upd({ type: "text_delta", contentIndex: 1, delta: "Run" }), [key]);
  upd({ type: "text_delta", contentIndex: 1, delta: "ning" });
  upd({ type: "toolcall_start", contentIndex: 2, id: "c1", toolName: "bash" });
  upd({ type: "toolcall_delta", contentIndex: 2, delta: '{"command":' });
  upd({ type: "toolcall_end", contentIndex: 2, toolCall: { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } } });

  const live = m.messages.find((x) => x.key === key)!;
  assert.equal(live.streaming, true);
  assert.equal(live.message.content[0].thinking, "let me see");
  assert.equal(live.message.content[1].text, "Running");
  assert.equal(m.tools.get("c1")!.args.command, "ls");

  assert.deepEqual(m.apply({ type: "tool_execution_start", toolCallId: "c1", toolName: "bash", args: { command: "ls" } }), [key]);
  assert.equal(m.tools.get("c1")!.status, "running");
  m.apply({ type: "tool_execution_end", toolCallId: "c1", toolName: "bash", result: { content: [{ type: "text", text: "a.txt" }] }, isError: false, durationMs: 12 });
  const final = { role: "assistant", content: [{ type: "thinking", thinking: "let me see" }, { type: "text", text: "Running" }, { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } }], stopReason: "toolUse" };
  assert.deepEqual(m.apply({ type: "message_end", message: final }), [key]);
  m.apply({ type: "message_end", message: { role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "a.txt" }], isError: false } });

  assert.equal(live.streaming, false);
  assert.equal(live.message, final);
  const run = m.tools.get("c1")!;
  assert.equal(run.status, "done");
  assert.equal(run.durationMs, 12);
  assert.equal(textOf(run.result.content), "a.txt");
  assert.deepEqual(m.visible().map((x) => x.role), ["user", "assistant"]);
});

test("ChatModel.reset builds the same view from history", () => {
  const m = new ChatModel();
  m.reset([
    { role: "system", content: "" },
    { role: "user", content: "fix it" },
    { role: "assistant", content: [{ type: "toolCall", id: "e1", name: "edit", arguments: { path: "a.ts" } }], stopReason: "toolUse" },
    { role: "toolResult", toolCallId: "e1", toolName: "edit", content: [{ type: "text", text: "ok" }], details: { patch: "-a\n+b" }, isError: true },
    { role: "custom", customType: "x", content: "hidden", display: false },
    { role: "custom", customType: "y", content: "shown", display: true },
  ]);
  assert.deepEqual(m.visible().map((x) => x.role), ["user", "assistant", "custom"]);
  const run = m.tools.get("e1")!;
  assert.equal(run.status, "error");
  assert.equal(run.result.details.patch, "-a\n+b");
  assert.equal(run.args.path, "a.ts");
});

test("ChatModel ignores updates with no streaming message and unknown events", () => {
  const m = new ChatModel();
  assert.deepEqual(m.apply({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "x" } }), []);
  assert.deepEqual(m.apply({ type: "queue_update" }), []);
  assert.deepEqual(m.apply({ type: "tool_execution_end", toolCallId: "nope", toolName: "x", isError: false }), []);
});
