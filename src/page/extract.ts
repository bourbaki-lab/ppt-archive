import { parseChart } from "../chart/spec.ts";
import { layoutChart } from "../chart/svg.ts";
import type { Edge, Line, Paint, Seg, ShapeNode, SlideData, TextNode } from "../types.ts";
import { facesFor } from "./fonts.ts";
import { join } from "./join.ts";
import { bounds, clipFill, clipStroke, cutsOf, mapPath, outside, rectPath } from "./path.ts";
import { expandUse, liftTransforms, realisePseudo } from "./prepare.ts";
import { cut, nameOf, Sheet, titleOf, upright, type Rect } from "./sheet.ts";
import { describe } from "./spoken.ts";
import { color, cssGradient, EDGES, edgeOf, effectOf, fitStops, hasPaint, radiiOf } from "./style.ts";
import { addSvg, round } from "./svg.ts";
import { addTable } from "./table.ts";
import { addList, addText, bulletOf, textsIn } from "./text.ts";

/** Read one laid-out slide and return drawing instructions a .pptx can hold natively. */
export function extractSlide(index: number): SlideData {
  const scene = document.querySelectorAll<HTMLElement>(".deck > .scene")[index];
  const asides = [...scene.querySelectorAll<HTMLElement>("aside.notes")];
  const notes = asides.map((n) => n.innerText || n.textContent || "").join("\n").split("\n").map((l) => l.trim()).join("\n").trim();
  asides.forEach((n) => n.remove());

  realisePseudo(scene);
  expandUse(scene);
  const { turns, restore } = liftTransforms(scene);
  const sheet = new Sheet(scene, index, turns);
  const bg = paintGround(sheet);
  paintContext(sheet, scene);
  restore();
  sheet.framePhotos();
  describe(sheet);
  return { bg, label: scene.getAttribute("aria-label") ?? "", title: titleOf(scene), notes, nodes: sheet.out, ...(scene.dataset.hidden !== undefined && { hidden: true }) };
}

/** Why the texture behind a whole slide was photographed. Everything drawn on it can still be edited. */
const GROUND = "바탕 무늬";

/** What lies behind the slide: its own background, or what shows through it from the deck and the page. */
function paintGround(sheet: Sheet): Paint {
  const { width: w, height: h } = sheet.frame;
  const layers: { el: HTMLElement; fill: Paint | "photo" }[] = [];
  for (let el: HTMLElement | null = sheet.scene; el; el = el.parentElement) {
    const fill = fillOf(sheet, el, w, h);
    if (fill) layers.unshift({ el, fill });
    if (fill && (color(getComputedStyle(el).backgroundColor)?.a ?? 0) > 0.99) break;
  }
  const first = layers[0]?.fill;
  const base = first && first !== "photo" ? first : { solid: (layers[0] && color(getComputedStyle(layers[0].el).backgroundColor)) || { hex: "FFFFFF", a: 1 } };
  for (const { el, fill } of layers) {
    if (fill === "photo") sheet.photo(el, GROUND, sheet.out, { shell: true });
    else if (fill !== base) sheet.out.push({ k: "shape", name: "배경", geom: "rect", x: 0, y: 0, w, h, rot: 0, fill, line: null });
  }
  return base;
}

// ---- paint order: stacking contexts, as in CSS 2.1 appendix E ------------------------------------------

type Role = { lifted: boolean; context: boolean; z: number };
function roleOf(sheet: Sheet, el: Element, parent: CSSStyleDeclaration): Role {
  const s = getComputedStyle(el);
  const placed = s.position !== "static";
  const z = parseInt(s.zIndex);
  const layered = !isNaN(z) && (placed || /flex|grid/.test(parent.display));
  const context = layered || +s.opacity < 1 || sheet.turns.has(el) || !!effectOf(el) || s.isolation === "isolate" || /fixed|sticky/.test(s.position);
  // A shifted, faded or glowing word inside a sentence stays in its sentence.
  const word = /^inline$/.test(s.display) && !/absolute|fixed/.test(s.position) && !layered && !sheet.turns.has(el) && !(effectOf(el) && moreThanWords(el));
  return { lifted: (placed || context) && !word, context: context && !word, z: layered ? z : 0 };
}

