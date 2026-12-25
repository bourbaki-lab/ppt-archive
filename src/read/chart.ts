import { isHidden, labelFormat, lastPoint, type ChartSpec, type ChartType, type Labels, type Series } from "../chart/spec.ts";
import { roughWidth, type Rect } from "../chart/labels.ts";
import { layoutChart, readableOn } from "../chart/svg.ts";
import { all, get, num, on, type El, type Maybe } from "./xml.ts";

export type ReadChart = {
  title: string;
  /** null when the chart is of a kind the HTML side cannot draw truthfully */
  spec: ChartSpec | null;
  /** the numbers, always readable, for the table shown instead */
  rows: { categories: string[]; series: { name: string; values: (number | null)[] }[] };
  why: string;
  size: number;
};

const KINDS: Record<string, ChartType> = {
  barChart: "column", bar3DChart: "column", lineChart: "line", line3DChart: "line", areaChart: "area", area3DChart: "area",
  pieChart: "pie", pie3DChart: "pie", ofPieChart: "pie", doughnutChart: "doughnut", scatterChart: "scatter",
};

/** c:chartSpace -> ChartSpec. `k`: pixels of the deck per pixel of the file. `paint` resolves a shape's colour, `accent` the theme's nth series colour. */
export function readChart(space: El, k: number, paint: (spPr: Maybe) => string | null, accent: (i: number) => string): ReadChart {
  const chart = get(space, "chart");
  // CT_Boolean defaults to true for a present element with no explicit val.
  const enabled = (el: Maybe) => !!el && on(el.attr.val ?? "1");
  const area = get(chart, "plotArea");
  const groups = (area?.kids ?? []).filter((k) => /Chart$/.test(k.name));
  const axes = (area?.kids ?? []).filter((k) => /Ax$/.test(k.name));
  const words = (el: Maybe): string => (el ? el.kids.map(words).join("") + (el.name === "t" || el.name === "v" ? el.text : "") : "");

  const date1904 = get(space, "date1904");
  const dateOffset = date1904 && on(date1904.attr.val ?? "1") ? 1462 : 0;
  const isDateFormat = (fmt: string) => {
    if (!fmt || /^(?:General|Standard|@)$/i.test(fmt.trim())) return false;
    const bare = fmt.replace(/"[^"]*"|\[[^\]]*\]|\\.|_./g, "");
    if (/[#0]/.test(bare)) return false;
    return /[ymd]/i.test(bare);
  };
  const points = (ref: Maybe, parseDates = true): (string | null)[] => {
    const cache = get(ref, "numRef", "numCache") ?? get(ref, "strRef", "strCache") ?? get(ref, "numLit") ?? get(ref, "strLit") ?? get(ref, "multiLvlStrRef", "multiLvlStrCache");
    const levels = all(cache, "lvl");
    const holder = levels[0] ?? cache;
    const declared = Math.min(100_000, Math.max(0, Math.floor(num(get(cache, "ptCount")?.attr.val))));
    const out: (string | null)[] = new Array(declared).fill(null);
    for (const p of all(holder, "pt")) {
      const idx = Math.floor(num(p.attr.idx, -1));
      if (idx >= 0 && idx < 100_000) out[idx] = get(p, "v")?.text ?? null;
    }
    for (let i = 0; i < out.length; i++) if (out[i] === undefined) out[i] = null;
    const format = get(cache, "formatCode")?.text ?? "";
    return parseDates && isDateFormat(format) ? out.map((v) => (v ? excelDate(+v + dateOffset, format) : v)) : out;
  };
  const numbers = (ref: Maybe) => points(ref, false).map((v) => (v === null || !v.trim() || !Number.isFinite(+v) ? null : +v));

  const series: (Series & { kind: ChartType; order: number; dot?: number; hue?: string | null; place?: string })[] = [];
  let categories: string[] = [];
  let inferredLength = 0;
  let why = "";
  let format: string | undefined;
  const labelSizes: number[] = [];
  for (const g of groups) {
    const kind = KINDS[g.name];
    if (!kind) why ||= { radarChart: "방사형 차트", bubbleChart: "거품 차트", stockChart: "주식 차트", surfaceChart: "표면 차트", surface3DChart: "표면 차트" }[g.name] ?? g.name;
    for (const s of all(g, "ser")) {
      const i = num(get(s, "idx")?.attr.val, series.length);
      const values = numbers(get(s, "val") ?? get(s, "yVal"));
      const cats = points(get(s, "cat"));
      if (cats.length > categories.length) categories = cats.map((c) => c ?? "");
      if (!cats.length && kind !== "scatter") inferredLength = Math.max(inferredLength, values.length);
      const spPr = get(s, "spPr");
      const clear = kind !== "line" && kind !== "scatter" && !!get(spPr, "noFill");
      const edge = [get(spPr, "ln"), ...all(s, "dPt").map((p) => get(p, "spPr", "ln"))].find((l) => l && !get(l, "noFill") && paint(l));
      const main = clear ? "none" : kind === "line" ? paint(get(spPr, "ln")) : kind === "scatter" ? paint(get(s, "marker", "spPr")) : paint(spPr);
      const own: (string | null)[] = values.map(() => null);
      for (const p of all(s, "dPt")) {
        const at = num(get(p, "idx")?.attr.val);
        if (at < own.length) own[at] = paint(get(p, "spPr")) ?? paint(get(p, "marker", "spPr"));
      }
      if (kind === "pie" || kind === "doughnut") own.forEach((c, n) => (own[n] = c ?? accent(n)));
      const marker = get(s, "marker");
      const shown = get(marker, "symbol")?.attr.val !== "none" && (marker || enabled(get(g, "marker")));
      const one: (typeof series)[number] = { name: words(get(s, "tx")) || `계열 ${series.length + 1}`, values, color: main ?? accent(i), kind: kind ?? "column", order: num(get(s, "order")?.attr.val, i) };
      if (own.some(Boolean)) one.colors = own;
      if (edge && !/line|scatter|area/.test(kind ?? "")) one.outline = { color: paint(edge)!, width: +((num(edge.attr.w, 9525) / 9525) * k).toFixed(1) };
      if (kind === "scatter") {
        const x = numbers(get(s, "xVal"));
        one.x = values.map((_, n) => x[n] ?? n + 1);
        one.values = values.map((v) => v ?? null);
        const line = get(spPr, "ln");
        const scStyle = get(g, "scatterStyle")?.attr.val ?? "marker";
        if (scStyle !== "marker" && (scStyle !== "lineMarker" || !get(line, "noFill"))) why ||= "선으로 이은 분산형 차트";
      }
      const dotOf = (m: Maybe) => Math.round((num(get(m, "size")?.attr.val, 5) / 0.75) * k);
      if (shown && (kind === "line" || kind === "scatter")) one.dot = dotOf(marker);
      if (kind === "line" && !shown) {
        const lone = all(s, "dPt").filter((p) => (get(p, "marker", "symbol")?.attr.val ?? "none") !== "none");
        if (lone.length) {
          one.dot = dotOf(get(lone[0], "marker"));
          one.dots = pointsAt(lone.map((p) => num(get(p, "idx")?.attr.val)), values);
        }
      }
      const lbl = get(s, "dLbls") ?? get(g, "dLbls");
      const wants = (e: Maybe) => enabled(get(e, "showVal")) || enabled(get(e, "showPercent"));
      if (kind === "line") {
        const pen = get(spPr, "ln");
        if (/dash/i.test(get(pen, "prstDash")?.attr.val ?? "") || get(pen, "custDash")) one.dash = true;
        const wide = (num(pen?.attr.w, 28575) / 9525) * k;
        if (Math.abs(wide - 3.5) > 0.3) one.width = +wide.toFixed(1);
      }
      if (lbl) {
        const single = all(lbl, "dLbl").filter(wants).map((d) => num(get(d, "idx")?.attr.val));
        one.labels = wants(lbl) ? true : single.length ? pointsAt(single, values) : false;
        if (one.labels === true && (kind === "pie" || kind === "doughnut")) {
          const hidden = new Set(all(lbl, "dLbl").filter((d) => enabled(get(d, "delete"))).map((d) => num(get(d, "idx")?.attr.val, -1)));
          if (hidden.size) one.labels = pointsAt(values.flatMap((v, i) => v !== null && !hidden.has(i) ? [i] : []), values);
        }
        const model = wants(lbl) ? lbl : all(lbl, "dLbl").find((d) => wants(d) && !own[num(get(d, "idx")?.attr.val)]);
        one.hue = paint(findFirst(get(model, "txPr"), "defRPr"));
        one.place = get(model, "dLblPos")?.attr.val;
        const big = num(findFirst(wants(lbl) ? lbl : all(lbl, "dLbl").find(wants), "defRPr")?.attr.sz) / 75 * k;
        if (big && (wants(lbl) || single.length)) labelSizes.push(+big.toFixed(1));
        const code = [lbl, ...all(lbl, "dLbl")].map((d) => get(d, "numFmt")?.attr).find((a) => a && a.formatCode !== "General")?.formatCode;
        if (code) one.format = code;
      }
      series.push(one);
    }
  }
  while (categories.length < inferredLength) categories.push(String(categories.length + 1));
  series.sort((a, b) => a.order - b.order);

  const value = axes.filter((a) => a.name === "valAx");
  const visible = value.filter((a) => !enabled(get(a, "delete")));
  if (groups.length > 1 && value.length > 1 && !groups.some((g) => g.name === "scatterChart")) why ||= "세로축이 둘인 차트";
  const kinds = new Set(series.map((s) => s.kind));
  if (kinds.size > 1 && !(kinds.size === 2 && kinds.has("column") && kinds.has("line"))) why ||= "여러 종류를 겹친 차트";
  if (value.some((a) => get(a, "scaling", "logBase"))) why ||= "로그 눈금 차트";
  if (value.some((a) => get(a, "scaling", "orientation")?.attr.val === "maxMin")) why ||= "거꾸로 된 눈금 차트";

  const rows = { categories, series: series.map(({ name, values }) => ({ name, values })) };
  const title = enabled(get(chart, "autoTitleDeleted")) && !get(chart, "title") ? "" : words(get(chart, "title", "tx")) || (get(chart, "title") && series.length === 1 ? series[0].name : "");
  const size = num(findFirst(get(space, "txPr"), "defRPr")?.attr.sz ?? findFirst(axes[0], "defRPr")?.attr.sz, 1000) / 75 * k;
  const usable = series.filter((s) => s.values.length === (s.kind === "scatter" ? s.x!.length : categories.length));
  if (!usable.length || usable.length < series.length) why ||= "숫자가 들어 있지 않은 차트";
  if (why) return { title, spec: null, rows, why, size };

  const codes = new Set(series.map((s) => s.format).filter(Boolean));
  if (codes.size === 1) format = [...codes][0];
  const first = groups.find((g) => /bar/i.test(g.name)) ?? groups[0];
  let type = kinds.has("column") ? "column" : series[0].kind;
  if (type === "column" && get(first, "barDir")?.attr.val === "bar") type = "bar";
  const spec: ChartSpec = { type, series: series.map(({ kind, order, dot, hue, place, ...s }) => (type === "column" && kind === "line" ? { ...s, line: true } : s)) };
  if (type !== "scatter") spec.categories = categories;
  const grouping = get(first, "grouping")?.attr.val;
  if (grouping === "stacked") spec.stacked = true;
  if (grouping === "percentStacked") spec.stacked = "percent";
  // Numbers in a colour of their own, and numbers inside their bars.
  const ink = paint(findFirst(get(space, "txPr"), "defRPr"));
  const solo = (type === "column" || type === "bar") && !spec.stacked;
  const held = (s: (typeof series)[number]) => s.kind !== "line" && /^(inEnd|inBase|ctr)$/.test(s.place ?? "");
  // At the foot of columns with a line over them is where the drawing puts them by itself.
  if (solo && series.some((s) => held(s) && !(s.place === "inBase" && kinds.has("line")))) spec.labelAt = "inside";
  series.forEach((s, i) => {
    if (!s.hue || !s.labels || s.color === "none") return;
    const usual = s.kind === "line" ? s.color! : spec.stacked || spec.labelAt || held(s) || /pie|doughnut/.test(type) ? readableOn(s.colors?.[0] ?? s.color!, 20) : ink;
    if (usual && s.hue.toLowerCase() !== usual.toLowerCase()) spec.series[i].labelColor = s.hue;
  });
  // The same rule for every series is the chart's rule.
  const wanted = new Set(spec.series.filter((s) => !isHidden(s)).map((s) => JSON.stringify(s.labels ?? false)));
  if (wanted.size === 1) {
    const rule = JSON.parse([...wanted][0]) as Labels;
    // A round chart prints its shares unless told not to.
    if (rule || /pie|doughnut/.test(type)) spec.labels = rule;
    for (const s of spec.series) delete s.labels;
  } else for (const s of spec.series) if (!s.labels) delete s.labels;
  if (labelSizes.length && Math.abs(labelSizes[0] - size) > 0.6) spec.labelSize = labelSizes[0];
  const dot = Math.max(0, ...series.map((s) => s.dot ?? 0));
  if (dot) spec.dot = dot;
  if (dot) series.forEach((s, i) => s.kind === "line" && !s.dot && (spec.series[i].dots = false));
  const axisOf = (a: Maybe) => {
    if (!a) return undefined;
    const pick = (n: string, ...path: string[]) => {
      const v = get(a, ...path, n)?.attr.val;
      return v === undefined ? undefined : +v;
    };
    const o = { min: pick("min", "scaling"), max: pick("max", "scaling"), step: pick("majorUnit"), title: words(get(a, "title", "tx")) || undefined };
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as { min?: number; max?: number; step?: number; title?: string };
  };
  if (value.length && type !== "pie" && type !== "doughnut") {
    const y = type === "scatter" ? value.find((a) => /[lr]/.test(get(a, "axPos")?.attr.val ?? "")) ?? value[1] : value[0];
    spec.axis = { ...axisOf(y), ...(visible.includes(y) ? {} : { hide: true }) };
    spec.grid = !!get(y, "majorGridlines");
    if (type === "scatter") {
      const x = value.find((a) => a !== y);
      spec.xAxis = axisOf(x);
      if (x && (!visible.includes(x) || get(x, "tickLblPos")?.attr.val === "none")) spec.xAxis = { ...spec.xAxis, hide: true };
      if (x && (!visible.includes(x) || get(x, "spPr", "ln", "noFill"))) spec.xAxis = { ...spec.xAxis, line: false };
    }
    const names = axes.find((a) => a.name === "catAx" || a.name === "dateAx");
    const skip = num(get(names, "tickLblSkip")?.attr.val, 1);
    const gone = enabled(get(names, "delete"));
    if (gone || get(names, "tickLblPos")?.attr.val === "none") spec.xAxis = { hide: true };
    else if (skip > 1) spec.xAxis = { step: skip };
    if (names && (gone || get(names, "spPr", "ln", "noFill"))) spec.xAxis = { ...spec.xAxis, line: false };
    const code = get(y, "numFmt")?.attr.formatCode;
    if (!format && code && code !== "General") format = code;
    if (!format) {
      const firstSeries = get(groups[0], "ser");
      format = findFirst(get(firstSeries, "val") ?? get(firstSeries, "yVal"), "formatCode")?.text;
    }
  }
  if (format && format !== "General" && (spec.stacked !== "percent" || format !== labelFormat(spec))) spec.format = format;
  for (const s of spec.series) if (codes.size < 2 || !s.format || s.format === format) delete s.format;
  const gap = get(first, "gapWidth")?.attr.val;
  const gapNum = gap ? parseFloat(gap) : NaN;
  if (Number.isFinite(gapNum) && gapNum !== 60) spec.gap = gapNum;
  const legend = get(chart, "legend");
  const at = get(legend, "legendPos")?.attr.val;
  spec.legend = !legend ? "none" : at === "t" ? "top" : at === "b" ? "bottom" : "right";
  if (type === "bar" && get(axes.find((a) => a.name === "catAx" || a.name === "dateAx"), "scaling", "orientation")?.attr.val !== "maxMin") {
    // PowerPoint stacks bars from the bottom up unless told otherwise; the HTML side always reads top down.
    const count = categories.length;
    const flipLabels = (lbl: Labels | undefined, values: (number | null)[]): Labels | undefined =>
      Array.isArray(lbl) ? lbl.map((i) => count - 1 - i).sort((a, b) => a - b) : lbl === "last" ? (lastPoint(values) < 0 ? [] : [count - 1 - lastPoint(values)]) : lbl;
    spec.categories = [...categories].reverse();
    if (spec.labels === "last" && new Set(spec.series.map((s) => lastPoint(s.values))).size > 1) {
      for (const s of spec.series) s.labels ??= "last";
      delete spec.labels;
    } else if (spec.labels !== undefined) spec.labels = flipLabels(spec.labels, spec.series[0].values);
    for (const s of spec.series) {
      if (s.labels !== undefined) s.labels = flipLabels(s.labels, s.values);
      s.values = [...s.values].reverse();
      if (s.colors) s.colors = [...s.colors].reverse();
    }
    if (!spec.stacked) spec.series.reverse();
  }
  return { title, spec, rows, why, size };
}

/**
 * Where the drawing goes inside its frame so that the bars land on the place the file gives them.
 * null when the file leaves the place to PowerPoint: then the drawing fills the frame.
 */
export function seatOf(space: El, spec: ChartSpec, frame: { w: number; h: number }, size: number): Rect | null {
  const place = get(space, "chart", "plotArea", "layout", "manualLayout");
  const val = (name: string) => get(place, name)?.attr.val;
  if (val("layoutTarget") !== "inner" || val("xMode") !== "edge" || val("yMode") !== "edge" || val("wMode") === "edge" || val("hMode") === "edge") return null;
  const [x, y, w, h] = [num(val("x")) * frame.w, num(val("y")) * frame.h, num(val("w")) * frame.w, num(val("h")) * frame.h];
  if (w < 1 || h < 1) return null;
  let seat: Rect = { x: 0, y: 0, w: frame.w, h: frame.h };
  // The room for names depends a little on the size of the drawing, so it takes a few goes.
  for (let i = 0; i < 4; i++) {
    const { plot } = layoutChart(spec, seat.w, seat.h, size, roughWidth);
    const [right, bottom] = [seat.w - plot.x - plot.w, seat.h - plot.y - plot.h];
    seat = { x: x - plot.x, y: y - plot.y, w: w + plot.x + right, h: h + plot.y + bottom };
  }
  return seat;
}

/** Places as they are written in a spec. */
const pointsAt = (places: number[], values: (number | null)[]): Labels => (places.length === 1 && places[0] === lastPoint(values) ? "last" : [...places].sort((a, b) => a - b));

const findFirst = (el: Maybe, name: string): Maybe => {
  if (!el) return undefined;
  for (const k of el.kids) {
    const hit = k.name === name ? k : findFirst(k, name);
    if (hit) return hit;
  }
  return undefined;
};

function excelDate(serial: number, format: string): string {
  if (!Number.isFinite(serial)) return "";
  // Excel reserves serial 60 for the fictitious 1900 leap day.
  const date = Math.floor(serial);
  const d = new Date(Date.UTC(1899, 11, 30) + (date < 60 ? date + 1 : date) * 864e5);
  const [y, m, day] = date === 60 ? [1900, 2, 29] : [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
  const f = format.toLowerCase();
  return [f.includes("y") && y, /m/.test(f) && m, /d/.test(f) && day].filter(Boolean).join(".");
}
