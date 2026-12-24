import { describe, expect, test } from "bun:test";
import { contrast, rgbOf } from "../../src/color.ts";
import { asShare, chartProblems, formatNumber, formatOf, labelFormat, lastPoint, niceScale, parseChart, stack, type ChartSpec } from "../../src/chart/spec.ts";
import { roughWidth, standsOn, within, type Rect } from "../../src/chart/labels.ts";
import { entriesOf, keyOf, keySpots, officeBox } from "../../src/chart/legend.ts";
import { chartKey, drawChart, layoutChart, readableOn } from "../../src/chart/svg.ts";

const bars = (over: Partial<ChartSpec> = {}): ChartSpec => ({ type: "column", categories: ["가", "나", "다"], series: [{ name: "수", values: [10, 25, 40] }], ...over });

test("아무도 못 읽을 만큼 많은 숫자와 끝없이 긴 이름은 적지 않는다", () => {
  const many = (n: number) => parseChart(JSON.stringify({ type: "line", labels: true, categories: Array.from({ length: n }, (_, i) => `${i}일`), series: [{ name: "가".repeat(5000), labels: true, values: Array(n).fill(3) }] }));
  expect(drawChart(many(40), 900, 400, { size: 16, ink: "#111", font: "x" })).toContain(">3</text>");
  const dense = many(2000);
  expect([dense.labels, dense.series[0].labels, dense.series[0].name.length]).toEqual([false, undefined, 200]);
  expect(parseChart(JSON.stringify({ ...many(2000), series: [{ name: "수", values: Array(2000).fill(3), labels: "last" }] })).series[0].labels).toBe("last");
});

describe("숫자 꼴", () => {
  test.each([
    [1234.5, "#,##0", "1,235"],
    [1234.5, "#,##0.0", "1,234.5"],
    [0.483, "0%", "48%"],
    [0.483, "0.0%", "48.3%"],
    [48, '0"%"', "48%"],
    [42, '"+"0', "+42"],
    [30, '"−"0', "−30"],
    [-3.5, "0.0", "−3.5"],
    [-0.02, "0.0", "0.0"],
    [12, '#,##0"명"', "12명"],
    [2.5, "0.##", "2.5"],
    [3, "0.##", "3"],
    [94, '"+"#,##0;"−"#,##0', "+94"],
    [-94, '"+"#,##0;"−"#,##0', "−94"],
    [-1250, "#,##0;(#,##0)", "(1,250)"],
    [0, '0.0;-0.0;"없음"', "없음"],
    [7, "General", "7"],
    [1.25, "General", "1.25"],
  ])("%p를 %p로 적으면 %p", (value, format, shown) => expect(formatNumber(value, format)).toBe(shown));

  test("꼴을 정하지 않으면 숫자가 가진 만큼만 소수를 적는다", () => {
    expect(formatOf(bars())).toBe("#,##0");
    expect(formatOf(bars({ series: [{ name: "a", values: [1.5, 2, 3.25] }] }))).toBe("#,##0.00");
  });
  test("100% 막대는 합이 100이나 1일 때만 %를 붙인다", () => {
    const part = (a: number[], b: number[]) => labelFormat({ type: "bar", stacked: "percent", categories: ["가"], series: [{ name: "a", values: a }, { name: "b", values: b }] });
    expect(part([62], [38])).toBe('#,##0"%"');
    expect(part([0.62], [0.38])).toBe("0%");
    expect(part([31], [20])).toBe("#,##0");
  });
  test("원그래프는 꼴을 정하지 않으면 몫을 적는다", () => {
    const pie: ChartSpec = { type: "pie", categories: ["가", "나"], series: [{ name: "a", values: [3, 1] }] };
    expect(asShare(pie)).toBe(true);
    expect(asShare({ ...pie, format: '0"명"' })).toBe(false);
  });
});

