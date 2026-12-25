import { above, AXIS, below, BESIDE, footOfNames, footOn, LEVEL, roughWidth, spotAt, standsOn, THIN, type Measure, type Rect } from "./labels.ts";
import { entriesOf, isLine, keyOf, keySpots, legendRect, type LegendAt } from "./legend.ts";
import { asShare, decimalsOf, dotAt, formatNumber, formatOf, hasLabels, isHidden, isLabelled, isNamed, isRound, labelFormat, labelSize, lastPoint, niceScale, seriesColor, stack, type ChartSpec, type Series } from "./spec.ts";

export type ChartStyle = { font: string; size: number; ink: string };

export type ChartLayout = {
  plot: Rect;
  /** `widths`: of the names, as measured */
  legend: { at: LegendAt; rect: Rect; widths: number[] };
  value: ReturnType<typeof niceScale>;
  x: ReturnType<typeof niceScale> | null;
  /** the middle of the letters of the axis titles, and how wide the lower one is */
  titles: { value: number; x: number; width: number };
  /** the axis goes further down than PowerPoint would take it by itself */
  fixed?: boolean;
};

/** Room over the plot for numbers on top of the highest bar or dot. */
export const headroom = (spec: ChartSpec, size: number) => {
  const big = labelSize(spec, size);
  return hasLabels(spec) && spec.type !== "bar" && spec.labelAt !== "inside" ? above(big) + big * 0.8 : size * 0.55;
};

/** Names of the axes: the foot of the letters from the top of the plot and from the axis, and their middle over the foot. */
const TITLE = { over: 0.3, under: AXIS.numbersUnder + 1.35, middle: 0.367 };

