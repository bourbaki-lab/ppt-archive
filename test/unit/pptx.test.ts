import { describe, expect, test } from "bun:test";
import { roughWidth, standsOn } from "../../src/chart/labels.ts";
import { drawChart, layoutChart } from "../../src/chart/svg.ts";
import { dotAt, isLabelled, type ChartSpec } from "../../src/chart/spec.ts";
import { shareFonts, shareRun, widthOf } from "../../src/pptx/fonts.ts";
import { writePptx } from "../../src/pptx/write.ts";
import { readColor, toHex } from "../../src/read/color.ts";
import { charts } from "../../src/designs.ts";
import { pptxToDeck } from "../../src/read/index.ts";
import { all, get, parseXml, type El, type Maybe } from "../../src/read/xml.ts";
import type { ChartNode, Node, Run, Slide, TextNode } from "../../src/types.ts";
import { unzip, zip } from "../../src/zip.ts";
import { packageProblems, slidesOf } from "../tools/package.ts";

const findFirst = (el: Maybe, name: string): El | undefined => el?.kids.reduce<El | undefined>((got, k) => got ?? (k.name === name ? k : findFirst(k, name)), undefined);
const ink = { hex: "16181D", a: 1 };
const run = (t: string, over: Partial<Run> = {}): Run => ({ t, latin: "Helvetica Neue", ea: "Apple SD Gothic Neo", bold: false, size: 30, weight: 400, italic: false, underline: false, strike: false, color: ink, spacing: 0, baseline: 0, ...over });
const words = (t: string, over: Partial<Run> = {}, heading = false): Node => ({ k: "text", name: t.slice(0, 10), x: 80, y: 60, w: 900, h: 50, rot: 0, heading, paras: [{ lines: [[run(t, over)]], lineHeight: 40, align: "l", before: 0 }] });
const chart = (spec: ChartSpec): ChartNode => ({ k: "chart", name: "차트", x: 80, y: 160, w: 800, h: 420, rot: 0, spec, text: { latin: "Helvetica Neue", ea: "Apple SD Gothic Neo", size: 20, color: ink }, layout: layoutChart(spec, 800, 420, 20, roughWidth) });
const slide = (nodes: Node[], notes = ""): Slide => ({ bg: { solid: { hex: "FFFFFF", a: 1 } }, label: "1장", notes, nodes, media: {} });
const write = (...slides: Slide[]) => writePptx({ title: "시험 <덱> & 묶음", size: { w: 1280, h: 720 }, slides, fonts: { head: "Apple SD Gothic Neo", body: "Apple SD Gothic Neo" } });