describe("축", () => {
  test("막대는 늘 0에서 시작한다", () => {
    const { value } = layoutChart(bars({ axis: { min: 8 } }), 600, 400, 18, roughWidth);
    expect(value.min).toBe(0);
    expect(value.ticks[0]).toBe(0);
  });
  test("선은 0이 아닌 곳에서 시작할 수 있다", () => {
    const { value } = layoutChart(bars({ type: "line", axis: { min: 8 } }), 600, 400, 18, roughWidth);
    expect(value.min).toBe(8);
  });
  test("눈금은 끊어지는 수다", () => {
    expect(niceScale(0, 93).ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceScale(-12, 30).ticks).toEqual([-20, -10, 0, 10, 20, 30, 40]);
    expect(niceScale(0, 0).max).toBeGreaterThan(0);
  });
  test("정하지 않은 끝은 파워포인트가 고르는 곳과 같다", () => {
    // Read off PowerPoint 16 for Mac: columns from 0 in steps of 25, the largest number on the left.
    for (const [hi, top] of [[94, 100], [95.1, 100], [95.4, 125], [97.9, 125], [100, 125]]) expect(niceScale(0, hi, { min: 0, step: 25 }).max).toBe(top);
    expect(niceScale(-30, 72, { step: 25 })).toMatchObject({ min: -50, max: 100 });
    expect(niceScale(1, 9.6, { min: 0, step: 2.5 }).max).toBe(12.5);
  });
  test("축을 감추면 막대가 자리를 꽉 채운다", () => {
    const { value } = layoutChart(bars({ axis: { hide: true } }), 600, 400, 18, roughWidth);
    expect(40 / value.max).toBeGreaterThan(0.92);
    expect(value.max).toBeGreaterThan(40);
  });
  test("눈금이 끝없이 이어지거나 셀 수 없이 많아질 간격은 다시 고른다", () => {
    // 20 was meant for 만, but the values are in 원. The drawing and the chart in PowerPoint both read this step.
    for (const [hi, step] of [[40, -1], [40, 0], [40, 0.0005], [280_000_000, 20], [1e18, 1e-9]]) {
      for (const over of [{ axis: { step } }, { type: "scatter", xAxis: { step } }] as Partial<ChartSpec>[]) {
        const spec = parseChart(JSON.stringify(bars({ ...over, series: [{ name: "수", values: [hi / 4, hi / 2, hi], x: [hi / 4, hi / 2, hi] }] })));
        const { value, x } = layoutChart(spec, 600, 400, 18, roughWidth);
        const axis = over.xAxis ? x! : value;
        expect(axis.step, `${hi} ${step}`).toBeGreaterThan(hi / 100);
        expect(axis.ticks.length, `${hi} ${step}`).toBeWithin(3, 12);
      }
    }
    expect(niceScale(0, 40, { step: 1 }).step).toBe(1);
  });
  test("끝이 이상하게 적혀도 눈금은 끝난다", () => {
    for (const ends of [{ min: 1e18 }, { max: 5 }, { min: 0, max: 1e-9 }, { min: 1e18, max: 1e18 }]) expect(niceScale(1e17, 2e17, ends).ticks.length, JSON.stringify(ends)).toBeWithin(1, 70);
  });
});

describe("쌓기", () => {
  test("음수는 0 아래로 따로 쌓는다", () => {
    const s = stack(bars({ stacked: true, categories: ["가"], series: [{ name: "a", values: [5] }, { name: "b", values: [-2] }, { name: "c", values: [3] }] }));
    expect(s.map((r) => r[0])).toEqual([[0, 5], [0, -2], [5, 8]]);
  });
  test("선으로 겹친 줄은 쌓지 않는다", () => {
    const s = stack(bars({ stacked: true, categories: ["가"], series: [{ name: "a", values: [5] }, { name: "목표", values: [9], line: true }] }));
    expect(s[1][0]).toEqual([0, 9]);
  });
  test("마지막 값은 빈칸을 건너뛴다", () => expect(lastPoint([1, 2, null])).toBe(1));
});

