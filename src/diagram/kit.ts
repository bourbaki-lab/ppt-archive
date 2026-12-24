import { contrast, hexFromLab, labOf, rgbOf } from "../color.ts";

/** Width of words at a size, in the deck's own font. */
export type Measure = (text: string, size: number, bold?: boolean) => number;
export type Rect = { x: number; y: number; w: number; h: number };
export type Look = "soft" | "solid" | "line";
/** How the drawings of a deck are dressed. `paper` is the ground they stand on, `line` the width of a line, `size` that of the words. */
export type Style = { main: string; point: string; ink: string; paper: string; look: Look; corner: number; line: number; size: number; /** the point colour as the deck wrote it, when it is too pale for lines and words on this ground */ pale?: string; /** nobody asked for a size: the drawing chooses one that fills its box */ free?: boolean };
export type Skin = { fill: string; edge: string | null; ink: string; line?: number };
export type Side = "top" | "left" | "bottom" | "right";
/** A shape that lines can be tied to. */
export type Knot = Rect & { key: string };
export type Block = { lines: string[]; size: number; bold: boolean };

/** Words smaller than this are hard to read from the back of a room. */
export const SMALL = 18;
/** Height of a line of words, in letter sizes. */
export const LEAD = 1.26;

export const mix = (a: string, b: string, t: number): string => {
  const [p, q] = [labOf(a), labOf(b)];
  return hexFromLab({ L: p.L + (q.L - p.L) * t, a: p.a + (q.a - p.a) * t, b: p.b + (q.b - p.b) * t });
};
export const against = (a: string, b: string) => contrast(rgbOf(a), rgbOf(b));
export const isDark = (hex: string) => labOf(hex).L < 0.6;
/** The colour of words on a ground: the deck's own ink or paper where that can be read, else black or white. */
export function inkOn(ground: string, s: Pick<Style, "ink" | "paper">): string {
  const best = (list: string[]) => list.toSorted((a, b) => against(b, ground) - against(a, ground))[0];
  const own = against(s.ink, ground) >= 4.55 && against(s.ink, ground) > 0.55 * against(s.paper, ground) ? s.ink : best([s.ink, s.paper]);
  return against(own, ground) >= 4.55 ? own : best(["#ffffff", "#111111"]);
}
/** A colour as the ground of words: light words wherever a shade darker lets them be read, dark ones on what is light itself. */
export function strong(color: string, s: Pick<Style, "ink" | "paper">): Skin {
  const [dark, light] = [s.ink, s.paper].toSorted((a, b) => labOf(a).L - labOf(b).L);
  const white = labOf(light).L > 0.93 ? light : "#ffffff";
  const black = labOf(dark).L < 0.35 ? dark : "#111111";
  for (let t = 0; t < 0.13; t += 0.03) if (against(white, mix(color, "#000000", t)) >= 4.6) return { fill: mix(color, "#000000", t), edge: null, ink: white };
  return { fill: color, edge: null, ink: against(black, color) >= 4.6 ? black : inkOn(color, s) };
}
/** A colour strong enough for words straight on the paper, as near to the wanted one as can be. */
export function wordy(color: string, s: Pick<Style, "ink" | "paper">): string {
  for (let t = 0; t < 1; t += 0.1) if (against(mix(color, s.ink, t), s.paper) >= 4.55) return mix(color, s.ink, t);
  return s.ink;
}

/** The one shape a slide is about. A pale colour, such as yellow on white, keeps its tone and gets an outline where it needs one: darkened it would only be muddy. */
export const loud = (s: Style): Skin => (s.pale ? { fill: s.pale, edge: against(s.pale, s.paper) < 2 ? s.ink : null, ink: inkOn(s.pale, s), line: Math.max(1.5, s.line) } : strong(s.point, s));