const SPECS: Record<string, ChartSpec> = {
  "세로 막대": { type: "column", categories: ["가", "나"], series: [{ name: "수", values: [3, 5.5], color: "#c3cad8", colors: [null, "#0b5fff"] }], labels: true, legend: "none", axis: { hide: true } },
  "막대와 선": { type: "column", categories: ["가", "나", "다"], series: [{ name: "실제", values: [3, 5, 4], color: "#c3cad8" }, { name: "목표", values: [4, 4, 4], color: "#c84326", line: true }], legend: "top", labels: "last" },
  "쌓은 가로 막대": { type: "bar", stacked: true, categories: ["가", "나"], series: [{ name: "시작", values: [0, 2], color: "none" }, { name: "기간", values: [3, 4], color: "#0b5fff" }], labels: true, legend: "none", format: '0"주"', gap: 45, axis: { min: 0, max: 8, step: 2 } },
  "100% 막대": { type: "bar", stacked: "percent", categories: ["가"], series: [{ name: "예", values: [62], color: "#0b5fff" }, { name: "아니오", values: [38], color: "#c3cad8" }], labels: true, legend: "bottom" },
  "빈칸 있는 선": { type: "line", categories: ["1", "2", "3"], series: [{ name: "수", values: [1, null, 3], color: "#0b5fff" }], legend: "none", labels: "last", dot: 12, axis: { min: 0, max: 4, step: 1, title: "점" } },
  "볼 막대에만 숫자": { type: "column", categories: ["가", "나", "다"], series: [{ name: "수", values: [3, 5, 4], color: "#c3cad8", colors: [null, "#0b5fff", null] }, { name: "평균", values: [4, 4, 4], color: "#16181d", line: true, dash: true, width: 2, labels: "last" }], labels: [1], labelSize: 30, legend: "none", axis: { hide: true } },
  "실제와 전망": { type: "line", categories: ["1", "2", "3", "4"], series: [{ name: "실제", values: [1, 2, null, null], color: "#0b5fff", width: 5 }, { name: "전망", values: [null, 2, 3, 4], color: "#0b5fff", dash: true, width: 5, labels: [1, 3] }], legend: "none", axis: { min: 0, max: 5, step: 1 } },
  면: { type: "area", stacked: true, categories: ["1", "2"], series: [{ name: "a", values: [1, 2], color: "#0b5fff" }, { name: "b", values: [2, 1], color: "#c3cad8" }], legend: "top" },
  원: { type: "pie", categories: ["걷기", "버스"], series: [{ name: "등교", values: [60, 40], colors: ["#0b5fff", "#c3cad8"] }], labels: true, legend: "right" },
  "가파른 선": { type: "line", categories: ["1", "2", "3", "4", "5"], series: [{ name: "수", values: [2, 5, 12, 40, 96], color: "#0b5fff" }], labels: true, dot: 12, legend: "none", axis: { min: 0, max: 100, step: 50 } },
  도넛: { type: "doughnut", categories: ["끝", "남음"], series: [{ name: "진행", values: [73, 27], colors: ["#0b5fff", "#e6e9f0"] }], labels: false, legend: "none" },
  "안쪽 숫자와 테두리": { type: "column", categories: ["가", "나", "다"], series: [{ name: "수", values: [1, 40, 38], color: "#0b2a6b", outline: { color: "#ffffff", width: 3 } }], labels: true, labelAt: "inside", legend: "none", axis: { hide: true }, xAxis: { hide: true, line: false } },
  "골라 찍은 점": { type: "line", categories: ["1", "2", "3", "4"], series: [{ name: "수", values: [1, 4, 2, 3], color: "#5b6478", colors: [null, "#d1495b", null, null], dots: [1, 3] }, { name: "평균", values: [2, 2, 2, 2], color: "#c3cad8", dots: false }], labels: [1], dot: 12, legend: "none", xAxis: { step: 2 }, axis: { min: 0, max: 5, step: 1 } },
  "부호를 단 숫자": { type: "bar", categories: ["가", "나"], series: [{ name: "차이", values: [12, -7], color: "#5b6478", labelColor: "#d1495b" }], labels: true, legend: "none", format: '"+"0;"−"0' },
  점: { type: "scatter", series: [{ name: "가게", x: [1, 2.5], values: [12, 18], color: "#0b5fff" }], legend: "none", dot: 14, xAxis: { min: 0, max: 3, step: 1, title: "거리" }, axis: { min: 0, max: 20, step: 5 } },
};

describe("쓴 파일", () => {
  test("규격에 어긋난 곳이 없다", () => {
    const bytes = write(slide([words("제목 <하나> & \"둘\"", {}, true), words("본문", { link: "https://example.com/?a=1&b=2" })], "발표자 말 & 메모"), ...Object.values(SPECS).map((s) => slide([chart(s)])));
    expect(packageProblems(bytes)).toEqual([]);
  });
  test("쓸 수 없는 글자가 섞여도 열린다", () => expect(packageProblems(write(slide([words("앞\u0000뒤\u000b끝\ud83d")], "메모\u0001")))).toEqual([]));
  test("첫 제목만 제목 자리에 넣는다", () => {
    const [xml] = slidesOf(write(slide([words("첫 제목", {}, true), words("둘째 제목", {}, true)])));
    const titles = JSON.stringify(xml).match(/"type":"title"/g);
    expect(titles).toHaveLength(1);
  });
  test("발표자 노트가 있는 장에만 노트가 붙는다", () => {
    const names = [...unzip(write(slide([words("가")]), slide([words("나")], "할 말"))).keys()];
    expect(names.filter((n) => /notesSlides\/notesSlide\d+\.xml$/.test(n))).toHaveLength(1);
  });
});

