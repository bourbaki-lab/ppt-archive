import type { Align, Arrow, GroupNode, Line, Node, Paint, Paragraph, Run, Seg, ShapeNode, Stop, TextNode, Tie } from "../types.ts";
import { THIN, TIPS, WIDE } from "../habits.ts";
import { seatOf } from "./fonts.ts";
import { join } from "./join.ts";
import { bounds, clipFill, clipStroke, cutsOf, ellipsePath, isHair, mapPath, outside, parsePath, planesOf, rectPath, type Clip } from "./path.ts";
import { nameOf, type Chain, type Rect, type Sheet } from "./sheet.ts";
import { color, effectOf, fitStops, stopColor } from "./style.ts";
import { hollow, push, runStyle } from "./text.ts";

const DRAWN = "path,rect,circle,ellipse,line,polyline,polygon";
const HIDDEN = "defs,symbol,clipPath,mask,pattern,marker,linearGradient,radialGradient,filter";
const PICTURE = "image,foreignObject";

/** An <svg> becomes one group of native shapes; its words become text boxes on top. `ground` paints its own border and background. */
export function addSvg(sheet: Sheet, el: SVGSVGElement, ground: () => void): void {
  const c = sheet.chain(el);
  const window = sheet.clip(el, true);
  const texts: { t: SVGTextElement; clip: Clip }[] = [];
  const wordsOf = (e: Element, clip: Clip) => {
    if (e.tagName === "text") texts.push({ t: e as SVGTextElement, clip });
    for (const t of e.querySelectorAll<SVGTextElement>("text")) if (!t.closest(HIDDEN)) texts.push({ t, clip });
  };
  // Blending mixes with whatever lies underneath, so such a drawing is photographed whole.
  const blended = [...el.querySelectorAll("*")].some((e) => getComputedStyle(e).mixBlendMode !== "normal" && !e.closest(HIDDEN));
  const why = effectOf(el) ?? (blended ? "색 섞기" : null);
  const kids: Node[] = [];
  if (why || sheet.wordsOnly) {
    if (!sheet.wordsOnly) sheet.photo(el, why!, sheet.out, { spread: spreadOf(el, why!) });
    wordsOf(el, window);
  } else {
    ground();
    const visit = (e: Element, clip: Clip) => {
      if (e.matches(HIDDEN) || /^(title|desc|style|script|metadata)$/.test(e.tagName) || getComputedStyle(e).display === "none") return;
      if (e.tagName === "text" && !e.querySelector("textPath")) return void texts.push({ t: e as SVGTextElement, clip });
      const effect = e.matches(PICTURE) || e.tagName === "text" ? "그림" : effectOf(e);
      if (effect || (e.matches(DRAWN) && !addShape(sheet, e as SVGGraphicsElement, c, clip, kids))) {
        sheet.photo(e, effect ?? "무늬", kids, { spread: spreadOf(e, effect ?? "무늬"), words: effect === "그림" });
        if (effect !== "그림") wordsOf(e, clip);
        return;
      }
      const inside = [...clip, ...frameOf(sheet, e, c)];
      for (const k of e.children) visit(k, inside);
    };
    for (const k of el.children) visit(k, window);
    if (kids.length === 1) sheet.out.push(kids[0].k === "shape" ? Object.assign(kids[0], { name: nameOf(el) }) : kids[0]);
    else if (kids.length) sheet.out.push({ k: "group", name: nameOf(el), kids } satisfies GroupNode);
  }
  const start = sheet.out.length;
  for (const { t, clip } of texts) addSvgText(sheet, t, c, clip);
  sheet.out.push(...fillBoxes(sheet, kids, sheet.out.splice(start) as TextNode[]));
}

/** Where the points of a drawing's own coordinates land on the slide. */
function landing(sheet: Sheet, el: Element, c: Chain): { m: DOMMatrix; toSlide(x: number, y: number): [number, number] } | null {
  const m = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
  const { left, top } = sheet.frame;
  return m && { m, toSlide: (x, y) => sheet.move(c, m.a * x + m.c * y + m.e - left, m.b * x + m.d * y + m.f - top) };
}

/** The frame that a drawing inside the drawing is seen through: an <svg> of its own, or the <symbol> a <use> pointed to. */
function frameOf(sheet: Sheet, el: Element, c: Chain): Clip {
  let at = (el as SVGElement).dataset.frame?.split(" ").map(Number);
  if (el instanceof SVGSVGElement && getComputedStyle(el).overflow !== "visible") at = [el.x, el.y, el.width, el.height].map((v) => v.baseVal.value);
  const land = at && landing(sheet, el.parentElement!, c);
  if (!at || !land) return [];
  const [x, y, w, h] = at;
  return planesOf([land.toSlide(x, y), land.toSlide(x + w, y), land.toSlide(x + w, y + h), land.toSlide(x, y + h)]);
}

