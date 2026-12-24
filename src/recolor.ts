import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import { auditDeck } from "./check.ts";
import { apart, chroma, contrast, hexFromLab, hexOf, hueGap, labOf, rgbOf, type Lab } from "./color.ts";
import type { Audit, Pair } from "./page/audit.ts";

/** The jobs colours do in a deck. */
export type Roles = { bg: string; ink: string; primary: string; accent?: string; alert?: string };
const JOBS = ["primary", "accent", "alert"] as const;
type Job = (typeof JOBS)[number];

const VIVID = 0.055;
/** Below this a colour is grey to the eye, even beside another hue. */
const PALE = 0.012;

/** On a coloured ground, its own tints and shades are ground too, not a strong colour standing on it. */
const ofGround = (c: Lab, bg: Lab) => chroma(bg) > VIVID * 0.6 && hueGap(c, bg) < 0.45 && Math.abs(c.L - bg.L) < 0.22;

/** Read the jobs off the finished slides: what covers most, what most words use, which strong colours stand out. */
export function rolesOf(slides: Audit[]): Roles & { strong: string[]; weight: Map<string, number> } {
  const [flat, near, words] = [0, 0, 0].map(() => new Map<string, number>());
  const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  for (const s of slides) {
    for (const [hex, share] of Object.entries(s.areas.flat)) add(flat, hex, share / slides.length);
    for (const [hex, share] of Object.entries(s.areas.near)) add(near, hex, share / slides.length);
    for (const p of s.pairs) add(words, p.fg, 1);
  }
  const most = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]);
  // A textured ground has no common colour of its own: then the look-alikes decide. Slides full of pictures have neither.
  const textured = most(flat)[0]?.[1] < 0.15 && most(near)[0]?.[1] > 0.1;
  const bg = most(textured ? near : flat)[0]?.[0] ?? "#ffffff";
  // Captions often outnumber the main text, so among the common word colours the strongest one is the ink.
  const all = [...words.values()].reduce((a, b) => a + b, 0);
  const against = (hex: string) => contrast(rgbOf(hex), rgbOf(bg));
  const common = most(words).filter(([hex, n]) => n > all * 0.05 && against(hex) >= 4.5).map(([hex]) => hex);
  const grey = common.filter((hex) => chroma(labOf(hex)) < 0.09);
  const ink = (grey.length ? grey : common).sort((a, b) => against(b) - against(a))[0] ?? "#111111";
  // One full-slide splash must not outweigh a colour that is on every slide.
  const weight = new Map<string, number>();
  for (const s of slides) for (const [hex, share] of Object.entries(s.areas.flat)) if (chroma(labOf(hex)) > VIVID) add(weight, hex, Math.min(share, 0.12));
  for (const [hex, n] of words) if (chroma(labOf(hex)) > VIVID) add(weight, hex, n * 0.004);
  const strong: string[] = [];
  for (const [hex] of most(weight)) if (hex !== ink && !ofGround(labOf(hex), labOf(bg)) && strong.every((k) => hueGap(labOf(k), labOf(hex)) > KIN)) strong.push(hex);
  return { bg, ink, primary: strong[0] ?? ink, accent: strong[1], alert: strong[2], strong, weight };
}

/** Colours this close in hue are one colour in several strengths. */
const KIN = 0.6;

/**
 * A function from old colour to new. Greys keep their place on the way from ground to ink. A strong colour goes to
 * the new colour with the same job, and its tints and shades keep their distance to the ground and to the ink.
 * `stands` names the strength of each colour that the new one takes the place of. Where ground and ink stay, so does
 * every colour that has nothing to do with the ones that change.
 */
