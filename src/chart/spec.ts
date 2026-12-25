/**
 * One description of a chart, used three ways: drawn as SVG in the HTML deck, written as a native
 * PowerPoint chart (numbers stay editable), and read back from a .pptx.
 */
import { strayKeys, type Keys } from "../keys.ts";

export type ChartType = "column" | "bar" | "line" | "area" | "pie" | "doughnut" | "scatter";
export const CHART_TYPES: ChartType[] = ["column", "bar", "line", "area", "pie", "doughnut", "scatter"];

/** Which points are picked out: all, none, only the last one, or the ones at these places (counted from 0). */
export type Labels = boolean | "last" | number[];

export type Series = {
  name: string;
  values: (number | null)[];
  /** scatter only: the horizontal positions */
  x?: number[];
  /** "none" leaves the series out of sight: the lift under a waterfall or a range bar */
  color?: string;
  /** colour of single points, e.g. to pick out one bar */
  colors?: (string | null)[];
  /** draw this series as a line over the columns */
  line?: boolean;
  /** how the labels of this series are written, when they differ from the rest: '"+"0' */
  format?: string;
  /** when this series is labelled differently from the rest */
  labels?: Labels;
  /** colour of the numbers, when it is not the ink (bars) or the line's own colour */
  labelColor?: string;
  /** bars and slices: a line around each piece. In the colour of the ground it reads as a gap. */
  outline?: { color: string; width?: number };
  /** lines only: which points get a dot, when not all of them do */
  dots?: Labels;
  /** lines only: a broken line, for forecasts and targets */
  dash?: boolean;
  /** lines only: thickness in pixels (3.5) */
  width?: number;
};

export type ChartSpec = {
  type: ChartType;
  categories?: string[];
  series: Series[];
  stacked?: boolean | "percent";
  labels?: Labels;
  /** size of the numbers on the chart, when it differs from the other words */
  labelSize?: number;
  /** numbers of side-by-side bars go inside the bar's end instead of past it */
  labelAt?: "inside";
  /** Excel-style: "#,##0", "0.0", "0%", '#,##0"명"' */
  format?: string;
  axis?: { min?: number; max?: number; step?: number; title?: string; hide?: boolean };
  /** with categories: `hide` leaves their names out, `step` writes every nth one, `line: false` leaves out the line the bars stand on */
  xAxis?: { min?: number; max?: number; step?: number; title?: string; hide?: boolean; line?: boolean };
  legend?: "none" | "top" | "bottom" | "right";
  /** space between columns, percent of a column's width */
  gap?: number;
  grid?: boolean;
  /** line and scatter: size of the dots, 0 for none */
  dot?: number;
};

const SPEC: Keys<ChartSpec> = { type: 1, categories: 1, series: 1, stacked: 1, labels: 1, labelSize: 1, labelAt: 1, format: 1, axis: 1, xAxis: 1, legend: 1, gap: 1, grid: 1, dot: 1 };
const SERIES: Keys<Series> = { name: 1, values: 1, x: 1, color: 1, colors: 1, line: 1, format: 1, labels: 1, labelColor: 1, outline: 1, dots: 1, dash: 1, width: 1 };
const AXIS: Keys<NonNullable<ChartSpec["axis"]>> = { min: 1, max: 1, step: 1, title: 1, hide: 1 };
const X_AXIS: Keys<NonNullable<ChartSpec["xAxis"]>> = { ...AXIS, line: 1 };

/**
 * What may stand for a colour. It is written into the style of the drawing as it is, so it must not be able to end there
 * and start something else: no semicolon, no quotes, and of the functions only those that make a colour.
 */
const COLOR = /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+|(?:rgb|hsl)a?\([\w\s.,%/+-]*\)|(?:hwb|lab|lch|oklab|oklch)\([\w\s.%/+-]*\)|var\(--[\w-]+\))$/i;
/** PowerPoint is told these as they are written, and it knows no names. */
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/** Beyond this a number is no longer written out digit by digit. */
const HUGE = 1e18;
/** More numbers than this nobody can tell apart on a slide, more written ones nobody can read, and no name is longer. */
const MANY = 10_000;
const READABLE = 300;
const NAME = 200;

export const PALETTE = ["#2F5DA8", "#E07B39", "#5B9A6F", "#B4476B", "#7A6BB0", "#8A8F98"];