/** Words in the middle of a box or a circle go into it. Returns the words that stay on their own. */
function fillBoxes(sheet: Sheet, kids: Node[], words: TextNode[]): TextNode[] {
  const inside = new Map<Node, TextNode[]>();
  for (const t of words) {
    const under = kids.findLast((k) => k.k !== "group" && k.x < t.x + t.w && t.x < k.x + k.w && k.y < t.y + t.h && t.y < k.y + k.h);
    if (under) inside.set(under, [...(inside.get(under) ?? []), t]);
  }
  const gone = new Set<TextNode>();
  for (const [box, own] of inside)
    if (box.k === "shape" && box.fill && join(box, own.toSorted((a, b) => a.y - b.y), !box.key)) {
      own.forEach((t) => gone.add(t));
      sheet.from.set(box, sheet.from.get(own[0])!);
    }
  return words.filter((t) => !gone.has(t));
}

/** How far a drawing reaches beyond its bounding box, which leaves out strokes and blur. */
function spreadOf(el: Element, why: string): number {
  const widest = Math.max(0, ...[el, ...el.querySelectorAll(DRAWN)].map((e) => (getComputedStyle(e).stroke === "none" ? 0 : parseFloat(getComputedStyle(e).strokeWidth) || 0)));
  const m = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
  return (widest / 2) * (m ? Math.hypot(m.a, m.b) : 1) + (why === "필터" ? 40 : 0);
}

