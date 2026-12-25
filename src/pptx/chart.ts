import { asShare, dotAt, formatNumber, formatOf, isHidden, isLabelled, isRound, labelFormat, labelSize, seriesColor, stack, type ChartSpec } from "../chart/spec.ts";
import { keyOf, officeBox } from "../chart/legend.ts";
import { standsOn, THIN, type Rect } from "../chart/labels.ts";
import { readableOn } from "../chart/svg.ts";
import { WIDE } from "../habits.ts";
import type { ChartNode } from "../types.ts";
import { zip } from "../zip.ts";
import { runProps, type Theme } from "./paint.ts";
import { contentTypes, emu, esc, HEAD, NS_C, REL, rels } from "./xml.ts";

const column = (i: number): string => (i >= 26 ? column(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

/** The sheet behind "데이터 편집": categories in A, one series per column. Scatter keeps an x,y pair per series. */
export function workbook(spec: ChartSpec): Buffer {
  const rows: (string | number | null)[][] = [];
  const set = (r: number, c: number, v: string | number | null) => ((rows[r] ??= [])[c] = v);
  if (spec.type === "scatter")
    spec.series.forEach((s, i) => {
      set(0, i * 2, "x");
      set(0, i * 2 + 1, s.name);
      s.values.forEach((v, j) => {
        set(j + 1, i * 2, s.x![j]);
        set(j + 1, i * 2 + 1, v);
      });
    });
  else {
    set(0, 0, "");
    spec.categories!.forEach((c, j) => set(j + 1, 0, c));
    spec.series.forEach((s, i) => {
      set(0, i + 1, s.name);
      s.values.forEach((v, j) => set(j + 1, i + 1, v));
    });
  }
  const cells = rows
    .map((row, r) => {
      const list = Array.from(row, (v, c) => {
        if (v === null || v === undefined) return "";
        const ref = `${column(c)}${r + 1}`;
        return typeof v === "number" ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t${/^\s|\s$/.test(v) ? ' xml:space="preserve"' : ""}>${esc(v.replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_"))}</t></is></c>`;
      });
      return `<row r="${r + 1}">${list.join("")}</row>`;
    })
    .join("");
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  return zip({
    "[Content_Types].xml": contentTypes([
      ["/xl/workbook.xml", "officedocument.spreadsheetml.sheet.main"],
      ["/xl/worksheets/sheet1.xml", "officedocument.spreadsheetml.worksheet"],
    ]),
    "_rels/.rels": rels([{ id: "rId1", type: "officeDocument", target: "xl/workbook.xml" }]),
    "xl/workbook.xml": `${HEAD}<workbook ${main} xmlns:r="${REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": rels([{ id: "rId1", type: "worksheet", target: "worksheets/sheet1.xml" }]),
    "xl/worksheets/sheet1.xml": `${HEAD}<worksheet ${main}><sheetData>${cells}</sheetData></worksheet>`,
  });
}

/**
 * PowerPoint cuts off names that reach past the frame, pushes a number that would touch its edge back onto the line,
 * and moves the whole plot when the names beside it do not fit. So the frame is one letter larger all round.
 */
export function withRoom(n: ChartNode): ChartNode {
  const room = Math.round(n.text.size);
  const move = (r: Rect): Rect => ({ ...r, x: r.x + room, y: r.y + room });
  const { plot, legend, titles } = n.layout;
  const layout = { ...n.layout, plot: move(plot), legend: { ...legend, rect: move(legend.rect) }, titles: { ...titles, value: titles.value + room, x: titles.x + room } };
  return { ...n, room, x: n.x - room, y: n.y - room, w: n.w + room * 2, h: n.h + room * 2, layout };
}

/** PowerPoint keeps a margin round the name of an axis, and its letters stand lower in it than half a line: how far, in letters. */
const [MARGIN_X, MARGIN_Y] = [4.8, 2.6];
const dropOf = (font: string) => (/맑은 고딕|Malgun/i.test(font) ? 0.88 : /바탕|궁서|Batang/i.test(font) ? 0.67 : 0.61);

/** A chart PowerPoint draws itself. The plot sits exactly where the HTML drawing puts it. */
export function chartXml(node: ChartNode, theme: Theme): string {
  const { spec, text } = node;
  const { plot, legend, value, x, titles } = node.layout;
  const share = spec.stacked === "percent";
  const { sides, places } = standsOn(spec, node.layout, text.size);
  const code = esc(formatOf(spec));
  const labelCode = esc(labelFormat(spec));
  const solid = (css: string) => css === "none" ? "<a:noFill/>" : `<a:solidFill>${theme.color({ hex: css.replace("#", "").toUpperCase(), a: 1 })}</a:solidFill>`;
  const style = { latin: text.latin, ea: text.ea, size: text.size, bold: false, weight: 400, italic: false, underline: false, strike: false, spacing: 0, baseline: 0 };
  const words = (over: Partial<typeof style> & { hex?: string; a?: number } = {}, body = "<a:bodyPr/>") => {
    const { hex, a, ...rest } = over;
    if (rest.weight === 700) rest.bold = true;
    return `<c:txPr>${body}<a:lstStyle/><a:p><a:pPr>${runProps({ ...style, ...rest, color: { hex: hex ?? text.color.hex, a: a ?? 1 } }, theme, "a:defRPr")}</a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr>`;
  };
  const ink = (a: number, w = 1) => `<c:spPr><a:ln w="${emu(w)}"><a:solidFill>${theme.color({ hex: text.color.hex, a })}</a:solidFill></a:ln></c:spPr>`;
  const box = (r: { x: number; y: number; w: number; h: number }, inner: boolean) =>
    `<c:layout><c:manualLayout>${inner ? '<c:layoutTarget val="inner"/>' : ""}<c:xMode val="edge"/><c:yMode val="edge"/><c:x val="${frac(r.x / node.w)}"/><c:y val="${frac(r.y / node.h)}"/><c:w val="${frac(r.w / node.w)}"/><c:h val="${frac(r.h / node.h)}"/></c:manualLayout></c:layout>`;

  const plain = (css: string) => css.replace("#", "").toUpperCase();
  const edge = (i: number) => {
    const o = spec.series[i].outline;
    return o ? `<a:ln w="${emu(o.width ?? 2)}">${solid(o.color)}<a:miter lim="800000"/></a:ln>` : "<a:ln><a:noFill/></a:ln>";
  };
  // PowerPoint folds a number that is wider than a fifth of the chart, and tilts names that stand close together.
  const number = (over: Partial<typeof style> & { hex?: string }) => words(over, '<a:bodyPr rot="0" vert="horz" wrap="none" lIns="0" tIns="19050" rIns="0" bIns="19050" anchor="ctr"/>');
  const upright = '<a:bodyPr rot="0" vert="horz"/>';

  const n = spec.series[0].values.length;
  const strings = (ref: string, list: string[]) => `<c:strRef><c:f>${ref}</c:f><c:strCache><c:ptCount val="${list.length}"/>${list.map((s, i) => `<c:pt idx="${i}"><c:v>${esc(s)}</c:v></c:pt>`).join("")}</c:strCache></c:strRef>`;
  const numbers = (ref: string, list: (number | null)[], fmt = labelCode) =>
    `<c:numRef><c:f>${ref}</c:f><c:numCache><c:formatCode>${fmt}</c:formatCode><c:ptCount val="${list.length}"/>${list.map((v, i) => (v === null ? "" : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join("")}</c:numCache></c:numRef>`;
  const range = (c: number, from = 2, to = n + 1) => `Sheet1!$${column(c)}$${from}:$${column(c)}$${to}`;

  const flags = (on: boolean, percent = false) =>
    `<c:showLegendKey val="0"/><c:showVal val="${on && !percent ? 1 : 0}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${on && percent ? 1 : 0}"/><c:showBubbleSize val="0"/>`;
  const labelsFor = (i: number, kind: "bar" | "line" | "round" | "area" | "scatter"): string => {
    const shown = spec.series[i].values.flatMap((_, p) => (isLabelled(spec, i, p) ? [p] : []));
    const sliceLabels = spec.series[i].labels ?? spec.labels;
    if (kind === "round" ? sliceLabels === false : kind === "scatter" || kind === "area" || !shown.length) return `<c:dLbls>${flags(false)}</c:dLbls>`;
    const size = labelSize(spec, text.size);
    const own = seriesColor(spec, i);
    const set = spec.series[i].labelColor;
    const stacked = !!spec.stacked && kind === "bar";
    const reach = spec.type === "bar" ? plot.w : plot.h;
    const lengths = kind === "bar" ? stack(spec)[i].map((r) => (r ? (Math.abs(r[1] - r[0]) / (value.max - value.min)) * reach : 0)) : [];
    // Where the numbers of the series stand, and where one of them does.
    const usual = places[i].find((p) => p !== "outEnd") ?? "outEnd";
    const place = (p?: number) => (p === undefined ? usual : places[i][p]);
    const percent = asShare(spec);
    const label = spec.series[i].format ?? (percent ? spec.format || "0%" : labelFormat(spec));
    const fmt = `<c:numFmt formatCode="${esc(label)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>`;
    const look = (hex?: string) => number({ weight: 700, size, ...(hex && { hex: plain(hex) }) });
    // A number on a bar or a slice has to be read on that piece's own colour; one over a line takes the point's.
    const lookAt = (p?: number) => {
      const c = p !== undefined && spec.series[i].colors?.[p] ? seriesColor(spec, i, p) : own;
      return look(set ?? (kind === "line" ? c : stacked || place(p) !== "outEnd" ? readableOn(c, size) : undefined));
    };
    const at = (p?: number) => (kind === "round" ? (spec.type === "doughnut" ? "" : "ctr") : kind === "line" ? (p === undefined ? "t" : sides[i][p]) : stacked ? "ctr" : place(p));
    const pos = (p?: number) => (at(p) ? `<c:dLblPos val="${at(p)}"/>` : "");
    const alone = (p: number) => `<c:dLbl><c:idx val="${p}"/>${fmt}${lookAt(p)}${pos(p)}${flags(true)}</c:dLbl>`;
    if (kind === "round") {
      // Each slice needs its own readable label colour; slivers get none.
      const values = spec.series[0].values.map((v) => v ?? 0);
      const total = values.reduce((a, b) => a + b, 0) || 1;
      const each = values.map((v, p) =>
        v / total <= 0.04 || (sliceLabels !== undefined && !isLabelled(spec, i, p))
          ? `<c:dLbl><c:idx val="${p}"/><c:delete val="1"/></c:dLbl>`
          : `<c:dLbl><c:idx val="${p}"/>${fmt}${look(set ?? readableOn(seriesColor(spec, 0, p), size))}${pos()}${flags(true, percent)}</c:dLbl>`,
      );
      return `<c:dLbls>${each.join("")}${fmt}${look(set ?? readableOn(seriesColor(spec, 0, 0), size))}${pos()}${flags(true, percent)}<c:showLeaderLines val="0"/></c:dLbls>`;
    }
    if (shown.length < spec.series[i].values.filter((v) => v !== null).length) return `<c:dLbls>${shown.map(alone).join("")}${flags(false)}</c:dLbls>`;
    const each = shown.map((p) => (stacked && lengths[p] < size * THIN ? `<c:dLbl><c:idx val="${p}"/><c:delete val="1"/></c:dLbl>` : lookAt(p) + at(p) === lookAt() + at() ? "" : alone(p)));
    return `<c:dLbls>${each.join("")}${fmt}${lookAt()}${pos()}${flags(true)}</c:dLbls>`;
  };
  const head = (i: number) => {
    const c = spec.type === "scatter" ? i * 2 + 1 : i + 1;
    return `<c:idx val="${i}"/><c:order val="${i}"/><c:tx>${strings(`Sheet1!$${column(c)}$1`, [spec.series[i].name])}</c:tx>`;
  };
  const cat = () => `<c:cat>${strings(range(0), spec.categories!)}</c:cat>`;
  const val = (i: number) => `<c:val>${numbers(range(i + 1), spec.series[i].values)}</c:val>`;
  const points = (i: number, round: boolean) =>
    spec.series[i].values
      .map((_, p) => {
        if (!round && !spec.series[i].colors?.[p]) return "";
        return `<c:dPt><c:idx val="${p}"/>${round ? "" : '<c:invertIfNegative val="0"/>'}<c:bubble3D val="0"/><c:spPr>${solid(seriesColor(spec, i, p))}${edge(i)}</c:spPr></c:dPt>`;
      })
      .join("");
  const marker = (color: string, size: number) =>
    size ? `<c:marker><c:symbol val="circle"/><c:size val="${Math.min(72, Math.max(2, Math.round(size * 0.75)))}"/><c:spPr>${solid(color)}<a:ln><a:noFill/></a:ln></c:spPr></c:marker>` : '<c:marker><c:symbol val="none"/></c:marker>';
  /** The dots of a series, and the points whose dot differs from them. `pen` repeats the line, which such a point would otherwise lose. */
  const dots = (i: number, size: (p: number) => number, pen: string) => {
    const s = spec.series[i];
    const sizes = s.values.map((_, p) => size(p));
    const common = s.dots === undefined || s.dots === true ? Math.max(0, ...sizes) : 0;
    const single = s.values.map((v, p) =>
      v === null || (sizes[p] === common && !(common && s.colors?.[p])) ? "" : `<c:dPt><c:idx val="${p}"/>${marker(seriesColor(spec, i, s.colors?.[p] ? p : undefined), sizes[p])}<c:bubble3D val="0"/>${pen}</c:dPt>`,
    );
    return marker(seriesColor(spec, i), common) + single.join("");
  };
  const lineSeries = (i: number) => {
    const pen = `<c:spPr><a:ln w="${emu(spec.series[i].width ?? 3.5)}" cap="${spec.series[i].dash ? "flat" : "rnd"}">${solid(seriesColor(spec, i))}${spec.series[i].dash ? '<a:prstDash val="dash"/>' : ""}<a:round/></a:ln></c:spPr>`;
    return `<c:ser>${head(i)}${pen}${dots(i, (p) => dotAt(spec, i, p), pen)}${labelsFor(i, "line")}${cat()}${val(i)}<c:smooth val="0"/></c:ser>`;
  };

  const order = spec.series.map((_, i) => i);
  const lines = order.filter((i) => spec.type === "line" || (spec.type === "column" && spec.series[i].line));
  const bars = order.filter((i) => !lines.includes(i));
  const axes = '<c:axId val="111111111"/><c:axId val="222222222"/>';
  const bare = '<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr>';
  const grouping = share ? "percentStacked" : spec.stacked ? "stacked" : null;
  let body = "";
  if (bars.length && (spec.type === "column" || spec.type === "bar"))
    body +=
      `<c:barChart><c:barDir val="${spec.type === "bar" ? "bar" : "col"}"/><c:grouping val="${grouping ?? "clustered"}"/><c:varyColors val="0"/>` +
      bars.map((i) => `<c:ser>${head(i)}<c:spPr>${solid(seriesColor(spec, i))}${edge(i)}</c:spPr><c:invertIfNegative val="0"/>${points(i, false)}${labelsFor(i, "bar")}${cat()}${val(i)}</c:ser>`).join("") +
      `<c:gapWidth val="${Math.round(spec.gap ?? 60)}"/><c:overlap val="${spec.stacked ? 100 : 0}"/>${axes}</c:barChart>`;
  if (lines.length) body += `<c:lineChart><c:grouping val="${spec.type === "line" && grouping ? grouping : "standard"}"/><c:varyColors val="0"/>${lines.map(lineSeries).join("")}<c:marker val="1"/>${axes}</c:lineChart>`;
  if (spec.type === "area")
    body += `<c:areaChart><c:grouping val="${grouping ?? "standard"}"/><c:varyColors val="0"/>${bars.map((i) => `<c:ser>${head(i)}<c:spPr>${solid(seriesColor(spec, i))}<a:ln><a:noFill/></a:ln></c:spPr>${labelsFor(i, "area")}${cat()}${val(i)}</c:ser>`).join("")}${axes}</c:areaChart>`;
  if (spec.type === "scatter")
    body += `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${order
      .map((i) => `<c:ser>${head(i)}${bare}${dots(i, () => spec.dot ?? 10, bare)}${labelsFor(i, "scatter")}<c:xVal>${numbers(`Sheet1!$${column(i * 2)}$2:$${column(i * 2)}$${spec.series[i].values.length + 1}`, spec.series[i].x!, "General")}</c:xVal><c:yVal>${numbers(`Sheet1!$${column(i * 2 + 1)}$2:$${column(i * 2 + 1)}$${spec.series[i].values.length + 1}`, spec.series[i].values)}</c:yVal><c:smooth val="0"/></c:ser>`)
      .join("")}${axes}</c:scatterChart>`;
  if (isRound(spec)) {
    const tag = spec.type === "pie" ? "c:pieChart" : "c:doughnutChart";
    const ser = `<c:ser>${head(0)}${points(0, true)}${labelsFor(0, "round")}${cat()}${val(0)}</c:ser>`;
    body = `<${tag}><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/>${spec.type === "doughnut" ? '<c:holeSize val="58"/>' : ""}</${tag}>`;
  } else {
    const flat = spec.type === "bar";
    // `left`: where the letters begin, `middle`: how high they stand
    const title = (s: string | undefined, left: number, middle: number) =>
      s
        ? `<c:title><c:tx><c:rich><a:bodyPr rot="0" vert="horz" wrap="none"/><a:lstStyle/><a:p><a:pPr>${runProps({ ...style, color: { hex: text.color.hex, a: 0.72 } }, theme, "a:defRPr")}</a:pPr><a:r>${runProps({ ...style, color: { hex: text.color.hex, a: 0.72 } }, theme)}<a:t>${esc(s)}</a:t></a:r></a:p></c:rich></c:tx><c:layout><c:manualLayout><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="${frac((left - MARGIN_X) / node.w)}"/><c:y val="${frac((middle - MARGIN_Y - dropOf(WIDE.test(s) ? text.ea : text.latin) * text.size) / node.h)}"/></c:manualLayout></c:layout><c:overlay val="1"/></c:title>`
        : "";
    const quiet = '<c:majorTickMark val="none"/><c:minorTickMark val="none"/>';
    // Limits nobody asked for are left to PowerPoint, which finds the same ones and moves them when a number is edited.
    const limits = (s: { min: number; max: number }, given?: { min?: number; max?: number }) =>
      `<c:scaling><c:orientation val="minMax"/>${given?.max === undefined && !share ? "" : `<c:max val="${s.max}"/>`}${given?.min === undefined && s.min < 0 ? "" : `<c:min val="${s.min}"/>`}</c:scaling>`;
    const grid = (spec.grid ?? !spec.axis?.hide) ? `<c:majorGridlines>${ink(0.16)}</c:majorGridlines>` : "";
    const first = x
      ? `<c:valAx><c:axId val="111111111"/>${limits(x, spec.xAxis)}<c:delete val="0"/><c:axPos val="b"/>${title(spec.xAxis?.title, plot.x + plot.w - titles.width, titles.x)}<c:numFmt formatCode="General" sourceLinked="0"/>${quiet}<c:tickLblPos val="${spec.xAxis?.hide ? "none" : "low"}"/>${spec.xAxis?.line === false ? "<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>" : ink(0.7)}${words({ a: 0.72 })}<c:crossAx val="222222222"/><c:crosses val="min"/><c:crossBetween val="midCat"/><c:majorUnit val="${x.step}"/></c:valAx>`
      : `<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="${flat ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${flat ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/>${quiet}<c:tickLblPos val="${spec.xAxis?.hide ? "none" : "low"}"/>${spec.xAxis?.line === false ? "<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>" : ink(0.7)}${words({}, upright)}<c:crossAx val="222222222"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="0"/><c:tickLblSkip val="${Math.max(1, Math.round(spec.xAxis?.step ?? 1))}"/><c:noMultiLvlLbl val="1"/></c:catAx>`;
    body +=
      first +
      `<c:valAx><c:axId val="222222222"/>${limits(value, node.layout.fixed ? value : spec.axis)}<c:delete val="${spec.axis?.hide ? 1 : 0}"/><c:axPos val="${flat ? "b" : "l"}"/>${grid}${title(spec.axis?.title, node.room ?? 0, titles.value)}<c:numFmt formatCode="${code}" sourceLinked="0"/>${quiet}<c:tickLblPos val="${flat ? "nextTo" : "low"}"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${words({ a: 0.72 })}<c:crossAx val="111111111"/><c:crosses val="${flat ? "max" : x ? "min" : "autoZero"}"/><c:crossBetween val="${spec.type === "area" || x ? "midCat" : "between"}"/><c:majorUnit val="${value.step}"/></c:valAx>`;
  }
  const unseen = isRound(spec) ? "" : spec.series.map((s, i) => (isHidden(s) ? `<c:legendEntry><c:idx val="${i}"/><c:delete val="1"/></c:legendEntry>` : "")).join("");
  const key = legend.at === "none" ? "" : `<c:legend><c:legendPos val="${{ top: "t", bottom: "b", right: "r" }[legend.at]}"/>${unseen}${box(officeBox(legend.at, keyOf(spec, text.size), legend.widths, legend.rect, text.size), false)}<c:overlay val="0"/>${words()}</c:legend>`;
  return (
    `${HEAD}<c:chartSpace ${NS_C}><c:date1904 val="0"/><c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea>${box(plot, true)}${body}</c:plotArea>${key}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>` +
    `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${words()}<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`
  );
}

const frac = (n: number) => (Number.isFinite(n) ? +Math.min(1, Math.max(0, n)).toFixed(5) : 0);
