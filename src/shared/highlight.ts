// Small single-pass syntax highlighter for chat code blocks. Output is escaped HTML with hl-* spans.
interface Lang {
  keywords: Set<string>;
  lineComments: string[];
  block?: [string, string];
  quotes: string[];
  hashComment?: boolean;
  variables?: boolean;
}

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

const C_LIKE = "if else for while do switch case default break continue return goto try catch finally throw new delete this true false null";
const JS = words(`${C_LIKE} var let const function class extends super import export from as async await yield typeof instanceof in of void static get set undefined interface type enum implements private public protected readonly declare namespace abstract keyof satisfies`);
const PY = words("def class return if elif else for while import from as with try except finally raise lambda pass yield global nonlocal assert del None True False and or not in is async await match case self");
const SH = words("if then else elif fi for while do done case esac in function return export local readonly echo exit set unset source cd");
const PHP = words(`${C_LIKE} function class extends implements interface trait namespace use public private protected static abstract final const echo print fn match foreach as require include require_once include_once array new clone instanceof`);
const GO = words(`${C_LIKE} func package import var const type struct interface map chan go defer select range fallthrough nil`);
const RUST = words(`${C_LIKE} fn let mut const static struct enum impl trait pub use mod crate self Self super match loop where as ref move async await dyn unsafe Some None Ok Err`);
const JAVA_LIKE = words(`${C_LIKE} class interface extends implements public private protected static final abstract void int long double float boolean char byte short string var val fun package import using namespace struct enum override virtual async await object`);
const SQL = words("select from where insert into values update set delete create table drop alter add index primary key foreign references join left right inner outer on group by order having limit offset as and or not null is in like distinct union all case when then else end default unique".toUpperCase() + " " + "select from where insert into values update set delete create table drop alter add index primary key foreign references join left right inner outer on group by order having limit offset as and or not null is in like distinct union all case when then else end default unique");
const CSS = words("important media import keyframes from to");

const LANGS: Record<string, Lang> = {
  js: { keywords: JS, lineComments: ["//"], block: ["/*", "*/"], quotes: ['"', "'", "`"] },
  py: { keywords: PY, lineComments: [], quotes: ['"""', "'''", '"', "'"], hashComment: true },
  sh: { keywords: SH, lineComments: [], quotes: ['"', "'"], hashComment: true, variables: true },
  php: { keywords: PHP, lineComments: ["//"], block: ["/*", "*/"], quotes: ['"', "'"], hashComment: true, variables: true },
  go: { keywords: GO, lineComments: ["//"], block: ["/*", "*/"], quotes: ['"', "'", "`"] },
  rust: { keywords: RUST, lineComments: ["//"], block: ["/*", "*/"], quotes: ['"'] },
  c: { keywords: JAVA_LIKE, lineComments: ["//"], block: ["/*", "*/"], quotes: ['"', "'"] },
  sql: { keywords: SQL, lineComments: ["--"], block: ["/*", "*/"], quotes: ["'", '"'] },
  css: { keywords: CSS, lineComments: [], block: ["/*", "*/"], quotes: ['"', "'"] },
  json: { keywords: words("true false null"), lineComments: [], quotes: ['"'] },
  yaml: { keywords: words("true false null yes no on off"), lineComments: [], quotes: ['"', "'"], hashComment: true },
};

const ALIASES: Record<string, string> = {
  javascript: "js", jsx: "js", ts: "js", tsx: "js", typescript: "js", mjs: "js", cjs: "js", vue: "js", svelte: "js",
  python: "py", bash: "sh", shell: "sh", zsh: "sh", console: "sh", powershell: "sh", ps1: "sh",
  golang: "go", rs: "rust", java: "c", kotlin: "c", kt: "c", cs: "c", csharp: "c", cpp: "c", "c++": "c", h: "c", swift: "c", dart: "c", scala: "c",
  scss: "css", less: "css", jsonc: "json", yml: "yaml", toml: "yaml", ini: "yaml",
};

const MARKUP = new Set(["html", "xml", "svg", "blade", "jsx-html"]);

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const span = (cls: string, text: string) => `<span class="hl-${cls}">${escapeHtml(text)}</span>`;