export function parseChart(json: string): ChartSpec {
  let spec: ChartSpec;
  try {
    spec = JSON.parse(json);
  } catch (e) {
    throw new Error("data-chart가 올바른 JSON이 아닙니다: " + (e as Error).message);
  }
  const fail = (m: string): never => {
    throw new Error("data-chart: " + m);
  };
  if (!isObject(spec)) fail("{ } 안에 적어야 합니다.");
  if (!CHART_TYPES.includes(spec.type)) fail(`type은 ${CHART_TYPES.join(", ")} 중 하나여야 합니다(지금 "${spec.type}").`);
  const known = (of: object | undefined, names: object, where?: string) => {
    const odd = of && strayKeys(of, names, where);
    if (odd) fail(odd);
  };
  /** null says the same as leaving it out. */
  const given = <T extends object>(of: T, name: keyof T) => {
    if (of[name] === null) delete of[name];
    return of[name] !== undefined;
  };
  const number = <T extends object>(of: T, name: keyof T, lo: number, hi: number, where = "") => {
    if (given(of, name) && !(within(of[name], hi) && (of[name] as number) >= lo)) fail(`${where}${String(name)}에는 ${lo > -HUGE ? `${lo}에서 ${hi} 사이의 ` : ""}숫자를 적어야 합니다(지금 ${show(of[name])}).`);
  };
  const flag = <T extends object>(of: T, name: keyof T, where = "") => {
    if (given(of, name) && typeof of[name] !== "boolean") fail(`${where}${String(name)}에는 true 또는 false를 적습니다.`);
  };
  const words = <T extends object>(of: T, name: keyof T, where = "") => {
    if (!given(of, name)) return;
    const v: unknown = of[name];
    if (typeof v !== "string" && typeof v !== "number") fail(`${where}${String(name)}에는 글을 적어야 합니다(지금 ${show(v)}).`);
    if (typeof v !== "string") of[name] = String(v) as T[keyof T];
  };
  const format = <T extends { format?: string }>(of: T, where = "") => {
    words(of, "format", where);
    if (of.format !== undefined && (of.format.length > 200 || splitFormat(of.format).some((part) => decimalsOf(part) > 12))) fail(`${where}format이 너무 깁니다.`);
  };
  const checkLabels = (v: unknown, where: string) => {
    if (v === undefined) return;
    if (typeof v === "boolean" || v === "last" || (Array.isArray(v) && v.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0))) return;
    fail(`${where}에는 true, false, "last" 또는 [0, 2]처럼 번호 목록을 적습니다(지금 ${show(v)}).`);
  };
  const colour = (v: unknown, where: string) => {
    // In a browser its own list of names decides, so that a misspelt one does not come out in the colour of the ink.
    if (typeof v !== "string" || !(v === "none" || (COLOR.test(v) && globalThis.CSS?.supports?.("color", v) !== false))) fail(`${where} 색을 읽을 수 없습니다. #14746e처럼 적으세요(지금 ${show(v)}).`);
  };
  const plain = <T extends object>(of: T, name: keyof T, where: string) => {
    const v: unknown = of[name];
    if (typeof v !== "string" || !HEX.test(v)) return void fail(`${where}${String(name)}에는 #14746e처럼 여섯 자리 색을 적어야 합니다(지금 ${show(v)}).`);
    if (v.length === 4) of[name] = v.replace(/[0-9a-f]/gi, "$&$&") as T[keyof T];
  };

  known(spec, SPEC);
  for (const name of Object.keys(SPEC) as (keyof ChartSpec)[]) given(spec, name);
  for (const [name, names] of [["axis", AXIS], ["xAxis", X_AXIS]] as const) {
    const axis = spec[name];
    if (axis === undefined) continue;
    if (!isObject(axis)) fail(`${name}에는 {"step":20}처럼 적습니다(지금 ${show(axis)}).`);
    known(axis, names, name);
    for (const end of ["min", "max", "step"] as const) number(axis, end, -HUGE, HUGE, name + ".");
    if (axis.min !== undefined && axis.max !== undefined && axis.min >= axis.max) fail(`${name}.min은 max보다 작아야 합니다.`);
    words(axis, "title", name + ".");
    flag(axis, "hide", name + ".");
  }
  if (spec.xAxis) flag(spec.xAxis, "line", "xAxis.");
  flag(spec, "grid");
  number(spec, "labelSize", 1, 200);
  number(spec, "gap", 0, 500);
  number(spec, "dot", 0, 200);
  checkLabels(spec.labels, "labels");
  if (spec.stacked !== undefined) {
    if (typeof spec.stacked !== "boolean" && spec.stacked !== "percent") fail(`stacked에는 true, false, "percent" 가운데 하나를 적습니다(지금 ${show(spec.stacked)}).`);
    if (spec.stacked && (spec.type === "scatter" || isRound(spec))) fail(`${spec.type} 차트에는 stacked를 쓸 수 없습니다.`);
  }
  format(spec);
  if (spec.legend !== undefined && !["none", "top", "bottom", "right"].includes(spec.legend)) fail(`legend는 none, top, bottom, right 가운데 하나여야 합니다(지금 ${show(spec.legend)}).`);
  if (spec.categories !== undefined) {
    if (!Array.isArray(spec.categories)) fail('categories에는 ["1월","2월"]처럼 적습니다.');
    if (spec.categories.some((c) => typeof c !== "string" && typeof c !== "number")) fail("categories에 글이 아닌 것이 있습니다.");
    if (spec.categories.some((c) => typeof c !== "string" || c.length > NAME)) spec.categories = spec.categories.map((c) => String(c).slice(0, NAME));
  }
  if (!Array.isArray(spec.series) || !spec.series.length) fail("series가 비어 있습니다.");
  let count = 0;
  for (const [i, s] of spec.series.entries()) {
    if (!isObject(s)) fail(`series ${i + 1}번째를 읽을 수 없습니다.`);
    words(s, "name", `series ${i + 1}번째의 `);
    s.name = (s.name ?? "").slice(0, NAME);
    const whose = `"${s.name}"의 `;
    known(s, SERIES, `"${s.name}"`);
    for (const name of Object.keys(SERIES) as (keyof Series)[]) if (name !== "values") given(s, name);
    if (!Array.isArray(s.values) || !s.values.length) fail(`${whose}values가 비어 있습니다.`);
    if (s.values.some((v) => v !== null && !Number.isFinite(v))) fail(`"${s.name}"에 숫자가 아닌 값이 있습니다.`);
    if (s.values.some((v) => v !== null && !within(v))) fail(`"${s.name}"에 너무 큰 수가 있습니다. 억이나 조로 줄여 적으세요.`);
    if ((count += s.values.length) > MANY) fail(`숫자가 ${MANY.toLocaleString()}개를 넘습니다. 묶거나 추려서 적으세요.`);
    if (spec.type === "scatter") {
      if (!Array.isArray(s.x) || s.x.length !== s.values.length) fail(`${whose}x와 values 개수가 다릅니다.`);
      if (s.x!.some((v) => !within(v))) fail(`${whose}x에 숫자가 아닌 값이 있습니다.`);
    } else if (spec.categories?.length !== s.values.length) {
      fail(`categories ${spec.categories?.length ?? 0}개와 "${s.name}"의 values ${s.values.length}개가 다릅니다.`);
    }
    if (s.color !== undefined) colour(s.color, `${whose}color에서`);
    if (s.colors !== undefined) {
      if (!Array.isArray(s.colors)) fail(`${whose}colors에는 [null,"#d1495b"]처럼 적습니다.`);
      s.colors.forEach((c, n) => c && colour(c, `${whose}colors ${n + 1}번째에서`));
    }
    if (s.labelColor !== undefined) plain(s, "labelColor", whose);
    if (s.outline !== undefined) {
      if (!isObject(s.outline)) fail(`${whose}outline에는 {"color":"#ffffff","width":4}처럼 적습니다.`);
      if (s.outline.color !== "none") plain(s.outline, "color", `${whose}outline.`);
      number(s.outline, "width", 0, 100, `${whose}outline.`);
    }
    flag(s, "line", whose);
    flag(s, "dash", whose);
    number(s, "width", 0, 100, whose);
    checkLabels(s.labels, `${whose}labels`);
    checkLabels(s.dots, `${whose}dots`);
    format(s, whose);
  }
  if (spec.labelAt !== undefined && spec.labelAt !== "inside") fail(`labelAt에는 "inside"만 쓸 수 있습니다(지금 "${spec.labelAt}").`);
  if (/^(pie|doughnut)$/.test(spec.type)) {
    if (spec.series.length > 1) fail("원그래프는 series가 하나여야 합니다.");
    if (spec.series[0].values.some((v) => v !== null && v < 0)) fail("원그래프에는 음수를 쓸 수 없습니다.");
  }
  if (count > READABLE && spec.series.reduce((n, s, i) => n + s.values.filter((_, p) => isLabelled(spec, i, p)).length, 0) > READABLE) {
    spec.labels = false;
    for (const s of spec.series) delete s.labels;
  }
  return spec;
}

