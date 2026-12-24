/**
 * A deck's source without the insides of its drawings and scripts, each line with its number in the file.
 * Big decks are mostly drawings; this is what has to be read to rewrite the words and the layout.
 */
function findCollapsed(html: string): { start: number; end: number; open: string; inside: number; close: string }[] {
  const spans: { start: number; end: number; open: string; inside: number; close: string }[] = [];
  const openTag = /<(svg|script)\b[^>]*>/gi;
  let pos = 0;
  while (pos < html.length) {
    openTag.lastIndex = pos;
    const m = openTag.exec(html);
    if (!m) break;
    const tag = m[1].toLowerCase();
    const open = m[0];
    const start = m.index;
    const bodyStart = start + open.length;
    if (/\/>\s*$/.test(open)) {
      pos = bodyStart;
      continue;
    }
    if (tag === "script") {
      const closeRe = /<\/script\s*>/gi;
      closeRe.lastIndex = bodyStart;
      const cm = closeRe.exec(html);
      if (!cm) {
        pos = bodyStart;
        continue;
      }
      spans.push({ start, end: cm.index + cm[0].length, open, inside: cm.index - bodyStart, close: cm[0] });
      pos = cm.index + cm[0].length;
    } else {
      const svgTok = /<(\/?)svg\b[^>]*>/gi;
      svgTok.lastIndex = bodyStart;
      let depth = 1;
      let endMatch: RegExpExecArray | null = null;
      let tok: RegExpExecArray | null;
      while ((tok = svgTok.exec(html))) {
        if (tok[1] === "/") {
          if (--depth === 0) {
            endMatch = tok;
            break;
          }
        } else if (!/\/>\s*$/.test(tok[0])) {
          depth++;
        }
      }
      if (!endMatch) {
        pos = bodyStart;
        continue;
      }
      spans.push({ start, end: endMatch.index + endMatch[0].length, open, inside: endMatch.index - bodyStart, close: endMatch[0] });
      pos = endMatch.index + endMatch[0].length;
    }
  }
  return spans;
}

export function outline(html: string, width = 1200): string {
  const out: string[] = [];
  let line = 1;
  let text = "";
  const flush = () => {
    if (text.trim()) out.push(`${String(line).padStart(5)}  ${text.length > width ? text.slice(0, width) + ` …(+${text.length - width}자)` : text}`);
    text = "";
  };
  const add = (s: string) => {
    for (const [i, part] of s.split("\n").entries()) {
      if (i) {
        flush();
        line++;
      }
      text += part;
    }
  };
  let at = 0;
  for (const s of findCollapsed(html)) {
    add(html.slice(at, s.start));
    text += `${s.open.replace(/\s+/g, " ")}…${s.inside}자…${s.close}`;
    const rows = html.slice(s.start, s.end).split("\n").length - 1;
    if (rows) {
      flush();
      line += rows;
    }
    at = s.end;
  }
  add(html.slice(at));
  flush();
  return out.join("\n");
}
