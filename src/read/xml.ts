export type El = { name: string; attr: Record<string, string>; kids: El[]; text: string };

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-f]+|#[0-9]+);/gi, (whole, e: string) => {
    const named = ENTITY[e.toLowerCase()];
    if (named !== undefined) return named;
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    if (!Number.isInteger(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
    return String.fromCodePoint(code);
  });

/** Small XML reader. Prefixes are dropped (a:off -> off) because Office parts never reuse a local name in a clashing way here. */
export function parseXml(source: string): El {
  const root: El = { name: "", attr: {}, kids: [], text: "" };
  const open = [root];
  const token = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/)?([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>|([^<]+)/g;
  for (const m of source.matchAll(token)) {
    const [, cdata, closing, tag, attrs, selfClosing, text] = m;
    if (cdata !== undefined) open.at(-1)!.text += cdata;
    else if (text !== undefined) open.at(-1)!.text += decode(text);
    else if (!tag) continue;
    else if (closing) {
      if (open.length > 1) open.pop();
    }
    else {
      const el: El = { name: tag.replace(/^[\w.-]+:/, ""), attr: {}, kids: [], text: "" };
      for (const a of attrs.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.attr[a[1]] = decode(a[2] ?? a[3]);
      open.at(-1)!.kids.push(el);
      if (!selfClosing) open.push(el);
    }
  }
  return root.kids[0] ?? root;
}

export type Maybe = El | undefined;
/** Follow a path of child names. */
export const get = (el: Maybe, ...path: string[]): Maybe => path.reduce<Maybe>((e, name) => e?.kids.find((k) => k.name === name), el);
export const all = (el: Maybe, name: string): El[] => el?.kids.filter((k) => k.name === name) ?? [];
export const num = (v: string | undefined, fallback = 0): number => (v === undefined || v === "" || !Number.isFinite(+v) ? fallback : +v);
export const on = (v: string | undefined) => v === "1" || v === "true";
export const off = (v: string | undefined) => v === "0" || v === "false";
export const rel = (el: Maybe, name: string): string | undefined => {
  if (!el) return undefined;
  const direct = el.attr[`r:${name}`];
  if (direct !== undefined) return direct;
  const key = Object.keys(el.attr).find((a) => a.endsWith(`:${name}`));
  return key ? el.attr[key] : undefined;
};
/** Percent values come as 50000 or, from some writers, "50%". */
export const share = (v: string | undefined, fallback = 0): number => {
  if (v === undefined || v === "") return fallback;
  if (v.endsWith("%")) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n / 100 : fallback;
  }
  return num(v, fallback * 1e5) / 1e5;
};

export const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
