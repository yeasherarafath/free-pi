import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeJsonl, JsonlDecoder } from "../src/rpc/jsonl";

test("JsonlDecoder splits only on LF and survives chunk boundaries", () => {
  const records: any[] = [];
  const noise: string[] = [];
  const d = new JsonlDecoder((r) => records.push(r), (l) => noise.push(l));
  const text = "line\u2028sep\u2029para";
  const wire = encodeJsonl({ a: 1 }) + "startup banner\r\n" + encodeJsonl({ text }).replace("\n", "\r\n") + '{"b":';
  for (const ch of wire) d.push(ch);
  d.push("2}\n\n");
  assert.deepEqual(records, [{ a: 1 }, { text }, { b: 2 }]);
  assert.deepEqual(noise, ["startup banner"]);
});

test("JsonlDecoder.end flushes a final unterminated record; non-objects are noise", () => {
  const records: any[] = [];
  const noise: string[] = [];
  const d = new JsonlDecoder((r) => records.push(r), (l) => noise.push(l));
  d.push('42\n{"last":true}');
  d.end();
  assert.deepEqual(records, [{ last: true }]);
  assert.deepEqual(noise, ["42"]);
});
