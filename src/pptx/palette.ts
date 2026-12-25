import { chroma, contrast, hexFromLab, labOf, rgbOf } from "../color.ts";
import type { Color, Node, Paint, Paragraph, Slide } from "../types.ts";
import { isPlain } from "./shade.ts";

/**
 * A deck's colours by the work they do. PowerPoint offers them for every new shape, text box and chart,
 * so the first accent has to be the deck's main colour and new words have to be readable on the ground.
 */
export type Palette = {
  ground: string;
  ink: string;
  /** a second ground (cards, bands) and a second ink (notes, labels) */
  soft: string;
  quiet: string;
  accents: string[];
  /** How many of the accents the deck really uses. The rest are mixed from the first. */
  used: number;
  /** The slides are full of drawings. Skin, leaves and the like must not turn when someone picks another accent. */
  painted: boolean;
};

type Weights = Map<string, number>;
const add = (m: Weights, hex: string, n: number) => n > 0 && m.set(hex, (m.get(hex) ?? 0) + n);
/** Shadows and tints are no colours of their own. */
const solid = (c: Color, n: number) => (c.a < 0.5 ? 0 : n);
const top = (m: Weights) => [...m].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
const seen = (a: string, b: string) => contrast(rgbOf(a), rgbOf(b));
const far = (a: string, b: string) => Math.hypot(...rgbOf(a).map((v, i) => v - rgbOf(b)[i])) > 30;

/** Measured from what is drawn, not from how often the code names a colour. */
export function paletteOf(slides: Pick<Slide, "bg" | "nodes">[], size: { w: number; h: number }): Palette {
  const full = size.w * size.h;
  const grounds: Weights = new Map([["FFFFFF", 0.15 * slides.length], ["000000", 0.15 * slides.length]]);
  const inks: Weights = new Map();
  const uses: Weights = new Map();
  for (const slide of slides) {
    const here: Weights = new Map();
    const paint = (p: Paint | null | undefined, area: number) => {
      if (!p) return;
      if ("solid" in p) add(here, p.solid.hex, solid(p.solid, area));
      else for (const s of p.stops) add(here, s.c.hex, solid(s.c, area / p.stops.length));
    };
    const write = (paras: Paragraph[]) => {
      for (const r of paras.flatMap((p) => p.lines.flat())) {
        const letters = solid(r.color, r.t.replace(/\s/g, "").length);
        add(inks, r.color.hex, letters * r.size);
        add(here, r.color.hex, letters * r.size ** 2 * 0.2);
      }
    };
    const look = (n: Node): void => {
      if (n.k === "group") n.kids.forEach(look);
      else if (n.k === "text") write(n.paras);
      else if (n.k === "shape") {
        paint(n.fill, n.w * n.h * (n.geom === "path" ? 0.5 : 1));
        paint(n.line, (n.w + n.h) * 2 * (n.line?.w ?? 0));
        write(n.text?.paras ?? []);
      } else if (n.k === "table") {
        for (const c of n.cells) {
          const sum = (list: number[], from: number, count: number) => list.slice(from, from + count).reduce((a, b) => a + b, 0);
          paint(c.fill, sum(n.colW, c.col, c.cols) * sum(n.rowH, c.row, c.rows));
          if (c.para) write([c.para]);
        }
      } else if (n.k === "chart") {
        add(inks, n.text.color.hex, 20 * n.text.size);
        const colors = n.spec.series.flatMap((s) => (s.colors?.length ? s.values.map((_, i) => s.colors![i] ?? s.color) : [s.color])).filter((c) => /^#[0-9a-f]{6}$/i.test(c ?? ""));
        for (const c of colors) add(here, c!.slice(1).toUpperCase(), (n.w * n.h * 0.3) / colors.length);
      }
    };
    slide.nodes.forEach(look);
    // Under a picture that fills the slide the ground itself is hardly seen.
    paint(slide.bg, slide.nodes.some((n) => (n.k === "raster" || n.k === "image") && n.w * n.h > full * 0.9) ? full * 0.3 : full);
    for (const [hex, area] of here) {
      add(grounds, hex, Math.min(1, area / full));
      // A colour met on many slides matters more than one that fills a single slide.
      add(uses, hex, Math.sqrt(Math.min(1, area / full)));
    }
  }
  // The pair that carries most of the words: a slide's own ground may lie hidden under a picture or a sheet of paper.
  let [ground, ink, most] = ["FFFFFF", "111111", 0];
  for (const [g, area] of grounds) for (const [i, letters] of inks) if (area * letters > most && seen(g, i) >= 3.5) [ground, ink, most] = [g, i, area * letters];
  if (!most) {
    ground = top(grounds)[0] ?? ground;
    if (seen(ground, ink) < 4.5) ink = seen(ground, "FFFFFF") > seen(ground, "000000") ? "FFFFFF" : "000000";
  }
  const kept: string[] = [];
  for (const c of top(uses)) if ([ground, ink, ...kept].every((k) => far(k, c))) kept.push(c);
  // A main colour is strong and stands out from the ground: a night sky on navy is large but no accent.
  const force = (c: string) => uses.get(c)! * Math.min(1, chroma(labOf(c)) / 0.1) * Math.min(1, Math.max(0.05, (seen(c, ground) - 1) / 2));
  const vivid = kept.filter((c) => !isPlain(c)).sort((a, b) => force(b) - force(a));
  const plain = kept.filter(isPlain);
  const soft = plain.find((c) => seen(c, ground) < 1.6) ?? ground;
  const quiet = top(inks).find((c) => isPlain(c) && far(c, ink) && seen(c, ground) >= 4.5) ?? ink;
  const accents = [...vivid, ...plain.filter((c) => c !== soft && c !== quiet)].slice(0, 6);
  const own = [...uses.keys()].filter((c) => !isPlain(c) && !accents.includes(c));
  return { ground, ink, soft, quiet, accents: fill(accents, ground, ink), used: accents.length, painted: own.length > 16 };
}

/** A deck of one or two colours still gives six: shades of its main colour, so that a new chart fits in. */
function fill(accents: string[], ground: string, ink: string): string[] {
  const main = labOf(accents[0] ?? ink);
  const mix = (to: string, k: number) => {
    const t = labOf(to);
    return hexFromLab({ L: main.L + (t.L - main.L) * k, a: main.a + (t.a - main.a) * k, b: main.b + (t.b - main.b) * k }).slice(1).toUpperCase();
  };
  const shades = [mix(ground, 0.45), mix(ink, 0.45), mix(ground, 0.7), mix(ink, 0.7), mix(ground, 0.25), mix(ink, 0.25), mix(ground, 0.85)];
  const all = accents.length ? [...accents] : [ink];
  for (const c of shades) if (all.length < 6 && !all.includes(c)) all.push(c);
  while (all.length < 6) all.push(all[0]);
  return all;
}