export function colorMap(from: Roles, to: Roles, stands: Roles = from): (hex: string) => string {
  const [bg, ink, bg2, ink2] = [from.bg, from.ink, to.bg, to.ink].map(labOf);
  const jobs = JOBS.flatMap((k) => (from[k] ? [{ hue: labOf(from[k]!), old: labOf(stands[k]!), new: labOf(to[k] ?? stands[k]!), kept: (to[k] ?? stands[k]) === stands[k] }] : []));
  const between = (v: number, a: number, b: number) => (Math.abs(b - a) < 1e-4 ? 0 : (v - a) / (b - a));
  const mix = (a: Lab, b: Lab, t: number): Lab => ({ L: a.L + (b.L - a.L) * t, a: a.a + (b.a - a.a) * t, b: a.b + (b.b - a.b) * t });
  const dark = bg2.L < ink2.L;
  const turned = dark !== bg.L < ink.L;
  const calm = from.bg === to.bg && from.ink === to.ink;
  /** The palest tints of a strong colour are nearly grey, yet beside the new colour they show the old hue. On a ground of that hue they belong to the ground. */
  const paleOf = (c: Lab) =>
    chroma(c) > PALE && Math.abs(c.L - bg.L) < 0.2 && Math.abs(c.L - bg.L) < Math.abs(c.L - ink.L)
      ? jobs.find((j) => !j.kept && hueGap(j.hue, c) < 0.35 && !(chroma(bg) > PALE / 2 && hueGap(j.hue, bg) < KIN))
      : undefined;
  return (hex) => {
    const c = labOf(hex);
    if (chroma(c) < VIVID * 0.6 || !jobs.length || ofGround(c, bg)) {
      const pale = calm && hex !== from.bg ? paleOf(c) : undefined;
      if (pale) return hexFromLab({ L: c.L, ...toned(c, pale) });
      if (calm) return hex;
      const t = between(c.L, bg.L, ink.L);
      // Whiter than the ground, or blacker than the ink: step past the new one by as much. A dark deck has its cards lighter than the ground.
      if (t < 0) return hexFromLab({ ...bg2, L: Math.min(1, Math.max(0, bg2.L + (turned ? (dark ? 0.6 : 1) * Math.abs(c.L - bg.L) : c.L - bg.L))) });
      if (t > 1) return hexFromLab({ ...ink2, L: Math.min(1, Math.max(0, ink2.L + (dark ? 1 : -1) * Math.abs(c.L - ink.L))) });
      return hexFromLab(mix(bg2, ink2, t));
    }
    const job = jobs.reduce((a, b) => (hueGap(b.hue, c) < hueGap(a.hue, c) - 1e-6 ? b : a));
    if (calm && (job.kept || hueGap(job.hue, c) > KIN)) return hex;
    const toward = (c.L - job.old.L) * (bg.L - job.old.L) > 0 ? [bg, bg2] : [ink, ink2];
    const t = Math.min(1, Math.max(0, between(c.L, job.old.L, toward[0].L)));
    const L = job.new.L + (toward[1].L - job.new.L) * t;
    if (job.kept) return hexFromLab({ L, a: c.a, b: c.b });
    return hexFromLab({ L, ...toned(c, job) });
  };
}
/** The new hue, as strong beside the new colour as this one was beside the old. */
const toned = (c: Lab, job: { old: Lab; new: Lab }) => {
  const strength = Math.min(1.25, chroma(c) / Math.max(0.03, chroma(job.old)));
  return { a: job.new.a * strength, b: job.new.b * strength };
};

/**
 * Lighten or darken colours until words read as well as before, or as well as the rules ask (`strict`: always the rules).
 * First words and strong grounds that can move without spoiling another pair, then those that help more than they spoil,
 * and among these the colours that were asked for (`asked`). Greys that serve as a ground stay put: moving one would move
 * the ground under other words. Returns the pairs that still fail.
 */
