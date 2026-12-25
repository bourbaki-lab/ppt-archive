import { expect, test } from "bun:test";

async function commas() {
  const { knownNumbers, sums, strangers } = await import("../../src/make/numbers.ts");
  const source = knownNumbers("28건 49건, 매출 58,900,000원과 340원");
  const bad = "셈: 28,49 + 1 = 2850";
  return (
    sums(bad, source).length === 0 &&
    strangers("2850건", bad, source).includes("2850") &&
    sums("셈: 28 + 49 = 77,12", source).length === 0 &&
    sums("셈: 58,900,000 + 340 = 58,900,340", source)[0] === 58900340 &&
    sums("셈: 28 + 49 = 77", source)[0] === 77
  );
}
test("발표자 노트에서 잘못 묶인 쉼표가 계산식의 두 숫자를 합치지 않도록 한다", async () => {
  expect(await commas()).toBe(true);
});

async function borders() {
  const { writePptx } = await import("../../src/pptx/write.ts");
  const { pptxToDeck } = await import("../../src/read/index.ts");
  const line = (w: number) => ({ w, c: { hex: "BA4056", a: 1 } });
  for (const [cols, rows] of [
    [2, 2],
    [1, 3],
    [3, 1],
    [1, 1],
  ]) {
    const cell = {
      row: 0,
      col: 0,
      rows,
      cols,
      borders: { l: line(1), t: line(2), r: line(3), b: line(4) },
      pad: { l: 0, t: 0, r: 0, b: 0 },
      anchor: "t" as const,
      para: null,
      fill: null,
    };
    const table = {
      k: "table" as const,
      name: "구분",
      x: 50,
      y: 50,
      w: 300,
      h: 120,
      rot: 0,
      cells: [cell],
      colW: Array(cols).fill(300 / cols),
      rowH: Array(rows).fill(120 / rows),
    };
    const bytes = writePptx({
      title: "병합",
      size: { w: 1280, h: 720 },
      fonts: { head: "Arial", body: "Arial" },
      slides: [{ label: "표", notes: "", media: {}, bg: { solid: { hex: "FFFFFF", a: 1 } }, nodes: [table] }],
    });
    const td = pptxToDeck(bytes, "병합").html.match(/<td\b[^>]*>/)?.[0] ?? "";
    if (!["left", "top", "right", "bottom"].every((side, i) => td.includes(`border-${side}:${i + 1}px solid`))) return false;
  }
  return true;
}
test("병합 셀을 다시 열 때 마지막 열과 행의 외곽 테두리를 복원한다", async () => {
  expect(await borders()).toBe(true);
});

async function serials() {
  const { chartOf } = await import("../../src/material/xlsx.ts");
  const { parseXml } = await import("../../src/read/xml.ts");
  const { textOf } = await import("../../src/material/table.ts");
  const display = (value: number, format: string, early = false) => {
    const source = `<chartSpace>${early ? '<date1904 val="1"/>' : ""}<chart><plotArea><lineChart><ser><val><numLit>
      <formatCode>${format}</formatCode><pt idx="0"><v>${value}</v></pt></numLit></val></ser></lineChart></plotArea></chart></chartSpace>`;
    return textOf(chartOf(parseXml(source)).table!.body[0][1]);
  };
  const iso = "yyyy-mm-dd";
  return (
    display(60, iso) === "60" &&
    display(61, iso) === "1900-03-01" &&
    display(60, iso, true) === "1904-03-01" &&
    display(1e9, iso) === "1000000000" &&
    display(0.5, "hh:mm") === "12:00" &&
    [0.500001, 0.500004].every((n) => display(n, "hh:mm:ss.000") === String(n))
  );
}
test("날짜로 안전하게 표시할 수 없는 차트 값은 원본 숫자로 보존한다", async () => {
  expect(await serials()).toBe(true);
});
