/** Numbers that look random and are the same every time (mulberry32). */
export function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Dice = () => number;
export const pick = <T>(roll: Dice, list: T[]): T => list[Math.floor(roll() * list.length)];

/** A number as reports write them: amounts of any length, shares, small counts. */
export function amount(roll: Dice): string {
  const kind = roll();
  if (kind < 0.6) return Math.floor(roll() ** 3 * 9e6).toLocaleString("en-US");
  return kind < 0.8 ? `${(roll() * 100).toFixed(1)}%` : String(Math.floor(roll() * 999));
}

const numbersIn = (text: string) => text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];

/** What was written but not read, and what was read but never written. Both are empty when every number came through. */
export function differences(written: string[], read: string): { lost: string[]; invented: string[] } {
  const left = new Map<string, number>();
  for (const n of numbersIn(read.replace(/^\[\d+[쪽장]\].*$/gm, ""))) left.set(n, (left.get(n) ?? 0) + 1);
  const lost = written.flatMap(numbersIn).filter((n) => {
    const count = left.get(n) ?? 0;
    if (count) left.set(n, count - 1);
    return !count;
  });
  return { lost, invented: [...left].flatMap(([n, count]) => Array<string>(count).fill(n)) };
}

/** Rows of cells that do not begin a row of a table in the text, every cell in its column. */
export const broken = (rows: string[][], read: string): string[] => {
  const lines = read.split("\n").map((l) => l.replace(/\s*\|\s*/g, "|"));
  return rows.map((r) => `|${r.join("|")}|`).filter((r) => !lines.some((l) => l.startsWith(r)));
};