describe("다 있는 글꼴로 바꾸기", () => {
  const run = (t: string, font: string, size: number, w?: number): Run => ({ ...(words(t) as TextNode).paras[0].lines[0][0], latin: font, ea: font, size, w });
  test("맥 글꼴 이름이 남지 않는다", () => {
    for (const f of ["Apple SD Gothic Neo Bold", "Apple SD Gothic Neo", "Avenir Next Heavy", "Avenir Next Condensed Bold", "AppleMyungjo", "DIN Condensed", "HeadLineA", "GungSeo"]) {
      const { latin, ea } = shareRun(run("가A", f, 20));
      expect(latin + ea).not.toMatch(/Apple|Avenir|DIN |HeadLine|GungSeo/);
    }
  });
  test("모르는 글꼴은 그대로 둔다", () => expect(shareRun(run("가", "Pretendard", 20, 17))).toEqual(run("가", "Pretendard", 20, 17)));
  test("한글 줄의 너비가 브라우저에서 본 그대로다", () => {
    // Apple SD Gothic Neo: 0.865 of the size per letter. 맑은 고딕: 1.
    const r = shareRun(run("무게를땅까지", "Apple SD Gothic Neo", 40, 6 * 0.865 * 40));
    expect(6 * (r.size + r.spacing)).toBeCloseTo(6 * 0.865 * 40, 1);
    expect(r.size).toBeLessThan(40);
  });
  test("아주 굵거나 가는 숫자와 로마자는 그만큼 굵거나 가는 글꼴로 가고, 한글이 섞이면 가지 않는다", () => {
    const to = (font: string, t = "2026") => {
      const { latin, bold } = shareRun({ ...run(t, font, 40), weight: 800 });
      return [latin, bold];
    };
    expect(to("Futura Condensed ExtraBold")).toEqual(["Impact", false]);
    expect(to("Avenir Next Condensed Heavy")).toEqual(["Impact", false]);
    expect(to("Avenir Next Heavy")).toEqual(["Arial Black", false]);
    expect(to("Avenir Next Ultra Light")).toEqual(["Calibri Light", false]);
    expect(to("Avenir Next Heavy", "38만")).toEqual(["Segoe UI", true]);
    expect(shareRun(run("가는 글", "Apple SD Gothic Neo Thin", 40)).ea).toBe("맑은 고딕 Semilight");
  });
  test("배민 글꼴은 저마다 다른 크기만큼 줄여 키를 맞춘다", () => {
    const size = (font: string) => shareRun(run("고양이", font, 100)).size;
    expect(["BM Kirang Haerang", "BM Hanna Air", "BM Jua", "BM Dohyeon"].map(size)).toEqual([78, 85, 91, 100]);
  });
  test("좁혀도 자리를 넘치는 낱말은 글자를 줄여 맞추고, 한 글자는 그대로 둔다", () => {
    const tight = shareRun(run("고양이가", "Apple SD Gothic Neo", 40, 80));
    expect(widthOf(tight)).toBeCloseTo(80, 6);
    expect(tight.size).toBeLessThan(0.93 * 40);
    expect(shareRun(run("김", "Apple SD Gothic Neo", 40, 20)).size).toBeCloseTo(0.93 * 40, 6);
  });
  test("숫자는 조금만 벌리고 만다", () => {
    const r = shareRun(run("2026", "Apple SD Gothic Neo", 40, 4 * 0.63 * 40));
    expect(r.spacing).toBeGreaterThan(0);
    expect(r.spacing).toBeLessThanOrEqual(0.05 * 40);
  });
  test("벌려 쓴 글자는 벌어진 채로 둔다", () => {
    const spaced = { ...run("REPORT", "Helvetica Neue", 14, 6 * (0.65 * 14 + 4)), spacing: 4 };
    expect(shareRun(spaced).spacing).toBeGreaterThan(3);
  });
});