const isObject = (v: unknown): v is object => !!v && typeof v === "object" && !Array.isArray(v);
const within = (v: unknown, most = HUGE) => typeof v === "number" && Math.abs(v) <= most;
/** What somebody wrote, short enough for a sentence. */
const show = (v: unknown) => JSON.stringify(v)?.slice(0, 40);

/** A series that only holds the others up: no paint, no label, no legend entry. */
export const isHidden = (s: Series) => s.color === "none";

const NAMES: Record<ChartType, string> = { column: "세로 막대", bar: "가로 막대", line: "꺾은선", area: "면적", pie: "원그래프", doughnut: "도넛", scatter: "흩뿌린 점" };
/** What people call it. Columns on an unseen lift are a waterfall, bars on one float: a plan, a funnel. */
export const chartName = (spec: ChartSpec) => (spec.series.some(isHidden) && spec.type === "column" ? "폭포 차트" : spec.series.some(isHidden) && spec.type === "bar" ? "떠 있는 막대" : NAMES[spec.type]);

export const isRound = (s: ChartSpec) => s.type === "pie" || s.type === "doughnut";

export function seriesColor(spec: ChartSpec, i: number, point?: number): string {
  const s = spec.series[i];
  if (point !== undefined) {
    const own = s.colors?.[point];
    if (own) return own;
    if (isRound(spec)) return PALETTE[point % PALETTE.length];
  }
  return s.color ?? PALETTE[i % PALETTE.length];
}

