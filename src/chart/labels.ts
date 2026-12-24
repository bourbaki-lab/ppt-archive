import { WIDE } from "../habits.ts";
import { dotAt, formatNumber, isLabelled, labelFormat, labelSize, stack, type ChartSpec, type Series } from "./spec.ts";

export type Rect = { x: number; y: number; w: number; h: number };
export type Measure = (text: string, size: number) => number;

/** Rough text width for places without a browser: Hangul is almost square, Latin about half. */
export const roughWidth: Measure = (text, size) =>
  [...text].reduce((w, c) => w + (/[ᄀ-ᇿ㄰-㆏가-힣一-鿿]/.test(c) ? 0.9 : /[A-Zmw%@]/.test(c) ? 0.72 : 0.54), 0) * size;

/** Stacked pieces shorter than this many letters get no label. */
export const THIN = 1.2;
/** How far PowerPoint puts the foot of a number above, and below, the end of its bar or the edge of its dot. */
export const above = (size: number) => 4.8 + size * 0.215;
export const below = (size: number) => 4.8 + size * 0.975;
/** How far beside it the digits begin, and how far their foot then lies below its middle. */
export const BESIDE = 4.5;
export const LEVEL = 0.37;
const CAPS = 0.72;

/**
 * The words of the axes, from the axis to the foot or the near end of the words, in letters. PowerPoint puts names
 * with Hangul in them lower than others, and the numbers of an axis further away than names.
 */
export const AXIS = { under: 1.38, underHangul: 1.55, numbersUnder: 1.65, beside: 0.67, numbersBeside: 0.6 };
export const footOfNames = (names: string[]) => (names.some((n) => WIDE.test(n)) ? AXIS.underHangul : AXIS.under);

/** The side of its point a number stands on: top, bottom, left or right. */
export type Side = "t" | "b" | "l" | "r";
type Spot = { x: number; y: number; anchor: "middle" | "end" | "start" };
export function spotAt(side: Side, [x, y]: Point, dot: number, size: number): Spot {
  if (side === "t") return { x, y: y - dot / 2 - above(size), anchor: "middle" };
  if (side === "b") return { x, y: y + dot / 2 + below(size), anchor: "middle" };
  const off = (dot / 2 + BESIDE) * (side === "l" ? -1 : 1);
  return { x: x + off, y: y + size * LEVEL, anchor: side === "l" ? "end" : "start" };
}

/** Where the number of a bar stands, in PowerPoint's own words: past its end, inside its end, or inside at its foot. */
export type Place = "outEnd" | "inEnd" | "inBase";
/** The foot of the number on a column from `top` to `bottom`, which hangs when its number is below zero. */
export const footOn = (place: Place, hangs: boolean, top: number, bottom: number, size: number) =>
  place === "outEnd" ? (hangs ? bottom + below(size) : top - above(size)) : (place === "inEnd") === hangs ? bottom - above(size) : top + below(size);

type Frame = { plot: Rect; value: { min: number; max: number } };
const shownAs = (spec: ChartSpec, s: Series, v: number) => formatNumber(v, s.format ?? labelFormat(spec));
const meet = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

type Bar = { bar: Rect; number: Rect | null; fits: boolean };
/** Every column, the room its number takes past its end when that is where it goes, and whether it could hold the number. */
function barsOf(spec: ChartSpec, { plot, value }: Frame, size: number): (Bar | null)[][] {
  const flat = spec.type === "bar";
  const bars = spec.series.filter((s) => flat || (spec.type === "column" && !s.line));
  const lanes = spec.stacked ? 1 : bars.length;
  const slot = plot.w / (spec.categories?.length || 1);
  const thick = slot / (lanes + (spec.gap ?? 60) / 100);
  const y = (v: number) => plot.y + plot.h * (1 - (v - value.min) / (value.max - value.min));
  const reach = stack(spec);
  return spec.series.map((s, i) =>
    s.values.map((v, c) => {
      if (!bars.includes(s) || v === null) return null;
      const [low, high] = [...reach[i][c]!].sort((a, b) => a - b);
      const middle = plot.x + slot * (c + 0.5) + (spec.stacked ? 0 : bars.indexOf(s) - (lanes - 1) / 2) * thick;
      const bar = { x: middle - thick / 2, y: y(high), w: thick, h: y(low) - y(high) };
      const w = roughWidth(shownAs(spec, s, v), size);
      const long = flat ? ((high - low) / (value.max - value.min)) * plot.w > w * 1.2 + size * 0.6 : bar.h > size * 1.2 + 10;
      const foot = footOn("outEnd", v < 0, bar.y, bar.y + bar.h, size);
      return { bar, number: spec.stacked || !isLabelled(spec, i, c) ? null : { x: middle - w / 2, y: foot - size * CAPS, w, h: size * CAPS }, fits: long };
    }),
  );
}