type Layer = Role & { el: Element };
/** Everything inside `root` that this stacking context paints by itself, in document order. */
function layersIn(sheet: Sheet, root: Element): Layer[] {
  const found: Layer[] = [];
  const visit = (el: Element) => {
    const parent = getComputedStyle(el);
    if (parent.display === "none" || el instanceof SVGElement || (el as HTMLElement).dataset.chart) return;
    for (const k of el.children) {
      const role = roleOf(sheet, k, parent);
      if (role.lifted) {
        sheet.lifted.add(k);
        found.push({ ...role, el: k });
      }
      if (!role.context) visit(k);
    }
  };
  visit(root);
  return found;
}

function paintContext(sheet: Sheet, el: Element): void {
  // The effect covers everything inside, so everything inside goes into the picture, except the words.
  const effect = el instanceof HTMLElement && !sheet.wordsOnly ? effectOf(el) : null;
  const pictured = effect !== null && moreThanWords(el);
  if (pictured) {
    sheet.photo(el, effect, sheet.out, { spread: effect === "필터" ? 40 : 0 });
    sheet.wordsOnly++;
  }
  const layers = layersIn(sheet, el);
  const paint = (l: Layer) => (l.context ? paintContext(sheet, l.el) : paintElement(sheet, l.el));
  const below = layers.filter((l) => l.z < 0).sort((a, b) => a.z - b.z);
  paintElement(sheet, el, () => below.forEach(paint));
  layers.filter((l) => l.z === 0).forEach(paint);
  layers.filter((l) => l.z > 0).sort((a, b) => a.z - b.z).forEach(paint);
  if (pictured) sheet.wordsOnly--;
}

/** False when nothing but words is painted inside: then there is nothing to photograph. */
const moreThanWords = (el: Element): boolean =>
  [el, ...el.querySelectorAll("*")].some((e) => {
    if (/^(svg|img|canvas|video|iframe|object|embed|math)$/i.test(e.tagName)) return true;
    const s = getComputedStyle(e);
    return s.boxShadow !== "none" || (hasPaint(s) && !/text/.test(s.webkitBackgroundClip ?? ""));
  });

function paintElement(sheet: Sheet, el: Element, between?: () => void): void {
  const start = sheet.out.length;
  paintParts(sheet, el, between);
  for (const n of sheet.out.slice(start)) if (!sheet.from.has(n)) sheet.from.set(n, el);
}

/** The element's own box, then what flows inside it. Layers inside are left to their stacking context. */
function paintParts(sheet: Sheet, el: Element, between?: () => void): void {
  const cs = getComputedStyle(el);
  if (sheet.done.has(el) || cs.display === "none" || /^(SCRIPT|STYLE|TEMPLATE)$/.test(el.tagName)) return;
  if (el instanceof SVGSVGElement) return addSvg(sheet, el, () => addBox(sheet, el));
  if (el === sheet.scene) {
    between?.();
    return paintInside(sheet, sheet.scene);
  }
  const h = el as HTMLElement;
  if (h.dataset.chart) return addChart(sheet, h);
  if (h instanceof HTMLImageElement) return addImage(sheet, h);
  if (/^(CANVAS|VIDEO|IFRAME|OBJECT|EMBED|math)$/.test(h.tagName)) {
    if (!sheet.wordsOnly) sheet.photo(h, "그림", sheet.out, { words: true });
    return;
  }
  if (h instanceof HTMLTableElement) {
    const busy = addTable(sheet, h, (e, w, t) => fillOf(sheet, e, w, t));
    if (busy) {
      if (h.caption) paintElement(sheet, h.caption);
      for (const c of busy) paintInside(sheet, c);
      return;
    }
  }
  const start = sheet.out.length;
  addBox(sheet, h);
  const first = sheet.out.length;
  between?.();
  if (/^[UO]L$/.test(h.tagName) && addList(sheet, h, (li) => wordsOf(sheet, li))) return;
  paintInside(sheet, h);
  const box = sheet.out[start];
  if (first === start + 1 && box.k === "shape" && join(box, sheet.out.slice(first) as TextNode[])) sheet.out.length = first;
}

