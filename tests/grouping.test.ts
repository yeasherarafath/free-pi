import { test } from "node:test";
import assert from "node:assert/strict";
import { groupByDay, relativeTime } from "../src/shared/grouping";
import { SLASH_COMMANDS } from "../src/features/slashCommands";

test("groupByDay splits into Today / Yesterday / Earlier and drops empty groups", () => {
  const now = new Date(2026, 11, 19, 15, 0, 0);
  const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
  const groups = groupByDay([{ modified: at(19, 9) }, { modified: at(18, 23) }, { modified: at(10, 1) }, { modified: at(19, 1) }], now);
  assert.deepEqual(groups.map((g) => [g.label, g.items.length]), [["Today", 2], ["Yesterday", 1], ["Earlier", 1]]);
  assert.deepEqual(groupByDay([{ modified: at(10, 1) }], now).map((g) => g.label), ["Earlier"]);
});

test("relativeTime formats short spans", () => {
  const now = 1_000_000_000_000;
  assert.equal(relativeTime(now - 10_000, now), "just now");
  assert.equal(relativeTime(now - 5 * 60_000, now), "5m ago");
  assert.equal(relativeTime(now - 3 * 3_600_000, now), "3h ago");
  assert.equal(relativeTime(now - 2 * 86_400_000, now), "2d ago");
});

test("slash commands are unique", () => {
  const names = SLASH_COMMANDS.map((c) => c.name);
  assert.equal(new Set(names).size, names.length);
});
