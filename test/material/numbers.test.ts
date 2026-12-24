import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser } from "playwright-core";
import { openBrowser } from "../../src/browser.ts";
import { readDocx } from "../../src/material/docx.ts";
import { readHtml } from "../../src/material/html.ts";
import { readPdf } from "../../src/material/pdf.ts";
import { readPptx } from "../../src/material/pptx.ts";
import { readXlsx } from "../../src/material/xlsx.ts";
import { amount, broken, dice, differences, pick, type Dice } from "./dice.ts";
import { esc, excelFile, para, run, slideBox, slidesFile, slideTable, wordFile, wordTable } from "./make-office.ts";
import { printed } from "./make-pages.ts";

// Everything a deck says rests on numbers read here. These files are full of random ones, and each has to come back.

setDefaultTimeout(60_000);
const chrome = await openBrowser().catch(() => null);
const browser = chrome as Browser;
afterAll(() => chrome?.close());

const PLACES = ["서울 본점", "부산 해운대점", "대구", "광주 충장로점", "인천 송도", "대전", "제주 노형점"];
const WORDS = "새 매장이 문을 열면서 하반기 매출이 크게 늘었고 원자재 값도 함께 올랐다 다음 해에는 물류 창고를 옮긴다".split(" ");
/** A place, some numbers, and in some tables a remark. */
const rowsOf = (roll: Dice, rows: number, cols: number, gaps = 0, remark = 0): string[][] =>
  Array.from({ length: rows }, () => [pick(roll, PLACES), ...Array.from({ length: cols }, () => (roll() < gaps ? "" : amount(roll))), ...(remark ? [roll() < remark ? Array.from({ length: 2 + Math.floor(roll() * 9) }, () => pick(roll, WORDS)).join(" ") : ""] : [])]);

describe.skipIf(!chrome)("PDF의 모든 숫자", () => {
  const FONTS: [string, number][] = [["Helvetica Neue", 0], ["Arial Narrow", 0.12], ["DIN Condensed", 0.1], ["Avenir Next Condensed", 0.15], ["Impact", 0.12], ["Apple SD Gothic Neo", 0.05], ["Times New Roman", 0]];
  test.each(FONTS)("%s, 자간 %d em", async (font, spacing) => {
    const roll = dice(font.length * 31 + spacing * 100);
    const made = { ruled: rowsOf(roll, 45, 5, 0.1), lined: rowsOf(roll, 40, 3, 0, 0.5), bare: rowsOf(roll, 45, 4, 0.06), told: rowsOf(roll, 30, 3, 0, 0.4) };
    const grid = (name: keyof typeof made, head: string[]) => `<h2>${name}</h2><table class="${name}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead>${made[name].map((r) => `<tr>${r.map((c, i) => `<td${/^\d/.test(c) ? " class=n" : i > 1 ? " class=r" : ""}>${c}</td>`).join("")}</tr>`).join("")}</table>`;
    const tiles = Array.from({ length: 24 }, () => amount(roll));
    const css = `body{font:9.5pt/1.5 "${font}","Apple SD Gothic Neo",sans-serif}table{border-collapse:collapse;width:100%}td,th{padding:4pt 9pt;text-align:left}td:first-child{white-space:nowrap}.n{text-align:right;letter-spacing:${spacing}em}.r{width:120pt}.ruled :is(td,th){border:.7pt solid #777}.lined tr{border-bottom:.4pt solid #aaa}.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:12pt}.tiles b{display:block;font-size:26pt;letter-spacing:${spacing}em}`;
    const pdf = await printed(browser, `<meta charset="utf-8"><style>${css}</style>${grid("ruled", ["지점", "일", "이", "삼", "사", "오"])}${grid("lined", ["지점", "일", "이", "삼", "비고"])}${grid("bare", ["지점", "일", "이", "삼", "사"])}${grid("told", ["지점", "일", "이", "삼", "비고"])}<div class="tiles">${tiles.map((t) => `<div><b>${t}</b>건수</div>`).join("")}</div>`, { margin: { top: "12mm", bottom: "12mm", left: "14mm", right: "14mm" } });
    const { text } = await readPdf(pdf, browser);
    expect(differences([...Object.values(made).flat(2), ...tiles], text)).toEqual({ lost: [], invented: [] });
    const numbers = (rows: string[][]) => broken(rows.map((r) => r.slice(0, 4)), text);
    expect({ ruled: broken(made.ruled, text), lined: numbers(made.lined), bare: broken(made.bare, text), told: numbers(made.told) }).toEqual({ ruled: [], lined: [], bare: [], told: [] });
  });
});

