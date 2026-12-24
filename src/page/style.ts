import type { Color, Edge, Paint, Stop } from "../types.ts";

const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;

/** Any CSS colour -> hex and opacity. Null when nothing would be painted. */
export function color(css: string, opacity = 1): Color | null {
  if (!css || css === "none" || css === "transparent") return null;
  const m = css.match(/^rgba?\(([^)]+)\)/i);
  let v: number[] | null = null;
  if (m) {
    const raw = m[1].split(/[ ,/]+/).filter(Boolean);
    if (raw.length >= 3) {
      const p = raw.map((tok, i) => (tok.endsWith("%") ? (parseFloat(tok) / 100) * (i < 3 ? 255 : 1) : Number(tok)));
      if (p.slice(0, 3).every(Number.isFinite) && (p[3] === undefined || Number.isFinite(p[3]))) v = [p[0], p[1], p[2], p[3] ?? 1];
    }
  }
  if (!v) {
    // oklch(), color-mix() and friends: let the browser paint one pixel
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "rgba(0,0,0,0)";
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    v = [d[0], d[1], d[2], d[3] / 255];
  }
  const a = v[3] * opacity;
  if (!(a >= 0.004)) return null;
  const hex = v.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("").toUpperCase();
  return { hex, a: +a.toFixed(3) };
}

/** A see-through stop keeps its hue, otherwise the blend turns grey on the way. */
export const stopColor = (css: string, opacity: number): Color => color(css, opacity) ?? { hex: color(css.replace(/[\d.]+%?\)$/, "1)"))?.hex ?? "FFFFFF", a: 0 };

/** Move stops from the browser's gradient line onto PowerPoint's, cutting what falls outside 0..1. */
export function fitStops(stops: Stop[], position: (at: number) => number): Stop[] {
  const moved = stops.map((s) => ({ at: position(s.at), c: s.c })).sort((a, b) => a.at - b.at);
  const colorAt = (at: number): Color => {
    const after = moved.findIndex((s) => s.at >= at);
    if (after === 0) return moved[0].c;
    if (after < 0) return moved.at(-1)!.c;
    const [a, b] = [moved[after - 1], moved[after]];
    const t = b.at === a.at ? 1 : (at - a.at) / (b.at - a.at);
    const mix = (i: number) => Math.round(parseInt(a.c.hex.slice(i, i + 2), 16) * (1 - t) + parseInt(b.c.hex.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0");
    return { hex: (mix(0) + mix(2) + mix(4)).toUpperCase(), a: +(a.c.a * (1 - t) + b.c.a * t).toFixed(3) };
  };
  const inside = moved.filter((s) => s.at > 0.0005 && s.at < 0.9995);
  return [{ at: 0, c: colorAt(0) }, ...inside, { at: 1, c: colorAt(1) }].map((s) => ({ ...s, at: +s.at.toFixed(4) }));
}

const SIDES: Record<string, number> = { "to right": 90, "to left": 270, "to top": 0, "to bottom": 180 };

/** `linear-gradient(...)` -> stops. Null when it is some other kind of picture. */
export function cssGradient(css: string, w: number, h: number, opacity: number): Paint | null {
  const m = css.match(/^linear-gradient\((.*)\)$/);
  if (!m) return null;
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const c of m[1]) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (depth < 0) return null; // more than one layer
    if (c === "," && !depth) {
      parts.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  parts.push(cur.trim());
  let angle = 180;
  if (/^in\s+[a-z0-9-]+/i.test(parts[0] ?? "")) {
    const rest = parts.shift()!.replace(/^in\s+[a-z0-9-]+(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?\s*/i, "").trim();
    if (rest) parts.unshift(rest);
  }
  const dir = (parts[0] ?? "").replace(/\s+in\s+[a-z0-9-]+(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?$/i, "").trim();
  const ang = dir.match(/^(-?[\d.]+)(deg|rad|grad|turn)$/i);
  if (ang) {
    parts.shift();
    const n = parseFloat(ang[1]);
    const u = ang[2].toLowerCase();
    angle = u === "turn" ? n * 360 : u === "rad" ? (n * 180) / Math.PI : u === "grad" ? n * 0.9 : n;
  } else if (/^to /i.test(dir)) {
    parts.shift();
    const side = dir.toLowerCase();
    // "to a corner" tilts the line so that the middle colour runs through the other two corners.
    const dx = /right/.test(side) ? h : -h;
    const dy = /bottom/.test(side) ? w : -w;
    angle = SIDES[side] ?? (Math.atan2(dx, -dy) * 180) / Math.PI;
  }
  const length = Math.abs(w * Math.sin((angle * Math.PI) / 180)) + Math.abs(h * Math.cos((angle * Math.PI) / 180)) || 1;
  const stops: { at: number | null; c: Color }[] = [];
  for (const p of parts) {
    const s = p.match(/^((?:[a-z-]+\([^)]*(?:\([^)]*\)[^)]*)*\))|\S+?)((?:\s+-?[\d.]+(?:%|px)?)*)$/);
    if (!s) return null;
    const c = stopColor(s[1], opacity);
    const at = s[2].trim() ? s[2].trim().split(/\s+/).map((v) => (v.endsWith("px") ? parseFloat(v) / length : parseFloat(v) / 100)) : [null];
    for (const a of at) stops.push({ at: a, c });
  }
  if (stops.length < 2) return null;
  stops[0].at ??= 0;
  stops.at(-1)!.at ??= 1;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].at !== null) continue;
    const next = stops.findIndex((q, j) => j > i && q.at !== null);
    const from = stops[i - 1].at!;
    stops[i].at = from + (stops[next].at! - from) / (next - i + 1);
  }
  return { angle: angle - 90, stops: fitStops(stops as Stop[], (at) => at) };
}