const GUIDE = charts().charts.filter((c) => c.chart).map((c): [string, ChartSpec] => [`안내서의 ${c.name}`, c.chart as ChartSpec]);
describe("차트는 갔다 와도 같은 숫자다", () => {
  test.each([...Object.entries(SPECS), ...GUIDE])("%s", (_, spec) => {
    const { html, missing } = pptxToDeck(write(slide([chart(spec)])), "시험");
    expect([...missing]).toEqual([]);
    const back = JSON.parse(html.match(/data-chart='([^']+)'/)![1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&amp;/g, "&")) as ChartSpec;
    expect(back.type).toBe(spec.type);
    expect(back.categories).toEqual(spec.categories);
    expect(back.stacked ?? false).toEqual(spec.stacked ?? false);
    back.series.forEach((s, i) => {
      expect(s.values).toEqual(spec.series[i].values);
      expect(s.x).toEqual(spec.series[i].x);
      expect(s.line ?? false).toBe(spec.series[i].line ?? false);
      expect(s.dash ?? false).toBe(spec.series[i].dash ?? false);
      expect(s.width).toBe(spec.series[i].width);
      if (spec.series[i].color) expect(s.color?.toLowerCase()).toBe(spec.series[i].color!);
      expect(s.outline && { ...s.outline, color: s.outline.color.toLowerCase() }).toEqual(spec.series[i].outline as { color: string; width: number });
      expect(s.labelColor?.toLowerCase()).toBe(spec.series[i].labelColor);
      // PowerPoint keeps the size of a dot in whole points.
      const points = (c: ChartSpec) => s.values.map((_, p) => Math.round(dotAt(c, i, p) * 0.75));
      if (spec.type === "line") expect(points(back)).toEqual(points(spec));
    });
    expect(back.labelAt).toBe(spec.labelAt);
    expect(back.format ?? "#,##0").toBe(spec.format ?? back.format ?? "#,##0");
    if (spec.type !== "scatter") expect(back.xAxis).toEqual(spec.xAxis);
    const written = (c: ChartSpec) => c.series.map((s, i) => s.values.map((_, p) => isLabelled(c, i, p)));
    if (!/area|scatter|pie|doughnut/.test(spec.type)) expect(written(back)).toEqual(written(spec));
    expect(back.labelSize).toBe(spec.labelSize);
    expect(back.legend).toBe(spec.legend);
    expect(back.axis?.max).toBe(spec.stacked === "percent" ? 1 : spec.axis?.max);
    // The same numbers in the same place, whether the limits were given or found.
    if (spec.categories && !/pie|doughnut/.test(spec.type)) expect(layoutChart(back, 800, 420, 20, roughWidth).value).toMatchObject(layoutChart(spec, 800, 420, 20, roughWidth).value);
  });
});

test("따로 칠한 막대 위의 숫자는 그 색에서 읽히는 색이다", () => {
  const spec: ChartSpec = { type: "bar", stacked: true, categories: ["가", "나"], series: [{ name: "기간", values: [3, 6], color: "#c3cad8", colors: [null, "#14746e"] }], labels: true, legend: "none" };
  const xml = parseXml(unzip(write(slide([chart(spec)]))).get("ppt/charts/chart1.xml")!.toString());
  const labels = findFirst(xml, "dLbls")!;
  const colour = (el: El) => findFirst(get(el, "txPr"), "solidFill")!.kids[0].attr.val;
  // dk1 and lt1 are the deck's own ink and ground.
  expect(colour(labels)).toBe("dk1");
  expect(all(labels, "dLbl").map((d) => [get(d, "idx")!.attr.val, colour(d)])).toEqual([["1", "lt1"]]);
});

test("차트 틀은 글자가 잘리지 않게 조금 크지만, 막대는 제자리에 있고 돌아올 때도 그렇다", () => {
  const node = chart(SPECS["세로 막대"]);
  const bytes = write(slide([node]));
  const [frame] = slidesOf(bytes).map((s) => findFirst(findFirst(s, "graphicFrame"), "xfrm")!);
  const [off, ext] = [get(frame, "off")!.attr, get(frame, "ext")!.attr];
  expect([+off.x / 9525, +off.y / 9525, +ext.cx / 9525, +ext.cy / 9525]).toEqual([60, 140, 840, 460]);
  const space = parseXml(unzip(bytes).get("ppt/charts/chart1.xml")!.toString());
  const place = findFirst(space, "manualLayout")!;
  const { plot } = node.layout;
  expect(60 + +get(place, "x")!.attr.val * 840).toBeCloseTo(node.x + plot.x, 1);
  expect(140 + +get(place, "y")!.attr.val * 460).toBeCloseTo(node.y + plot.y, 1);
  const [, left, top, w, h] = pptxToDeck(bytes, "x").html.match(/<figure class="chart"[^>]*?left:([\d.]+)px;top:([\d.]+)px;width:([\d.]+)px;height:([\d.]+)px/)!.map(Number);
  for (const [got, want] of [[60 + left, node.x], [140 + top, node.y], [w, node.w], [h, node.h]]) expect(Math.abs(got - want)).toBeLessThan(1);
});

