import { entriesOf } from "../chart/legend.ts";
import { biggest, standOf, WIDE } from "../habits.ts";
import type { Node, Paragraph, Run, Slide } from "../types.ts";
import { MARKS, WIDTHS } from "./widths.ts";

/**
 * A deck made on a Mac names fonts that no Windows machine has. PowerPoint then puts in 맑은 고딕, whose letters
 * are 15% wider, and lines run into each other. So the file names fonts that both systems have, and every run
 * keeps the look (`k`: the size at which the letters are equally tall) and the width it had in the browser.
 */
type Twin = { to: string; k: number; bold?: boolean };
const TWINS: [RegExp, Twin][] = [
  [/^Apple SD Gothic Neo (Thin|Ultra ?Light|Light)$/, { to: "맑은 고딕 Semilight", k: 0.93, bold: false }],
  [/^Apple SD Gothic Neo/, { to: "맑은 고딕", k: 0.93 }],
  [/^BM (Yeonsung|Kirang)/i, { to: "맑은 고딕", k: 0.78, bold: true }],
  [/^BM HANNA Air/i, { to: "맑은 고딕", k: 0.85, bold: false }],
  [/^BM (Jua|HANNA)/i, { to: "맑은 고딕", k: 0.91, bold: true }],
  [/^BM /, { to: "맑은 고딕", k: 1, bold: true }],
  [/^HeadLineA/, { to: "맑은 고딕", k: 0.95, bold: true }],
  [/^(GungSeo|PilGi)/, { to: "궁서", k: 0.95 }],
  [/Myungjo|Myeongjo|명조/, { to: "바탕", k: 1 }],
  [/^Helvetica/, { to: "Arial", k: 1 }],
  [/^(Menlo|Monaco|SF Mono)/, { to: "Consolas", k: 1.1 }],
  [/^DIN Condensed/, { to: "Bahnschrift Condensed", k: 1, bold: true }],
  [/^DIN Alternate/, { to: "Bahnschrift SemiCondensed", k: 1, bold: true }],
  [/^(Avenir Next|Avenir|Futura) Condensed/, { to: "Arial Narrow", k: 1 }],
  [/^(Avenir|Futura|Gill Sans|Optima)/, { to: "Segoe UI", k: 1 }],
];
/** Very strong and very thin ones. They hold no Korean and go with no Korean font, so only words without any get them. */
const CUTS: [RegExp, Twin][] = [
  [/^Futura Condensed (Heavy|Black|Extra ?Bold)$/, { to: "Impact", k: 0.96, bold: false }],
  [/Condensed (Heavy|Black|Extra ?Bold)$/, { to: "Impact", k: 0.9, bold: false }],
  [/^(Avenir|Futura|Gill Sans).* (Heavy|Black|Extra ?Bold)$/, { to: "Arial Black", k: 0.99, bold: false }],
  [/^(Helvetica Neue|Avenir Next|Futura|Gill Sans).* (Thin|Ultra ?Light)$|^(Avenir|Gill Sans) Light$/, { to: "Calibri Light", k: 1.12, bold: false }],
];
const twinOf = (font: string, alone = false): Twin | undefined => [...(alone ? CUTS : []), ...TWINS].find(([re]) => re.test(font))?.[1];

const tables = new Map<string, number[]>();
function advance(font: string, bold: boolean, letter: string): number {
  if (WIDE.test(letter)) return 1;
  if (font === "Consolas") return 0.55;
  const face = WIDTHS[font];
  if (!face) return 0.55;
  const list = (bold && face.bold) || face.plain;
  let table = tables.get(list);
  if (!table) tables.set(list, (table = list.split(" ").map((n) => +n / 1000)));
  const code = letter.charCodeAt(0);
  const mark = code >= 32 && code < 127 ? -1 : MARKS.indexOf(letter);
  const idx = code >= 32 && code < 127 ? code - 32 : mark >= 0 ? 95 + mark : -1;
  return (idx >= 0 ? table[idx] : undefined) ?? 0.55;
}