function splitFormat(format: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < format.length; i++) {
    const c = format[i];
    if (quoted) {
      cur += c;
      if (c === '"') quoted = false;
    } else if (c === "\\") {
      cur += c + (format[++i] ?? "");
    } else if (c === '"') {
      quoted = true;
      cur += c;
    } else if (c === ";") {
      parts.push(cur);
      cur = "";
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}

function findNumberSpan(part: string): { start: number; end: number; token: string } | null {
  let quoted = false;
  for (let i = 0; i < part.length; i++) {
    const c = part[i];
    if (quoted) {
      if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') {
      quoted = true;
      continue;
    }
    if (c === "\\" || c === "_") {
      i++;
      continue;
    }
    if (c === "#" || c === "0") {
      const m = part.slice(i).match(/^[#0][#0,]*(?:\.[#0]+)?/);
      if (m) return { start: i, end: i + m[0].length, token: m[0] };
    }
  }
  return null;
}

const bare = (format: string) => splitFormat(format)[0].replace(/"[^"]*"|\\./g, "");
/** Digits a format shows after the point, counted on the plain number: "0%" shows hundredths. */
export const decimalsOf = (format: string) => (bare(format).match(/\.([#0]+)/)?.[1].length ?? 0) + (bare(format).includes("%") ? 2 : 0);

/** The number format of a chart. Without one, it shows as many decimals as the numbers have, two at most (up to 6 for tiny values). */
export function formatOf(spec: ChartSpec): string {
  if (spec.stacked === "percent") return "0%";
  if (spec.format && spec.format !== "General") return spec.format;
  const nums = spec.series.flatMap((s) => s.values.filter((v): v is number => v !== null && v !== 0));
  const maxAbs = nums.length ? Math.max(...nums.map(Math.abs)) : 0;
  const cap = maxAbs > 0 && maxAbs < 0.05 ? 6 : 2;
  const digits = Math.max(0, ...nums.map((v) => v.toFixed(cap).replace(/0+$/, "").split(".")[1]?.length ?? 0));
  return digits ? "#,##0." + "0".repeat(digits) : "#,##0";
}

/**
 * Number format of the labels. In a 100% chart PowerPoint can only print the number itself, not its share,
 * so shares written as 62 or 0.62 get a percent sign and other numbers stay as they are.
 */
export function labelFormat(spec: ChartSpec): string {
  if (spec.stacked !== "percent") return formatOf(spec);
  const totals = spec.series[0].values.map((_, c) => spec.series.reduce((sum, s) => sum + Math.abs(s.values[c] ?? 0), 0));
  const all = (n: number) => totals.every((t) => Math.abs(t - n) < n * 0.011);
  if (all(1)) return "0%";
  const plain = formatOf({ ...spec, stacked: undefined });
  return all(100) && !/[^#,0.%]/.test(plain) ? plain.replace("%", "") + '"%"' : plain;
}

/** Slices are labelled with their share of the whole unless the format asks for the numbers themselves. */
export const asShare = (spec: ChartSpec) => {
  const format = spec.series[0]?.format ?? spec.format;
  return isRound(spec) && (!format || bare(format).includes("%"));
};

/** The last point that has a number. */
export const lastPoint = (values: (number | null)[]) => values.findLastIndex((v) => v !== null);

const picks = (want: Labels, values: (number | null)[], point: number) => (want === "last" ? point === lastPoint(values) : Array.isArray(want) ? want.includes(point) : want);

/** Is the number at this point written on the chart? */
export function isLabelled(spec: ChartSpec, i: number, point: number): boolean {
  const s = spec.series[i];
  return !isHidden(s) && s.values[point] !== null && picks(s.labels ?? spec.labels ?? false, s.values, point);
}
/** Diameter of the dot at this point of a line, 0 for none. */
export function dotAt(spec: ChartSpec, i: number, point: number): number {
  const s = spec.series[i];
  return s.values[point] !== null && picks(s.dots ?? true, s.values, point) ? (spec.dot ?? (s.dots ? 10 : 0)) : 0;
}
/** Is this category's name written under the chart? */
export const isNamed = (spec: ChartSpec, c: number) => !spec.xAxis?.hide && c % Math.max(1, Math.round(spec.xAxis?.step ?? 1)) === 0;
/** Does any series have a number written on it? */
export const hasLabels = (spec: ChartSpec) => spec.series.some((s, i) => s.values.some((_, p) => isLabelled(spec, i, p)));
export const labelSize = (spec: ChartSpec, size: number) => spec.labelSize ?? size;

/** Number -> text for the small part of Excel's format language that charts need. */
export function formatNumber(value: number, format = "General"): string {
  // "plus;minus;zero": a part of its own for negative numbers brings its own sign.
  const parts = splitFormat(format);
  const part = value < 0 && parts[1] !== undefined ? parts[1] : value === 0 && parts[2] !== undefined ? parts[2] : parts[0];
  const signed = parts[1] === undefined;
  const span = findNumberSpan(part);
  const literal = (s: string) => s.replace(/"([^"]*)"|\\(.)|_./g, (_, text, escaped) => text ?? escaped ?? "");
  if (!span) return /General/.test(bare(part)) || !part ? String(+value.toFixed(6)) : literal(part);
  const before = literal(part.slice(0, span.start));
  const after = literal(part.slice(span.end));
  const [whole, decimals = ""] = span.token.split(".");
  const scaled = Math.abs(bare(part).includes("%") ? value * 100 : value);
  let [int, frac = ""] = scaled.toFixed(decimals.length).split(".");
  int = int.padStart(whole.replace(/[^0]/g, "").length, "0");
  const must = decimals.replace(/#/g, "").length;
  while (frac.length > must && frac.endsWith("0")) frac = frac.slice(0, -1);
  if (whole.includes(",")) int = int.replace(/\B(?=(\d{3})+$)/g, ",");
  const zero = !/[1-9]/.test(int + frac);
  return (value < 0 && !zero && signed ? "−" : "") + before + int + (frac ? "." + frac : "") + after;
}

/**
 * Round axis limits: 1, 2, 2.5 or 5 times a power of ten, and never a step the labels would have to round.
 * A limit that is not given is found the way PowerPoint finds it, a twentieth of the span past the furthest number
 * and on to the next step, so both draw the same chart and a number edited there still fits.
 * An unseen axis takes `fine` steps, which leaves less room over the bars.
 * A step that would never arrive, or draw more lines than can be told apart, was meant for other numbers (20 for 만, when
 * the values are in 원) and is chosen anew.
 */
export function niceScale(lo: number, hi: number, given: { min?: number; max?: number; step?: number } = {}, decimals = 6, fine = false) {
  const floor = given.min ?? Math.min(0, lo);
  const roof = Math.max(0, hi);
  let min = given.min ?? (lo < 0 ? lo - (roof - lo) * 0.05 : 0);
  let max = given.max ?? (hi > 0 ? hi + (hi - floor) * 0.05 : 0);
  if (min >= max) max = min + Math.max(1, Math.abs(min) / 1e6); // next to a very large number 1 is nothing
  let step = given.step ?? 0;
  if (!(step > 0) || (max - min) / step > (fine ? 120 : 60)) {
    const rough = (max - min) / (fine ? 50 : 5);
    const power = 10 ** Math.floor(Math.log10(rough));
    const exact = (v: number) => fine || Math.abs(v - +v.toFixed(decimals)) < 1e-9;
    step = [1, 2, 2.5, 5, 10, 20, 50, 100].map((n) => n * power).find((n) => n >= rough * 0.999 && exact(n)) ?? 10 ** -decimals;
    step = +step.toPrecision(3);
  }
  if (given.min === undefined) min = Math.floor(min / step + 1e-9) * step;
  if (given.max === undefined) max = Math.ceil(max / step - 1e-9) * step;
  // The rounding tolerance must never collapse a small range onto a single grid line.
  if (min >= max) {
    if (given.min === undefined && lo < min) min -= step;
    if (given.max === undefined && (hi > max || min >= max)) max += step;
    if (given.min === undefined && min >= max) min -= step;
  }
  const ticks: number[] = [];
  for (let i = 0, last = (max - min) / step + 1e-6; i <= last; i++) {
    const raw = min + i * step;
    const rounded = +raw.toPrecision(12);
    const tick = Math.abs(raw - rounded) < step * 1e-6 ? rounded : raw;
    if (!ticks.length || tick > ticks[ticks.length - 1]) ticks.push(tick);
  }
  return { min, max, step, ticks };
}

/** What the drawing would keep from its reader: numbers cut off by an axis that ends too early, bars without a name. */
export function chartProblems(spec: ChartSpec): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const cut = (values: (number | null | undefined)[], ends: { min?: number; max?: number } = {}, name: string) => {
    const out = values.find((v) => v != null && (v > (ends.max ?? Infinity) + 1e-9 || v < (ends.min ?? -Infinity) - 1e-9));
    if (out == null) return;
    const end = out > (ends.max ?? Infinity) ? "max" : "min";
    errors.push(`값 ${formatNumber(out, "#,##0.##")}이 ${name}.${end} ${ends[end]}에 걸려 잘림. ${name}.${end}를 지우기`);
  };
  cut(spec.stacked ? stack(spec).flatMap((s) => s.map((v) => v?.[1])) : spec.series.flatMap((s) => s.values), spec.axis, "axis");
  if (spec.type === "scatter") cut(spec.series.flatMap((s) => s.x ?? []), spec.xAxis, "xAxis");
  const names = spec.categories ?? [];
  const blank = names.filter((c) => !c.trim()).length;
  if (blank > 1 || (blank && names.length === 1)) warnings.push(`이름 ${names.length}개 가운데 ${blank}개가 빈칸. 이름을 모두 적고 xAxis의 hide나 step으로 감추기`);
  // PowerPoint would put the numbers of an area in the middle of it, away from the points they belong to.
  if (/^(area|scatter)$/.test(spec.type) && hasLabels(spec))
    warnings.push(`${spec.type} 차트에는 labels의 숫자를 적지 않음. ${spec.type === "area" ? "숫자가 필요하면 line으로 그리기" : "필요한 점 옆에 글로 적기"}`);
  return { errors, warnings };
}

/** What each series contributes at each category once stacking is applied: [from, to]. */
export function stack(spec: ChartSpec): ([number, number] | null)[][] {
  const bars = spec.series.map((s) => !(s.line && spec.type === "column"));
  const n = spec.series[0].values.length;
  const totals = Array.from({ length: n }, (_, c) =>
    spec.series.reduce((sum, s, i) => sum + (bars[i] ? Math.abs(s.values[c] ?? 0) : 0), 0),
  );
  const up = new Array(n).fill(0);
  const down = new Array(n).fill(0);
  return spec.series.map((s, i) =>
    s.values.map((v, c) => {
      if (v === null) return null;
      if (!spec.stacked || !bars[i]) return [0, v];
      const part = spec.stacked === "percent" ? (totals[c] ? v / totals[c] : 0) : v;
      const side = part < 0 ? down : up;
      const from = side[c];
      side[c] += part;
      return [from, side[c]];
    }),
  );
}