test("가파른 선의 숫자는 파워포인트에서도 같은 쪽에 놓인다", () => {
  const node = chart(SPECS["가파른 선"]);
  const labels = findFirst(parseXml(unzip(write(slide([node]))).get("ppt/charts/chart1.xml")!.toString()), "dLbls")!;
  const [sides] = standsOn(node.spec, node.layout, 20).sides;
  expect(new Set(sides).size).toBeGreaterThan(1);
  const own = new Map(all(labels, "dLbl").map((d) => [+get(d, "idx")!.attr.val, get(d, "dLblPos")!.attr.val]));
  expect(sides.map((_, i) => own.get(i) ?? get(labels, "dLblPos")!.attr.val)).toEqual(sides);
});

test("축 제목은 화면에서 본 높이에 놓이고, 상자 안 여백만큼 바깥에서 시작한다", () => {
  const node = chart({ type: "scatter", series: [{ name: "가게", x: [1, 2.5], values: [12, 18], color: "#0b5fff" }], legend: "none", axis: { title: "손님(명)" }, xAxis: { min: 0, max: 3, step: 1, title: "거리" } });
  const drawn = drawChart(node.spec, node.w, node.h, { size: 20, ink: "#111", font: "x" });
  const foot = (words: string) => +drawn.match(new RegExp(`<text x="[^"]*" y="([^"]*)"[^>]*>${words.replace(/[()]/g, "\\$&")}</text>`))![1];
  const space = parseXml(unzip(write(...shareFonts([slide([node])]))).get("ppt/charts/chart1.xml")!.toString());
  const size = 20 * 0.93; // Apple SD Gothic Neo -> 맑은 고딕
  const room = Math.round(size);
  const place = (i: number) => {
    const l = findFirst(findFirst(all(findFirst(space, "plotArea"), "valAx")[i], "title"), "manualLayout")!;
    return { x: +get(l, "x")!.attr.val * (node.w + room * 2) - room, y: +get(l, "y")!.attr.val * (node.h + room * 2) - room };
  };
  // Seen in PowerPoint: the letters begin 4.8 px into the box, and their middle lies 2.6 px and 0.88 letters down.
  const middle = (i: number) => place(i).y + 2.6 + 0.88 * size;
  expect(place(1).x + 4.8).toBeCloseTo(0, 1);
  expect(middle(1)).toBeCloseTo(foot("손님(명)") - 0.367 * 20, 0);
  expect(middle(0)).toBeCloseTo(foot("거리") - 0.367 * 20, 0);
  expect(place(0).x + 4.8 + 2 * size).toBeCloseTo(node.layout.plot.x + node.layout.plot.w, 1);
});

test("숨긴 장은 숨긴 채로 오간다", () => {
  const bytes = write(slide([words("보이는 장")]), { ...slide([words("숨긴 장")]), hidden: true });
  expect(slidesOf(bytes).map((s) => s.attr.show ?? "")).toEqual(["", "0"]);
  expect([...pptxToDeck(bytes, "x").html.matchAll(/<section class="scene"( data-hidden)?/g)].map((m) => !!m[1])).toEqual([false, true]);
});

test("표의 빈 칸에도 글자 크기가 있어, 나중에 쓴 글이 표와 어울린다", () => {
  const cell = (col: number, over: object) => ({ col, row: 0, cols: 1, rows: 1, fill: null, borders: { l: null, t: null, r: null, b: null }, pad: { l: 4, t: 4, r: 4, b: 4 }, anchor: "ctr" as const, para: null, ...over });
  const table: Node = { k: "table", name: "표", x: 80, y: 80, w: 400, h: 40, rot: 0, colW: [200, 200], rowH: [40], cells: [cell(0, { para: { lines: [[run("찬 칸", { size: 20 })]], lineHeight: 24, align: "l", before: 0 } }), cell(1, { blank: { run: run("", { size: 20, bold: true }), align: "ctr" } })] };
  const [, empty] = all(findFirst(slidesOf(write(slide([table])))[0], "tr")!, "tc");
  expect(findFirst(empty, "endParaRPr")!.attr).toMatchObject({ sz: "1500", b: "1" });
  expect(findFirst(empty, "pPr")!.attr.algn).toBe("ctr");
});