export function resolveLang(lang: string): string | undefined {
  const l = lang.toLowerCase().replace(/^\./, "");
  if (MARKUP.has(l)) return "markup";
  const id = ALIASES[l] ?? l;
  return LANGS[id] ? id : undefined;
}

export function highlight(code: string, lang: string): string {
  const id = resolveLang(lang);
  if (id === "markup") return highlightMarkup(code);
  const def = id ? LANGS[id] : undefined;
  if (!def) return escapeHtml(code);

  let out = "";
  let i = 0;
  let plain = "";
  const flush = () => {
    if (plain) out += escapeHtml(plain);
    plain = "";
  };
  const emit = (cls: string, text: string) => {
    flush();
    out += span(cls, text);
  };

  const rest = (s: string, at: number) => code.startsWith(s, at);
  while (i < code.length) {
    const ch = code[i];

    if (def.block && rest(def.block[0], i)) {
      const end = code.indexOf(def.block[1], i + def.block[0].length);
      const stop = end < 0 ? code.length : end + def.block[1].length;
      emit("comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    const lc = def.lineComments.find((c) => rest(c, i)) ?? (def.hashComment && ch === "#" && (i === 0 || /\s/.test(code[i - 1])) ? "#" : undefined);
    if (lc) {
      const end = code.indexOf("\n", i);
      const stop = end < 0 ? code.length : end;
      emit("comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    const quote = def.quotes.find((q) => rest(q, i));
    if (quote) {
      const multiline = quote.length === 3 || quote === "`";
      let j = i + quote.length;
      while (j < code.length && !rest(quote, j)) {
        if (code[j] === "\\") j++;
        else if (code[j] === "\n" && !multiline) break;
        j++;
      }
      const stop = Math.min(code.length, rest(quote, j) ? j + quote.length : j);
      const text = code.slice(i, stop);
      // JSON / YAML keys read better as properties.
      const isKey = (id === "json" || id === "yaml") && /^\s*:/.test(code.slice(stop, stop + 3));
      emit(isKey ? "attr" : "string", text);
      i = stop;
      continue;
    }
    if (def.variables && ch === "$" && /[\w{]/.test(code[i + 1] ?? "")) {
      const m = /^\$(\{[^}\n]*\}|\w+)/.exec(code.slice(i));
      if (m) {
        emit("var", m[0]);
        i += m[0].length;
        continue;
      }
    }
    if (/\d/.test(ch) && !/[\w$]/.test(code[i - 1] ?? "")) {
      const m = /^(0x[\da-f_]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?)[a-z]*/i.exec(code.slice(i))!;
      emit("number", m[0]);
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_$@]/.test(ch)) {
      const m = /^[@$]?[A-Za-z_][\w$]*/.exec(code.slice(i));
      if (m) {
        const word = m[0];
        const after = code.slice(i + word.length).match(/^\s*(\(|:)/);
        if (def.keywords.has(word)) emit("keyword", word);
        else if (word.startsWith("@")) emit("attr", word);
        else if (id === "yaml" && after?.[1] === ":" && /(^|\n)\s*(- )?$/.test(code.slice(0, i))) emit("attr", word);
        else if (after?.[1] === "(") emit("func", word);
        else plain += word;
        i += word.length;
        continue;
      }
    }
    plain += ch;
    i++;
  }
  flush();
  return out;
}

function highlightMarkup(code: string): string {
  let out = "";
  let last = 0;
  const re = /<!--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][\w:.-]*(?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*\/?>/g;
  for (const m of code.matchAll(re)) {
    out += escapeHtml(code.slice(last, m.index));
    last = m.index! + m[0].length;
    if (m[0].startsWith("<!--")) {
      out += span("comment", m[0]);
      continue;
    }
    const tag = /^(<\/?)([\w:.-]+)([\s\S]*?)(\/?>)$/.exec(m[0])!;
    out += escapeHtml(tag[1]) + span("tag", tag[2]);
    out += tag[3].replace(/([^\s=]+)(\s*=\s*)?("[^"]*"|'[^']*'|[^\s>]+)?|(\s+)/g, (_all, name, eq, value, ws) =>
      ws !== undefined ? ws : span("attr", name) + (eq ? escapeHtml(eq) : "") + (value ? span("string", value) : ""),
    );
    out += escapeHtml(tag[4]);
  }
  return out + escapeHtml(code.slice(last));
}
