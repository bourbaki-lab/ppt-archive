import type { Box, Node, RasterNode, Seg } from "../types.ts";
import { bounds, mapPath, planesOf, rectPath, flatten, type Clip } from "./path.ts";
import type { Turn } from "./prepare.ts";
import { radiiOf } from "./style.ts";

export type Rect = { x: number; y: number; w: number; h: number };
export type Chain = Turn[];

/** One slide being read: its geometry, what has been drawn so far, and what is drawn later. */
export class Sheet {
  readonly out: Node[] = [];
  /** The element each of them was made from. */
  readonly from = new Map<Node, Element>();
  /** Elements that leave the normal flow and are painted by their stacking context. */
  readonly lifted = new Set<Element>();
  /** Elements whose content is already part of something else. */
  readonly done = new Set<globalThis.Node>();
  /** Above zero inside a photographed element: only its words are still collected. */
  wordsOnly = 0;
  readonly photos: { el: Element; node: RasterNode; spread: number }[] = [];
  readonly frame: DOMRect;
  private readonly clips = new Map<Element, Clip>();

  constructor(
    readonly scene: HTMLElement,
    private readonly index: number,
    readonly turns: Map<Element, Turn>,
  ) {
    this.frame = scene.getBoundingClientRect();
  }

  /** A page rectangle in slide coordinates. */
  local(r: DOMRect): Rect {
    return { x: r.left - this.frame.left, y: r.top - this.frame.top, w: r.width, h: r.height };
  }
  rect(el: Element): Rect {
    return this.local(el.getBoundingClientRect());
  }

  // ---- transforms: taken off the layout by liftTransforms, put back onto points here ----------------
  chain(el: Element): Chain {
    const c: Chain = [];
    for (let p: Element | null = el; p && p !== this.scene; p = p.parentElement) {
      const t = this.turns.get(p);
      if (!t) continue;
      const r = this.rect(p);
      c.push({ m: t.m, origin: [r.x + t.origin[0], r.y + t.origin[1]] });
    }
    return c;
  }
  move(c: Chain, x: number, y: number): [number, number] {
    for (const { m, origin } of c) {
      const dx = x - origin[0];
      const dy = y - origin[1];
      x = origin[0] + m.a * dx + m.c * dy + m.e;
      y = origin[1] + m.b * dx + m.d * dy + m.f;
    }
    return [x, y];
  }
  turn(c: Chain): number {
    return (c.reduce((n, { m }) => n + Math.atan2(m.b, m.a), 0) * 180) / Math.PI;
  }
  zoom(c: Chain): number {
    return c.reduce((n, { m }) => n * Math.hypot(m.a, m.b), 1);
  }
  /** Mirrored, squeezed or slanted: a PowerPoint box cannot do it, an outline can. */
  bent(c: Chain): boolean {
    return c.some(({ m }) => Math.abs(m.a - m.d) + Math.abs(m.b + m.c) > 1e-3);
  }
  /** An upright rectangle -> the same rectangle turned and scaled about its centre. */
  place(c: Chain, r: Rect): Box {
    const k = this.zoom(c);
    const [cx, cy] = this.move(c, r.x + r.w / 2, r.y + r.h / 2);
    return { x: cx - (r.w * k) / 2, y: cy - (r.h * k) / 2, w: r.w * k, h: r.h * k, rot: this.turn(c) };
  }
  /** An outline drawn upright -> box and outline of the turned shape. */
  placePath(c: Chain, seg: Seg[]): Box & { pts: Seg[] } {
    if (this.bent(c)) {
      const pts = mapPath(seg, (x, y) => this.move(c, x, y));
      return { ...bounds(pts), rot: 0, pts };
    }
    const b = bounds(seg);
    const box = this.place(c, b);
    const k = this.zoom(c);
    return { ...box, pts: mapPath(seg, (x, y) => [box.x + (x - b.x) * k, box.y + (y - b.y) * k]) };
  }

  /** Opacity multiplies down the tree; PowerPoint wants it on every colour. */
  opacity(el: Element): number {
    let a = 1;
    for (let p: Element | null = el; p && p !== this.scene.parentElement; p = p.parentElement) a *= +getComputedStyle(p).opacity;
    return a;
  }

