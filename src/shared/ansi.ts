// Free Pi widgets and statuses are terminal strings: SGR styling plus OSC 8 hyperlinks (ads use them).
export interface Segment {
  text: string;
  href?: string;
  bold?: boolean;
  dim?: boolean;
}

const TOKEN =
  /\x1b\]8;[^;\x07\x1b]*;([^\x07\x1b]*)(?:\x07|\x1b\\)|\x1b\[([0-9;]*)m|\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

export function parseAnsi(input: string): Segment[] {
  const out: Segment[] = [];
  let href: string | undefined;
  let bold = false;
  let dim = false;
  let last = 0;

  const push = (text: string) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev && prev.href === href && !!prev.bold === bold && !!prev.dim === dim) {
      prev.text += text;
      return;
    }
    out.push({ text, ...(href ? { href } : {}), ...(bold ? { bold } : {}), ...(dim ? { dim } : {}) });
  };

  for (const m of input.matchAll(TOKEN)) {
    push(input.slice(last, m.index));
    last = m.index! + m[0].length;
    if (m[1] !== undefined) {
      href = m[1] || undefined;
    } else if (m[2] !== undefined) {
      for (const code of (m[2] || "0").split(";").map(Number)) {
        if (code === 0) bold = dim = false;
        else if (code === 1) bold = true;
        else if (code === 2) dim = true;
        else if (code === 22) bold = dim = false;
      }
    }
  }
  push(input.slice(last));
  return out;
}

export function stripAnsi(input: string): string {
  return parseAnsi(input)
    .map((s) => s.text)
    .join("");
}

export function isSafeLink(url: string): boolean {
  return /^https?:\/\//i.test(url);
}