/** The clothes of one box. */
export function dress(s: Style, on = false, look: Look = s.look): Skin {
  const c = s.main;
  if (on) return loud(s);
  if (look === "solid") return strong(c, s);
  if (look === "line") return { fill: s.paper, edge: c, ink: s.ink };
  const fill = mix(s.paper, c, isDark(s.paper) ? 0.32 : 0.15);
  return { fill, edge: null, ink: inkOn(fill, s) };
}
/** A lighter version for boxes that matter less. */
export function lighter(s: Style, on = false): Skin {
  const c = on ? s.point : s.main;
  if (s.look === "line") return { fill: s.paper, edge: mix(s.paper, c, 0.5), ink: s.ink, line: Math.min(1.5, s.line) };
  const fill = mix(s.paper, c, isDark(s.paper) ? 0.18 : on ? 0.12 : 0.07);
  return { fill, edge: null, ink: inkOn(fill, s) };
}

/** Break words into lines no wider than `w`, all about as long. Null when a single word is too long for that. */
export function wrap(text: string, w: number, size: number, measure: Measure, bold = false, force = false): string[] | null {
  const width = (s: string) => measure(s, size, bold);
  const out: string[] = [];
  for (const part of text.split("\n")) {
    let words = part.trim().split(/\s+/).filter(Boolean);
    if (words.some((x) => width(x) > w)) {
      if (!force) return null;
      words = words.flatMap((x) => {
        const bits: string[] = [""];
        for (const c of x) width(bits.at(-1)! + c) > w && bits.at(-1) ? bits.push(c) : (bits[bits.length - 1] += c);
        return bits;
      });
    }
    const lay = (limit: number) => {
      const lines: string[] = [];
      for (const word of words) {
        const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
        if (lines.length && width(longer) <= limit) lines[lines.length - 1] = longer;
        else lines.push(word);
      }
      return lines;
    };
    const fewest = lay(w).length;
    if (fewest < 2) {
      out.push(words.join(" "));
      continue;
    }
    let [lo, hi] = [0, w];
    for (let i = 0; i < 12; i++) lay((lo + hi) / 2).length <= fewest ? (hi = (lo + hi) / 2) : (lo = (lo + hi) / 2);
    out.push(...lay(hi));
  }
  return out;
}

export type Said = { name: string; note?: string };
export type Fitted = { size: number; blocks: Block[][]; w: number[]; h: number[] };
export const heightOf = (blocks: Block[]) => blocks.reduce((n, b, i) => n + b.lines.length * b.size * LEAD + (i ? b.size * 0.12 : 0), 0);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const f = (n: number) => String(+n.toFixed(2));

export type BoxForm = { form?: "box" | "pill" | "ellipse" | "diamond" | "path"; d?: [number, number][]; /** the PowerPoint shape that `d` is, and how far its slant reaches in */ shape?: ["homePlate" | "chevron" | "trapezoid", number]; corner?: number; dash?: boolean };
export type WireForm = { form?: "straight" | "elbow" | "curve"; arrow?: boolean; color?: string; width?: number; dash?: boolean; /** where an elbow turns: an x when it leaves sideways, a y when it leaves up or down */ at?: number; /** a way round other boxes: turn here, run along there, turn again */ via?: [number, number, number] };

/** The drawing under way: lines lie below the boxes, words above them. */
export class Board {
  readonly trouble: string[] = [];
  /** Lines of words so far. */
  lines = 0;
  /** Some of the words in the ink are small ones, which need more of a contrast. */
  fine = false;
  private readonly low: string[] = [];
  private readonly middle: string[] = [];
  private readonly high: string[] = [];
  private readonly arrows = new Map<string, string>();
  private n = 0;
  constructor(
    readonly w: number,
    readonly h: number,
    readonly s: Style,
    readonly measure: Measure,
    /** makes names inside the drawing differ from those of the next one */
    readonly tag: string,
  ) {}

