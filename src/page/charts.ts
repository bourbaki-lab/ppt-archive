import { chartProblems, parseChart } from "../chart/spec.ts";
import { keyOf } from "../chart/legend.ts";
import { chartKey, drawChart, layoutChart } from "../chart/svg.ts";
import { hexOf, luminance, rgbOf } from "../color.ts";
import { drawDiagram } from "../diagram/index.ts";
import { against, inkOn, type Look, type Measure, type Style } from "../diagram/kit.ts";
import { parseDiagram } from "../diagram/spec.ts";
import { DRAWS } from "../types.ts";
import { load } from "./picture.ts";
import { color } from "./style.ts";

export type Drawn = { kind: "chart" | "diagram"; svg: string; key: string; current: string | null; error?: string; problems?: ReturnType<typeof chartProblems> };

/** The drawing inside one of them. */
export const PICTURE = "svg[data-chart-key],svg[data-diagram-key]";

/**
 * Draw the charts and diagrams of the slide on the screen at the size the layout gives them, leaving the page as it was.
 * Order matches the source file. `ground` is a picture of the slide without them, to see what colour diagrams stand on.
 */
export async function drawCharts(index: number, ground?: string): Promise<Drawn[]> {
  const ctx = document.createElement("canvas").getContext("2d")!;
  const scene = document.querySelectorAll<HTMLElement>(".deck > .scene")[index];
  const box = scene.getBoundingClientRect();
  const picture = ground ? await load(ground, box) : null;
  return [...scene.querySelectorAll<HTMLElement>(DRAWS)].map((el): Drawn => {
    const kind = el.dataset.chart === undefined ? "diagram" : "chart";
    const old = [...el.children].find((c) => c.matches(PICTURE));
    const current = old?.getAttribute(`data-${kind}-key`) ?? null;
    const after = old?.nextSibling ?? null;
    const paper = picture && groundIn(picture, box, el.getBoundingClientRect());
    old?.remove(); // the drawing must not hold its own box open
    try {
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const size = parseFloat(cs.fontSize);
      const letters = (bold?: boolean): Measure => (t, s, b = bold) => {
        ctx.font = `${b === undefined ? cs.fontWeight : b ? 700 : 400} ${s}px ${cs.fontFamily}`;
        return ctx.measureText(t).width;
      };
      if (kind === "diagram") {
        const spec = parseDiagram(el.dataset.diagram!);
        if (w < 200 || h < 120) throw new Error(`인포그래픽 칸이 너무 작습니다(${Math.round(w)}×${Math.round(h)}). width와 height를 정해 주세요.`);
        // A size that comes down from the slide was not meant for this drawing.
        const free = !el.style.fontSize && size === parseFloat(getComputedStyle(el.parentElement!).fontSize);
        const made = drawDiagram(spec, w, h, { ...dressOf(el, size, paper), ...(free && { free }) }, cs.fontFamily, letters(false));
        return { kind, svg: made.svg, key: made.key, current, problems: { errors: made.trouble, warnings: [] } };
      }
      const spec = parseChart(el.dataset.chart!);
      if (w < 80 || h < 60) throw new Error(`차트 칸이 너무 작습니다(${Math.round(w)}×${Math.round(h)}). width와 height를 정해 주세요.`);
      const measure = letters();
      const svg = drawChart(spec, w, h, { font: "inherit", size, ink: "currentColor" }, measure);
      const problems = chartProblems(spec);
      const { at, rect, widths } = layoutChart(spec, w, h, size, measure).legend;
      if (at !== "none" && (at === "right" ? keyOf(spec, size).name + Math.max(...widths) > rect.w : rect.w > w)) problems.warnings.push("범례가 차트 밖으로 나감. 이름을 줄이거나 차트를 넓히기");
      return { kind, svg, key: chartKey(spec, w, h, size), current, problems };
    } catch (e) {
      return { kind, svg: "", key: "", current, error: (e as Error).message };
    } finally {
      if (old) el.insertBefore(old, after);
    }
  });
}

/** Null for no colour and for currentColor, which is the ink. */
const hex = (css: string) => {
  const c = !/^\s*(currentcolor)?\s*$/i.test(css) && color(css.trim());
  return c ? "#" + c.hex.toLowerCase() : null;
};

/**
 * The colour a drawing stands on: the middle one by lightness of what is seen there, so that the lines of a grid or a
 * thing in the corner do not count. Off a flat ground it is exact, off a gradient or a picture a round number.
 */
function groundIn(picture: ImageData, box: DOMRect, r: DOMRect): string | null {
  const seen: number[][] = [];
  for (let row = 0; row < 24; row++)
    for (let col = 0; col < 40; col++) {
      const x = Math.floor(r.left - box.left + (r.width * (col + 0.5)) / 40);
      const y = Math.floor(r.top - box.top + (r.height * (row + 0.5)) / 24);
      if (x < 0 || y < 0 || x >= picture.width || y >= picture.height) continue;
      const i = (y * picture.width + x) * 4;
      seen.push([...picture.data.slice(i, i + 3)]);
    }
  if (!seen.length) return null;
  seen.sort((a, b) => luminance(a) - luminance(b));
  const middle = seen.slice(Math.floor(seen.length * 0.4), Math.ceil(seen.length * 0.6));
  if (middle.every((c) => c.every((v, k) => v === middle[0][k]))) return hexOf(middle[0]).toLowerCase();
  return hexOf([0, 1, 2].map((k) => Math.min(255, Math.round(middle.reduce((s, c) => s + c[k], 0) / middle.length / 4) * 4))).toLowerCase();
}

/** How this deck dresses its diagrams: the --fig-* properties of its own CSS, with its ink where it says nothing. */
function dressOf(el: HTMLElement, size: number, seen: string | null): Style {
  const cs = getComputedStyle(el);
  const own = (name: string) => cs.getPropertyValue(`--fig-${name}`);
  const wanted = hex(own("ink")) ?? hex(cs.color) ?? "#111111";
  const paper = seen ?? (luminance(rgbOf(wanted)) > 0.4 ? "#14161a" : "#ffffff");
  const ink = against(wanted, paper) < 3 ? inkOn(paper, { ink: wanted, paper }) : wanted;
  const main = hex(own("main")) ?? ink;
  const look = own("look").trim() as Look;
  const number = (name: string, other: number) => (Number.isFinite(parseFloat(own(name))) ? parseFloat(own(name)) : other);
  return {
    main,
    point: hex(own("point")) ?? main,
    ink,
    paper,
    look: ["soft", "solid", "line"].includes(look) ? look : "soft",
    corner: number("corner", 6),
    line: number("line", 2),
    size,
  };
}
