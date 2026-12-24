export type El = { name: string; attr: Record<string, string>; kids: El[]; text: string };

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#x?[0-9a-f]+);/gi, (_, e: string) => ENTITY[e] ?? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)));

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
    else if (closing) open.pop();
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
/** Percent values come as 50000 or, from some writers, "50%". */
export const share = (v: string | undefined, fallback = 0): number => (v === undefined ? fallback : v.endsWith("%") ? parseFloat(v) / 100 : num(v) / 1e5);

export const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