/** A few sentences, each with numbers of its own. */
const sentences = (roll: Dice, count: number) => Array.from({ length: count }, () => `${pick(roll, PLACES)}의 매출은 ${amount(roll)}, 비용은 ${amount(roll)}이다.`);

describe.skipIf(!chrome)("HTML의 모든 숫자", () => {
  test.each([1, 2, 3])("표와 타일과 문장 %d", async (seed) => {
    const roll = dice(seed);
    const made = Array.from({ length: 6 }, () => rowsOf(roll, 40, 3 + Math.floor(roll() * 5), 0.08));
    const head = (n: number) => ["지점", ...Array.from({ length: n }, (_, i) => `${"가나다라마바사아"[i]} 항목`)];
    const tables = made.map((rows, k) => {
      const cell = (c: string) => pick(roll, [c, `<b>${c}</b>`, `<div><span>${c}</span></div>`, c.replace(/^(\d)/, "<span>$1</span>")]);
      if (k % 3 === 2) return `<div class="table">${[head(rows[0].length - 1), ...rows].map((r) => `<div class="row">${r.map((c) => `<div>${c || "없음"}</div>`).join("")}</div>`).join("")}</div>`;
      return `<h2>표 ${"가나다라마바"[k]}</h2><table><thead><tr>${head(rows[0].length - 1).map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${cell(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    });
    const tiles = Array.from({ length: 30 }, () => amount(roll));
    const told = sentences(roll, 20);
    const { text, missed } = await readHtml(Buffer.from(`<!doctype html><meta charset="utf-8"><style>.table{display:grid}.row,.tiles{display:flex;gap:20px;flex-wrap:wrap}.tiles b{display:block;letter-spacing:.1em}</style>${tables.join("")}<div class="tiles">${tiles.map((t) => `<div class="card"><b>${t}</b>건수</div>`).join("")}</div><iframe srcdoc="<p>${told.slice(0, 10).join("</p><p>")}</p>"></iframe><footer><p>${told.slice(10).join("</p><p>")}</p></footer>`), browser);
    expect(differences([...made.flat(2), ...tiles, ...told], text)).toEqual({ lost: [], invented: [] });
    expect(made.flatMap((rows, k) => (k % 3 === 2 ? [] : broken(rows, text)))).toEqual([]);
    expect(missed).toEqual([]);
  });
});

describe("워드와 엑셀의 모든 숫자", () => {
  test.each([1, 2, 3])("워드 %d", async (seed) => {
    const roll = dice(seed);
    // Under tables of more than twelve rows stand sums as well. Those numbers are nowhere in the file.
    const short = Array.from({ length: 12 }, () => rowsOf(roll, 11, 1 + Math.floor(roll() * 6), 0.1));
    const long = rowsOf(roll, 280, 5, 0.05);
    const told = sentences(roll, 30);
    const table = (rows: string[][]) => wordTable([["지점", ...rows[0].slice(1).map((_, i) => `${"가나다라마바"[i]} 항목`)], ...rows], rows[0].map(() => 1200)) + para("사이 글");
    const torn = (s: string) => para((s.match(/.{1,5}/g) ?? []).map((part) => run(part)).join("")); // Word cuts a line anywhere
    const few = await readDocx(wordFile([...short.map(table), ...told.map(torn)].join("")), browser);
    expect(differences([...short.flat(2), ...told], few.text)).toEqual({ lost: [], invented: [] });
    expect([broken(short.flat(), few.text), few.missed]).toEqual([[], []]);
    const many = await readDocx(wordFile(table(long)), browser);
    expect([differences(long.flat(), many.text).lost, broken(long, many.text), many.missed]).toEqual([[], [], []]);
  });
  test.each([1, 2, 3])("엑셀 %d", async (seed) => {
    const roll = dice(seed);
    const styles = [{ format: "#,##0" }, { format: "0.0%" }, { format: "General" }, { format: '#,##0"원"' }, { format: "0.00" }];
    const shown = [(n: number) => n.toLocaleString("en-US"), (n: number) => `${(n * 100).toFixed(1)}%`, String, (n: number) => `${n.toLocaleString("en-US")}원`, (n: number) => n.toFixed(2)];
    const rolls = [() => Math.floor(roll() ** 3 * 9e6), () => Math.floor(roll() * 1000) / 1000, () => Math.floor(roll() * 1e6) / 100, () => Math.floor(roll() * 5e5), () => Math.floor(roll() * 1e5) / 100];
    const sheets = Array.from({ length: 8 }, (_, k) => Array.from({ length: k ? 11 : 280 }, () => ({ name: pick(roll, PLACES), numbers: rolls.map((r) => r()) })));
    const { text, missed } = await readXlsx(excelFile(sheets.map((rows, k) => ({ name: `표 ${k}`, rows: [["지점", "수량", "비율", "값", "금액", "길이"], ...rows.map((r) => [r.name, ...r.numbers])], styles: [0, 1, 2, 3, 4, 5] })), { styles }), browser);
    const rows = sheets.map((s) => s.map((r) => [r.name, ...r.numbers.map((n, i) => shown[i](n))]));
    const [first, ...others] = text.split(/(?=\[시트: 표 1\])/);
    expect(broken(rows.flat(), text)).toEqual([]);
    expect(differences(rows[0].flat(), first).lost).toEqual([]);
    expect(differences(rows.slice(1).flat(2), others.join("").replace(/\[시트: .*\]/g, ""))).toEqual({ lost: [], invented: [] });
    expect(missed).toEqual([]);
  });
});

describe("손으로 적은 빼기와 주 표시", () => {
  test.each([1, 2, 3, 4])("워드와 엑셀 %d", async (seed) => {
    const roll = dice(seed * 77);
    const minus = pick(roll, [(s: string) => `(${s})`, (s: string) => `▲${s}`, (s: string) => `△${s}`, (s: string) => `${s}-`]);
    const rows = Array.from({ length: 13 + Math.floor(roll() * 400) }, (_, i) => ({ name: `${i + 1}호점`, n: Math.floor(roll() * 90000) * (roll() < 0.25 ? -1 : 1) || 1, note: roll() < 0.1 ? `${1 + Math.floor(roll() * 9)})` : "" }));
    const shown = rows.map((r) => (r.n < 0 ? minus((-r.n).toLocaleString("en-US")) : r.n.toLocaleString("en-US")));
    const strings = rows.map((r, i) => `<si><r><t>${esc(shown[i])}</t></r>${r.note && `<r><rPr><vertAlign val="superscript"/></rPr><t>${r.note}</t></r>`}</si>`);
    const word = wordFile(wordTable([["지점", "이익"], ...rows.map((r, i) => [r.name, { text: "", inside: para(run(shown[i]) + (r.note && run(r.note, '<w:vertAlign w:val="superscript"/>'))) }])], [3000, 3000]));
    const total = rows.reduce((n, r) => n + r.n, 0).toLocaleString("en-US");
    const least = Math.min(...rows.map((r) => r.n)).toLocaleString("en-US");
    for (const { text } of [await readDocx(word, browser), await readXlsx(excelFile([{ name: "표", rows: [["지점", "이익"], ...rows.map((r, v) => [r.name, { v, t: "s" }])] }], { strings }), browser)]) {
      expect(text).toMatch(new RegExp(`^\\| 이익 \\| ${rows.length} \\| ${total} \\| [^|]+ \\| ${least} `, "m"));
      if (rows.length <= 300) expect(broken(rows.map((r, i) => [r.name, shown[i] + (r.note && `^${r.note}`)]), text)).toEqual([]);
    }
  });
});

describe.skipIf(!chrome)("파워포인트의 모든 숫자", () => {
  test("표와 타일과 문장", async () => {
    const roll = dice(4);
    const slides = Array.from({ length: 12 }, () => ({ rows: rowsOf(roll, 9, 4, 0.1), tiles: Array.from({ length: 4 }, () => amount(roll)), told: sentences(roll, 2) }));
    const { text, missed } = await readPptx(slidesFile(slides.map(({ rows, tiles, told }) =>
      [slideBox(2, [40, 20, 900, 60], [[["지점별 실적"]]]), ...tiles.map((t, i) => slideBox(3 + i, [40 + i * 230, 90, 200, 90], [[[t]], [["건수"]]])), slideTable(8, [40, 200, 900], [["지점", "가", "나", "다", "라"], ...rows]), slideBox(9, [40, 800, 900, 150], told.map((t) => [[t.slice(0, 9)], [t.slice(9)]]))].join(""),
    )), browser);
    expect(differences(slides.flatMap((s) => [...s.rows.flat(), ...s.tiles, ...s.told]), text)).toEqual({ lost: [], invented: [] });
    expect([broken(slides.flatMap((s) => s.rows), text), missed]).toEqual([[], []]);
  });
});