function keepReadable(map: Map<string, string>, written: Set<string>, all: Pair[], strict: boolean, asked: Set<string>): Pair[] {
  // The dimmest words of every two colours speak for the others.
  const pairs = [...new Map(all.toSorted((a, b) => b.dim - a.dim).map((p) => [p.fg + p.bg + p.big, p])).values()];
  const grounds = new Set(pairs.map((p) => p.bg));
  const need = new Map(pairs.map((p) => [p, Math.min(20, (p.big ? 3.05 : 4.55) / p.dim, strict ? 21 : contrast(rgbOf(p.fg), rgbOf(p.bg)))]));
  /** How far a pair falls short of what it needs: 0 when it reads well. */
  const short = (p: Pair) => Math.max(0, (need.get(p)! - 0.01) / contrast(rgbOf(map.get(p.fg)!), rgbOf(map.get(p.bg)!)) - 1);
  const fails = (p: Pair) => short(p) > 0;
  const settle = (hex: string, careful: boolean) => {
    const mine = pairs.filter((p) => p.fg === hex || p.bg === hex);
    const good = mine.filter((p) => !fails(p));
    // Fewer pairs that fail come first; with as many, those that fall short by less.
    const total = () => mine.reduce((n, p) => n + (fails(p) ? 1 + short(p) / 1000 : 0), 0);
    const lab = labOf(map.get(hex)!);
    let best = map.get(hex)!;
    let left = total();
    for (let step = 1; step <= 40 && left; step++)
      for (const side of [1, -1]) {
        const L = lab.L + side * step * 0.02;
        if (L < 0 || L > 1) continue;
        map.set(hex, hexFromLab({ ...lab, L }));
        const n = total();
        if (n < left && !(careful && good.some(fails))) [best, left] = [map.get(hex)!, n];
      }
    map.set(hex, best);
  };
  const words = [...new Set(pairs.map((p) => p.fg))].filter((hex) => written.has(hex) && !grounds.has(hex));
  const strong = [...grounds].filter((hex) => written.has(hex) && chroma(labOf(hex)) > VIVID);
  for (const hex of [...words, ...strong]) if (!asked.has(hex)) settle(hex, true);
  for (const hex of [...strong, ...words]) settle(hex, false);
  return pairs.filter(fails);
}