test("옮기지 못한 것은 이름과 수를 알린다", () => {
  const box = (inside: string, frame = false) => {
    const [tag, nv, xf] = frame ? ["graphicFrame", "nvGraphicFramePr", "p"] : ["sp", "nvSpPr", "a"];
    const place = `<${xf}:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></${xf}:xfrm>`;
    return `<p:${tag}><p:${nv}><p:cNvPr id="90" name="x"/><p:c${nv.slice(1)}/><p:nvPr/></p:${nv}>${frame ? place + inside : `<p:spPr>${place}${inside}</p:spPr>`}</p:${tag}>`;
  };
  const graphic = (uri: string, inside = "") => box(`<a:graphic><a:graphicData uri="${uri}">${inside}</a:graphicData></a:graphic>`, true);
  const main = "http://schemas.openxmlformats.org/drawingml/2006/";
  const added =
    box('<a:prstGeom prst="notAShape"><a:avLst/></a:prstGeom>') + graphic(main + "diagram") + graphic(main + "ole") + graphic("http://schemas.microsoft.com/office/drawing/2014/chartex") +
    graphic(main + "table", '<a:tbl><a:tblPr><a:tableStyleId>{00000000-0000-0000-0000-000000000000}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="952500"/></a:tblGrid></a:tbl>');
  const moves = '<p:transition><p:fade/></p:transition><p:timing><p:tnLst><p:par><p:cTn id="1"><p:childTnLst><p:animEffect/></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>';
  const files = Object.fromEntries(unzip(write(slide([words("하나")]), slide([words("둘")]))));
  for (const n of [1, 2]) files[`ppt/slides/slide${n}.xml`] = Buffer.from(files[`ppt/slides/slide${n}.xml`].toString().replace("</p:spTree>", (n === 1 ? added : "") + "</p:spTree>").replace("</p:sld>", moves + "</p:sld>"));
  files["ppt/slides/_rels/slide2.xml.rels"] = Buffer.from(files["ppt/slides/_rels/slide2.xml.rels"].toString().replace("</Relationships>", '<Relationship Id="rId99" Type="http://schemas.microsoft.com/office/2018/10/relationships/comments" Target="../comments/c.xml"/></Relationships>'));
  const { html, missing } = pptxToDeck(zip(files), "시험");
  expect(Object.fromEntries(missing)).toEqual({ "기본 도형 notAShape": 1, 스마트아트: 1, "끼워 넣은 개체": 1, "새 형식 차트(폭포·트리맵 등)": 1, "파일에 없는 표 스타일": 1, "움직임 효과": 2, "화면 전환": 2, "검토 메모": 1 });
  expect(html.match(/<div class="lost">/g)).toHaveLength(3); // and their places stay marked on the slide
});