  /** The largest size at which every label fits its box. The note is a little smaller than the name. */
  fit(labels: Said[], w: number | number[], h: number | number[], most = Math.round(this.s.size * 1.18), least = Math.min(most, this.s.size, SMALL)): Fitted {
    const at = (v: number | number[], i: number) => (Array.isArray(v) ? v[i] : v);
    const lay = (size: number, force: boolean): Block[][] | null => {
      const list: Block[][] = [];
      for (const [i, one] of labels.entries()) {
        const blocks = this.lay(one, at(w, i), size, force);
        if (!blocks) return null;
        if (heightOf(blocks) > at(h, i) + 0.5) {
          if (!force) return null;
          this.blame(one.name);
        }
        list.push(blocks);
      }
      return list;
    };
    for (let size = most; size >= least; size -= size > 30 ? 2 : 1) {
      const blocks = lay(size, false);
      if (blocks) return this.sized(size, blocks);
    }
    return this.sized(least, lay(least, true)!);
  }
  /** One label at one size, broken into lines. Null when a word is wider than the room for it. */
  lay({ name, note }: Said, w: number, size: number, force = false): Block[] | null {
    const small = Math.max(Math.min(size, SMALL), Math.round(size * 0.86));
    const top = wrap(name, w, size, this.measure, true, force);
    const below = note ? wrap(note, w, small, this.measure, false, force) : [];
    if (!top || !below) return null;
    return [{ lines: top, size, bold: true }, ...(below.length ? [{ lines: below, size: small, bold: false }] : [])];
  }
  widthOf(blocks: Block[]): number {
    return Math.max(0, ...blocks.flatMap((q) => q.lines.map((l) => this.measure(l, q.size, q.bold))));
  }
  blame(words: string): void {
    this.trouble.push(`글이 칸에 넘침: '${words.replace(/\s+/g, " ").slice(0, 20)}'. 글을 줄이거나 그림을 키우기`);
  }
  private sized(size: number, blocks: Block[][]): Fitted {
    return { size, blocks, w: blocks.map((q) => this.widthOf(q)), h: blocks.map(heightOf) };
  }

