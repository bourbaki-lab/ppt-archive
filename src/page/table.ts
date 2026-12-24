import type { Cell, Edge, Paint } from "../types.ts";
import { nameOf, type Sheet } from "./sheet.ts";
import { EDGES, color, edgeOf, effectOf, type Side } from "./style.ts";
import { alignOf, measureText, runStyle, textsIn } from "./text.ts";

/**
 * A table PowerPoint can edit as a table. Null when it is too decorated for that; it is then drawn as
 * shapes and text boxes. Otherwise the cells whose content still has to be drawn on top.
 */
export function addTable(sheet: Sheet, table: HTMLTableElement, fillOf: (el: Element, w: number, h: number) => Paint | null | "photo"): HTMLElement[] | null {
  if (table.dataset.native === "off" || sheet.chain(table).length || sheet.wordsOnly || effectOf(table)) return null;
  const ts = getComputedStyle(table);
  if (ts.borderCollapse !== "collapse" && !/^0(px)?( 0(px)?)?$/.test(ts.borderSpacing)) return null;
  const rows = [...table.rows].filter((r) => r.getBoundingClientRect().height > 0);
  const cells = rows.flatMap((r) => [...r.cells]).filter((c) => c.getBoundingClientRect().width > 0);
  if (rows.length < 2 || cells.length < 4) return null;
  const decorated = (c: Element) =>
    sheet.lifted.has(c) ||
    [...c.querySelectorAll("*")].some((e) => {
      if (/^(svg|img|canvas)$/i.test(e.tagName) || sheet.lifted.has(e)) return true;
      if (e instanceof SVGElement) return false;
      const s = getComputedStyle(e);
      return !!color(s.backgroundColor) || s.backgroundImage !== "none" || /flex|grid/.test(s.display) || EDGES.some((d) => edgeOf(s, d, 1));
    });
  const busy = new Set(cells.filter(decorated));
  if (busy.size > cells.length * 0.5) return null;
  const fills = cells.map((c) => {
    const r = c.getBoundingClientRect();
    const row = c.parentElement!;
    return [c, row, row.parentElement!, table].map((h) => fillOf(h, r.width, r.height)).find(Boolean) ?? null;
  });
  if (fills.includes("photo")) return null;

  const lines = (from: "x" | "y", size: "w" | "h") => {
    const all = cells.map((c) => sheet.rect(c)).flatMap((r) => [r[from], r[from] + r[size]]).sort((a, b) => a - b);
    const kept: number[] = [];
    for (const v of all) if (!kept.length || v - kept.at(-1)! > 1.5) kept.push(v);
    return kept;
  };
  const xs = lines("x", "w");
  const ys = lines("y", "h");
  const near = (list: number[], v: number) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);
  const opacity = sheet.opacity(table);
  const made = cells.map((c, i): Cell => {
    const r = sheet.rect(c);
    const cs = getComputedStyle(c);
    const row = c.parentElement!;
    const section = row.parentElement!;
    const edge = (side: Side): Edge => {
      const first = side === "Left" ? c === row.firstElementChild : side === "Right" ? c === row.lastElementChild : true;
      const outer = side === "Top" ? row === section.firstElementChild : side === "Bottom" ? row === section.lastElementChild : first;
      return [edgeOf(cs, side, opacity), first ? edgeOf(getComputedStyle(row), side, opacity) : null, outer ? edgeOf(getComputedStyle(section), side, opacity) : null]
        .filter((e): e is NonNullable<Edge> => !!e)
        .sort((a, b) => b.w - a.w)[0] ?? null;
    };
    const t = busy.has(c) ? null : measureText(sheet, textsIn(sheet, c), c);
    const inner = t ? { l: t.box.x - r.x, t: t.box.y - r.y, r: r.x + r.w - t.box.x - t.box.w, b: r.y + r.h - t.box.y - t.box.h } : { l: parseFloat(cs.paddingLeft), t: parseFloat(cs.paddingTop), r: parseFloat(cs.paddingRight), b: parseFloat(cs.paddingBottom) };
    const align = t?.para.align ?? alignOf(cs);
    const anchor = /top|baseline/.test(cs.verticalAlign) ? "t" : cs.verticalAlign === "bottom" ? "b" : "ctr";
    const col = Math.min(Math.max(0, xs.length - 2), near(xs, r.x));
    const rowIdx = Math.min(Math.max(0, ys.length - 2), near(ys, r.y));
    return {
      col,
      row: rowIdx,
      cols: Math.max(1, near(xs, r.x + r.w) - col),
      rows: Math.max(1, near(ys, r.y + r.h) - rowIdx),
      fill: fills[i] as Paint | null,
      borders: { l: edge("Left"), t: edge("Top"), r: edge("Right"), b: edge("Bottom") },
      // Only the side the text leans on keeps its margin; the other side is spare room for font differences.
      pad: { l: align === "l" ? Math.max(0, inner.l) : 0, r: align === "r" ? Math.max(0, inner.r) : 0, t: anchor === "t" ? Math.max(0, inner.t) : 0, b: anchor === "b" ? Math.max(0, inner.b) : 0 },
      anchor,
      para: t?.para ?? null,
      ...(!t && !busy.has(c) && { blank: { run: { t: "", ...runStyle(cs, "가", parseFloat(cs.fontSize), color(cs.color, opacity) ?? { hex: "000000", a: 1 }) }, align } }),
    };
  });
  const [x, y] = [xs[0], ys[0]];
  sheet.out.push({
    k: "table",
    name: nameOf(table),
    x,
    y,
    w: xs.at(-1)! - x,
    h: ys.at(-1)! - y,
    rot: 0,
    colW: xs.slice(1).map((v, i) => v - xs[i]),
    rowH: ys.slice(1).map((v, i) => v - ys[i]),
    cells: made,
  });
  return [...busy];
}
