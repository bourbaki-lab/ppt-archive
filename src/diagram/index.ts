import { apart, labOf } from "../color.ts";
import { bullet, change, heat, korea, people, sankey, treemap } from "./amount.ts";
import { flow } from "./flow.ts";
import { against, Board, inkOn, mix, sum, type Measure, type Style } from "./kit.ts";
import { cycle, pyramid, steps, timeline } from "./order.ts";
import { matrix, venn } from "./relate.ts";
import type { DiagramSpec } from "./spec.ts";
import { fishbone, mindmap, org, type Branch } from "./tree.ts";

/** Goes up when the drawings themselves change, so that every deck asks for new ones. */
const DRAWING = 4;
/** The sizes a drawing may choose from: from what can be read at the back of a room up to what still leaves the title the largest words. */
const SIZES = [22, 24, 26, 28, 30];

export function diagramKey(spec: DiagramSpec, w: number, h: number, style: Style, font: string): string {
  let n = 5381;
  for (const c of [DRAWING, JSON.stringify(spec), Math.round(w), Math.round(h), JSON.stringify(style), font].join("|")) n = ((n * 33) ^ c.codePointAt(0)!) >>> 0;
  return n.toString(36);
}

/** What the deck asks for, with the drawing's own wishes on top, in colours that can be seen on this ground. */
export function styleOf(deck: Style, own: Partial<Style>): Style {
  const s = { ...deck, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined)) } as Style;
  // The colour of the ground itself shows nothing on it. There the ink stands in.
  const other = (c: string) => (apart(c, s.paper) < 0.05 ? s.ink : c);
  const seen = (c: string) => {
    for (let t = 0; t < 0.8; t += 0.1) if (against(mix(c, s.ink, t), s.paper) >= 2.6) return mix(c, s.ink, t);
    return s.ink;
  };
  const [main, point] = [other(s.main), other(s.point)];
  const pale = against(point, s.paper) < 2.6 && labOf(point).L > 0.7 ? point : undefined;
  return { ...s, main: seen(main), point: seen(point), pale };
}

const leaves = (b: Branch | string): number => (typeof b === "string" || !b.kids?.length ? 1 : sum(b.kids.map(leaves)));

/** The ways one drawing can be laid out. The first is the usual one. */
function waysOf(spec: DiagramSpec): ((b: Board) => number)[] {
  switch (spec.type) {
    // Too many boxes side by side are small ones, so then the lowest level is piled up first.
    case "org": return (spec.hang === undefined ? (leaves(spec.root) > 6 ? [true, false] : [false, true]) : [spec.hang]).map((hang) => (b) => org(b, spec, hang));
    case "flow": return (spec.down === undefined ? [false, true] : [spec.down]).map((down) => (b) => flow(b, spec, down));
    case "mindmap": return [(b) => mindmap(b, spec)];
    case "fishbone": return [(b) => fishbone(b, spec)];
    case "steps": return [(b) => steps(b, spec)];
    case "cycle": return [(b) => cycle(b, spec)];
    case "pyramid": return [(b) => pyramid(b, spec)];
    case "timeline": return [(b) => timeline(b, spec)];
    case "venn": return [(b) => venn(b, spec)];
    case "matrix": return [(b) => matrix(b, spec)];
    case "treemap": return [(b) => treemap(b, spec)];
    case "sankey": return [(b) => sankey(b, spec)];
    case "people": return [(b) => people(b, spec)];
    case "korea": return [(b) => korea(b, spec)];
    case "change": return [(b) => change(b, spec)];
    case "bullet": return [(b) => bullet(b, spec)];
    case "heat": return [(b) => heat(b, spec)];
  }
}

export type Drawing = { svg: string; key: string; trouble: string[]; /** size of the smallest names in it */ size: number };
/** Draw it into a box of this size: the usual way when its words are large enough, else the way that makes them largest. */
export function drawDiagram(spec: DiagramSpec, w: number, h: number, deck: Style, font: string, measure: Measure): Drawing {
  const { main, point, look, corner, line } = spec;
  const style = styleOf(deck, { main, point, look, corner, line });
  const key = diagramKey(spec, w, h, deck, font);
  const at = (way: (b: Board) => number, letters: number): Drawing & { lines: number } => {
    const paint = (ink: string) => {
      const board = new Board(w, h, { ...style, ink, size: letters }, measure, "d" + key);
      return { board, size: way(board) };
    };
    let { board, size } = paint(style.ink);
    // The ink of the deck stays for large words. Small ones have to be told from the ground more easily.
    if (board.fine && against(style.ink, style.paper) < 4.5) ({ board, size } = paint(inkOn(style.paper, style)));
    return { svg: board.svg(key), key, trouble: [...new Set(board.trouble)], size, lines: board.lines };
  };
  const make = (way: (b: Board) => number): Drawing => {
    if (!deck.free) return at(way, deck.size);
    const tries = [...new Set([...SIZES, Math.min(40, Math.round(deck.size))])].filter((s) => s >= SIZES[0]).sort((a, b) => a - b).map((s) => ({ s, d: at(way, s) }));
    const good = tries.filter(({ d }) => !d.trouble.length);
    // The largest, but every name that has to be broken for it takes four points off.
    const worth = ({ s, d }: (typeof tries)[number]) => s - 4 * d.lines;
    return good.length ? good.reduce((best, one) => (worth(one) > worth(best) ? one : best)).d : tries[0].d;
  };
  const made = waysOf(spec).map(make);
  // Asked to run one way where only the other fits: that is what to say, not that the words are too long.
  if (spec.type === "flow" && spec.down !== undefined && made[0].trouble.length && !make((b) => flow(b, spec, !spec.down)).trouble.length)
    made[0].trouble = [`이 칸에는 ${spec.down ? "아래로" : "옆으로"} 다 들어가지 않음: "down"을 지우면 ${spec.down ? "옆으로" : "아래로"} 놓임`];
  return made.reduce((best, one) => (one.trouble.length < best.trouble.length || (one.trouble.length === best.trouble.length && best.size < Math.min(deck.free ? 26 : deck.size, 20) && one.size > best.size + 1) ? one : best));
}