  /** A shape. What it returns can be tied to others with `wire`. */
  box(r: Rect, skin: Skin, o: BoxForm = {}): Knot {
    const key = `${this.tag}-${++this.n}`;
    const line = skin.edge ? (skin.line ?? this.s.line) : 0;
    const shape = o.form === "diamond" ? "diamond" : o.shape && `${o.shape[0]} ${f(o.shape[1])}`;
    const look = ` data-node="${key}"${shape ? ` data-shape="${shape}"` : ""} style="fill:${skin.fill};stroke:${skin.edge ?? "none"}${line ? `;stroke-width:${f(line)}` : ""}${o.dash ? ";stroke-dasharray:6 5" : ""}"`;
    // A line is painted half outside its shape, and that half must stay on the board too.
    const [x, y, w, h] = [r.x + line / 2, r.y + line / 2, r.w - line, r.h - line];
    const points = o.form === "diamond" ? [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]] : o.d;
    this.middle.push(
      o.form === "ellipse"
        ? `<ellipse cx="${f(x + w / 2)}" cy="${f(y + h / 2)}" rx="${f(w / 2)}" ry="${f(h / 2)}"${look}/>`
        : points
          ? `<polygon points="${points.map((p) => p.map(f).join(",")).join(" ")}"${look}/>`
          : `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${o.form === "pill" ? ` rx="${f(Math.min(w, h) / 2)}"` : (o.corner ?? this.s.corner) ? ` rx="${f(Math.min(o.corner ?? this.s.corner, w / 2, h / 2))}"` : ""}${look}/>`,
    );
    return { ...r, key };
  }

  /** Any other shape, not to be tied to. */
  draw(svg: string, under = false): void {
    (under ? this.low : this.middle).push(svg);
  }
  path(d: string, o: { fill?: string; edge?: string; width?: number; alpha?: number; dash?: string; arrow?: boolean; cap?: string } = {}, under = false): void {
    const line = o.edge ? `;stroke:${o.edge};stroke-width:${f(o.width ?? this.s.line)};stroke-linecap:${o.cap ?? "butt"};stroke-linejoin:round${o.dash ? `;stroke-dasharray:${o.dash}` : ""}` : "";
    this.draw(`<path d="${d.replace(/-?\d+\.\d{3,}/g, (n) => f(+n))}"${o.arrow ? ` marker-end="url(#${this.head(o.edge!)})"` : ""} style="fill:${o.fill ?? "none"}${o.alpha !== undefined ? `;fill-opacity:${f(o.alpha)}` : ""}${line}"/>`, under);
  }
  private head(color: string): string {
    const id = this.arrows.get(color) ?? `${this.tag}-tip${this.arrows.size + 1}`;
    this.arrows.set(color, id);
    return id;
  }

  /** A line from one shape to another, along the way PowerPoint's own connectors take, so that it can stay tied to both. */
  wire(from: Knot, out: Side, to: Knot, into: Side, o: WireForm = {}): void {
    const color = o.color ?? this.s.main;
    const [x1, y1] = portOf(from, out);
    const [x2, y2] = portOf(to, into);
    const flat = out === "left" || out === "right";
    const same = (into === "left" || into === "right") === flat;
    const level = flat ? Math.abs(y1 - y2) < 0.75 : Math.abs(x1 - x2) < 0.75;
    // The connector counts its turns in parts of its own width and height, which may be nothing at all.
    const [dx, dy] = [x2 - x1 || 1, y2 - y1 || 1];
    let [form, d, turns] = ["straightConnector1", `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`, [] as number[]];
    if (o.via && same) {
      const [p, q, r] = o.via;
      [form, d] = ["bentConnector5", flat ? `M${f(x1)} ${f(y1)}H${f(p)}V${f(q)}H${f(r)}V${f(y2)}H${f(x2)}` : `M${f(x1)} ${f(y1)}V${f(p)}H${f(q)}V${f(r)}H${f(x2)}V${f(y2)}`];
      turns = flat ? [(p - x1) / dx, (q - y1) / dy, (r - x1) / dx] : [(p - y1) / dy, (q - x1) / dx, (r - y1) / dy];
    } else if (same && level && o.at === undefined && o.form !== "straight") {
      // Straight for now, but it has to turn square corners once somebody moves one of its boxes.
      [form, turns] = [o.form === "curve" ? "curvedConnector3" : "bentConnector3", [0.5]];
    } else if (o.form !== "straight") {
      const at = o.at ?? (flat ? (x1 + x2) / 2 : (y1 + y2) / 2);
      if (!same) [form, d] = ["bentConnector2", flat ? `M${f(x1)} ${f(y1)}H${f(x2)}V${f(y2)}` : `M${f(x1)} ${f(y1)}V${f(y2)}H${f(x2)}`];
      else {
        turns = [flat ? (at - x1) / dx : (at - y1) / dy];
        if (o.form === "curve")
          [form, d] = [
            "curvedConnector3",
            flat
              ? `M${f(x1)} ${f(y1)}C${f((x1 + at) / 2)} ${f(y1)} ${f(at)} ${f(y1 + (y2 - y1) / 4)} ${f(at)} ${f((y1 + y2) / 2)}C${f(at)} ${f(y1 + (y2 - y1) * 0.75)} ${f((x2 + at) / 2)} ${f(y2)} ${f(x2)} ${f(y2)}`
              : `M${f(x1)} ${f(y1)}C${f(x1)} ${f((y1 + at) / 2)} ${f(x1 + (x2 - x1) / 4)} ${f(at)} ${f((x1 + x2) / 2)} ${f(at)}C${f(x1 + (x2 - x1) * 0.75)} ${f(at)} ${f(x2)} ${f((y2 + at) / 2)} ${f(x2)} ${f(y2)}`,
          ];
        else [form, d] = ["bentConnector3", flat ? `M${f(x1)} ${f(y1)}H${f(at)}V${f(y2)}H${f(x2)}` : `M${f(x1)} ${f(y1)}V${f(at)}H${f(x2)}V${f(y2)}`];
      }
    }
    this.low.push(
      `<path data-wire="${form} ${flat ? "h" : "v"}${turns.map((v) => ` ${+v.toFixed(5)}`).join("")}" data-from="${from.key} ${out}" data-to="${to.key} ${into}" d="${d}"${o.arrow ? ` marker-end="url(#${this.head(color)})"` : ""}` +
        ` style="fill:none;stroke:${color};stroke-width:${f(o.width ?? this.s.line)};stroke-linejoin:round${o.dash ? ";stroke-dasharray:7 5" : ""}"/>`,
    );
  }

  /** Lines of words, one below the other. `y` is the middle of them all. */
  words(lines: string[], x: number, y: number, o: { size?: number; bold?: boolean; ink?: string; anchor?: "start" | "middle" | "end"; over?: boolean } = {}): void {
    const size = o.size ?? this.s.size;
    const step = size * LEAD;
    this.lines += lines.length;
    if ((o.ink ?? this.s.ink) === this.s.ink && size < (o.bold ? 19 : 24)) this.fine = true;
    const top = y - ((lines.length - 1) * step) / 2 + size * 0.35;
    const look = `${o.anchor && o.anchor !== "start" ? ` text-anchor="${o.anchor}"` : ""} style="font:inherit;font-weight:${o.bold ? 700 : 400};font-size:${f(size)}px;letter-spacing:0;fill:${o.ink ?? this.s.ink}"`;
    this.high.push(
      lines.length === 1
        ? `<text x="${f(x)}" y="${f(top)}"${look}>${esc(lines[0])}</text>`
        : `<text${look}>${lines.map((l, i) => `<tspan x="${f(x)}" y="${f(top + i * step)}">${esc(l)}</tspan>`).join("")}</text>`,
    );
  }
  /** A name and the note under it. `y` is the middle of both, or their top with `from: "top"`. */
  label(blocks: Block[], x: number, y: number, ink: string | string[], anchor: "start" | "middle" | "end" = "middle", from: "middle" | "top" = "middle"): void {
    let at = from === "top" ? y : y - heightOf(blocks) / 2;
    blocks.forEach((b, i) => {
      if (i) at += b.size * 0.12;
      const h = b.lines.length * b.size * LEAD;
      this.words(b.lines, x, at + h / 2, { size: b.size, bold: b.bold, ink: Array.isArray(ink) ? (ink[i] ?? ink.at(-1)!) : ink, anchor });
      at += h;
    });
  }

  svg(key: string): string {
    const tip = this.s.line > 2.4 ? 5 : 6;
    const tips = [...this.arrows].map(([color, id]) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="${tip}" markerHeight="${tip}" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" style="fill:${color};stroke:none"/></marker>`).join("");
    return (
      `<svg viewBox="0 0 ${f(this.w)} ${f(this.h)}" width="${f(this.w)}" height="${f(this.h)}" data-diagram-key="${key}" style="display:block;stroke:none;overflow:visible">` +
      (tips && `<defs>${tips}</defs>`) + this.low.join("") + this.middle.join("") + this.high.join("") + "</svg>"
    );
  }
}

export const portOf = (r: Rect, side: Side): [number, number] =>
  side === "top" ? [r.x + r.w / 2, r.y] : side === "bottom" ? [r.x + r.w / 2, r.y + r.h] : side === "left" ? [r.x, r.y + r.h / 2] : [r.x + r.w, r.y + r.h / 2];
export const middle = (r: Rect): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];
export const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** Places in a row for things that would like to be at `want`: in that order, at least `room` apart, inside lo..hi, and moved as little as possible. */
export function spread(want: number[], room: number | number[], lo: number, hi: number): number[] {
  let far = 0;
  const off = want.map((_, i) => (far += i ? (Array.isArray(room) ? room[i - 1] : room) : 0));
  const pools: { sum: number; n: number }[] = [];
  want.forEach((w, i) => {
    pools.push({ sum: w - off[i], n: 1 });
    for (;;) {
      const [a, b] = pools.slice(-2);
      if (!b || a.sum / a.n <= b.sum / b.n) break;
      pools.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  });
  const last = Math.max(lo, hi - far);
  return pools.flatMap((p) => Array<number>(p.n).fill(Math.min(Math.max(p.sum / p.n, lo), last))).map((v, i) => v + off[i]);
}