test("속이 빈 글자는 칠 없이 테두리만 적히고, 돌아와도 비어 있다", () => {
  const pink = { hex: "FF5FA2", a: 1 };
  const bytes = write(slide([words("빈 글자", { color: { ...pink, a: 0 }, outline: { w: 3, c: pink } })]));
  expect(packageProblems(bytes)).toEqual([]);
  const props = findFirst(slidesOf(bytes)[0], "rPr")!;
  expect(props.kids.map((k) => k.name).slice(0, 2)).toEqual(["ln", "noFill"]);
  const { html } = pptxToDeck(bytes, "시험");
  expect(html).toMatch(/color:transparent[^"]*">|color:transparent;/);
  expect(html.toLowerCase()).toMatch(/-webkit-text-stroke:[\d.]+px #ff5fa2/);
});

describe("파워포인트 읽기", () => {
  test("글과 특수문자, 노트가 돌아온다", () => {
    const { html } = pptxToDeck(write(slide([words("A < B & C", {}, true)], "노트 <하나>")), "시험");
    expect(html).toContain("A &lt; B &amp; C");
    expect(html).toMatch(/<h[12][^>]*>/);
    expect(html).toContain("노트 &lt;하나&gt;");
  });
  test("파워포인트 파일이 아니면 까닭을 말한다", () => {
    expect(() => pptxToDeck(Buffer.from("그냥 글"), "x")).toThrow();
  });
  test("XML의 이름공간, 자기 닫음, CDATA, 숫자 글자", () => {
    const el = parseXml('<?xml version="1.0"?><!-- x --><a:p x:id="1&amp;2"><a:t>가&#xB098;&lt;</a:t><a:br/><a:t><![CDATA[<b>]]></a:t></a:p>');
    expect(el.attr["x:id"]).toBe("1&2");
    expect(el.kids.map((k) => k.name)).toEqual(["t", "br", "t"]);
    expect(get(el, "t")!.text).toBe("가나<");
    expect(el.kids[2].text).toBe("<b>");
  });
  test("테마 색의 톤은 톤으로 적혀 테마를 바꾸면 따라간다. 흰색, 다른 색조, 삽화의 색은 그대로 둔다", () => {
    const box = (hex: string, x: number, w = 60): Node => ({ k: "shape", name: hex, geom: "rect", x, y: 300, w, h: 60, rot: 0, fill: { solid: { hex, a: 1 } }, line: null });
    const strong = ["0B5FFF", "D1495B", "0E8F6E", "7A3FB0", "E07A1F", "C9A100"];
    const colors = ["9DBEFF", "083FA8", "5B6478", "B9BEC9", "E3E6EC", "FFFFFF", "5E8C2A"];
    const deck = (more: string[] = []) => ({ ...slide([words("제목 하나가 여기에 있다", {}, true), ...strong.map((c, i) => box(c, 0, 900 - i * 100)), ...[...colors, ...more].map((c, i) => box(c, i * 20))]), bg: { solid: { hex: "F6F7F9", a: 1 } } });
    const read = (bytes: Buffer, accent?: string) => {
      const files = unzip(bytes);
      const slots = Object.fromEntries([...files.get("ppt/theme/theme1.xml")!.toString().matchAll(/<a:(\w+)><a:srgbClr val="(\w+)"/g)].map((m) => [m[1], m[2]]));
      if (accent) slots.accent1 = accent;
      const shapes = [...all(get(get(parseXml(files.get("ppt/slides/slide1.xml")!.toString()), "cSld"), "spTree"), "sp")].filter((s) => /^[0-9A-F]{6}$/.test(get(get(s, "nvSpPr"), "cNvPr")!.attr.name));
      return new Map(shapes.map((s) => [get(get(s, "nvSpPr"), "cNvPr")!.attr.name, toHex(readColor(get(get(s, "spPr"), "solidFill")!.kids[0], (n) => slots[{ bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" }[n] ?? n])!)]));
    };
    const apart = (a: string, b: string) => Math.max(...[0, 2, 4].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));
    const plain = write(deck());
    for (const [was, is] of read(plain)) expect(apart(was, is), was).toBeLessThanOrEqual(1);
    const green = read(plain, "0E8F6E");
    for (const tone of ["9DBEFF", "083FA8"]) expect(parseInt(green.get(tone)!.slice(2, 4), 16), tone).toBeGreaterThan(parseInt(green.get(tone)!.slice(4), 16));
    for (const own of ["FFFFFF", "5E8C2A"]) expect(green.get(own)).toBe(own);
    const leaves = Array.from({ length: 18 }, (_, i) => (0x2f6b1f + i * 0x050804).toString(16).toUpperCase().padStart(6, "0"));
    expect(read(write(deck(leaves)), "0E8F6E").get("9DBEFF")).toBe("9DBEFF");
  });
  test("테마 색의 밝기 바꾸기", () => {
    const color = (xml: string) => toHex(readColor(parseXml(xml), () => "4472C4")!);
    expect(color('<a:schemeClr val="accent1"/>')).toBe("4472C4");
    // PowerPoint shows "Accent 1, Darker 25%" as 2F5597 and "Lighter 60%" as B4C7E7.
    const near = (a: string, b: string) => [0, 2, 4].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 2);
    expect(near(color('<a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr>'), "2F5597")).toBe(true);
    expect(near(color('<a:schemeClr val="accent1"><a:lumMod val="40000"/><a:lumOff val="60000"/></a:schemeClr>'), "B4C7E7")).toBe(true);
  });
});
