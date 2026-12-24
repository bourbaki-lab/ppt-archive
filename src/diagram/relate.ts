import { dress, heightOf, inkOn, isDark, lighter, loud, mix, wordy, type Board, type Rect, type Said } from "./kit.ts";
import type { Item } from "./order.ts";

type Circle = { x: number; y: number; r: number };
type Point = [number, number];
const f = (n: number) => +n.toFixed(2);

/** The outline of what all these circles share. Empty when they do not meet. */
function shared(circles: Circle[]): string {
  const inside = ([x, y]: Point, but: number[]) => circles.every((c, i) => but.includes(i) || Math.hypot(x - c.x, y - c.y) <= c.r + 0.01);
  const corners: { at: Point; of: [number, number] }[] = [];
  circles.forEach((p, i) => circles.slice(i + 1).forEach((q, k) => {
    const j = i + 1 + k;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= 0) return;
    const a = (p.r ** 2 - q.r ** 2 + d * d) / (2 * d);
    const h2 = p.r ** 2 - a * a;
    if (h2 <= 0 || !Number.isFinite(h2)) return;
    for (const s of [1, -1]) {
      const at: Point = [p.x + (a * (q.x - p.x)) / d + (s * Math.sqrt(h2) * (q.y - p.y)) / d, p.y + (a * (q.y - p.y)) / d - (s * Math.sqrt(h2) * (q.x - p.x)) / d];
      if (inside(at, [i, j])) corners.push({ at, of: [i, j] });
    }
  }));
  if (corners.length < 2) return "";
  const [cx, cy] = [0, 1].map((k) => corners.reduce((n, c) => n + c.at[k], 0) / corners.length);
  corners.sort((p, q) => Math.atan2(p.at[1] - cy, p.at[0] - cx) - Math.atan2(q.at[1] - cy, q.at[0] - cx));
  let d = `M${f(corners[0].at[0])} ${f(corners[0].at[1])}`;
  corners.forEach((c, i) => {
    const next = corners[(i + 1) % corners.length];
    // Between two corners runs the arc of a circle that both lie on, the one whose middle stays inside all the others.
    const both = c.of.filter((k) => next.of.includes(k));
    if (!both.length) return;
    const arc = both.toSorted((p, q) => out(q) - out(p)).at(-1)!;
    function out(k: number): number {
      const o = circles[k];
      const [m, n] = [(c.at[0] + next.at[0]) / 2 - o.x, (c.at[1] + next.at[1]) / 2 - o.y];
      const len = Math.hypot(m, n) || 1;
      const tip: Point = [o.x + (m / len) * o.r, o.y + (n / len) * o.r];
      return Math.max(...circles.map((q) => Math.hypot(tip[0] - q.x, tip[1] - q.y) - q.r));
    }
    d += `A${f(circles[arc].r)} ${f(circles[arc].r)} 0 0 1 ${f(next.at[0])} ${f(next.at[1])}`;
  });
  return d + "Z";
}