type Faces = { latin: string; ea: string; size: number; bold: boolean };
/** How wide words are in fonts that both systems have, without extra spacing. */
function widthIn({ latin, ea, size, bold }: Faces, words: string): number {
  const korean = WIDE.test(words);
  return [...words.normalize("NFC")].reduce((n, c) => n + advance(korean && !/[A-Za-z0-9]/.test(c) ? ea : latin, bold, c), 0) * size;
}

/** How wide words are as written. */
export const widthOf = (r: Run): number => widthIn(r, r.t) + r.spacing * [...r.t.normalize("NFC")].length;

/** Letters may move this far together or apart, as a share of their size. Digits are narrower than on the Mac. */
const [TIGHTEST, LOOSEST] = [-0.12, 0.05];
/** Words that still run past their place by more than this share of a letter get smaller letters. */
const SPILL = 0.1;

export function shareRun(r: Run): Run {
  const wide = WIDE.test(r.t);
  const [latin, ea] = [twinOf(r.latin, !wide), twinOf(r.ea)];
  if (!latin && !ea) return r;
  const lead = wide ? ea : latin;
  const k = lead?.k ?? 1;
  const bold = lead?.bold ?? r.weight >= 600;
  const out: Run = { ...r, latin: latin?.to ?? r.latin, ea: ea?.to ?? r.ea, bold, size: r.size * k, spacing: r.spacing * k };
  if (r.w && lead) {
    const letters = [...r.t.normalize("NFC")].length;
    const spacing = (r.w - widthIn(out, r.t)) / letters;
    out.spacing = Math.min(out.spacing + LOOSEST * out.size, Math.max(out.spacing + TIGHTEST * out.size, spacing));
    const taken = widthOf(out);
    if (letters > 1 && taken - r.w > SPILL * out.size) Object.assign(out, { size: (out.size * r.w) / taken, spacing: (out.spacing * r.w) / taken });
  }
  return out;
}

/** The same slides in fonts that Windows and the Mac both have. */
export function shareFonts(slides: Slide[]): Slide[] {
  const para = (p: Paragraph): Paragraph => {
    const lines = p.lines.map((l) => l.map(shareRun));
    const flatOld = p.lines.flat();
    if (!flatOld.length) return { ...p, lines };
    const at = flatOld.indexOf(biggest(p.lines));
    const [was, is] = [flatOld[at], lines.flat()[at]];
    const script = WIDE.test(is.t) ? "ea" : "latin";
    const stand = was[script] !== is[script] ? standOf(is[script]) : null;
    return { ...p, lines, ...(p.seat && stand && { seat: { level: p.seat.level, foot: stand.foot, mid: script === "ea" ? stand.hangul : stand.latin } }) };
  };
  const node = (n: Node): Node => {
    switch (n.k) {
      case "group":
        return { ...n, kids: n.kids.map(node) };
      case "text":
        return { ...n, paras: n.paras.map(para) };
      case "shape":
        return n.text ? { ...n, text: { ...n.text, paras: n.text.paras.map(para) } } : n;
      case "table":
        return { ...n, cells: n.cells.map((c) => (c.para ? { ...c, para: para(c.para) } : c.blank ? { ...c, blank: { ...c.blank, run: shareRun(c.blank.run) } } : c)) };
      case "chart": {
        const { size, latin, ea, bold } = shareRun({ ...PLAIN, ...n.text, t: "가" });
        if (latin === n.text.latin && ea === n.text.ea) return n;
        const wide = (words: string) => widthIn({ size, latin, ea, bold }, words);
        const { legend, titles } = n.layout;
        const layout = { ...n.layout, legend: { ...legend, widths: entriesOf(n.spec).map((e) => wide(e.name)) }, titles: { ...titles, width: wide(n.spec.xAxis?.title ?? "") } };
        return { ...n, text: { ...n.text, size, latin, ea }, layout };
      }
      default:
        return n;
    }
  };
  return slides.map((s) => ({ ...s, nodes: s.nodes.map(node) }));
}
const PLAIN = { bold: false, weight: 400, italic: false, underline: false, strike: false, spacing: 0, baseline: 0 };
