import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser } from "playwright-core";
import { openBrowser } from "../../src/browser.ts";
import { readPdf } from "../../src/material/pdf.ts";
import { broken, differences } from "./dice.ts";
import { printed } from "./make-pages.ts";

setDefaultTimeout(60_000);
const chrome = await openBrowser().catch(() => null);
const browser = chrome as Browser;
afterAll(() => chrome?.close());

const page = (body: string, css = "") => `<!doctype html><html lang="ko"><meta charset="utf-8"><style>body{margin:0;font:10pt/1.6 "Apple SD Gothic Neo","Malgun Gothic",sans-serif}table{border-collapse:collapse}${css}</style>${body}`;
const margin = { top: "18mm", bottom: "16mm", left: "16mm", right: "16mm" };
const read = async (html: string, options: Parameters<typeof printed>[2] = { margin }) => readPdf(await printed(browser, html, options), browser);
const times = (text: string, words: string) => text.split(words).length - 1;

describe.skipIf(!chrome)("쪽마다 하나씩 커지는 숫자", () => {
  const people = ["홍시온", "나래울", "도담휘", "라별하", "모아리"];
  const papers = (top: (i: number) => string, foot: (i: number) => string) =>
    page(people.map((name, i) => `<section><p>${top(i)}</p><p>아래 금액은 세금을 떼기 전의 것이다.</p><p>${name} 님의 기본급은 ${2_310_400 + i * 87_350}원이다.</p><p class="f">${foot(i)}</p></section>`).join(""), "section{break-after:page;position:relative;height:250mm}section:last-child{break-after:auto}.f{position:absolute;bottom:0;left:0;right:0;margin:0;text-align:center}");

  for (const [what, top] of [["사번", (i) => `11월 급여명세서 사번 ${20411 + i}`], ["전표번호", (i) => `전표번호 ${1001 + i}`], ["객실", (i) => `객실 ${301 + i}`], ["날짜", (i) => `작업일지 2026. 11. ${2 + i}`], ["별첨", (i) => `별첨 ${i + 1}`], ["연도", (i) => `${2021 + i}`]] as [string, (i: number) => string][])
    test(`${what}처럼 머리글 자리에 놓인 숫자는 쪽 번호로 보지 않는다`, async () => {
      const { text } = await read(papers(top, (i) => `발행 No. ${77310 + i}`));
      people.forEach((_, i) => { for (const said of [top(i), `발행 No. ${77310 + i}`, `${2_310_400 + i * 87_350}원`]) expect(text).toContain(said); });
    });

  for (const [how, foot] of [["3", (i) => `${i + 1}`], ["- 3 -", (i) => `- ${i + 1} -`], ["3 / 5", (i) => `${i + 1} / 5`], ["Page 3 of 5", (i) => `Page ${i + 1} of 5`]] as [string, (i: number) => string][])
    test(`"${how}"처럼 쪽 번호만 적힌 줄은 뺀다`, async () => {
      const { text } = await read(papers((i) => `객실 ${301 + i}`, foot));
      expect(differences(people.flatMap((_, i) => [`${301 + i}`, `${2_310_400 + i * 87_350}`]), text)).toEqual({ lost: [], invented: [] });
      expect(text).not.toContain("Page");
    });

  test("쪽마다 되풀이되는 문장도 그 쪽의 글이면 쪽마다 남긴다", async () => {
    const { text } = await read(papers((i) => `객실 ${301 + i}`, () => ""));
    expect(times(text, "아래 금액은 세금을 떼기 전의 것이다.")).toBe(people.length);
  });
});

describe.skipIf(!chrome)("줄 끝에서 잘린 숫자", () => {
  test("숫자를 늘어놓은 글은 줄이 바뀌는 곳에서도 붙지 않는다", async () => {
    const [scores, days] = [Array.from({ length: 60 }, (_, i) => 40 + ((i * 37) % 60)), Array.from({ length: 40 }, (_, i) => `2026-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + ((i * 7) % 28)).padStart(2, "0")}`)];
    // Every paragraph is one letter longer than the one before, so that each number of the list meets the end of a line.
    const buses = Array.from({ length: 40 }, (_, i) => `${"가".repeat(i)} 새로 생긴 노선은 저마다 710, 720, 730, 740, 750, 760, 770, 780번이다.`);
    const { text } = await read(page([scores.join(" "), days.join(" "), ...buses].map((p) => `<p>${p}</p>`).join("")));
    const lists = text.match(/710, 720, 730, 740, 750, 760, 770, 780번/g) ?? [];
    expect([lists.length, text.includes(scores.join(" ")), text.includes(days.join(" "))]).toEqual([buses.length, true, true]);
  });
  test("글자 단위로 줄을 바꾼 글에서도 숫자는 하나로 남는다. 쪽이 바뀌어도 그렇다", async () => {
    // Every paragraph is one letter longer than the one before, so that each number meets the end of a line, and of a page, at each of its digits.
    const said = "도청은 2031년까지 모두 1,234,567가구를 살폈고 그 가운데 13.75%가 한 해에 48,200원 넘게 더 냈다고 밝혔다.";
    for (const [align, width, size] of [["left", 300, 10], ["justify", 300, 10], ["left", 220, 11.5], ["justify", 260, 9]] as const) {
      const { text } = await read(page(Array.from({ length: 40 }, (_, i) => `<p>${"가".repeat(i)}에서 ${said}</p>`).join(""), `p{width:${width}pt;font-size:${size}pt;word-break:break-all;text-align:${align};margin:0 0 7pt}`));
      expect(differences(Array(40).fill(said), text)).toEqual({ lost: [], invented: [] });
    }
  });

  test("좁은 칸에서 두 줄이 된 금액과 계좌번호도 하나로 읽는다", async () => {
    const rows = [["이름", "계좌", "금액"], ["홍시온", "301-0455-7712-01", "12,345,678,900"], ["나래울", "1002-833-119045", "987,654,321,000"]];
    for (const css of ["overflow-wrap:anywhere", "word-break:break-all"]) {
      const { text } = await read(page(`<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`, `table{width:195pt;table-layout:fixed;font-size:9pt}td{border:.5pt solid #888;padding:3pt;${css}}`));
      expect(broken(rows, text)).toEqual([]);
    }
  });

  test("위아래로 따로 적은 두 숫자는 잇지 않는다", async () => {
    const { text } = await read(page(`<table><tr><th>구분</th><th>올해</th><th>지난해</th></tr>${[["손님", "1,204", "988"], ["매출", "35,310", "27,405"], ["직원", "14", "12"]].map(([n, a, b]) => `<tr><td>${n}</td><td>${a}<br>${b}</td><td>${b}<br>${a}</td></tr>`).join("")}</table>`, "td,th{border:.5pt solid #555;padding:4pt 14pt;text-align:right}"));
    expect(differences(["1,204", "988", "35,310", "27,405", "14", "12"].flatMap((n) => [n, n]), text)).toEqual({ lost: [], invented: [] });
  });
});
