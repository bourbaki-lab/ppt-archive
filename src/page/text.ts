import type { Align, Bullet, Color, Paragraph, Run } from "../types.ts";
import { WIDE } from "../habits.ts";
import { buildOf, facesFor, seatOf } from "./fonts.ts";
import { outside } from "./path.ts";
import type { Rect, Sheet } from "./sheet.ts";
import { color, hasPaint, shadeOf, stopColor } from "./style.ts";

type Style = Omit<Run, "t" | "w">;
type Span = { t: number; b: number; l: number; r: number };
export type Measured = { para: Paragraph; box: Rect };

/** Add words to a line, continuing the last run when nothing about the style changed. */
export function push(line: Run[], t: string, style: Style, w: number): void {
  const last = line.at(-1);
  if (last && JSON.stringify({ ...last, t: 0, w: 0 }) === JSON.stringify({ ...style, t: 0, w: 0 })) {
    last.t += t;
    last.w = (last.w ?? 0) + w;
  } else line.push({ ...style, t, w });
}

export function runStyle(cs: CSSStyleDeclaration, words: string, size: number, c: Color, k = 1): Style {
  return {
    ...facesFor(cs, words),
    size,
    weight: +cs.fontWeight,
    italic: /italic|oblique/.test(cs.fontStyle),
    underline: /underline/.test(cs.textDecorationLine),
    strike: /line-through/.test(cs.textDecorationLine),
    color: c,
    spacing: (parseFloat(cs.letterSpacing) || 0) * k,
    baseline: 0,
  };
}

export const alignOf = (cs: CSSStyleDeclaration): Align => (/center/.test(cs.textAlign) ? "ctr" : /right|end/.test(cs.textAlign) ? "r" : "l");

/** The text nodes below, in reading order, without those that are drawn somewhere else. */
export function textsIn(sheet: Sheet, n: globalThis.Node): Text[] {
  if (n.nodeType === 3) return sheet.done.has(n) ? [] : [n as Text];
  if (!(n instanceof Element) || sheet.lifted.has(n) || /^(SCRIPT|STYLE|TEMPLATE|svg)$/.test(n.tagName) || getComputedStyle(n).display === "none") return [];
  return [...n.childNodes].flatMap((k) => textsIn(sheet, k));
}

const LETTERS = new Intl.Segmenter("ko", { granularity: "grapheme" });
/** The last letter as a reader counts them: an emoji made of several codes is one. */
const lastLetter = (t: string): string => [...LETTERS.segment(t)].at(-1)?.segment ?? "";

/** Letters that are only an outline. */
export const hollow = (stroke: Color | null): Color | null => stroke && { ...stroke, a: 0 };

/** Text filled with a gradient has no colour of its own, so the middle of the gradient stands in. */
function inkOf(sheet: Sheet, el: Element, cs: CSSStyleDeclaration): Color | null {
  const opacity = sheet.opacity(el);
  const plain = color(cs.webkitTextFillColor || cs.color, opacity);
  if (plain) return plain;
  for (let p: Element | null = el; p && p !== sheet.scene; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (!/text/.test(s.webkitBackgroundClip ?? "") || s.backgroundImage === "none") continue;
    const under = color(s.backgroundColor, opacity); // a plain colour below the texture
    if (under) return under;
    const stops = s.backgroundImage.match(/(?:rgba?|oklch|color)\([^)]*\)/g) ?? [];
    if (stops.length) return stopColor(stops[Math.floor(stops.length / 2)], opacity);
  }
  return null;
}