function paintInside(sheet: Sheet, h: HTMLElement): void {
  const flows = !/flex|grid/.test(getComputedStyle(h).display);
  const kids = [...h.childNodes].filter((n) => (n.nodeType === 1 || n.nodeType === 3) && !sheet.lifted.has(n as Element) && !sheet.done.has(n));
  let bullet = h.tagName === "LI" ? (bulletOf(sheet, h) ?? undefined) : undefined;
  let words: Text[] = [];
  const flush = () => {
    if (words.some((t) => t.textContent!.trim())) {
      addText(sheet, words, h, bullet);
      bullet = undefined;
    }
    words = [];
  };
  for (const n of kids) {
    if (n.nodeName === "BR") continue;
    if (n.nodeType === 3 || (flows && isInline(sheet, n as Element))) {
      if (n instanceof HTMLElement) for (const e of [n, ...n.querySelectorAll<HTMLElement>("*")]) if (hasPaint(getComputedStyle(e))) addBox(sheet, e, true);
      words.push(...textsIn(sheet, n));
      if (!flows) flush();
    } else {
      flush();
      paintElement(sheet, n as Element);
    }
  }
  flush();
}

/** Part of a sentence, as opposed to a block, a badge or a picture. */
function isInline(sheet: Sheet, el: Element): boolean {
  if (!(el instanceof HTMLElement) || sheet.lifted.has(el) || /^(IMG|CANVAS|VIDEO|IFRAME)$/.test(el.tagName) || el.dataset.chart || el.querySelector("svg,img,canvas,video,[data-chart]")) return false;
  const s = getComputedStyle(el);
  if (/^(inline|contents|ruby)$/.test(s.display)) return [...el.children].every((k) => k.tagName === "BR" || sheet.lifted.has(k) || isInline(sheet, k));
  // <span style="display:inline-block"> is mostly used to keep words together.
  return s.display === "inline-block" && !hasPaint(s) && el.getBoundingClientRect().height < parseFloat(s.fontSize) * 2 && [...el.children].every((k) => k.tagName === "BR" || isInline(sheet, k));
}

/** The words of an element that holds nothing but one paragraph. */
function wordsOf(sheet: Sheet, el: Element): Text[] | null {
  const kids = [...el.childNodes].filter((n) => (n.nodeType === 1 || n.nodeType === 3) && !sheet.lifted.has(n as Element));
  return kids.every((n) => n.nodeType === 3 || n.nodeName === "BR" || (isInline(sheet, n as Element) && ![n as Element, ...(n as Element).querySelectorAll("*")].some((e) => hasPaint(getComputedStyle(e))))) ? textsIn(sheet, el) : null;
}

// ---- boxes ---------------------------------------------------------------------------------------------

function fillOf(sheet: Sheet, el: Element, w: number, h: number): Paint | null | "photo" {
  const cs = getComputedStyle(el);
  const opacity = sheet.opacity(el);
  const bg = color(cs.backgroundColor, opacity);
  if (cs.backgroundImage === "none") return bg && { solid: bg };
  if (/text/.test(cs.webkitBackgroundClip ?? "")) return null; // it paints the words, not the box
  const tiled = !/^(auto|cover|contain|100%( 100%)?)$/.test(cs.backgroundSize) || (cs.backgroundPosition !== "0% 0%" && cs.backgroundSize !== "auto");
  const g = tiled ? null : cssGradient(cs.backgroundImage, w, h, opacity);
  if (!g) return "photo";
  // A see-through gradient over a colour is two paints; PowerPoint has room for one.
  return bg && "stops" in g && g.stops.some((s) => s.c.a < 0.999) ? "photo" : g;
}