export type Side = "Top" | "Right" | "Bottom" | "Left";
export const EDGES: Side[] = ["Top", "Right", "Bottom", "Left"];
export function edgeOf(cs: CSSStyleDeclaration, side: Side, opacity: number): Edge {
  const style = cs[`border${side}Style`];
  const w = style === "none" || style === "hidden" ? 0 : parseFloat(cs[`border${side}Width`]);
  const c = color(cs[`border${side}Color`], opacity);
  return w && c ? { w, c, dash: /dashed|dotted/.test(style) } : null;
}
export const hasPaint = (cs: CSSStyleDeclaration) => !!color(cs.backgroundColor) || cs.backgroundImage !== "none" || EDGES.some((d) => edgeOf(cs, d, 1));

/** Corner radii in pixels, shrunk together when they would overlap, as CSS does. */
export function radiiOf(cs: CSSStyleDeclaration, w: number, h: number): [number, number][] {
  const radii = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map((v): [number, number] => {
    const [a, b = a] = (v || "0").split(" ");
    const px = (s: string, base: number) => (s.endsWith("%") ? (parseFloat(s) / 100) * base : parseFloat(s) || 0);
    return [px(a, w), px(b, h)];
  });
  const [tl, tr, br, bl] = radii;
  const f = Math.min(1, w / (tl[0] + tr[0] || 1), w / (bl[0] + br[0] || 1), h / (tl[1] + bl[1] || 1), h / (tr[1] + br[1] || 1));
  return radii.map(([a, b]) => [a * f, b * f]);
}

/** What is left of a filter without the parts that change nothing, such as the blur(0) an animation ends with. */
const strength = (filter: string) => filter.replace(/none|(?:blur|grayscale|sepia|invert|hue-rotate)\(0(?:px|deg|%)?\)|(?:brightness|contrast|saturate|opacity)\((?:1|100%)\)/g, "").trim();

export type Shade = { c: Color; x: number; y: number; blur: number };
/** The shadow of words, from text-shadow or from a drop-shadow() around them. */
export function shadeOf(el: Element, scene: Element, opacity: number): Shade | undefined {
  const find = (css: string) => {
    for (const m of css.matchAll(/((?:rgba?|oklch|oklab|color|lab|lch|hsl)\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/g)) {
      const c = color(m[1], opacity);
      if (c && c.a > 0.03) return { c, x: +m[2], y: +m[3], blur: +m[4] };
    }
  };
  const own = find(getComputedStyle(el).textShadow);
  for (let p: Element | null = el; !own && p && p !== scene; p = p.parentElement) {
    const f = getComputedStyle(p).filter;
    if (f.includes("drop-shadow")) return find(f);
  }
  return own;
}

/** Effects PowerPoint has no counterpart for; the element has to be photographed. */
export function effectOf(el: Element): string | null {
  const s = getComputedStyle(el);
  if (strength(s.filter)) return "필터";
  if (s.mixBlendMode !== "normal") return "색 섞기";
  if (s.maskImage && s.maskImage !== "none") return "마스크";
  if (s.clipPath !== "none") return "오려내기";
  if (s.backdropFilter && s.backdropFilter !== "none") return "뒤 흐리기";
  return null;
}