/** Read the words of one paragraph, broken where the browser broke them. */
export function measureText(sheet: Sheet, nodes: Text[], block: Element): Measured | null {
  const bs = getComputedStyle(block);
  // Vertical writing is measured lying on its side: along the line = down the page, next line = to the left.
  const vertical = /^vertical/.test(bs.writingMode);
  const ltr = bs.writingMode === "vertical-lr";
  const F = sheet.frame;
  const span = (r: DOMRect): Span =>
    vertical
      ? { l: r.top - F.top, r: r.bottom - F.top, ...(ltr ? { t: r.left - F.left, b: r.right - F.left } : { t: F.left - r.right, b: F.left - r.left }) }
      : { l: r.left - F.left, r: r.right - F.left, t: r.top - F.top, b: r.bottom - F.top };

  type Line = { runs: Run[]; edge: Span | null; base: number; big: number; mid: number; seat?: Paragraph["seat"] };
  const fresh = (): Line => ({ runs: [], edge: null, base: 0, big: 0, mid: 0 });
  const lines: Line[] = [fresh()];
  let space: { width: number; style: Style | null } | null = null;
  let right = 0; // where the last word ended
  let tail = 0; // how wide its last letter is
  const next = () => {
    lines.push(fresh());
    space = null;
  };
  const justified = /justify/.test(bs.textAlign);
  // Words that an overflow:hidden ancestor hides are left out.
  const clip = sheet.clip(block, true);
  const chain = sheet.chain(block);
  const shown = (r: DOMRect) => {
    const [x, y] = sheet.move(chain, r.left - F.left + r.width / 2, r.top - F.top + r.height / 2);
    return !outside({ x, y, w: 0, h: 0 }, clip);
  };
  const cutBy = (r: DOMRect) => clip.length > 0 && [[r.left, r.top], [r.right, r.bottom]].some(([x, y]) => outside({ x: sheet.move(chain, x - F.left, y - F.top)[0], y: sheet.move(chain, x - F.left, y - F.top)[1], w: 0, h: 0 }, clip));

  for (const n of nodes) {
    const el = n.parentElement!;
    const cs = getComputedStyle(el);
    const strokeColor = parseFloat(cs.webkitTextStrokeWidth) > 0 ? color(cs.webkitTextStrokeColor, sheet.opacity(el)) : null;
    const stroke = strokeColor && { w: parseFloat(cs.webkitTextStrokeWidth), c: strokeColor };
    const c = inkOf(sheet, el, cs) ?? hollow(strokeColor);
    if (cs.visibility === "hidden" || !c) continue;
    const size = parseFloat(cs.fontSize);
    const shade = shadeOf(el, sheet.scene, sheet.opacity(el));
    const link = el.closest<HTMLAnchorElement>("a[href]")?.href.match(/^(?:https?|mailto|tel):.*/)?.[0];
    const preLine = cs.whiteSpace === "pre-line";
    const pre = /^(pre(?!-line)|break-spaces)/.test(cs.whiteSpace);
    const upper = cs.textTransform === "uppercase" ? (s: string) => s.toUpperCase() : cs.textTransform === "lowercase" ? (s: string) => s.toLowerCase() : (s: string) => s;
    const { rise } = buildOf(cs);
    const range = document.createRange();
    const rectsOf = (from: number, to: number) => {
      range.setStart(n, from);
      range.setEnd(n, to);
      return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    };
    for (const m of n.textContent!.matchAll(pre ? /[^\n]+|\n/g : preLine ? /\n|[^\S\n]+|\S+/g : /\S+|\s+/g)) {
      if (m[0] === "\n" && (pre || preLine)) {
        next();
        continue;
      }
      if (!pre && /^\s+$/.test(m[0]) && !m[0].includes("\u00a0")) {
        const [r] = rectsOf(m.index, m.index + m[0].length);
        space = { width: r ? span(r).r - span(r).l : 0, style: null };
        continue;
      }
      const rects = rectsOf(m.index, m.index + m[0].length);
      if (!rects.length) continue;
      const spans = rects.map(span);
      const wrapped = spans.length > 1 && Math.abs(spans[0].t - spans.at(-1)!.t) > size * 0.6;
      const pieces: [string, Span, number][] = [];
      if (wrapped || rects.some(cutBy)) {
        // Broken inside the word, or half behind an edge: letter by letter.
        let at = m.index;
        for (const letter of m[0]) {
          const [r] = rectsOf(at, (at += letter.length));
          if (r && shown(r)) pieces.push([letter, span(r), span(r).r - span(r).l]);
        }
      } else {
        const end = m.index + m[0].length;
        const [z] = rectsOf(end - lastLetter(m[0]).length, end).map(span);
        pieces.push([m[0], { ...spans[0], r: spans.at(-1)!.r }, z ? z.r - z.l : 0]);
      }
      for (const [word, r, letter] of pieces) {
        const mid = (r.t + r.b) / 2;
        const now = lines.at(-1)!;
        if (now.edge && mid - now.mid > Math.max(size, 8) * 0.55 && r.l < now.edge.r - 2) next();
        const line = lines.at(-1)!;
        const style = runStyle(cs, word, size, c);
        if (stroke) style.outline = stroke;
        if (link) style.link = link;
        if (shade) style.shadow = shade;
        const base = r.t + (r.b - r.t) * rise;
        if (line.big && size < line.big * 1.02 && Math.abs(line.base - base) > size * 0.12) style.baseline = Math.round(((line.base - base) / size) * 100);
        if (line.runs.length) {
          // Margins and padding between words have no counterpart in a text box; letter spacing carries them.
          const extra = r.l - right - (space?.width ?? 0);
          const wide = !justified && Math.abs(extra) > Math.max(0.7, size * 0.02) ? extra : 0;
          const last = line.runs.at(-1)!;
          if (space) {
            const both = <K extends "underline" | "strike" | "link">(key: K) => (last[key] === style[key] ? style[key] : undefined);
            push(line.runs, " ", { ...(last.size < size ? last : style), underline: !!both("underline"), strike: !!both("strike"), link: both("link"), baseline: 0, spacing: style.spacing + wide }, space.width + wide);
          }
          else if (wide) {
            const { t, w = 0, ...same } = last;
            const end = lastLetter(t);
            const head = t.slice(0, -end.length);
            if (head) Object.assign(last, { t: head, w: w - tail });
            else line.runs.pop();
            line.runs.push({ ...same, t: end, w: tail + wide, spacing: same.spacing + wide });
          }
        }
        push(line.runs, upper(word), style, r.r - r.l);
        space = null;
        right = r.r;
        tail = letter;
        line.edge = line.edge ? { t: Math.min(line.edge.t, r.t), b: Math.max(line.edge.b, r.b), l: Math.min(line.edge.l, r.l), r: Math.max(line.edge.r, r.r) } : r;
        if (size > line.big) Object.assign(line, { big: size, base, mid, seat: seatOf(cs, word, size) });
        else if (size === line.big && WIDE.test(word)) line.seat = seatOf(cs, word, size);
      }
    }
  }
  const good = lines.filter((l): l is Line & { edge: Span } => !!l.edge && l.runs.length > 0);
  if (!good.length) return null;
  const biggest = Math.max(...good.map((l) => l.big));
  const lineHeight = good.length > 1 ? (good.at(-1)!.mid - good[0].mid) / (good.length - 1) : parseFloat(bs.lineHeight) || biggest * 1.2;
  const l = Math.min(...good.map((g) => g.edge.l));
  const r = Math.max(...good.map((g) => g.edge.r));
  const top = good[0].mid - lineHeight / 2;
  const deep = lineHeight * good.length;
  const align = alignOf(bs);
  const box = !vertical ? { x: l, y: top, w: r - l, h: deep } : ltr ? { x: top, y: l, w: deep, h: r - l } : { x: -top - deep, y: l, w: deep, h: r - l };
  const para: Paragraph = { lines: good.map((g) => g.runs), lineHeight, align, before: 0 };
  if (!vertical) para.seat = { ...good.find((g) => g.big === biggest)!.seat! };
  // The first line starts further in (or out) than the rest: an indent, or words that follow a badge.
  const rest = good.slice(1).map((g) => g.edge.l);
  const indent = good[0].edge.l - Math.min(...rest);
  if (align === "l" && rest.length && Math.max(...rest) - Math.min(...rest) < 2 && Math.abs(indent) > 2) para.indent = indent;
  return { para, box };
}

