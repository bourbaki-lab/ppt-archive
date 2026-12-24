/**
 * What PowerPoint does to words by itself, seen in PowerPoint for Mac 16.
 * The writer makes up for it and the reader repeats it, so both must use the same numbers.
 */

/** Raised and lowered words are drawn at this share of the size in the file. */
export const RAISED = 2 / 3;
/** Upright letters in vertical text stand this much of their size further apart than in a browser. */
export const STACK = 0.2;

/** The words that decide how high a line is. */
export const biggest = <T extends { size: number; baseline: number }>(lines: T[][]): T => lines.flat().reduce((a, b) => (!b.baseline && (a.baseline || b.size > a.size) ? b : a));

/** How large arrowheads are, in widths of their line. A thin line gets those of one this wide. */
export const TIPS = { sm: 2, med: 3, lg: 5 };
export const THIN = 2.65;
/** Letters that PowerPoint takes from the East Asian font. */
export const WIDE = /[ᄀ-ᇿ⺀-鿿가-힣豈-﫿＀-￯]/;

/** How the letters of a font stand in a line, as shares of their size. */
export type Stand = {
  /** what PowerPoint keeps free below the baseline in a line of 1.2 */
  foot: number;
  /** how high the middle of 가, and of H, lies above the baseline */
  hangul: number;
  latin: number;
  /** how high a browser puts the middle of the line above the baseline */
  middle: number;
};
const STANDS: [RegExp, Stand][] = [
  [/맑은 고딕|Malgun/i, { foot: 0.217, hangul: 0.384, latin: 0.361, middle: 0.424 }],
  [/바탕|Batang|궁서|Gungsuh/i, { foot: 0.17, hangul: 0.365, latin: 0.362, middle: 0.358 }],
  [/Apple SD/i, { foot: 0.3, hangul: 0.367, latin: 0.377, middle: 0.3 }],
  [/AppleMyungjo/i, { foot: 0.323, hangul: 0.365, latin: 0.36, middle: 0.275 }],
  [/Arial Black/i, { foot: 0.253, hangul: 0.384, latin: 0.358, middle: 0.396 }],
  [/Arial|Helvetica/i, { foot: 0.225, hangul: 0.384, latin: 0.36, middle: 0.35 }],
  [/Segoe UI/i, { foot: 0.226, hangul: 0.384, latin: 0.353, middle: 0.414 }],
  [/Consolas/i, { foot: 0.255, hangul: 0.384, latin: 0.321, middle: 0.33 }],
  [/Bahnschrift/i, { foot: 0.238, hangul: 0.384, latin: 0.357, middle: 0.35 }],
  [/Impact/i, { foot: 0.213, hangul: 0.384, latin: 0.395, middle: 0.399 }],
  [/Calibri/i, { foot: 0.251, hangul: 0.384, latin: 0.316, middle: 0.342 }],
];
export const standOf = (font: string): Stand => STANDS.find(([re]) => re.test(font))?.[1] ?? { foot: 0.225, hangul: 0.375, latin: 0.355, middle: 0.35 };

/** The font of some words in a PowerPoint file: `family` as CSS, `own` the names of the one that holds the letters. */
export type Voice = { family: string; weight: number; condensed: boolean; own: string[]; first: string };
/** `office`: null when the font is not on this machine. */
export type Stands = { page: Stand; office: Stand | null };
/** The font this machine shows instead, as far as the fonts of its system go. */
const shown = (font: string) => {
  if (process.platform !== "darwin") return /^Apple|^BM |HeadLineA/.test(font) ? "맑은 고딕" : font;
  return /바탕|궁서|명조|Batang|Gungsuh/i.test(font) ? "AppleMyungjo" : /맑은 고딕|Malgun|돋움|굴림|나눔|함초롬|Segoe|Calibri|Bahnschrift/i.test(font) ? "Apple SD Gothic Neo" : font;
};
/** Without a browser to measure in. */
export const guessStands = ({ own, first }: Voice): Stands => ({ page: { ...standOf(shown(own[0])), middle: standOf(shown(first)).middle }, office: null });

/** A paragraph as a stack of lines: where the middle of its letters lies, and how much of its end does not count as height. */
export type Row = { gap: number; height: number; ink: number; tail: number };
/** In a browser the letters lie `level` below the middle of their line. */
export const pageRow = (gap: number, line: number, lines: number, level: number): Row => ({ gap, height: line * lines, ink: (line * lines) / 2 + level, tail: 0 });
/**
 * PowerPoint cuts a tight line off at the top, but never puts the baseline higher than three quarters down. In a loose
 * line, more than 1.2 times the size, it lies there whatever the font is, and the text as a whole ends right below its
 * last letters.
 */
export function officeRow(gap: number, line: number, lines: number, size: number, foot: number, mid: number): Row {
  const loose = line > size * 1.2 * 1.01;
  const base = loose ? line * 0.75 : Math.max(line * 0.75, line - foot * size);
  return { gap, height: line * lines, ink: (line * (lines - 1)) / 2 + base - mid * size, tail: loose ? line * 0.25 - foot * size : 0 };
}
/** Close to 1.2 it depends on the font which of the two happens, so the writer keeps away from there. */
export const clearOf = (line: number, size: number): number => {
  const share = line / (size * 1.2);
  return share > 0.985 && share < 1.045 ? size * 1.2 * (share < 1.012 ? 0.985 : 1.045) : line;
};

/**
 * The same paragraphs set in two ways. Returns the gaps that make the second look like the first, and how far below
 * it the second then still lies, for text that hangs from the top, sits in the middle or stands on the bottom.
 */
export function match(from: Row[], to: Row[], least = 0): { gaps: number[]; low: { t: number; ctr: number; b: number } } {
  let [a, b, low] = [0, 0, 0];
  const gaps = to.map((row, i) => {
    a += from[i].gap;
    const gap = i ? Math.max(least, a + from[i].ink + low - row.ink - b) : row.gap;
    b += gap;
    if (!i) low = b + row.ink - a - from[0].ink;
    a += from[i].height;
    b += row.height;
    return gap;
  });
  const short = a - from.at(-1)!.tail - (b - to.at(-1)!.tail);
  return { gaps, low: { t: low, ctr: low + short / 2, b: low + short } };
}