export function layoutChart(spec: ChartSpec, w: number, h: number, size: number, measure: Measure): ChartLayout {
  const line = size * 1.35;
  const names = entriesOf(spec);
  const at = spec.legend ?? (isRound(spec) ? "right" : names.length > 1 ? "top" : "none");
  const widths = names.map((n) => measure(n.name, size));
  const legend = { at, widths, rect: legendRect(at, keyOf(spec, size), widths, w, h, size) };
  const right = at === "right" ? legend.rect.w + size : 0;
  let top = at === "top" ? line + size * 0.7 : 0;
  let bottom = at === "bottom" ? line + size * 0.6 : 0;

  const bars = stack(spec);
  const all = bars.flat().filter((v) => v !== null).flatMap(([from, to]) => spec.type === "scatter" ? [to] : [from, to]);
  const share = spec.stacked === "percent";
  const format = formatOf(spec);
  const given = share ? { min: all.some((v) => v < 0) ? -1 : 0, max: 1, step: 0.25, ...spec.axis } : spec.axis;
  // An axis that starts away from zero is fine for lines and dots, never for bars.
  const free = spec.type === "line" || spec.type === "scatter";
  const lo = all.length ? Math.min(...all) : 0;
  const hi = all.length ? Math.max(...all) : 1;
  const value =
    spec.type === "scatter" && given?.min === undefined && lo > 0 && lo > (hi - lo) * 0.8
      ? niceScale(lo, hi, { ...given, min: Math.floor(lo / 10 ** Math.floor(Math.log10(hi - lo || 1))) * 10 ** Math.floor(Math.log10(hi - lo || 1)) }, decimalsOf(format))
      : niceScale(lo, hi, free ? given : {
          ...given,
          min: given?.min !== undefined ? Math.min(0, given.min) : undefined,
          max: given?.max !== undefined ? Math.max(0, given.max) : undefined,
        }, decimalsOf(format), !!spec.axis?.hide && !spec.grid);
  if (isRound(spec)) return { plot: { x: 0, y: top, w: w - right, h: h - top - bottom }, legend, value, x: null, titles: { value: 0, x: 0, width: 0 } };

  const fmt = (v: number) => formatNumber(v, format);
  const labelW = spec.axis?.hide ? 0 : Math.max(...value.ticks.map((t) => measure(fmt(t), size))) + size * AXIS.numbersBeside;
  const under = size * (AXIS.numbersUnder + 0.2);
  const big = labelSize(spec, size);
  const labelled = hasLabels(spec);
  const head = headroom(spec, size);
  const plot: Rect = { x: 0, y: top + head, w: w - right, h: h - top - head - bottom };
  if (spec.axis?.title) {
    plot.y += line;
    plot.h -= line;
  }
  let x: ChartLayout["x"] = null;
  if (spec.type === "bar") {
    // A little more than the words need: PowerPoint breaks a label that only just fits.
    if (!spec.xAxis?.hide) plot.x = Math.min(w * 0.42, Math.max(...(spec.categories ?? []).map((c) => measure(c, size))) * 1.05 + size);
    const room = labelled && spec.labelAt !== "inside" ? Math.max(...all.map((v) => measure(fmt(v), big))) + size * 0.5 : size * 0.5;
    plot.w = w - right - plot.x - (spec.stacked ? size * 0.5 : room);
    plot.h -= spec.axis?.hide ? 0 : under;
  } else {
    plot.x = labelW;
    const atEnd = spec.type === "line" && spec.series.some((s, i) => isLabelled(spec, i, lastPoint(s.values)));
    plot.w -= labelW + (atEnd && spec.labels !== true ? big * 0.8 : 0);
    plot.h -= spec.type === "scatter" ? under : spec.xAxis?.hide ? size * 0.2 : line + size * 0.2;
    if (spec.type === "scatter") {
      const xs = spec.series.flatMap((s) => s.x ?? []);
      const lowX = xs.length ? Math.min(...xs) : 0;
      const highX = xs.length ? Math.max(...xs) : 1;
      const unit = 10 ** Math.floor(Math.log10(highX - lowX || 1));
      x = niceScale(lowX, highX, { min: lowX > (highX - lowX) * 0.8 ? Math.floor(lowX / unit) * unit : undefined, ...spec.xAxis });
      plot.w -= size;
      if (spec.xAxis?.title) plot.h -= line;
    }
  }
  // The number of the lowest bar must not run into the names below the plot, or to the left of it.
  const flat = spec.type === "bar";
  const lowest = Math.min(...spec.series.flatMap((s, i) => s.values.filter((v, p): v is number => v !== null && v < 0 && !s.line && isLabelled(spec, i, p))));
  if ((flat || spec.type === "column") && !spec.stacked && spec.labelAt !== "inside" && !spec.xAxis?.hide && given?.min === undefined && isFinite(lowest)) {
    const need = flat ? (measure(fmt(lowest), big) + BESIDE * 2) / plot.w : (below(big) + big * 0.2) / plot.h;
    const min = Math.floor((lowest - need * value.max) / (1 - need) / value.step + 1e-9) * value.step;
    if (need < 0.5 && min < value.min) return { ...layoutChart({ ...spec, axis: { ...spec.axis, min, max: value.max, step: value.step } }, w, h, size, measure), fixed: true };
  }
  const titles = {
    value: plot.y - head - size * (TITLE.over + TITLE.middle),
    x: plot.y + plot.h + size * (TITLE.under - TITLE.middle),
    width: spec.xAxis?.title ? measure(spec.xAxis.title, size) : 0,
  };
  return { plot, legend, value, x, titles };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const f = (n: number) => String(+n.toFixed(2));

/** Goes up when the same numbers are drawn differently, so that old drawings are made anew. */
const DRAWING = 8;

/** Fingerprint stored on the drawing so a stale picture can be spotted. */
export function chartKey(spec: ChartSpec, w: number, h: number, size: number): string {
  let n = 5381;
  for (const c of [DRAWING, JSON.stringify(spec), Math.round(w), Math.round(h), size].join("|")) n = ((n * 33) ^ c.codePointAt(0)!) >>> 0;
  return n.toString(36);
}

export function drawChart(spec: ChartSpec, w: number, h: number, style: ChartStyle, measure: Measure = roughWidth): string {
  const { size, ink } = style;
  const layout = layoutChart(spec, w, h, size, measure);
  const { plot, legend, value, x } = layout;
  const share = spec.stacked === "percent";
  const format = formatOf(spec);
  const labels = labelFormat(spec);
  const fmt = (v: number) => formatNumber(v, format);
  const out: string[] = [];
  // The style is written out so that a deck's own rule for "svg text" cannot make the drawing differ from the slide in PowerPoint.
  const text = (tx: number, ty: number, s: string, anchor = "start", look: { faint?: boolean; bold?: number; color?: string } = {}) =>
    out.push(
      `<text x="${f(tx)}" y="${f(ty)}"${anchor === "start" ? "" : ` text-anchor="${anchor}"`}${look.faint ? ' fill-opacity=".72"' : ""} style="font:inherit;` +
        `${look.bold ? `font-weight:700;${look.bold === size ? "" : `font-size:${f(look.bold)}px;`}` : ""}letter-spacing:0;fill:${esc(look.color ?? "inherit")}">${esc(s)}</text>`,
    );
  const faint = { faint: true };
  const paint = (c: string, edge?: { color: string; width?: number }) => ` style="fill:${esc(c)}${edge ? `;stroke:${esc(edge.color)};stroke-width:${f(edge.width ?? 2)}` : ""}"`;
  const stroke = (d: string, s: Series, color: string) =>
    `<path d="${d}" fill="none" stroke-width="${f(s.width ?? 3.5)}" stroke-linejoin="round" stroke-linecap="${s.dash ? "butt" : "round"}"${s.dash ? ` stroke-dasharray="${f((s.width ?? 3.5) * 4)} ${f((s.width ?? 3.5) * 3)}"` : ""} style="stroke:${esc(color)}"/>`;
  const mid = size * 0.35; // baseline shift that centres a line of text
  const big = labelSize(spec, size);
  const number = (color?: string) => ({ bold: big, color });

  if (legend.at !== "none") {
    const key = keyOf(spec, size);
    const spots = keySpots(legend.at, key, legend.widths, legend.rect, size);
    entriesOf(spec).forEach(({ i, name }, k) => {
      const { x: lx, y: ly } = spots[k];
      const c = isRound(spec) ? seriesColor(spec, 0, i) : seriesColor(spec, i);
      const dot = (d: number) => `<ellipse cx="${f(lx + key.w / 2)}" cy="${f(ly)}" rx="${f(Math.min(d, size * 0.62) / 2)}" ry="${f(Math.min(d, size * 0.62) / 2)}"${paint(c)}/>`;
      if (!isRound(spec) && isLine(spec, i)) {
        out.push(stroke(`M${f(lx)} ${f(ly)}h${f(key.w)}`, spec.series[i], c));
        if (spec.series[i].dots === undefined && spec.dot) out.push(dot(spec.dot));
      } else if (spec.type === "scatter") out.push(dot(spec.dot ?? 10));
      else out.push(`<rect x="${f(lx)}" y="${f(ly - size * 0.25)}" width="${f(key.w)}" height="${f(size * 0.5)}"${paint(c)}/>`);
      text(lx + key.name, ly + mid, name);
    });
  }

  if (isRound(spec)) {
    const values = spec.series[0].values.map((v) => v ?? 0);
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const R = Math.min(plot.w, plot.h) / 2;
    const cx = plot.x + plot.w / 2;
    const cy = plot.y + plot.h / 2;
    const hole = spec.type === "doughnut" ? R * 0.58 : 0;
    let a = -Math.PI / 2;
    const at = (r: number, t: number) => `${f(cx + r * Math.cos(t))} ${f(cy + r * Math.sin(t))}`;
    const labels: (() => void)[] = [];
    values.forEach((v, i) => {
      if (!v) return;
      const b = a + (v / total) * Math.PI * 2;
      const far = b - a > Math.PI ? 1 : 0;
      const c = seriesColor(spec, 0, i);
      const whole = v / total > 0.9999;
      const arc = whole
        ? `M${at(R, a)}A${f(R)} ${f(R)} 0 1 1 ${at(R, a + Math.PI)}A${f(R)} ${f(R)} 0 1 1 ${at(R, a)}Z` +
          (hole ? `M${at(hole, a)}A${f(hole)} ${f(hole)} 0 1 0 ${at(hole, a + Math.PI)}A${f(hole)} ${f(hole)} 0 1 0 ${at(hole, a)}Z` : "")
        : hole
          ? `M${at(R, a)}A${f(R)} ${f(R)} 0 ${far} 1 ${at(R, b)}L${at(hole, b)}A${f(hole)} ${f(hole)} 0 ${far} 0 ${at(hole, a)}Z`
          : `M${f(cx)} ${f(cy)}L${at(R, a)}A${f(R)} ${f(R)} 0 ${far} 1 ${at(R, b)}Z`;
      out.push(`<path d="${arc}" fill-rule="evenodd"${paint(c, spec.series[0].outline)}/>`);
      const m = (a + b) / 2;
      const r = hole ? (R + hole) / 2 : R * 0.66;
      const pieFmt = spec.series[0].format ?? (spec.format && spec.format !== "General" ? spec.format : "0%");
      const label = asShare(spec) ? formatNumber(v / total, pieFmt) : formatNumber(v, spec.series[0].format ?? format);
      const showSlice = spec.labels === undefined && spec.series[0].labels === undefined ? true : isLabelled(spec, 0, i);
      if (showSlice && v / total > 0.04)
        labels.push(() => text(cx + r * Math.cos(m), cy + r * Math.sin(m) + big * 0.35, label, "middle", number(spec.series[0].labelColor ?? readableOn(c, big))));
      a = b;
    });
    labels.forEach((l) => l());
    return wrap();
  }

  const scale = (v: number) => (v - value.min) / (value.max - value.min);
  const horizontal = spec.type === "bar";
  const vy = (v: number) => plot.y + plot.h * (1 - scale(v));
  const vx = (v: number) => plot.x + plot.w * scale(v);
  const gridOn = spec.grid ?? !spec.axis?.hide;
  const { titles } = layout;
  if (spec.axis?.title) text(0, titles.value + size * TITLE.middle, spec.axis.title, "start", faint);
  for (const t of value.ticks) {
    if (gridOn)
      out.push(
        horizontal
          ? `<line x1="${f(vx(t))}" y1="${f(plot.y)}" x2="${f(vx(t))}" y2="${f(plot.y + plot.h)}" stroke-opacity=".16"/>`
          : `<line x1="${f(plot.x)}" y1="${f(vy(t))}" x2="${f(plot.x + plot.w)}" y2="${f(vy(t))}" stroke-opacity=".16"/>`,
      );
    if (!spec.axis?.hide)
      horizontal
        ? text(vx(t), plot.y + plot.h + size * AXIS.numbersUnder, fmt(t), "middle", faint)
        : text(plot.x - size * AXIS.numbersBeside, vy(t) + mid, fmt(t), "end", faint);
  }

  if (spec.type === "scatter") {
    const sx = (v: number) => plot.x + (plot.w * (v - x!.min)) / (x!.max - x!.min);
    if (!spec.xAxis?.hide) for (const t of x!.ticks) text(sx(t), plot.y + plot.h + size * AXIS.numbersUnder, formatNumber(t), "middle", faint);
    if (spec.xAxis?.title) text(plot.x + plot.w, titles.x + size * TITLE.middle, spec.xAxis.title, "end", faint);
    if (spec.xAxis?.line !== false) out.push(`<line x1="${f(plot.x)}" y1="${f(plot.y + plot.h)}" x2="${f(plot.x + plot.w)}" y2="${f(plot.y + plot.h)}" stroke-opacity=".7"/>`);
    const r = (spec.dot ?? 10) / 2;
    spec.series.forEach((s, i) =>
      s.values.forEach((v, j) => v !== null && out.push(`<circle cx="${f(sx(s.x![j]))}" cy="${f(vy(v))}" r="${f(r)}"${paint(seriesColor(spec, i, s.colors?.[j] ? j : undefined))}/>`)),
    );
    return wrap();
  }

  const cats = spec.categories ?? [];
  const slot = (horizontal ? plot.h : plot.w) / cats.length;
  const bars = stack(spec);
  const columns = spec.series.map((s, i) => ({ s, i })).filter(({ s }) => (spec.type === "column" || horizontal) && !(s.line && !horizontal));
  const lanes = spec.stacked ? 1 : columns.length;
  const thick = slot / (lanes + (spec.gap ?? 60) / 100);
  const lead = (slot - thick * lanes) / 2;
  const zero = Math.min(Math.max(0, value.min), value.max);
  const { sides, places } = standsOn(spec, layout, size);

  columns.forEach(({ s, i }, lane) => {
    bars[i].forEach((range, c) => {
      if (!range || (isHidden(s) && !s.colors?.[c])) return;
      const [from, to] = range;
      const off = slot * c + lead + (spec.stacked ? 0 : lane * thick);
      const color = seriesColor(spec, i, s.colors?.[c] ? c : undefined);
      const p = horizontal ? vx(Math.min(from, to)) : vy(Math.max(from, to));
      const len = Math.abs(horizontal ? vx(to) - vx(from) : vy(to) - vy(from));
      out.push(
        horizontal
          ? `<rect x="${f(p)}" y="${f(plot.y + off)}" width="${f(len)}" height="${f(thick)}"${paint(color, s.outline)}/>`
          : `<rect x="${f(plot.x + off)}" y="${f(p)}" width="${f(thick)}" height="${f(len)}"${paint(color, s.outline)}/>`,
      );
      if (!isLabelled(spec, i, c)) return;
      const shown = formatNumber(s.values[c]!, s.format ?? labels);
      if (spec.stacked) {
        if (len < big * THIN) return;
        const on = number(s.labelColor ?? readableOn(color, big));
        horizontal
          ? text(p + len / 2, plot.y + off + thick / 2 + big * LEVEL, shown, "middle", on)
          : text(plot.x + off + thick / 2, p + len / 2 + big * LEVEL, shown, "middle", on);
        return;
      }
      const place = places[i][c];
      const past = place === "outEnd";
      const on = number(s.labelColor ?? (past ? undefined : readableOn(color, big)));
      if (horizontal) text((to < 0 ? p : p + len) + (past === to < 0 ? -BESIDE : BESIDE), plot.y + off + thick / 2 + big * LEVEL, shown, past === to < 0 ? "end" : "start", on);
      else text(plot.x + off + thick / 2, footOn(place, to < 0, p, p + len, big), shown, "middle", on);
    });
  });

  const lines = spec.series.map((s, i) => ({ s, i })).filter(({ s }) => spec.type === "line" || spec.type === "area" || (spec.type === "column" && s.line));
  const mx = (c: number) => (spec.type === "area" ? plot.x + (cats.length > 1 ? (plot.w * c) / (cats.length - 1) : plot.w / 2) : plot.x + slot * (c + 0.5));
  for (const { s, i } of spec.type === "area" ? [...lines].reverse() : lines) {
    const color = seriesColor(spec, i);
    const runs: number[][] = [[]];
    s.values.forEach((v, c) => (v === null ? runs.push([]) : runs.at(-1)!.push(c)));
    for (const run of runs.filter((r) => r.length)) {
      const topEdge = run.map((c) => `${f(mx(c))} ${f(vy(bars[i][c]![1]))}`);
      if (spec.type === "area") {
        const base = [...run].reverse().map((c) => `${f(mx(c))} ${f(vy(spec.stacked ? bars[i][c]![0] : zero))}`);
        out.push(`<path d="M${topEdge.join("L")}L${base.join("L")}Z"${paint(color)}/>`);
      } else out.push(stroke(`M${topEdge.join("L")}`, s, color));
    }
    if (spec.type === "area") continue;
    s.values.forEach((v, c) => {
      if (v === null) return;
      const plotted = bars[i][c]![1];
      const own = seriesColor(spec, i, s.colors?.[c] ? c : undefined);
      const dot = dotAt(spec, i, c);
      if (dot) out.push(`<circle cx="${f(mx(c))}" cy="${f(vy(plotted))}" r="${f(dot / 2)}"${paint(own)}/>`);
      if (!isLabelled(spec, i, c)) return;
      const spot = spotAt(sides[i][c], [mx(c), vy(plotted)], dot, big);
      text(spot.x, spot.y, formatNumber(v, s.format ?? labels), spot.anchor, number(s.labelColor ?? own));
    });
  }

  if (spec.xAxis?.line !== false)
    out.push(
      horizontal
        ? `<line x1="${f(vx(zero))}" y1="${f(plot.y)}" x2="${f(vx(zero))}" y2="${f(plot.y + plot.h)}" stroke-opacity=".7"/>`
        : `<line x1="${f(plot.x)}" y1="${f(vy(zero))}" x2="${f(plot.x + plot.w)}" y2="${f(vy(zero))}" stroke-opacity=".7"/>`,
    );
  const foot = size * footOfNames(cats.filter((_, i) => isNamed(spec, i)));
  cats.forEach((c, i) => {
    if (!isNamed(spec, i)) return;
    if (horizontal) text(plot.x - size * AXIS.beside, plot.y + slot * (i + 0.5) + mid, c, "end");
    else text(mx(i), plot.y + plot.h + foot, c, "middle");
  });
  return wrap();

  function wrap() {
    return (
      `<svg viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}" aria-hidden="true" data-chart-key="${chartKey(spec, w, h, size)}"` +
      ` style="display:block;font-family:${esc(style.font)};font-size:${f(size)}px;fill:${esc(ink)};stroke:none;overflow:visible">` +
      out.map((o) => (o.startsWith("<line") ? o.replace("<line", `<line style="stroke:${esc(ink)}"`) : o)).join("") +
      "</svg>"
    );
  }
}

/** The colour of a bold label on a plain hex colour: white where it can be read, else near-black, else black. */
export function readableOn(color: string, size: number): string {
  const m = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return "#FFFFFF";
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  const lum = [0, 2, 4]
    .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  const need = size >= 18.6 ? 3.05 : 4.55;
  return 1.05 / (lum + 0.05) >= need ? "#FFFFFF" : (lum + 0.05) / 0.0592 >= need ? "#16181D" : "#000000";
}
