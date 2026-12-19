import { test } from "node:test";
import assert from "node:assert/strict";
import { highlight, resolveLang } from "../src/shared/highlight";

const strip = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

test("highlight never changes the text and always escapes it", () => {
  const samples: [string, string][] = [
    ["ts", 'const x = "a<b>" + `t ${y}`; // done\n/* multi\nline */ fn(0x1F, 3.5e2)'],
    ["py", 'def f(a):\n    """doc\n    string"""\n    return None  # c'],
    ["bash", 'echo "$HOME" ${PATH} # note\nnpm i'],
    ["html", '<div class="a" data-x=\'1\' hidden><!-- c --><b>&</b></div>'],
    ["json", '{"key": [1, true, null, "v"]}'],
    ["yaml", "name: test # c\nlist:\n  - item: 'x'"],
    ["sql", "SELECT * FROM t WHERE id = 1 -- c"],
    ["unknown-lang", "<script>alert(1)</script>"],
    ["ts", 'unterminated "string\nnext line'],
  ];
  for (const [lang, code] of samples) {
    const html = highlight(code, lang);
    assert.equal(strip(html), code, lang);
    assert.ok(!/<script/i.test(html), lang);
  }
});

test("highlight marks the main token kinds", () => {
  const ts = highlight('const n = 42; call("s") // c', "typescript");
  assert.match(ts, /<span class="hl-keyword">const<\/span>/);
  assert.match(ts, /<span class="hl-number">42<\/span>/);
  assert.match(ts, /<span class="hl-func">call<\/span>/);
  assert.match(ts, /<span class="hl-string">&quot;s&quot;<\/span>/);
  assert.match(ts, /<span class="hl-comment">\/\/ c<\/span>/);
  assert.match(highlight('{"k": 1}', "json"), /<span class="hl-attr">&quot;k&quot;<\/span>/);
  assert.match(highlight("echo $HOME", "sh"), /<span class="hl-var">\$HOME<\/span>/);
  assert.match(highlight('<a href="x">', "html"), /<span class="hl-tag">a<\/span> <span class="hl-attr">href<\/span>=<span class="hl-string">&quot;x&quot;<\/span>/);
  assert.equal(highlight("a # b", "js").includes("hl-comment"), false);
});

test("resolveLang maps aliases", () => {
  assert.equal(resolveLang("TSX"), "js");
  assert.equal(resolveLang("zsh"), "sh");
  assert.equal(resolveLang("vue"), "js");
  assert.equal(resolveLang("xml"), "markup");
  assert.equal(resolveLang("brainfuck"), undefined);
});