type Colouring = (shape: Rect) => Paint | null;
/** The paint of an SVG shape. Null: nothing. "photo": patterns and the like. */
function paintOf(css: string, opacity: number, el: SVGGraphicsElement, toSlide: (x: number, y: number) => [number, number]): Colouring | null | "photo" {
  const id = css.match(/url\(["']?#([^"')]+)/)?.[1];
  if (!id) {
    const c = color(css, opacity);
    return c && (() => ({ solid: c }));
  }
  const g = document.getElementById(id);
  if (!g || !/Gradient$/.test(g.tagName)) return "photo";
  // A gradient may borrow stops and settings from another one.
  const family: Element[] = [g];
  for (let next = g; family.length < 5; ) {
    const linked = document.getElementById((next.getAttribute("href") ?? next.getAttribute("xlink:href") ?? "").slice(1));
    if (!linked) break;
    family.push((next = linked));
  }
  const stops: Stop[] = [...(family.find((e) => e.querySelector("stop"))?.querySelectorAll("stop") ?? [])].map((s) => {
    const cs = getComputedStyle(s);
    const at = (s.getAttribute("offset") ?? "0").trim();
    return { at: at.endsWith("%") ? parseFloat(at) / 100 : +at, c: stopColor(cs.stopColor, +cs.stopOpacity * opacity) };
  });
  if (stops.length < 2) return stops[0] ? () => ({ solid: stops[0].c }) : null;
  const attr = (name: string) => family.find((e) => e.hasAttribute(name))?.getAttribute(name) ?? null;
  const n = (name: string, d: number) => {
    const v = attr(name)?.trim() ?? null;
    return v === null ? d : v.endsWith("%") ? parseFloat(v) / 100 : +v;
  };
  // Where the gradient's own coordinates land on the slide.
  const own = new DOMMatrix();
  if (attr("gradientUnits") !== "userSpaceOnUse") {
    const b = el.getBBox();
    own.translateSelf(b.x, b.y).scaleSelf(b.width || 1, b.height || 1);
  }
  const list = (family.find((e) => e.hasAttribute("gradientTransform")) as SVGGradientElement | undefined)?.gradientTransform.baseVal;
  for (let i = 0; list && i < list.numberOfItems; i++) own.multiplySelf(DOMMatrix.fromMatrix(list.getItem(i).matrix));
  const at = (x: number, y: number) => {
    const p = own.transformPoint(new DOMPoint(x, y));
    return toSlide(p.x, p.y);
  };
  if (g.tagName === "radialGradient") {
    const [cx, cy, r] = [n("cx", 0.5), n("cy", 0.5), n("r", 0.5)];
    const [x, y] = at(cx, cy);
    const reach = Math.sqrt(Math.hypot(at(cx + r, cy)[0] - x, at(cx + r, cy)[1] - y) * Math.hypot(at(cx, cy + r)[0] - x, at(cx, cy + r)[1] - y));
    return (b) => {
      const far = Math.hypot(Math.max(x - b.x, b.x + b.w - x), Math.max(y - b.y, b.y + b.h - y)) || 1;
      return { center: { x: (x - b.x) / (b.w || 1), y: (y - b.y) / (b.h || 1) }, stops: fitStops(stops, (s) => (s * reach) / far) };
    };
  }
  const [x1, y1, x2, y2] = [n("x1", 0), n("y1", 0), n("x2", 1), n("y2", 0)];
  const [dx, dy] = [x2 - x1, y2 - y1];
  if (!dx && !dy) return () => ({ solid: stops.at(-1)!.c });
  // Equal colours lie along the direction (-dy, dx) of the gradient's own space; the slope runs square to that.
  const [p, along] = [at(x1, y1), at(x1 - dy, y1 + dx)];
  const end = at(x2, y2);
  let [nx, ny] = [along[1] - p[1], p[0] - along[0]];
  const len = Math.hypot(nx, ny) || 1;
  [nx, ny] = [nx / len, ny / len];
  let run = (end[0] - p[0]) * nx + (end[1] - p[1]) * ny;
  if (run < 0) [nx, ny, run] = [-nx, -ny, -run];
  return (b) => {
    const half = (Math.abs(b.w * nx) + Math.abs(b.h * ny)) / 2 || 1;
    const middle = (b.x + b.w / 2) * nx + (b.y + b.h / 2) * ny;
    const start = p[0] * nx + p[1] * ny;
    return { angle: (Math.atan2(ny, nx) * 180) / Math.PI, stops: fitStops(stops, (s) => (start + s * run - middle + half) / (2 * half)) };
  };
}

function outline(el: SVGGraphicsElement, cs: CSSStyleDeclaration): Seg[] {
  const at = (name: string): number => {
    const v = (el as unknown as Record<string, SVGAnimatedLength | undefined>)[name]?.baseVal?.value;
    return v ?? (parseFloat(cs.getPropertyValue(name)) || +(el.getAttribute(name) ?? 0) || 0);
  };
  switch (el.tagName) {
    case "path":
      return parsePath(el.getAttribute("d") ?? "");
    case "circle":
      return ellipsePath(at("cx"), at("cy"), at("r"), at("r"));
    case "ellipse":
      return ellipsePath(at("cx"), at("cy"), at("rx"), at("ry"));
    case "line":
      return [["M", at("x1"), at("y1")], ["L", at("x2"), at("y2")]];
    case "rect": {
      const w = at("width");
      const h = at("height");
      if (!w || !h) return [];
      const rx = Math.min(at("rx") || at("ry"), w / 2);
      const ry = Math.min(at("ry") || rx, h / 2);
      return rectPath(at("x"), at("y"), w, h, [[rx, ry], [rx, ry], [rx, ry], [rx, ry]]);
    }
    default: {
      const p = (el.getAttribute("points") ?? "").match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
      const seg: Seg[] = [];
      for (let i = 0; i + 1 < p.length; i += 2) seg.push([i ? "L" : "M", p[i], p[i + 1]]);
      if (el.tagName === "polygon" && seg.length) seg.push(["Z"]);
      return seg;
    }
  }
}

function arrow(cs: CSSStyleDeclaration, side: "marker-start" | "marker-end", el: Element): Arrow | undefined {
  const id = cs.getPropertyValue(side).match(/#([^"')]+)/)?.[1];
  const marker = id ? document.getElementById(id) : null;
  if (!marker) return undefined;
  const pen = parseFloat(getComputedStyle(el).strokeWidth) || 1;
  const size = +(marker.getAttribute("markerWidth") ?? 3) * (marker.getAttribute("markerUnits") === "userSpaceOnUse" ? 1 : pen);
  const off = (k: Arrow["size"]) => Math.abs(TIPS[k] * Math.max(pen, THIN) - size);
  return { shape: marker.querySelector("circle,ellipse") ? "oval" : "triangle", size: (["sm", "med", "lg"] as const).toSorted((a, b) => off(a) - off(b))[0] };
}

/** False when only a photograph would do. */
function addShape(sheet: Sheet, el: SVGGraphicsElement, c: Chain, clip: Clip, into: Node[]): boolean {
  const cs = getComputedStyle(el);
  if (cs.visibility === "hidden") return true;
  const land = landing(sheet, el, c);
  if (!land) return true;
  const { m, toSlide } = land;
  const opacity = sheet.opacity(el);
  const inside = paintOf(cs.fill, +cs.fillOpacity * opacity, el, toSlide);
  const edge = paintOf(cs.stroke, +cs.strokeOpacity * opacity, el, toSlide);
  if (inside === "photo" || edge === "photo") return false;
  const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) * sheet.zoom(c);
  const width = parseFloat(cs.strokeWidth) * scale;
  const lined = edge && width > 0.05;
  if (!inside && !lined) return true;
  const pts = mapPath(outline(el, cs), toSlide);
  if (!pts.length) return true;
  const b = bounds(pts);
  const fill = (!isHair(pts) && inside?.(b)) || null;
  if (!fill && !lined) return true;
  const pen = lined ? edge(b) : null;
  const line: Line | null = pen && {
    ...pen,
    w: width,
    dash: cs.strokeDasharray === "none" ? null : cs.strokeDasharray.split(/[ ,]+/).map((v) => parseFloat(v) * scale),
    cap: cs.strokeLinecap,
    join: cs.strokeLinejoin,
    head: arrow(cs, "marker-start", el),
    tail: arrow(cs, "marker-end", el),
  };
  const make = (seg: Seg[], f: Paint | null, l: Line | null, geom: ShapeNode["geom"] = "path", more: Partial<ShapeNode> = {}): void => {
    if (seg.length) into.push({ k: "shape", name: el.getAttribute("aria-label") ?? el.tagName, geom, ...bounds(seg), rot: 0, pts: geom === "path" ? round(seg) : undefined, fill: f, line: l, ...more });
  };
  const wide = { x: b.x - width / 2, y: b.y - width / 2, w: b.w + width, h: b.h + width };
  if (outside(wide, clip)) return true;
  const cuts = cutsOf(line ? wide : b, clip);
  if (cuts.length) {
    if (fill) make(clipFill(pts, cuts), fill, null);
    if (line) make(clipStroke(pts, cuts), null, { ...line, cap: "butt" }); // a rounded end would reach past the edge
    return true;
  }
  const level = Math.abs(m.b) + Math.abs(m.c) < 1e-6 && !c.length;
  // Corners: null when they are not the same all round, as PowerPoint needs them.
  const [rx, ry] = ["rx", "ry"].map((v) => parseFloat(cs.getPropertyValue(v)) || 0);
  const corner = el.tagName !== "rect" || (rx && ry && Math.abs(rx * m.a - ry * m.d) > 0.3) ? null : (rx || ry) * scale;
  // "Stroke first, then fill" has no switch in PowerPoint, so the two are drawn one after the other.
  if (fill && line && /^(stroke|markers)/.test(cs.paintOrder)) {
    make(pts, null, line);
    make(pts, fill, null);
  } else {
    const own = level ? partOf(el, scale) : {};
    const geom = own.geom ?? (!level ? "path" : /^(circle|ellipse)$/.test(el.tagName) ? "ellipse" : corner === null ? "path" : corner ? "roundRect" : "rect");
    make(pts, fill, line, geom, { ...(corner && geom === "roundRect" ? { r: Math.min(corner, b.w / 2, b.h / 2) } : {}), ...own });
  }
  return true;
}

/** What a diagram says about its own parts: which box this is, which of PowerPoint's shapes it is, what a line ties together. */
function partOf(el: SVGGraphicsElement, scale: number): Partial<ShapeNode> {
  const { node, shape, wire, from, to } = el.dataset;
  const tie = (text: string): Tie => {
    const [key, side] = text.split(" ");
    return { key, side: side as Tie["side"] };
  };
  if (wire && from && to) return { name: "연결선", wire: { form: wire.split(" ")[0], flat: wire.split(" ")[1] === "h", from: tie(from), to: tie(to) } };
  if (!node) return {};
  const [geom, slant] = shape?.split(" ") ?? [];
  return { key: node, ...(geom ? { geom: geom as ShapeNode["geom"] } : {}), ...(slant ? { slant: +slant * scale } : {}) };
}
export const round = (seg: Seg[]) => seg.map((s) => s.map((v) => (typeof v === "number" ? +v.toFixed(2) : v)) as Seg);

type Row = { runs: Run[]; l: number; r: number; t: number; b: number; size: number; seat: NonNullable<Paragraph["seat"]> };

/** The rows of a <text>. Rows that share an edge and a steady distance go into one text box. */
function addSvgText(sheet: Sheet, t: SVGTextElement, c: Chain, clip: Clip): void {
  const m = t.getScreenCTM();
  if (!m) return;
  const angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;
  const scale = Math.hypot(m.a, m.b);
  const rows: Row[] = [];
  const walk = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text; n; n = walk.nextNode() as Text) {
    const words = n.textContent!.replace(/\s+/g, " ");
    if (!words.trim()) continue;
    const el = n.parentElement as Element;
    const cs = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = sheet.local(range.getBoundingClientRect());
    const wide = Math.abs(angle) > 0.5 ? (el as SVGTextContentElement).getComputedTextLength() * scale : r.w;
    const opacity = sheet.opacity(el);
    const strokeWidth = parseFloat(cs.strokeWidth) * scale;
    const stroke = strokeWidth > 0.1 ? color(cs.stroke, +cs.strokeOpacity * opacity) : null;
    const ink = color(cs.fill, +cs.fillOpacity * opacity) ?? (/url/.test(cs.fill) ? middleOf(cs.fill, opacity) : null) ?? hollow(stroke);
    if (!ink || !r.w || cs.visibility === "hidden") continue;
    const size = parseFloat(cs.fontSize) * scale;
    const style = runStyle(cs, words, size, ink, scale);
    if (stroke && (!ink.a || !/^stroke/.test(cs.paintOrder))) style.outline = { w: strokeWidth, c: stroke };
    const seat = seatOf(cs, words, size);
    const last = rows.at(-1);
    const mid = r.y + r.h / 2;
    if (last && Math.abs((last.t + last.b) / 2 - mid) < Math.max(size, last.size) * 0.5 && r.x - last.r < size * 0.6) {
      push(last.runs, words, style, wide);
      Object.assign(last, { l: Math.min(last.l, r.x), r: Math.max(last.r, r.x + r.w), t: Math.min(last.t, r.y), b: Math.max(last.b, r.y + r.h), size: Math.max(last.size, size), seat: size > last.size || (size === last.size && WIDE.test(words)) ? seat : last.seat });
    } else rows.push({ runs: [{ t: words, ...style, w: wide }], l: r.x, r: r.x + r.w, t: r.y, b: r.y + r.h, size, seat });
  }
  for (const row of rows) {
    row.runs[0].t = row.runs[0].t.trimStart();
    row.runs.at(-1)!.t = row.runs.at(-1)!.t.trimEnd();
  }
  const anchor = getComputedStyle(t).textAnchor;
  const align: Align = anchor === "middle" ? "ctr" : anchor === "end" ? "r" : "l";
  const key = (r: Row) => (align === "l" ? r.l : align === "r" ? r.r : (r.l + r.r) / 2);
  const mid = (r: Row) => (r.t + r.b) / 2;
  const blocks: Row[][] = [];
  for (const row of rows) {
    const block = blocks.at(-1);
    const last = block?.at(-1);
    const step = last ? mid(row) - mid(last) : 0;
    const steady = !block || block.length < 2 || Math.abs(step - (mid(block[1]) - mid(block[0]))) < 1.5;
    if (last && Math.abs(angle) < 0.5 && Math.abs(key(row) - key(last)) < 1.5 && step > row.size * 0.8 && step < row.size * 2.2 && steady) block!.push(row);
    else blocks.push([row]);
  }
  const k = sheet.zoom(c);
  for (const block of blocks) {
    const size = Math.max(...block.map((r) => r.size));
    const pitch = block.length > 1 ? (mid(block.at(-1)!) - mid(block[0])) / (block.length - 1) : size * 1.2;
    const [l, r] = [Math.min(...block.map((q) => q.l)), Math.max(...block.map((q) => q.r))];
    const w = Math.abs(angle) > 0.5 ? t.getBBox().width * scale : r - l;
    const box = { x: (l + r) / 2 - w / 2, y: mid(block[0]) - pitch / 2, w, h: pitch * block.length };
    const placed = sheet.place(c, box);
    if (outside(placed, clip)) continue;
    const lines = block.map((q) => q.runs.map((run) => ({ ...run, size: run.size * k, spacing: run.spacing * k, w: run.w! * k })));
    const { level, ...stand } = block.find((q) => q.size === size)!.seat;
    const para: Paragraph = { lines, lineHeight: pitch * k, align, before: 0, seat: { level: level * k, ...stand } };
    const text: TextNode = { k: "text", name: lines.flat().map((q) => q.t).join("").slice(0, 60), ...placed, rot: placed.rot + angle, paras: [para], heading: false };
    sheet.from.set(text, t);
    sheet.out.push(text);
  }
}

/** Words filled with a gradient get its middle colour. */
function middleOf(css: string, opacity: number) {
  const stops = document.getElementById(css.match(/#([^"')]+)/)?.[1] ?? "")?.querySelectorAll("stop");
  return stops?.length ? stopColor(getComputedStyle(stops[Math.floor(stops.length / 2)]).stopColor, opacity) : null;
}