describe("그리기", () => {
  test("받침(color: none)은 그리지도 적지도 않는다", () => {
    const svg = drawChart(bars({ stacked: true, labels: true, legend: "top", series: [{ name: "받침", values: [10, 20, 30], color: "none" }, { name: "보임", values: [5, 5, 5], color: "#123456" }] }), 600, 400, { size: 18, ink: "#111", font: "x" });
    expect(svg).not.toContain("받침");
    expect(svg).not.toContain("none\"/>");
    expect(svg.match(/<rect/g)).toHaveLength(3 + 1);
  });
  test("숫자는 적으라고 한 곳에만 적는다", () => {
    const count = (over: Partial<ChartSpec>) => (drawChart(bars({ legend: "none", axis: { hide: true }, ...over }), 600, 400, { size: 18, ink: "#111", font: "x" }).match(/font-weight:700/g) ?? []).length;
    expect(count({})).toBe(0);
    expect(count({ labels: true })).toBe(3);
    expect(count({ labels: "last" })).toBe(1);
    expect(count({ labels: [0, 2] })).toBe(2);
    expect(count({ labels: true, series: [{ name: "a", values: [1, 2, 3], labels: false }, { name: "b", values: [1, 2, 3], labels: [1] }] })).toBe(1);
  });
  const drawn = (over: Partial<ChartSpec>) => drawChart(bars({ legend: "none", axis: { hide: true }, ...over }), 600, 400, { size: 18, ink: "#111", font: "x" });
  test("점은 찍으라고 한 곳에만 찍는다", () => {
    const dots = (dots?: boolean | "last" | number[], dot?: number) => (drawn({ type: "line", dot, series: [{ name: "a", values: [1, 2, 3], dots }] }).match(/<circle/g) ?? []).length;
    expect([dots(), dots(undefined, 12), dots("last"), dots([0, 2], 12), dots(false, 12)]).toEqual([0, 3, 1, 2, 0]);
  });
  test("이름은 감추거나 건너뛰어 적는다", () => {
    const names = (xAxis?: ChartSpec["xAxis"]) => ["가", "나", "다"].filter((c) => drawn({ xAxis }).includes(">" + c + "<")).join("");
    expect([names(), names({ hide: true }), names({ step: 2 })]).toEqual(["가나다", "", "가다"]);
    const lines = (line?: boolean) => (drawn({ xAxis: { line } }).match(/<line/g) ?? []).length;
    expect([lines(), lines(false)]).toEqual([1, 0]);
  });
  test("막대 안에 넣은 숫자는 막대 색에서 읽히고, 짧은 막대의 숫자는 밖으로 나온다", () => {
    const svg = drawn({ labels: true, labelAt: "inside", series: [{ name: "a", values: [1, 40, 38], color: "#0b2a6b" }] });
    expect(svg.match(/fill:#FFFFFF/g)).toHaveLength(2);
  });
  test("묶어 둔 축에 걸려 잘리는 숫자와 빈 이름을 알린다", () => {
    const said = (over: Partial<ChartSpec>) => { const p = chartProblems(bars(over)); return [p.errors.length, p.warnings.length]; };
    const one = (values: number[]) => [{ name: "a", values }];
    expect(said({ series: one([1, 2, 90]) })).toEqual([0, 0]);
    expect(said({ series: one([1, 2, 90]), axis: { max: 80 } })).toEqual([1, 0]);
    expect(said({ series: one([1, 2, 80]), axis: { min: 0, max: 80 } })).toEqual([0, 0]);
    expect(said({ series: one([1, -2, 8]), axis: { min: 0 } })).toEqual([1, 0]);
    expect(said({ stacked: true, series: [...one([50, 2, 3]), ...one([40, 2, 3])], axis: { max: 80 } })).toEqual([1, 0]);
    expect(said({ type: "line", series: one([81, 85, 90]), axis: { min: 80, max: 95 } })).toEqual([0, 0]);
    expect(said({ categories: ["가", "", ""], series: one([1, 2, 3]) })).toEqual([0, 1]);
    expect(said({ categories: ["가", "", "나"], series: one([1, 2, 3]) })).toEqual([0, 0]);
  });
  test("면과 점 차트에 적어 달라고 한 숫자는 안 나온다고 알린다", () => {
    const said = (over: Partial<ChartSpec>) => chartProblems(bars(over)).warnings.join();
    expect(said({ type: "area", labels: true })).toContain("line으로 그리기");
    expect(said({ type: "area", series: [{ name: "a", values: [1, 2], labels: "last" }] })).toContain("line으로 그리기");
    expect(said({ type: "scatter", labels: [1], series: [{ name: "a", x: [1, 2], values: [1, 2] }] })).toContain("글로 적기");
    expect([said({ type: "area", labels: false }), said({ type: "area" }), said({ type: "line", labels: true })]).toEqual(["", "", ""]);
  });
  test("테두리와 숫자색", () => {
    const svg = drawn({ labels: true, series: [{ name: "a", values: [1, 2, 3], color: "#c3cad8", outline: { color: "#ffffff" }, labelColor: "#d1495b" }] });
    expect(svg.match(/stroke:#ffffff;stroke-width:2/g)).toHaveLength(3);
    expect(svg.match(/fill:#d1495b/g)).toHaveLength(3);
  });
  test("덱의 svg text 규칙이 차트 글자를 바꾸지 못한다", () => {
    const words = drawChart(bars({ labels: true, axis: { title: "명" } }), 600, 400, { size: 18, ink: "#111", font: "x" }).match(/<text[^>]*>/g)!;
    for (const w of words) expect(w).toMatch(/style="font:inherit;.*letter-spacing:0;fill:/);
  });
  test("전망은 점선이다", () => expect(drawChart(bars({ type: "line", series: [{ name: "a", values: [1, 2, 3], dash: true, width: 2 }] }), 600, 400, { size: 18, ink: "#111", font: "x" })).toContain('stroke-dasharray="8 6"'));
  test("글자에 든 특수문자를 막는다", () => {
    const svg = drawChart(bars({ categories: ["<b>", "A&B", '"']}), 600, 400, { size: 18, ink: "#111", font: '"가"' });
    expect(svg).toContain("&lt;b&gt;");
    expect(svg).toContain("A&amp;B");
    expect(svg).toContain("font-family:&quot;가&quot;");
  });
  test("숫자, 크기, 글자 크기가 바뀌면 지문도 바뀐다", () => {
    const key = chartKey(bars(), 600, 400, 18);
    expect(chartKey(bars(), 600, 400, 18)).toBe(key);
    expect(chartKey(bars(), 601, 400, 18)).not.toBe(key);
    expect(chartKey(bars(), 600, 400, 20)).not.toBe(key);
    expect(chartKey(bars({ labels: true }), 600, 400, 18)).not.toBe(key);
  });
  test("막대 위 글자는 어떤 색에서도 읽힌다", () => {
    for (let n = 0; n < 4096; n += 7) {
      const hex = "#" + [n >> 8, (n >> 4) & 15, n & 15].map((v) => (v * 17).toString(16).padStart(2, "0")).join("");
      for (const [size, need] of [[14, 4.5], [22, 3]] as const) expect(contrast(rgbOf(readableOn(hex, size)), rgbOf(hex))).toBeGreaterThanOrEqual(need);
    }
  });
});

describe("숫자의 자리", () => {
  const line = (...values: (number | null)[][]): ChartSpec => ({ type: "line", categories: values[0].map((_, i) => `${i}`), series: values.map((v, i) => ({ name: `${i}`, values: v })), labels: true, legend: "none", axis: { hide: true } });
  const stands = (spec: ChartSpec) => standsOn(spec, layoutChart(spec, 360, 250, 18, roughWidth), 18);
  const sides = (spec: ChartSpec) => stands(spec).sides;
  test("선이 지나가지 않으면 점 위에 적는다", () => expect(sides(line([5, 5, 6, 5]))).toEqual([["t", "t", "t", "t"]]));
  test("가파르게 오르는 선은 숫자 옆이나 아래로 비켜 간다", () => {
    const [up] = sides(line([2, 5, 12, 40, 96]));
    expect(up[3]).not.toBe("t");
    expect(up[4]).toBe("t");
  });
  test("다른 선 위에도 적지 않는다", () => expect(sides(line([50, 50, 50], [44, 44, 44]))[1]).toEqual(["b", "b", "b"]));
  test("빈칸과 적지 않은 점은 그냥 둔다", () => expect(sides({ ...line([1, null, 3]), labels: false })).toEqual([["t", "t", "t"]]));
  const under = (columns: number[], line: number[], over: Partial<ChartSpec> = {}): ChartSpec => ({
    type: "column",
    categories: columns.map((_, i) => `${i}`),
    series: [{ name: "막대", values: columns }, { name: "선", values: line, line: true }],
    labels: true,
    legend: "none",
    axis: { min: 0, max: 100, step: 25 },
    ...over,
  });
  test("선이나 선의 숫자가 걸리면 막대의 숫자는 모두 막대 아래쪽에 적는다", () => {
    expect(stands(under([45, 30, 25], [45, 75, 100])).places[0]).toEqual(["inBase", "inBase", "inBase"]);
    expect(stands(under([30, 30, 30], [80, 85, 90])).places[0]).toEqual(["outEnd", "outEnd", "outEnd"]);
    const two = under([20, 30], [22, 29], { series: [{ name: "가", values: [20, 30] }, { name: "나", values: [25, 28] }, { name: "선", values: [27, 30], line: true }] });
    expect(stands(two).places.slice(0, 2)).toEqual([["inBase", "inBase"], ["inBase", "inBase"]]);
    expect(stands(under([45, 30, 25], [45, 75, 100], { labelAt: "inside" })).places[0]).toEqual(["inEnd", "inEnd", "inEnd"]);
  });
  test("너무 짧은 막대의 숫자는 막대 위에 남고, 선의 숫자가 비켜 간다", () => {
    const { places, sides } = stands(under([45, 30, 8], [45, 75, 9]));
    expect(places[0]).toEqual(["inBase", "inBase", "outEnd"]);
    expect(sides[1][2]).not.toBe("t");
  });
  test("선의 숫자는 막대 위에 얹기보다 점 위에 둔다", () => expect(stands(under([45, 30, 25], [45, 75, 100])).sides[1]).toEqual(["t", "t", "t"]));
  test("선이 상자 안을 지나는 길이", () => {
    const box = { x: 10, y: 10, w: 20, h: 10 };
    expect(within([0, 15], [50, 15], box)).toBeCloseTo(20);
    expect(within([0, 5], [50, 5], box)).toBe(0);
    expect(within([15, 15], [15, 40], box)).toBeCloseTo(5);
    expect(within([12, 12], [12, 12], box)).toBe(0);
  });
  test.each(["column", "bar"] as const)("음수 막대의 숫자가 이름에 닿지 않게 축을 늘린다 (%s)", (type) => {
    const spec: ChartSpec = { type, categories: ["서울 가게", "부산 가게"], series: [{ name: "차이", values: [30, -55] }], labels: true, legend: "none" };
    const { plot, value, fixed } = layoutChart(spec, 360, 250, 18, roughWidth);
    expect(fixed).toBe(true);
    const free = ((-55 - value.min) / (value.max - value.min)) * (type === "bar" ? plot.w : plot.h);
    expect(free).toBeGreaterThan(type === "bar" ? roughWidth("−55", 18) : 18);
    expect(layoutChart({ ...spec, labels: false }, 360, 250, 18, roughWidth).fixed).toBeUndefined();
  });
});

describe("잘못 적은 차트", () => {
  test("읽지 않는 이름은 조용히 넘기지 않고, 쓸 수 있는 이름과 함께 알린다", () => {
    const spots: [string, (c: ChartSpec) => object][] = [["type", (c) => c], ["values", (c) => c.series[0]], ["min", (c) => c.axis!], ["line", (c) => c.xAxis!]];
    for (const [known, spot] of spots) {
      const c = bars({ axis: { max: 50 }, xAxis: { hide: true } });
      expect(() => parseChart(JSON.stringify(c))).not.toThrow();
      Object.assign(spot(c), { caption: "단위: 명" });
      expect(() => parseChart(JSON.stringify(c))).toThrow(new RegExp(`"caption"는 그림에 나오지 않습니다\\. 여기에 쓸 수 있는 이름: .*${known}`));
    }
  });
  test.each([
    ["{", "올바른 JSON"],
    ['{"type":"radar","series":[{"name":"a","values":[1]}]}', "type은"],
    ['{"type":"column","series":[]}', "series가 비어"],
    ['{"type":"column","categories":["가"],"series":[{"name":"a","values":[1,2]}]}', "categories 1개"],
    ['{"type":"scatter","series":[{"name":"a","values":[1,2],"x":[1]}]}', "x와 values"],
    ['{"type":"pie","categories":["가","나"],"series":[{"name":"a","values":[1,-2]}]}', "음수"],
    ['{"type":"line","categories":["가"],"series":[{"name":"a","values":["12"]}]}', "숫자가 아닌"],
    ['{"type":"line","categories":["가"],"series":[{"name":"a","values":[1e999]}]}', "숫자가 아닌"],
    ['{"type":"line","categories":["가"],"series":[{"name":"a","values":[1e300]}]}', "너무 큰 수"],
    ['{"type":"line","categories":["가"],"series":[null]}', "series 1번째를 읽을 수 없습니다"],
    ['{"type":"line","categories":[{"a":1}],"series":[{"name":"a","values":[1]}]}', "categories에 글이 아닌 것"],
    ["[]", "{ } 안에"],
  ])("%p", (json, says) => expect(() => parseChart(json)).toThrow(says));

  const one = (over: object, more: object = {}) => JSON.stringify({ ...bars(more), series: [{ name: "수", values: [10, 25, 40], ...over }] });
  test("색을 적는 곳에는 색만 적을 수 있다", () => {
    const bad = ["red;filter:url(//bad.example/a)", "url(#a)", "var(--a, url(//bad.example/a))", 'red"/><script>', "#12", "rgb(1,2,3);x:y", "", 7, ["red"], { a: 1 }];
    for (const color of bad) {
      expect(() => parseChart(one({ color })), String(color)).toThrow('"수"의 color에서 색을 읽을 수 없습니다. #14746e처럼 적으세요');
      if (color) expect(() => parseChart(one({ colors: [null, color] })), String(color)).toThrow('"수"의 colors 2번째에서 색을 읽을 수 없습니다');
    }
    for (const color of ["#14746e", "#abc", "none", "steelblue", "rgb(20, 116, 110)", "rgba(20,116,110,.5)", "hsl(170 70% 27%)", "oklch(0.5 0.1 180 / 50%)", "var(--accent)"]) expect(parseChart(one({ color })).series[0].color).toBe(color);
    // PowerPoint is handed these two as they are, and it reads only six digits.
    for (const v of ["red", "#14746e80", "var(--a)", "none;x"]) {
      expect(() => parseChart(one({ labelColor: v })), v).toThrow('"수"의 labelColor에는 #14746e처럼 여섯 자리 색을');
      expect(() => parseChart(one({ outline: { color: v } })), v).toThrow('"수"의 outline.color에는 #14746e처럼');
    }
    expect(parseChart(one({ labelColor: "#fff", outline: { color: "#abc" } })).series[0]).toMatchObject({ labelColor: "#ffffff", outline: { color: "#aabbcc" } });
  });
  test("크기를 적는 곳에는 알맞은 숫자만 적을 수 있다", () => {
    for (const [over, more, says] of [
      [{ width: '3" onload="x' }, {}, '"수"의 width에는 0에서 100 사이의 숫자를'],
      [{ outline: { color: "#ffffff", width: 9999 } }, {}, "outline.width에는"],
      [{}, { labelSize: "20" }, "labelSize에는 1에서 200 사이의"],
      [{}, { gap: -5 }, "gap에는"],
      [{}, { dot: 1e9 }, "dot에는"],
      [{}, { axis: { max: "40" } }, "axis.max에는 숫자를 적어야"],
      [{}, { axis: { min: 5, max: 5 } }, "axis.min은 max보다 작아야"],
      [{}, { axis: 20 }, 'axis에는 {"step":20}처럼'],
      [{}, { format: ["0"] }, "format에는 글을"],
      [{}, { format: "0." + "0".repeat(60) }, "format이 너무 깁니다"],
      [{}, { legend: "<b>" }, "legend는 none, top, bottom, right"],
    ] as [object, object, string][])
      expect(() => parseChart(one(over, more)), says).toThrow(says);
  });
  test("null은 적지 않은 것과 같다", () => {
    expect(parseChart(one({ color: null, labelColor: null, outline: null, format: null }, { axis: null, legend: null, labelSize: null, gap: null }))).toEqual(bars());
  });
});

test("차트 아래 이름은 한글이 있으면 파워포인트에서처럼 더 낮게 놓이고, 한 줄에 선다", () => {
  const feet = (categories: string[]) => {
    const svg = drawChart(bars({ categories, legend: "none", axis: { hide: true } }), 600, 400, { size: 20, ink: "#111", font: "x" });
    return categories.map((c) => +svg.match(new RegExp(`y="([^"]*)"[^>]*>${c}</text>`))![1]);
  };
  const [years, months] = [feet(["2024", "2025", "2026"]), feet(["2024", "1월", "2월"])];
  expect(new Set(years).size).toBe(1);
  expect(new Set(months).size).toBe(1);
  expect(months[0] - years[0]).toBeCloseTo(20 * 0.17, 1);
});

describe("범례", () => {
  const spec = (over: Partial<ChartSpec>): ChartSpec => ({ type: "column", categories: ["1월", "2월"], series: [{ name: "정기 구독", values: [1, 2] }, { name: "한 번 주문", values: [2, 3] }, { name: "환불", values: [1, 1] }], ...over });
  const line = (dash = false) => spec({ type: "line", series: [{ name: "실제", values: [1, 2] }, { name: "다음 해 전망", values: [2, 3], dash }] });
  const size = 20;
  /** Where PowerPoint for Mac 16 puts the keys in a box: the free width is shared out evenly round the names. Measured there. */
  const office = (s: ChartSpec, box: Rect, widths: number[]) => {
    const key = keyOf(s, size);
    const gap = (box.w - widths.reduce((n, w) => n + w + key.name, 0)) / (widths.length + 1);
    let x = box.x + 3.5;
    return widths.map((w) => {
      const at = (x += gap);
      x += key.name + w;
      return at;
    });
  };
  test.each([
    ["막대", spec({ legend: "top" })],
    ["아래", spec({ legend: "bottom" })],
    ["선", line()],
    ["점선이 섞인 선", line(true)],
    ["막대와 선", spec({ legend: "top", series: [{ name: "주문", values: [1, 2] }, { name: "목표", values: [2, 2], line: true }] })],
  ])("파워포인트가 놓는 자리와 같다: %s", (_, s) => {
    const { at, rect, widths } = layoutChart(s, 700, 400, size, roughWidth).legend;
    const spots = keySpots(at, keyOf(s, size), widths, rect, size);
    expect(spots[0].x).toBe(0);
    office(s, officeBox(at, keyOf(s, size), widths, rect, size), widths).forEach((x, i) => expect(x).toBeCloseTo(spots[i].x, 5));
    const last = spots.at(-1)!.x + keyOf(s, size).name + widths.at(-1)!;
    expect(rect.w).toBeCloseTo(last, 5);
  });
  test("파워포인트 글꼴의 글자가 더 넓어도 첫 열쇠는 차트 왼쪽 끝에서 시작한다", () => {
    const s = spec({ legend: "top" });
    const { at, rect, widths } = layoutChart(s, 700, 400, size, roughWidth).legend;
    const wide = widths.map((w) => w * 1.15);
    expect(office(s, officeBox(at, keyOf(s, size), wide, rect, size), wide)[0]).toBeCloseTo(0, 5);
  });
  test("오른쪽 목록은 줄마다 높이가 같고 가장 긴 이름이 상자에 들어간다", () => {
    const s = spec({ legend: "right" });
    const { at, rect, widths } = layoutChart(s, 700, 400, size, roughWidth).legend;
    const ys = keySpots(at, keyOf(s, size), widths, rect, size).map((p) => p.y);
    expect(ys[1] - ys[0]).toBeCloseTo(ys[2] - ys[1], 5);
    expect((ys[0] + ys[2]) / 2).toBeCloseTo(rect.y + rect.h / 2, 5);
    expect(rect.x + keyOf(s, size).name + Math.max(...widths)).toBeLessThanOrEqual(700);
  });
  test("보이지 않는 계열은 범례에 없다", () => {
    const s = spec({ stacked: true, legend: "top", series: [{ name: "받침", values: [1, 2], color: "none" }, { name: "보임", values: [2, 3] }] });
    expect(entriesOf(s)).toEqual([{ i: 1, name: "보임" }]);
    expect(drawChart(s, 600, 400, { size, ink: "#111", font: "x" })).not.toContain("받침");
  });
});
