import { test } from "node:test";
import assert from "node:assert/strict";
import { isSafeLink, parseAnsi, stripAnsi } from "../src/shared/ansi";

test("parseAnsi keeps OSC 8 links and dim/bold styling", () => {
  const line = " \x1b[2m\x1b]8;;https://ad.example/c?t=1\x1b\\AD ▚ Try X — Learn more\x1b]8;;\x1b\\\x1b[22m \x1b[1mBold\x1b[0m";
  assert.deepEqual(parseAnsi(line), [
    { text: " " },
    { text: "AD ▚ Try X — Learn more", href: "https://ad.example/c?t=1", dim: true },
    { text: " " },
    { text: "Bold", bold: true },
  ]);
});

test("parseAnsi accepts BEL-terminated links and drops other escapes", () => {
  assert.deepEqual(parseAnsi("\x1b]8;id=1;https://x.dev\x07go\x1b]8;;\x07\x1b[2K\x1b]0;title\x07!"), [{ text: "go", href: "https://x.dev" }, { text: "!" }]);
});

test("stripAnsi and isSafeLink", () => {
  assert.equal(stripAnsi("\x1b[39m\x1b[2m4,000 free credits\x1b[22;39m"), "4,000 free credits");
  assert.equal(isSafeLink("https://freepi.ai"), true);
  assert.equal(isSafeLink("javascript:alert(1)"), false);
  assert.equal(isSafeLink("command:workbench.action.reloadWindow"), false);
});