  /** What ancestors with overflow:hidden cut away. `own` counts the element's own window too. */
  clip(el: Element, own = false): Clip {
    const inherited = this.inherited(el);
    return own ? [...inherited, ...this.window(el)] : inherited;
  }
  private inherited(el: Element): Clip {
    const known = this.clips.get(el);
    if (known) return known;
    const clip: Clip = [];
    // An absolute box escapes the windows between itself and the box it is placed in.
    let loose = /absolute|fixed/.test(getComputedStyle(el).position);
    for (let p = el.parentElement; p && p !== this.scene; p = p.parentElement) {
      const position = getComputedStyle(p).position;
      if (loose && position === "static" && !this.turns.has(p)) continue;
      loose = /absolute|fixed/.test(position);
      clip.push(...this.window(p));
    }
    this.clips.set(el, clip);
    return clip;
  }
  private window(el: Element): Clip {
    if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) return [];
    const cs = getComputedStyle(el);
    if (!/hidden|clip|auto|scroll/.test(cs.overflow)) return [];
    const r = this.rect(el);
    const [t, right, b, l] = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map((v) => parseFloat(v) || 0);
    const inner = { x: r.x + l, y: r.y + t, w: r.w - l - right, h: r.h - t - b };
    if (inner.w <= 0 || inner.h <= 0) return [];
    const radii = radiiOf(cs, r.w, r.h).map(([a, c]) => [Math.max(0, a - l), Math.max(0, c - t)] as [number, number]);
    const chain = this.chain(el);
    const outline = flatten(rectPath(inner.x, inner.y, inner.w, inner.h, radii), 6)[0].pts.map(([x, y]) => this.move(chain, x, y));
    // A cut on or beyond the slide's own edge is not needed: the slide does it.
    const { width: W, height: H } = this.frame;
    return planesOf(outline).filter(([nx, ny, d]) => !((nx < -0.999 && d >= -0.5) || (ny < -0.999 && d >= -0.5) || (nx > 0.999 && d >= W - 0.5) || (ny > 0.999 && d >= H - 0.5)));
  }

  /** Leave a mark so the element is photographed afterwards, and hold its place in the drawing order. */
  photo(el: Element, why: string, into: Node[] = this.out, options: { spread?: number; shell?: boolean; words?: boolean } = {}): void {
    const id = `${this.index}-${this.photos.length}`;
    el.setAttribute("data-raster", id);
    const node: RasterNode = { k: "raster", id, why, name: el.getAttribute("aria-label") ?? "그림", x: 0, y: 0, w: 0, h: 0, rot: 0, shell: options.shell, words: options.words };
    this.photos.push({ el, node, spread: options.spread ?? 0 });
    this.from.set(node, el);
    into.push(node);
  }
  /** Once the page looks as it did, ask where everything to be photographed really is. */
  framePhotos(): void {
    for (const { el, node, spread } of this.photos) {
      const r = this.rect(el);
      Object.assign(node, { x: r.x - spread, y: r.y - spread, w: r.w + spread * 2, h: r.h + spread * 2 });
    }
  }
}

/** What an outline calls the slide: its heading, or the label of a slide that shows none. "3장 · " in front only counts. */
export function titleOf(scene: Element): string {
  const heading = scene.querySelector("h1,h2,h3");
  const said = heading?.getAttribute("aria-label") || heading?.textContent || "";
  return (said.trim() || (scene.getAttribute("aria-label") ?? "").replace(/^\d+장(\s*·\s*|$)/, "")).trim().replace(/\s+/g, " ");
}

export const nameOf = (el: Element) => (el.getAttribute("aria-label") ?? el.getAttribute("data-edit-id") ?? el.tagName.toLowerCase()).slice(0, 120);
export const cut = (b: Rect, c: Clip): Rect => {
  let [l, t, r, d] = [b.x, b.y, b.x + b.w, b.y + b.h];
  for (const [nx, ny, at] of c) {
    if (nx < -0.999) l = Math.max(l, -at);
    if (nx > 0.999) r = Math.min(r, at);
    if (ny < -0.999) t = Math.max(t, -at);
    if (ny > 0.999) d = Math.min(d, at);
  }
  return { x: l, y: t, w: Math.max(0, r - l), h: Math.max(0, d - t) };
};
export const upright = (c: Clip) => c.every(([nx, ny]) => Math.abs(nx) > 0.999 || Math.abs(ny) > 0.999);