/** One text box. */
export function addText(sheet: Sheet, nodes: Text[], block: Element, bullet?: Bullet): void {
  const t = measureText(sheet, nodes, block);
  if (!t) return;
  if (bullet && t.para.align === "l") {
    t.para.bullet = bullet;
    t.box.x -= bullet.indent;
    t.box.w += bullet.indent;
  }
  emitText(sheet, [t.para], t.box, block, block.closest("h1,h2,h3") !== null);
}

function emitText(sheet: Sheet, paras: Paragraph[], box: Rect, block: Element, heading: boolean): void {
  const c = sheet.chain(block);
  const k = sheet.zoom(c);
  const placed = sheet.place(c, box);
  if (k !== 1)
    for (const p of paras) {
      p.lineHeight *= k;
      p.before *= k;
      if (p.indent) p.indent *= k;
      if (p.seat) p.seat.level *= k;
      if (p.bullet) p.bullet.indent *= k;
      for (const r of p.lines.flat()) {
        r.size *= k;
        r.spacing *= k;
        r.w! *= k;
        if (r.shadow) r.shadow = { ...r.shadow, x: r.shadow.x * k, y: r.shadow.y * k, blur: r.shadow.blur * k };
        if (r.outline) r.outline = { ...r.outline, w: r.outline.w * k };
      }
    }
  const name = paras.flatMap((p) => p.lines.flat()).map((r) => r.t).join("").slice(0, 60);
  const style = getComputedStyle(block);
  sheet.out.push({ k: "text", name, ...placed, paras, heading, ...(/^vertical/.test(style.writingMode) ? { vertical: style.textOrientation === "upright" ? "upright" : "mixed" } : {}) });
}