/**
 * Where every number stands. On a line: above its point, unless a line would run through it there and not elsewhere,
 * and rather there than on a column.
 * On side-by-side bars that can hold it: inside the end when the chart asks for that, and at the foot when a line or
 * one of its numbers is in the way of one at the end. The drawing and the PowerPoint chart both ask here, so they agree.
 */
export function standsOn(spec: ChartSpec, frame: Frame, size: number): { sides: Side[][]; places: Place[][] } {
  const { plot, value } = frame;
  const big = labelSize(spec, size);
  const slot = plot.w / (spec.categories?.length || 1);
  const lined = spec.series.map((s) => spec.type === "line" || (spec.type === "column" && !!s.line));
  const reach = stack(spec);
  const at = (v: number, c: number): Point => [plot.x + slot * (c + 0.5), plot.y + plot.h * (1 - (v - value.min) / (value.max - value.min))];
  const strokes = spec.series.flatMap((s, i) =>
    s.values.flatMap((v, c) => {
      const next = s.values[c + 1];
      return !lined[i] || v == null || next == null ? [] : [{ a: at(reach[i][c]![1], c), b: at(reach[i][c + 1]![1], c + 1), air: (s.width ?? 3.5) / 2 + 2 }];
    }),
  );
  const crossed = (r: Rect) => strokes.reduce((n, { a, b, air }) => n + within(a, b, { x: r.x - air, y: r.y - air, w: r.w + air * 2, h: r.h + air * 2 }), 0);
  const bars = barsOf(spec, frame, big);
  const taken: Rect[] = lined.includes(true) ? bars.flat().flatMap((b) => (b?.number && !b.fits ? [b.number] : [])) : [];
  const sides = spec.series.map((s, i) =>
    s.values.map((v, c): Side => {
      if (!lined[i] || v === null || !isLabelled(spec, i, c)) return "t";
      const w = roughWidth(shownAs(spec, s, v), big);
      const plotted = reach[i][c]![1];
      const tries = (["t", "b", "l", "r"] as const).map((side) => {
        const { x, y, anchor } = spotAt(side, at(plotted, c), dotAt(spec, i, c), big);
        const box: Rect = { x: x - (anchor === "middle" ? w / 2 : anchor === "end" ? w : 0), y: y - big * CAPS, w, h: big * CAPS };
        const outside = side !== "t" && (box.x < plot.x || box.x + w > plot.x + plot.w || y > plot.y + plot.h - 2);
        return { side, box, cost: (outside ? 1e4 : 0) + (taken.some((r) => meet(r, box)) ? 1e3 : 0) + (bars.flat().some((b) => b && meet(b.bar, box)) ? 50 : 0) + crossed(box) };
      });
      const best = tries.reduce((a, b) => (b.cost < a.cost - 2 ? b : a));
      taken.push(best.box);
      return best.side;
    }),
  );
  const hit = bars.flat().some((b) => b?.number && b.fits && (taken.some((r) => meet(r, b.number!)) || crossed(b.number) > 2));
  const held: Place = spec.labelAt === "inside" ? "inEnd" : hit ? "inBase" : "outEnd";
  return { sides, places: bars.map((series) => series.map((b) => (b?.number && b.fits ? held : "outEnd"))) };
}

export type Point = [x: number, y: number];
/** How much of the line from a to b lies inside the box. */
export function within([ax, ay]: Point, [bx, by]: Point, r: Rect): number {
  let [from, to] = [0, 1];
  for (const [p, q] of [[ax - bx, ax - r.x], [bx - ax, r.x + r.w - ax], [ay - by, ay - r.y], [by - ay, r.y + r.h - ay]]) {
    if (!p && q < 0) return 0;
    if (p < 0) from = Math.max(from, q / p);
    else if (p > 0) to = Math.min(to, q / p);
  }
  return Math.max(0, to - from) * Math.hypot(bx - ax, by - ay);
}
