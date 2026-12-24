import type { Rect } from "./labels.ts";
import { isHidden, isRound, type ChartSpec } from "./spec.ts";

/**
 * Legends the way PowerPoint for Mac 16 draws them, measured there, so that the drawing and the slide agree.
 * In a row it shares the free width of the box out evenly before, between and after the names. In a list every name
 * gets the same height, and the widest is centred.
 */
export type LegendAt = "none" | "top" | "bottom" | "right";
export type Key = { /** its length */ w: number; /** where the name begins, from the start of the key */ name: number };

/** What the legend names: the series that can be seen, or the pieces of a pie. */
export const entriesOf = (spec: ChartSpec): { i: number; name: string }[] =>
  isRound(spec) ? (spec.categories ?? []).map((name, i) => ({ i, name })) : spec.series.flatMap((s, i) => (isHidden(s) ? [] : [{ i, name: s.name }]));

export const isLine = (spec: ChartSpec, i: number) => spec.type === "line" || (spec.type === "column" && !!spec.series[i].line);

/** A square or a dot grows with the letters. A line has one length, longer when one of the lines is dashed, and beside a line the squares are as long. */
export function keyOf(spec: ChartSpec, size: number): Key {
  const lines = isRound(spec) ? [] : entriesOf(spec).filter(({ i }) => isLine(spec, i));
  if (!lines.length) return { w: size * 0.5, name: size * 0.71 };
  return lines.some(({ i }) => spec.series[i].dash) ? { w: 33, name: 36 } : { w: 25, name: 27.6 };
}

/** Between one name and the next key. PowerPoint puts as much before the first key, so it must fit in the room round the chart. */
const GAP = 0.8;
/** Pixels that PowerPoint adds before the first key. */
const LEAD = 3.5;
/** Height of a row and of a line in a list, in letters. */
const [ROW, PITCH] = [1.35, 1.6875];

/** Where the drawing puts the legend in a chart of w × h. `widths`: how wide the names are. */
export function legendRect(at: LegendAt, key: Key, widths: number[], w: number, h: number, size: number): Rect {
  if (at === "none" || !widths.length) return { x: 0, y: 0, w: 0, h: 0 };
  if (at === "right") {
    const box = { w: Math.min(w * 0.45, key.name + Math.max(...widths) + size * 0.5), h: widths.length * PITCH * size };
    return { ...box, x: w - box.w, y: Math.max(0, (h - box.h) / 2) };
  }
  return { x: 0, y: at === "top" ? 0 : h - ROW * size, w: widths.reduce((n, v) => n + key.name + v + GAP * size, -GAP * size), h: ROW * size };
}

/** Where each key starts, and the middle of its line. */
export function keySpots(at: LegendAt, key: Key, widths: number[], rect: Rect, size: number): { x: number; y: number }[] {
  let x = rect.x;
  return widths.map((v, k) => {
    const spot = { x, y: rect.y + (at === "right" ? PITCH * size * (k + 0.5) : rect.h / 2) };
    if (at !== "right") x += key.name + v + GAP * size;
    return spot;
  });
}

/** The box that makes PowerPoint put the keys in the same places. `widths`: of the names in the slide's own font. */
export function officeBox(at: LegendAt, key: Key, widths: number[], rect: Rect, size: number): Rect {
  if (at === "right") return { x: rect.x - size / 2 - 2, y: rect.y, w: key.name + (widths.length ? Math.max(...widths) : 0) + size, h: rect.h };
  const gap = GAP * size;
  return { x: rect.x - gap - LEAD, y: rect.y, w: widths.reduce((n, v) => n + key.name + v + gap, gap), h: rect.h };
}