type Shadow = { c: { hex: string; a: number }; x: number; y: number; blur: number; spread: number; inset: boolean };
function shadowsOf(cs: CSSStyleDeclaration, opacity: number): Shadow[] {
  if (cs.boxShadow === "none") return [];
  return [...cs.boxShadow.matchAll(/((?:rgba?|oklch|oklab|color|lab|lch|hsl)\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px( inset)?/g)].flatMap((m) => {
    const c = color(m[1], opacity);
    return c ? [{ c, x: +m[2], y: +m[3], blur: +m[4], spread: +m[5], inset: !!m[6] }] : [];
  });
}

/** Background, border and shadow of an element. A highlighted phrase gets one box per line. */
function addBox(sheet: Sheet, el: HTMLElement | SVGSVGElement, inline = false): void {
  if (sheet.wordsOnly) return;
  const cs = getComputedStyle(el);
  if (cs.visibility === "hidden") return;
  const pieces = inline ? [...el.getClientRects()] : [el.getBoundingClientRect()];
  for (const p of pieces) {
    if (p.width < 0.2 || p.height < 0.2) continue;
    const fill = fillOf(sheet, el, p.width, p.height);
    if (fill === "photo") {
      const reach = Math.max(0, ...shadowsOf(cs, 1).filter((s) => !s.inset).map((s) => Math.max(Math.abs(s.x), Math.abs(s.y)) + s.blur + s.spread));
      const whole = p.width > sheet.frame.width - 1 && p.height > sheet.frame.height - 1;
      return sheet.photo(el, whole ? GROUND : "배경 그림", sheet.out, { shell: true, spread: reach });
    }
    drawBox(sheet, el, cs, sheet.local(p), fill);
  }
}

function drawBox(sheet: Sheet, el: HTMLElement | SVGSVGElement, cs: CSSStyleDeclaration, rect: Rect, fill: Paint | null): void {
  const opacity = sheet.opacity(el);
  const c = sheet.chain(el);
  const k = sheet.zoom(c);
  const clip = sheet.clip(el);
  const radii = radiiOf(cs, rect.w, rect.h);
  const name = nameOf(el);

  /** One rounded box, `grow` pixels larger than the element. */
  const box = (grow: number, dx: number, dy: number, f: Paint | null, l: Line | null, shadow: ShapeNode["shadow"] = null, label = name) => {
    const b: Rect = { x: rect.x - grow + dx, y: rect.y - grow + dy, w: rect.w + grow * 2, h: rect.h + grow * 2 };
    if (b.w <= 0 || b.h <= 0) return;
    const r = radii.map(([a, d]): [number, number] => (a && d ? [Math.max(0, a + grow), Math.max(0, d + grow)] : [0, 0]));
    const round0 = r.some(([a, d]) => a > 0.3 && d > 0.3);
    const oval = r.every(([a, d]) => Math.abs(a - b.w / 2) < 0.6 && Math.abs(d - b.h / 2) < 0.6);
    const same = r.every(([a, d]) => Math.abs(a - r[0][0]) < 0.3 && Math.abs(d - r[0][0]) < 0.3);
    const placed = sheet.place(c, b);
    const reach = boundsOf(placed);
    if (outside(reach, clip)) return;
    const cuts = cutsOf(reach, clip);
    const line = l && { ...l, w: l.w * k, dash: l.dash?.map((v) => v * k) ?? null };
    if (cuts.length && !line && !c.length && !round0 && upright(cuts)) {
      const part = cut(b, cuts);
      if (part.w > 0.2 && part.h > 0.2) sheet.out.push({ k: "shape", name: label, geom: "rect", ...part, rot: 0, fill: f && refit(f, b, part), line: null });
      return;
    }
    if (cuts.length || (round0 && !oval && !same) || sheet.bent(c)) {
      const seg = rectPath(b.x, b.y, b.w, b.h, r);
      if (!cuts.length) {
        const whole = sheet.placePath(c, seg);
        return void sheet.out.push({ k: "shape", name: label, geom: "path", ...whole, pts: round(whole.pts), fill: f, line, shadow });
      }
      const pts = mapPath(seg, (x, y) => sheet.move(c, x, y));
      if (f) pushPath(clipFill(pts, cuts), f, null);
      if (line) pushPath(clipStroke(pts, cuts), null, line);
      return;
    }
    sheet.out.push({ k: "shape", name: label, geom: oval && round0 ? "ellipse" : round0 ? "roundRect" : "rect", r: r[0][0] * k, ...placed, fill: f, line, shadow });
  };
  const pushPath = (pts: Seg[], f: Paint | null, l: Line | null) => {
    if (pts.length) sheet.out.push({ k: "shape", name, geom: "path", ...bounds(pts), rot: 0, pts: round(pts), fill: f, line: l });
  };

  const shadows = shadowsOf(cs, opacity);
  const outer = shadows.filter((s) => !s.inset);
  // PowerPoint has one shadow per shape. Hard-edged ones can be drawn as shapes instead.
  const native = outer.find((s) => !s.spread) ?? null;
  for (const s of [...outer].reverse()) if (s !== native && !s.blur) box(s.spread, s.x, s.y, { solid: s.c }, null, null, "그림자");

  const edges = EDGES.map((s) => edgeOf(cs, s, opacity));
  const even = edges.every((e) => e?.w === edges[0]?.w && e?.c.hex === edges[0]?.c.hex && e?.c.a === edges[0]?.c.a);
  const border = even ? edges[0] : null;
  const line: Line | null = border && { solid: border.c, w: border.w, dash: dashOf(cs.borderTopStyle, border) };
  if (fill || line) box(-(border?.w ?? 0) / 2, 0, 0, fill, line, native && { c: native.c, x: native.x, y: native.y, blur: native.blur });
  for (const s of [...shadows].reverse()) {
    if (!s.inset || s.blur) continue; // the first one listed lies on top
    if (!s.x && !s.y) box(-s.spread / 2 - (border?.w ?? 0), 0, 0, null, { solid: s.c, w: s.spread }, null, "안쪽 선");
    else {
      const t = border?.w ?? 0;
      const whole = { x: rect.x + t, y: rect.y + t, w: rect.w - t * 2, h: rect.h - t * 2 };
      if (whole.w <= 0 || whole.h <= 0) continue;
      const l = Math.max(whole.x, whole.x + s.x + s.spread);
      const top = Math.max(whole.y, whole.y + s.y + s.spread);
      const hole = { x: l, y: top, w: Math.min(whole.x + whole.w, whole.x + whole.w + s.x - s.spread) - l, h: Math.min(whole.y + whole.h, whole.y + whole.h + s.y - s.spread) - top };
      const ring = hole.w > 0 && hole.h > 0 ? [...rectPath(whole.x, whole.y, whole.w, whole.h, radii), ...rectPath(hole.x, hole.y, hole.w, hole.h, radii)] : rectPath(whole.x, whole.y, whole.w, whole.h, radii);
      sheet.out.push({ k: "shape", name: "안쪽 그림자", geom: "path", ...sheet.placePath(c, ring), fill: { solid: s.c }, line: null });
    }
  }
  if (!even)
    edges.forEach((e, i) => {
      if (!e) return;
      const { x, y, w, h } = rect;
      const side = [{ x, y, w, h: e.w }, { x: x + w - e.w, y, w: e.w, h }, { x, y: y + h - e.w, w, h: e.w }, { x, y, w: e.w, h }][i];
      const part = clip.length && !c.length ? cut(side, clip) : side;
      if (part.w > 0 && part.h > 0) pushEdge(sheet, sheet.place(c, part), e, i % 2 === 0, dashOf(cs[`border${EDGES[i]}Style`], e), k);
    });
  const ringWidth = cs.outlineStyle === "none" ? 0 : parseFloat(cs.outlineWidth);
  const ringColor = ringWidth ? color(cs.outlineColor, opacity) : null;
  if (ringColor) box(ringWidth / 2 + (parseFloat(cs.outlineOffset) || 0), 0, 0, null, { solid: ringColor, w: ringWidth, dash: dashOf(cs.outlineStyle, { w: ringWidth, c: ringColor }) }, null, "바깥 선");
}

/** One side of a border: a line when dashed, otherwise a thin bar. */
function pushEdge(sheet: Sheet, b: ReturnType<Sheet["place"]>, e: NonNullable<Edge>, flat: boolean, dash: number[] | null, k: number): void {
  if (!dash) return void sheet.out.push({ k: "shape", name: "선", geom: "rect", ...b, fill: { solid: e.c }, line: null });
  const [x, y] = [b.x + (flat ? 0 : b.w / 2), b.y + (flat ? b.h / 2 : 0)];
  const [w, h] = [flat ? b.w : 0, flat ? 0 : b.h];
  sheet.out.push({ k: "shape", name: "선", geom: "path", x, y, w, h, rot: b.rot, pts: [["M", x, y], ["L", x + w, y + h]], fill: null, line: { solid: e.c, w: e.w * k, dash: dash.map((v) => v * k) } });
}

const dashOf = (style: string, e: NonNullable<Edge>) => (style === "dashed" ? [e.w * 3, e.w * 2] : style === "dotted" ? [e.w, e.w] : null);
const boundsOf = (b: { x: number; y: number; w: number; h: number; rot: number }): Rect => {
  const t = (b.rot * Math.PI) / 180;
  const w = Math.abs(b.w * Math.cos(t)) + Math.abs(b.h * Math.sin(t));
  const h = Math.abs(b.w * Math.sin(t)) + Math.abs(b.h * Math.cos(t));
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
};
/** A gradient belongs to the whole box; what is left after cutting shows only a stretch of it. */
function refit(f: Paint, whole: Rect, part: Rect): Paint {
  if (!("angle" in f)) return f;
  const t = (f.angle * Math.PI) / 180;
  const [nx, ny] = [Math.cos(t), Math.sin(t)];
  const reach = (b: Rect) => (Math.abs(b.w * nx) + Math.abs(b.h * ny)) / 2 || 1;
  const centre = (b: Rect) => (b.x + b.w / 2) * nx + (b.y + b.h / 2) * ny;
  const [from, to] = [{ c: centre(whole), r: reach(whole) }, { c: centre(part), r: reach(part) }];
  return { angle: f.angle, stops: fitStops(f.stops, (at) => ((from.c - from.r + at * 2 * from.r) - (to.c - to.r)) / (2 * to.r)) };
}

// ---- pictures and charts ----------------------------------------------------------------------------------

function addImage(sheet: Sheet, el: HTMLImageElement): void {
  const cs = getComputedStyle(el);
  const whole = sheet.rect(el);
  if (sheet.wordsOnly || cs.visibility === "hidden" || !whole.w || !whole.h || !el.naturalWidth) return;
  const c = sheet.chain(el);
  const clip = sheet.clip(el);
  addBox(sheet, el);
  const kind = (el.currentSrc.match(/^data:image\/([a-z+]+)/i)?.[1] ?? el.currentSrc.split(/[?#]/)[0].split(".").pop()!).toLowerCase();
  if (!/^(png|jpe?g|gif)$/.test(kind) || sheet.bent(c)) return sheet.photo(el, "그림");
  // object-fit: where the picture lands inside its box, and how much of it is cut off.
  const [ox, oy] = cs.objectPosition.split(" ");
  const pos = (v: string | undefined, avail: number) => (!v ? avail * 0.5 : v.endsWith("%") ? avail * (parseFloat(v) / 100) : v.endsWith("px") ? parseFloat(v) : avail * 0.5);
  const [kx, ky] = [whole.w / el.naturalWidth, whole.h / el.naturalHeight];
  const fit = { cover: Math.max(kx, ky), contain: Math.min(kx, ky), none: 1, "scale-down": Math.min(1, kx, ky) }[cs.objectFit];
  const drawn: Rect = fit ? { w: el.naturalWidth * fit, h: el.naturalHeight * fit, x: 0, y: 0 } : { ...whole };
  if (fit) Object.assign(drawn, { x: whole.x + pos(ox, whole.w - drawn.w), y: whole.y + pos(oy, whole.h - drawn.h) });
  const x = Math.max(whole.x, drawn.x);
  const y = Math.max(whole.y, drawn.y);
  let b: Rect = { x, y, w: Math.min(whole.x + whole.w, drawn.x + drawn.w) - x, h: Math.min(whole.y + whole.h, drawn.y + drawn.h) - y };
  let radius = Math.min(radiiOf(cs, whole.w, whole.h)[0][0], Math.min(b.w, b.h) / 2);
  if (!c.length && clip.length) {
    if (outside(b, clip)) return;
    b = cut(b, cutsOf(b, clip));
    const left = cutsOf(b, clip);
    if (left.length && !upright(left)) return sheet.photo(el, "그림"); // a rounded window: photograph it as it looks
  }
  if (b.w < 0.5 || b.h < 0.5) return;
  radius = Math.min(radius, Math.min(b.w, b.h) / 2);
  const crop = { l: (b.x - drawn.x) / drawn.w, t: (b.y - drawn.y) / drawn.h, r: (drawn.x + drawn.w - b.x - b.w) / drawn.w, b: (drawn.y + drawn.h - b.y - b.h) / drawn.h };
  sheet.out.push({ k: "image", name: el.alt || "그림", src: el.currentSrc, crop, r: radius * sheet.zoom(c), alpha: sheet.opacity(el), ...sheet.place(c, b) });
}

const pen = document.createElement("canvas").getContext("2d")!;
function addChart(sheet: Sheet, el: HTMLElement): void {
  if (sheet.wordsOnly) return;
  const spec = parseChart(el.dataset.chart!);
  const cs = getComputedStyle(el);
  const probe = document.createElement("i");
  el.append(probe);
  const real = (css: string) => {
    if (css === "none") return css;
    probe.style.color = "";
    probe.style.color = css;
    return "#" + (color(getComputedStyle(probe).color)?.hex ?? "2F5DA8");
  };
  for (const s of spec.series) {
    if (s.color) s.color = real(s.color);
    if (s.colors) s.colors = s.colors.map((v) => v && real(v));
  }
  probe.remove();
  addBox(sheet, el);
  const r = sheet.rect(el);
  const [t, right, b, l] = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat);
  const [w, h] = [r.w - l - right, r.h - t - b];
  const size = parseFloat(cs.fontSize);
  const { latin, ea } = facesFor(cs, "가A1");
  const layout = layoutChart(spec, w, h, size, (words, px) => {
    pen.font = `${cs.fontWeight} ${px}px ${cs.fontFamily}`;
    return pen.measureText(words).width;
  });
  sheet.out.push({ k: "chart", name: nameOf(el), spec, layout, x: r.x + l, y: r.y + t, w, h, rot: 0, text: { latin, ea, size, color: color(cs.color, sheet.opacity(el)) ?? { hex: "000000", a: 1 } } });
}