const HEX = /#([0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z_-])/gi;
const RGB = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/gi;
const TAG = /<[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
/** Where a colour is a colour. Elsewhere "white" may be the name of a class or a word on the slide. */
const PAINT = /(\s(?:style|fill|stroke|color|(?:stop|flood|lighting)-color)\s*=\s*)("[^"]*"|'[^']*')/gi;
const DRAWN = /(\sdata-(?:chart|diagram)\s*=\s*)("[^"]*"|'[^']*')/gi;

const DATA_COLOR = /("(?:color|labelColor|main|point|bg|paper|ink|accent\d?|alert|surface)"\s*:\s*"[^"]*"|"colors"\s*:\s*\[[^\]]*\])/gi;

/** Every colour written in the source. Scripts, the page counter, the desk around the slides and all words are left alone. */
export function eachColor(html: string, change: (hex: string) => string): string {
  const one = (hex: string) => change("#" + (hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex).toLowerCase());
  const codes = (part: string) =>
    part
      .replace(HEX, (all, hex: string, where: number, text: string) => (/url\(["']?$/.test(text.slice(Math.max(0, where - 5), where)) ? all : one(hex)))
      .replace(RGB, (all, r, g, b) => {
        const sep = all.includes(",") ? "," : " ";
        return all.replace(/\d+[\s,]+\d+[\s,]+\d+/, rgbOf(change(hexOf([+r, +g, +b]))).join(sep));
      });
  const swap = (part: string) => codes(part).replace(/(^["']|=["']|[:,\s])(white|black)(?=[\s;,)"'}!]|$)/gi, (_, before: string, name: string) => before + change(name.toLowerCase() === "white" ? "#ffffff" : "#000000"));
  const tag = (all: string) =>
    all
      .replace(PAINT, (_, name: string, value: string) => name + swap(value))
      .replace(DRAWN, (_, name: string, value: string) => name + value.replace(DATA_COLOR, (seg) => codes(seg)));
  const rule = (all: string, selector: string, body: string) => {
    if (/\.hud\b/.test(selector)) return all;
    // text[fill="#fff"] has to follow the attribute it looks for; an id such as #abc is no colour.
    const name = selector.replace(/\[(?:style|fill|stroke|color|(?:stop|flood|lighting)-color)\b[^\]]*\]/gi, swap);
    if (!/(^|[,\s>])body\s*$/.test(name)) return `${name}{${swap(body)}}`;
    return `${name}{${body.replace(/[^;]+/g, (line) => (/^\s*background/.test(line) ? line : swap(line)))}}`;
  };
  return html
    .split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)/i)
    .map((part) => (/^<script\b/i.test(part) ? part : /^<style\b/i.test(part) ? part.replace(/([^{}]*)\{([^{}]*)\}/g, rule) : part.replace(TAG, tag)))
    .join("");
}

export type Recolored = {
  html: string;
  from: Roles;
  /** Words that are still hard to read, as the checker puts it. */
  weak: string[];
  /** The deck's own ground was kept because its words did not survive the new one. */
  keptGround: boolean;
  /** The main colour as it is seen now: not the one asked for where words did not survive that one. Null in a design without a strong colour, where it has no place. */
  main: string | null;
};

/** The same deck in other colours. `to` may name only the strong colours; ground and ink then stay. */
export async function recolorDeck(browser: Browser, file: string, colors: Partial<Roles> & { primary: string }): Promise<Recolored> {
  const to = Object.fromEntries(Object.entries(colors).map(([job, hex]) => [job, hex?.toLowerCase()])) as typeof colors;
  const source = await Bun.file(file).text();
  const slides = await auditDeck(browser, file);
  const { weight, strong: _all, ...from } = rolesOf(slides);
  const old = new Set(faint(slides));
  const paint = (want: Partial<Roles> & { primary: string }) => {
    const { html, main } = recolor(source, slides, from, weight, { bg: want.bg ?? from.bg, ink: want.ink ?? from.ink, ...want });
    return touchUp(browser, html, old, main);
  };
  const whole = await paint(to);
  if (!whole.weak.length) return { ...whole, from, keptGround: false };
  if (!to.bg) {
    // Words on a see-through field of the main colour are out of reach: only another strength of it saves them.
    let best = whole;
    const lab = labOf(whole.main ?? to.primary);
    for (const by of [-0.08, 0.08, -0.16, 0.16, -0.26]) {
      const other = await paint({ ...to, primary: hexFromLab({ ...lab, L: Math.min(1, Math.max(0, lab.L + by)) }) });
      if (other.weak.length < best.weak.length) best = other;
      if (!best.weak.length) break;
    }
    return { ...best, from, keptGround: false };
  }
  const { bg: _, ink: __, ...strong } = to;
  const partly = await paint(strong);
  return partly.weak.length < whole.weak.length ? { ...partly, from, keptGround: true } : { ...whole, from, keptGround: false };
}

/**
 * A strong colour comes in several strengths: a pale field, the colour itself, a dark one for words. The new colour takes the
 * place of the most seen one if words survive that, else of another common one that is about as light. The rest keeps its
 * distance. When there is none, the new colour gives way: the nearest lighter or darker strength of it that words survive.
 */
export function recolor(source: string, slides: Audit[], from: Roles, weight: Map<string, number>, to: Roles): { html: string; main: string | null; map: Map<string, string> } {
  const written = new Set<string>();
  eachColor(source, (hex) => (written.add(hex), hex));
  const place = (hex: string, r: Roles) => {
    const span = labOf(r.ink).L - labOf(r.bg).L;
    return Math.abs(span) < 1e-4 ? 0.5 : (labOf(hex).L - labOf(r.bg).L) / span;
  };
  const nearest = (hex: string) => JOBS.filter((k) => from[k]).sort((a, b) => hueGap(labOf(from[a]!), labOf(hex)) - hueGap(labOf(from[b]!), labOf(hex)))[0];
  const stands: Roles = { ...from };
  const goal: Roles = { ...to };
  let lead: string | null = null;
  const asked = new Set<string>();
  const plan = () => planOf(source, slides, colorMap(from, goal, stands), false, asked);
  for (const job of JOBS) {
    const [old, want] = [from[job], to[job]];
    if (!old || !want || want === old) continue;
    const kin = [...weight].filter(([hex]) => written.has(hex) && hex !== from.ink && !ofGround(labOf(hex), labOf(from.bg)) && nearest(hex) === job && hueGap(labOf(hex), labOf(old)) <= KIN).sort((a, b) => b[1] - a[1]);
    if (!kin.length) continue;
    const family = new Set(kin.map(([hex]) => hex));
    const heavy = kin.filter(([, n]) => n >= 0.2 * kin[0][1]).map(([hex]) => hex);
    const like = heavy.slice(1).sort((a, b) => Math.abs(place(a, from) - place(want, to)) - Math.abs(place(b, from) - place(want, to)));
    const fits = (hex: string, tone = want) => {
      [stands[job], goal[job]] = [hex, tone];
      asked.add(hex);
      const { map, left } = plan();
      asked.delete(hex);
      return map.get(hex) === tone && !left.some((p) => family.has(p.fg) || family.has(p.bg));
    };
    const whole = [heavy[0], ...like].find((hex) => fits(hex));
    if (!whole && !tones(want).some((tone) => fits(heavy[0], tone))) goal[job] = want;
    stands[job] = whole ?? heavy[0];
    asked.add(stands[job]!);
    if (job === "primary") lead = stands[job]!;
  }
  const { map } = plan();
  return { html: eachColor(source, (hex) => map.get(hex)!), main: lead && map.get(lead)!, map };
}

/** The same colour lighter and darker, the nearest first. */
const tones = (hex: string) => {
  const lab = labOf(hex);
  return Array.from({ length: 80 }, (_, k) => lab.L + (k % 2 ? 1 : -1) * (Math.floor(k / 2) + 1) * 0.02).flatMap((L) => (L > 0 && L < 1 ? [hexFromLab({ ...lab, L })] : []));
};

const faint = (slides: Audit[]) => slides.flatMap((s, i) => s.errors.filter((m) => m.startsWith("글자가 바탕과")).map((m) => `${i + 1}장 ${m}`));

/** What every colour of the source becomes, and the words that would still be hard to read. */
function planOf(source: string, slides: Audit[], change: (hex: string) => string, strict: boolean, asked: Set<string>): { map: Map<string, string>; left: Pair[] } {
  const map = new Map<string, string>();
  eachColor(source, (hex) => (map.has(hex) || map.set(hex, change(hex)), hex));
  const written = new Set(map.keys());
  // A ground a hair off a written colour, such as a shaded card, moves together with that colour.
  const twins = new Map<string, string>();
  const twin = (hex: string) => {
    if (written.has(hex)) return hex;
    if (!twins.has(hex)) twins.set(hex, [...written].find((w) => apart(w, hex) < 0.02) ?? hex);
    return twins.get(hex)!;
  };
  const pairs = slides.flatMap((s) => s.pairs).map((p) => ({ ...p, bg: twin(p.bg) }));
  // Grounds that are blends or pictures are not written anywhere; words without a colour of their own stay black.
  for (const p of pairs) {
    if (!map.has(p.bg)) map.set(p.bg, change(p.bg));
    if (!map.has(p.fg)) map.set(p.fg, p.fg);
  }
  return { map, left: keepReadable(map, written, pairs, strict, asked) };
}

/** Words on blends and pictures can only be judged on the finished slide: look again and correct what is left. */
async function touchUp(browser: Browser, html: string, old: Set<string>, main: string | null): Promise<Pick<Recolored, "html" | "weak" | "main">> {
  const file = join(tmpdir(), `hanjang-${crypto.randomUUID()}.html`);
  try {
    for (let round = 0; ; round++) {
      await Bun.write(file, html);
      const slides = await auditDeck(browser, file);
      const weak = faint(slides).filter((m) => !old.has(m));
      if (!weak.length || round === 2) return { html, weak, main };
      const { map } = planOf(html, slides, (hex) => hex, true, new Set(main ? [main] : []));
      html = eachColor(html, (hex) => map.get(hex)!);
      main = main && (map.get(main) ?? main);
    }
  } finally {
    rmSync(file, { force: true });
  }
}