/** 벤 다이어그램: two or three circles and what they share. */
export function venn(b: Board, spec: { sets: Item[]; overlaps?: (Item & { of: string[] })[] }): number {
  const { sets } = spec;
  const three = sets.length === 3;
  const line = b.s.look === "line" ? b.s.line : 0;
  const r = three ? Math.min((b.h - line) / 2.93, b.w / 3.1) : Math.min((b.h - line) / 2, (b.w - line) / 3.24);
  const reach = r * 0.62;
  const [cx, cy] = [b.w / 2, three ? (b.h - r * 2.93) / 2 + r + reach : b.h / 2];
  const circles: Circle[] = three
    ? [-90, 150, 30].map((t) => ({ x: cx + reach * Math.cos((t * Math.PI) / 180), y: cy + reach * Math.sin((t * Math.PI) / 180), r }))
    : [{ x: cx - r * 0.62, y: cy, r }, { x: cx + r * 0.62, y: cy, r }];
  const alpha = b.s.look === "line" ? 0 : b.s.look === "solid" ? 0.3 : isDark(b.s.paper) ? 0.3 : 0.18;
  sets.forEach((s, i) => {
    const c = circles[i];
    const color = s.on ? b.s.point : b.s.main;
    b.draw(`<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(c.r - line / 2)}" style="fill:${color};fill-opacity:${alpha || 0};stroke:${line ? color : "none"}${line ? `;stroke-width:${line}` : ""}"/>`);
  });
  const ground = (n: number) => {
    let c = b.s.paper;
    for (let i = 0; i < n; i++) c = mix(c, b.s.main, alpha);
    return c;
  };

  type Spot = Said & { x: number; y: number; w: number; h: number; ink: string };
  const own: Spot[] = sets.map((s, i) => {
    const c = circles[i];
    if (!three) return { ...s, x: c.x + (i ? 1 : -1) * r * 0.4, y: cy, w: r * 0.98, h: r * 1.1, ink: inkOn(ground(1), b.s) };
    return i === 0 ? { ...s, x: c.x, y: c.y - r * 0.42, w: r * 1.2, h: r * 0.72, ink: inkOn(ground(1), b.s) } : { ...s, x: c.x + (i === 1 ? -1 : 1) * r * 0.33, y: c.y + r * 0.28, w: r * 1.02, h: r * 0.72, ink: inkOn(ground(1), b.s) };
  });
  const common: Spot[] = (spec.overlaps ?? []).map((o) => {
    const at = [...new Set(o.of.map((name) => sets.findIndex((s) => s.name === name)).filter((i) => i >= 0))];
    const parts = at.map((i) => circles[i]);
    let ink = inkOn(ground(at.length), b.s);
    if (o.on) {
      const d = shared(parts);
      const lit = loud(b.s);
      if (d) b.path(d, { fill: lit.fill, edge: lit.edge ?? undefined });
      ink = lit.ink;
    }
    if (at.length >= 3) return { ...o, x: cx, y: cy, w: r * 0.6, h: r * 0.46, ink };
    if (!three) return { ...o, x: cx, y: cy, w: r * 0.64, h: r * 0.9, ink };
    // Right across from the circle that is not part of it.
    const otherIdx = [0, 1, 2].find((i) => !at.includes(i));
    if (otherIdx === undefined) return { ...o, x: cx, y: cy, w: r * 0.6, h: r * 0.46, ink };
    const other = circles[otherIdx];
    const [dx, dy] = [(cx - other.x) / reach, (cy - other.y) / reach];
    return { ...o, x: cx + dx * r * 0.73, y: cy + dy * r * 0.7, w: r * (Math.abs(dx) > 0.5 ? 0.56 : 0.68), h: r * 0.4, ink };
  });
  const big = b.fit(own, own.map((s) => s.w), own.map((s) => s.h), Math.round(b.s.size * 1.3));
  own.forEach((s, i) => b.label(big.blocks[i], s.x, s.y, s.ink));
  if (!common.length) return big.size;
  const small = b.fit(common, common.map((s) => s.w), common.map((s) => s.h), Math.min(Math.round(b.s.size * 1.18), big.size));
  common.forEach((s, i) => b.label(small.blocks[i], s.x, s.y, s.ink));
  return Math.min(big.size, small.size);
}

