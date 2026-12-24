import type { ChartSpec } from "./chart/spec.ts";
import type { ChartLayout } from "./chart/svg.ts";

/** Everything is measured in slide pixels: a slide is 1280 x 720. */
export const SLIDE = { w: 1280, h: 720 };
/** What draws itself from its own numbers or words: charts and diagrams. */
export const DRAWS = "[data-chart],[data-diagram]";

export type Color = { hex: string; a: number };
export type Stop = { at: number; c: Color };
/** `angle` runs clockwise from "left to right". A radial gradient grows from `center` (fractions of the box) to the farthest corner. */
export type Paint = { solid: Color } | { stops: Stop[]; angle: number } | { stops: Stop[]; center: { x: number; y: number } };
export type Line = Paint & {
  w: number;
  dash?: number[] | null;
  cap?: string;
  join?: string;
  head?: Arrow;
  tail?: Arrow;
};
export type Arrow = { shape: "triangle" | "oval"; size: "sm" | "med" | "lg" };
export type Box = { x: number; y: number; w: number; h: number; rot: number };
export type Seg =
  | ["M" | "L", number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];

/**
 * A stretch of text in one style. `latin` and `ea` are separate because PowerPoint picks the font per script.
 * They are face names ("Avenir Next Heavy"), because PowerPoint has no weights besides bold.
 */
export type Run = {
  t: string;
  latin: string;
  ea: string;
  bold: boolean;
  size: number;
  weight: number;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: Color;
  spacing: number;
  /** Raised or lowered text, as a percent of its size. */
  baseline: number;
  shadow?: { c: Color; x: number; y: number; blur: number };
  /** letters that are nothing but this outline have a `color` one can see through (a: 0) */
  outline?: { w: number; c: Color };
  link?: string;
  /** How wide the browser drew it. */
  w?: number;
};
export type Align = "l" | "ctr" | "r";

export type ShapeNode = Box & {
  k: "shape";
  name: string;
  geom: "rect" | "roundRect" | "ellipse" | "diamond" | "homePlate" | "chevron" | "trapezoid" | "path";
  r?: number;
  /** homePlate, chevron, trapezoid: how far the slant reaches in, in pixels */
  slant?: number;
  /** what lines are tied to it by */
  key?: string;
  /** This shape is such a line. `flat`: it sets out sideways, not up or down. */
  wire?: { form: string; flat: boolean; from: Tie; to: Tie };
  pts?: Seg[];
  fill: Paint | null;
  line: Line | null;
  shadow?: { c: Color; x: number; y: number; blur: number } | null;
  /** Words that belong to the box: one object in PowerPoint instead of a box with a text box on top. */
  text?: { paras: Paragraph[]; pad: { l: number; t: number; r: number; b: number }; anchor: "t" | "ctr" };
};
export type Tie = { key: string; side: "top" | "left" | "bottom" | "right" };
/** `mark` is the sign itself, or the CSS counter style when `number` is set. */
export type Bullet = { mark: string; number?: number; color: Color; indent: number };
export type Paragraph = {
  lines: Run[][];
  lineHeight: number;
  align: Align;
  /** space above, in pixels */
  before: number;
  /** how far the first line starts to the right of the others */
  indent?: number;
  bullet?: Bullet;
  /** Where the letters stand: `level` pixels below the middle of their line. `foot` and `mid` belong to the font (see habits.ts). */
  seat?: { level: number; foot: number; mid: number };
};
export type TextNode = Box & {
  k: "text";
  name: string;
  paras: Paragraph[];
  heading: boolean;
  /** Lines run down the page. "upright": Latin letters stand up too. */
  vertical?: "mixed" | "upright";
};
export type GroupNode = { k: "group"; name: string; kids: Node[] };
/**
 * Something PowerPoint cannot draw. `id` names the element to photograph. `shell`: only the element's own
 * background, what is inside is drawn separately. `words`: its words belong to the picture.
 */
export type RasterNode = Box & { k: "raster"; id: string; why: string; name: string; shell?: boolean; words?: boolean };
export type ImageNode = Box & {
  k: "image";
  name: string;
  src: string;
  /** Fractions cut from each side by object-fit: cover. */
  crop: { l: number; t: number; r: number; b: number };
  r: number;
  alpha: number;
};
export type ChartNode = Box & {
  k: "chart";
  name: string;
  spec: ChartSpec;
  text: { latin: string; ea: string; size: number; color: Color };
  /** Where the page put the plot, so that PowerPoint puts it there too. */
  layout: ChartLayout;
  /** How far the frame in PowerPoint reaches past the drawing, on every side. */
  room?: number;
};
export type Cell = {
  col: number;
  row: number;
  cols: number;
  rows: number;
  fill: Paint | null;
  borders: { l: Edge; t: Edge; r: Edge; b: Edge };
  pad: { l: number; t: number; r: number; b: number };
  anchor: "t" | "ctr" | "b";
  para: Paragraph | null;
  /** For an empty cell: how words typed into it later should look. */
  blank?: { run: Run; align: Align };
};
export type Edge = { w: number; c: Color; dash?: boolean } | null;
export type TableNode = Box & { k: "table"; name: string; colW: number[]; rowH: number[]; cells: Cell[] };
/** For screen readers: what the object shows, or that it only decorates. Neither means that nobody said. */
export type Spoken = { alt?: string; decor?: boolean };
export type Node = (ShapeNode | TextNode | GroupNode | RasterNode | ImageNode | ChartNode | TableNode) & Spoken;

export type SlideData = { bg: Paint; label: string; /** its name in the outline, for a slide that shows no heading */ title?: string; notes: string; nodes: Node[]; /** skipped when the show runs */ hidden?: boolean };
/** A picture ready to be stored in the .pptx. */
export type Media = { bytes: Uint8Array; ext: "png" | "jpeg" | "gif" };
export type Slide = SlideData & { media: Record<string, Media> };