/** The sign in front of a list item, as the browser draws it. */
export function bulletOf(sheet: Sheet, li: Element): Bullet | null {
  const cs = getComputedStyle(li);
  if (cs.display !== "list-item" || cs.listStyleType === "none" || cs.listStyleImage !== "none") return null;
  const type = cs.listStyleType;
  const size = parseFloat(cs.fontSize);
  const ink = color(getComputedStyle(li, "::marker").color, sheet.opacity(li)) ?? { hex: "000000", a: 1 };
  const indent = Math.max(size * 0.9, 14);
  if (/decimal|alpha|latin|roman/.test(type)) {
    const items = [...(li.parentElement?.children ?? [])].filter((e) => e.tagName === "LI");
    const start = (li.parentElement as HTMLOListElement)?.start ?? 1;
    return { mark: type, number: (li as HTMLLIElement).value || start + items.indexOf(li as HTMLElement), color: ink, indent: indent * 1.3 };
  }
  return { mark: type.match(/^"(.*)"$/)?.[1]?.trim() || ({ disc: "•", circle: "◦", square: "▪" }[type] ?? "•"), color: ink, indent };
}

/** "li::before { content: –; position: absolute }" is a bullet in all but name. */
function drawnBullet(sheet: Sheet, li: Element, textLeft: number): Bullet | null {
  const lead = li.firstElementChild;
  if (lead?.tagName !== "X-PSEUDO" || !sheet.lifted.has(lead)) return null;
  const mark = lead.textContent!.trim();
  const cs = getComputedStyle(lead);
  if (!mark || [...mark].length > 2 || hasPaint(cs) || sheet.turns.has(lead)) return null;
  const range = document.createRange();
  range.selectNodeContents(lead);
  const indent = textLeft - sheet.local(range.getBoundingClientRect()).x;
  const ink = color(cs.color, sheet.opacity(lead));
  return ink && indent > 4 && indent < 90 && Math.abs(parseFloat(cs.fontSize) - parseFloat(getComputedStyle(li).fontSize)) < 3 ? { mark, color: ink, indent } : null;
}

/**
 * A plain <ul> or <ol> -> one text box with real bullets, which is what people want to edit.
 * False when the items hold more than words; they are then drawn one by one.
 */
export function addList(sheet: Sheet, list: HTMLElement, wordsOf: (el: Element) => Text[] | null): boolean {
  const items = [...list.children] as HTMLElement[];
  if (!items.length || /flex|grid/.test(getComputedStyle(list).display) && getComputedStyle(list).flexDirection !== "column") return false;
  const made: (Measured & { lead?: Element })[] = [];
  for (const li of items) {
    const cs = getComputedStyle(li);
    if (li.tagName !== "LI" || sheet.lifted.has(li) || hasPaint(cs) || !/^(list-item|block)$/.test(cs.display)) return false;
    const texts = wordsOf(li);
    const t = texts && measureText(sheet, texts, li);
    if (!t || t.para.align !== "l" || t.para.indent) return false;
    const drawn = drawnBullet(sheet, li, t.box.x);
    const bullet = drawn ?? bulletOf(sheet, li);
    if (bullet) t.para.bullet = bullet;
    made.push({ ...t, lead: drawn ? li.firstElementChild! : undefined });
  }
  const left = Math.min(...made.map((m) => m.box.x));
  if (made.some((m) => Math.abs(m.box.x - left) > 1.5)) return false; // several columns, or nested indents
  for (let i = 1; i < made.length; i++) {
    const gap = made[i].box.y - made[i - 1].box.y - made[i - 1].box.h;
    if (gap < -1) return false;
    made[i].para.before = Math.max(0, gap);
  }
  const indent = Math.max(0, ...made.map((m) => m.para.bullet?.indent ?? 0));
  for (const m of made) if (m.para.bullet) m.para.bullet.indent = indent;
  for (const m of made) if (m.lead) sheet.done.add(m.lead);
  const last = made.at(-1)!;
  const right = Math.max(...made.map((m) => m.box.x + m.box.w));
  emitText(sheet, made.map((m) => m.para), { x: left - indent, y: made[0].box.y, w: right - left + indent, h: last.box.y + last.box.h - made[0].box.y }, list, false);
  return true;
}