export type Dot = { name: string; /** 0 to 100 */ x: number; y: number; on?: boolean };
/** 2×2: four fields between two questions. `x` and `y` name the low end first. */
export function matrix(b: Board, spec: { x: [string, string]; y: [string, string]; fields?: (Item | string)[]; points?: Dot[] }): number {
  const size = b.s.size;
  const fields = (spec.fields ?? []).map((q): Item => (typeof q === "string" ? { name: q } : q));
  const points = spec.points ?? [];
  const yWords = spec.y.map((t) => b.lay({ name: t }, Math.min(150, b.w * 0.16), size, true)!);
  const left = Math.max(...yWords.map((w) => b.widthOf(w))) + 30;
  const foot = size * 1.9;
  const gap = 8;
  const [w, h] = [(b.w - left - gap) / 2, (b.h - foot - gap) / 2];
  const cell = (i: number): Rect => ({ x: left + (i % 2) * (w + gap), y: Math.floor(i / 2) * (h + gap), w, h });
  const text = b.fit([0, 1, 2, 3].map((i) => fields[i] ?? { name: "" }), w - 36, points.length ? size * 3 : h - 30, Math.round(size * (points.length ? 1 : 1.3)));
  const busy: Rect[] = [];
  [0, 1, 2, 3].forEach((i) => {
    // Dots have to be seen on the field that matters, so with them it is only tinted.
    const skin = fields[i]?.on ? (points.length ? { ...lighter(b.s, true), fill: mix(b.s.paper, b.s.point, isDark(b.s.paper) ? 0.34 : 0.2) } : dress(b.s, true)) : b.s.look === "line" ? dress(b.s) : { ...dress(b.s, false, "soft"), fill: mix(b.s.paper, b.s.main, isDark(b.s.paper) ? 0.2 : 0.1) };
    skin.ink = inkOn(skin.fill, b.s);
    const r = cell(i);
    b.box(r, skin);
    if (!fields[i]) return;
    const blocks = text.blocks[i];
    // Beside points the name keeps to the outer corner, else it stands in the middle.
    if (points.length) {
      const [right, low] = [i % 2 === 1, i > 1];
      const y = low ? r.y + r.h - 14 - heightOf(blocks) : r.y + 14;
      b.label(blocks, right ? r.x + r.w - 18 : r.x + 18, y, skin.ink, right ? "end" : "start", "top");
      const wide = b.widthOf(blocks);
      busy.push({ x: right ? r.x + r.w - 18 - wide : r.x + 18, y, w: wide, h: heightOf(blocks) });
    } else b.label(blocks, r.x + r.w / 2, r.y + r.h / 2, skin.ink);
  });
  const soft = mix(b.s.paper, b.s.ink, 0.72);
  b.label(yWords[1], left - 18, h / 2, soft, "end");
  b.label(yWords[0], left - 18, h * 1.5 + gap, soft, "end");
  const xw = [0, 1].map((i) => b.lay({ name: spec.x[i] }, w - 10, size, true)!);
  xw.forEach((t, i) => b.label(t, left + w / 2 + i * (w + gap), b.h - foot + size * 0.45, soft, "middle", "top"));

  const at = points.map((p): Point => [left + (Math.min(97, Math.max(3, p.x)) / 100) * (b.w - left), ((100 - Math.min(96, Math.max(4, p.y))) / 100) * (b.h - foot)]);
  const dot = 9;
  at.forEach(([x, y]) => busy.push({ x: x - dot, y: y - dot, w: dot * 2, h: dot * 2 }));
  const over = (p: Rect, q: Rect) => Math.max(0, Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y));
  points.forEach((p, i) => {
    const [x, y] = at[i];
    const [tw, th] = [b.measure(p.name, size, true), size * 1.2];
    const spots: { r: Rect; anchor: "start" | "middle" | "end"; x: number }[] = [
      { r: { x: x + dot + 6, y: y - th / 2, w: tw, h: th }, anchor: "start", x: x + dot + 6 },
      { r: { x: x - dot - 6 - tw, y: y - th / 2, w: tw, h: th }, anchor: "end", x: x - dot - 6 },
      { r: { x: x - tw / 2, y: y - dot - 4 - th, w: tw, h: th }, anchor: "middle", x },
      { r: { x: x - tw / 2, y: y + dot + 4, w: tw, h: th }, anchor: "middle", x },
    ];
    const cost = ({ r }: { r: Rect }) => busy.reduce((n, q) => n + over(r, q), 0) + (r.x < left + 4 || r.x + r.w > b.w - 12 || r.y < 2 || r.y + r.h > b.h - foot - 2 ? 9e3 : 0) + (r.x < left + w && r.x + r.w > left + w + gap ? 400 : 0) + (r.y < h && r.y + r.h > h + gap ? 400 : 0);
    const best = spots.toSorted((q, k) => cost(q) - cost(k))[0];
    if (cost(best) > 900) b.trouble.push(`점 이름이 겹침: '${p.name}'. 점을 줄이거나 떨어뜨리기`);
    busy.push(best.r);
    const field = fields[(y > h + gap / 2 ? 2 : 0) + (x > left + w + gap / 2 ? 1 : 0)];
    const color = p.on || field?.on ? b.s.point : b.s.main;
    b.box({ x: x - dot, y: y - dot, w: dot * 2, h: dot * 2 }, { fill: color, edge: null, ink: b.s.ink }, { form: "ellipse" });
    b.words([p.name], best.x, best.r.y + th / 2, { size, bold: true, ink: p.on ? wordy(b.s.point, { ink: b.s.ink, paper: mix(b.s.paper, b.s.main, 0.1) }) : b.s.ink, anchor: best.anchor });
  });
  return Math.min(size, text.size);
}
