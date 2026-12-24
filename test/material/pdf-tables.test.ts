import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser } from "playwright-core";
import { openBrowser } from "../../src/browser.ts";
import { readPdf } from "../../src/material/pdf.ts";
import { amount, broken, dice, pick } from "./dice.ts";
import { printed } from "./make-pages.ts";

setDefaultTimeout(60_000);
const chrome = await openBrowser().catch(() => null);
const browser = chrome as Browser;
afterAll(() => chrome?.close());

const page = (body: string, css = "") => `<!doctype html><html lang="ko"><meta charset="utf-8"><style>body{margin:0;font:10pt/1.6 "Apple SD Gothic Neo","Malgun Gothic",sans-serif}table{border-collapse:collapse}${css}</style>${body}`;
const margin = { top: "18mm", bottom: "16mm", left: "16mm", right: "16mm" };
const read = async (html: string, options: Parameters<typeof printed>[2] = { margin }) => readPdf(await printed(browser, html, options), browser);
const row = (cells: string[], tag = "td") => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join("")}</tr>`;
const table = (rows: string[][]) => `<table>${row(rows[0], "th")}${rows.slice(1).map((r) => row(r)).join("")}</table>`;

describe.skipIf(!chrome)("PDF의 표", () => {
  const statement = [
    ["과목", "당기", "전기"], ["Ⅰ. 매출액", "48,210,334", "44,907,118"], ["Ⅱ. 매출원가", "31,775,902", "30,118,450"], ["Ⅲ. 매출총이익", "16,434,432", "14,788,668"], ["1. 급여", "6,210,000", "5,987,300"],
    ["2. 광고선전비", "", "812,400"], ["Ⅳ. 영업외손실", "(301,220)", ""], ["Ⅴ. 당기순이익", "4,124,441", "2,858,464"],
  ];
  for (const [how, line] of [["없는", ""], ["점선인", "border-bottom:.5pt dotted #777;"], ["파선인", "border-bottom:.5pt dashed #777;"]])
    test(`줄 사이 선이 ${how} 재무제표도 한 줄씩 읽고, 빈칸은 빈칸으로 둔다`, async () => {
      const { text } = await read(page(`<h1>손익계산서</h1>${table(statement)}`, `table{width:100%;border:1pt solid #000;font-size:9pt}th{border:.5pt solid #000}td{border-left:.5pt solid #000;border-right:.5pt solid #000;${line}padding:3pt 6pt}td+td{text-align:right}`));
      expect(broken(statement, text)).toEqual([]);
    });

  const ruled = "table{width:100%}th,td{border:.7pt solid #555;padding:4pt 6pt;text-align:center}";
  test("한 칸에 위아래로 적은 전화번호와 날짜와 범위는 하나로 붙지 않는다", async () => {
    const [phones, sizes] = [
      [["지점", "연락처", "점검일"], ["본사", "010-1234-5678<br>010-2345-6789", "2026-11-03<br>2026-11-04"], ["강남", "02-555-0142<br>010-3456-7890", "2026-11-10<br>2026-11-11"], ["분당", "010-4567-8901<br>010-5678-9012", "2026-11-17<br>2026-11-18"]],
      [["모델", "크기(mm)", "기간"], ["HJ-100", "10-20<br>30-40", "2026-11<br>2027-02"], ["HJ-200", "15-25<br>35-45", "2026-12<br>2027-03"]],
    ];
    const { text } = await read(page(`${table(phones)}<br>${table(sizes)}`, ruled));
    expect([...broken(phones, text), ...broken(sizes, text)]).toEqual([]);
    expect(text).toContain("010-1234-5678<br>010-2345-6789");
  });
  test("이름이 여러 줄로 넘어간 줄은, 옆 칸에 숫자가 위아래로 들어 있어도 한 줄이다", async () => {
    const rows = [["사업명", "총사업비<br>국비<br>지방비"], ["경기도 남부권역 청년 일자리 지원 사업", "1,200<br>800<br>400"], ["강원도 북부권역 어르신 이동 지원 사업", "2,400<br>1,600<br>800"], ["충청남도 서해안권 마을 도서관 짓기 사업", "900<br>600<br>300"]];
    const { text } = await read(page(table(rows), `${ruled}th:first-child{width:16%}`));
    expect(text.split("\n").filter((l) => l.startsWith("|"))).toHaveLength(5);
    expect(text).toMatch(/사업 \| 1,200<br>800<br>400 \|/);
  });
  test("한 줄짜리 표의 칸에 든 여러 줄은 서로 짝을 짓지 않는다", async () => {
    const { text } = await read(page(table([["참석자", "결정 사항"], ["김가람 부장<br>이나래 과장<br>박다온 대리", "신제품 출시일 확정<br>가격 12,900원으로 결정<br>홍보 예산 300만 원 승인"]]), ruled));
    expect(text).toContain("| 김가람 부장<br>이나래 과장<br>박다온 대리 | 신제품 출시일 확정<br>가격 12,900원으로 결정<br>홍보 예산 300만 원 승인 |");
  });

  test("한 칸에 숫자와 비율이 위아래로 든 표는 줄이 갈라지지 않는다", async () => {
    const rows = [["서울", "1,204", "(31.2%)", "988", "(25.6%)"], ["부산", "610", "(15.8%)", "702", "(18.2%)"], ["광주", "355", "(9.2%)", "341", "(8.8%)"]];
    const { text } = await read(page(`<table>${row(["지역", "올해", "지난해"], "th")}${rows.map(([n, a, b, c, d]) => row([n, `${a}<br>${b}`, `${c}<br>${d}`])).join("")}</table>`, "td,th{border:.5pt solid #555;padding:4pt 14pt;text-align:center}"));
    for (const [n, a, b, c, d] of rows) expect(text).toMatch(new RegExp(`^\\| ${n} \\| ${a}(?:<br>| )${b.replace(/[().]/g, "\\$&")} \\| ${c}(?:<br>| )${d.replace(/[().]/g, "\\$&")} \\|$`, "m"));
  });

  const roll = dice(25);
  const costs = [["지점", "휘발유", "경유", "전기료", "수도료", "통신비", "청소비", "경비비"], ...["가산점", "나운점", "다대점", "마장점", "반송점"].map((shop) => [shop, ...Array.from({ length: 7 }, () => Math.floor(roll() * 2400).toLocaleString("en-US"))])];
  const upright = `<table><tr><th>지점</th>${costs[0].slice(1).map((h) => `<th class="v">${h}</th>`).join("")}</tr>${costs.slice(1).map((r) => row(r)).join("")}</table>`;
  for (const [how, css] of [
    ["세워 쓴", "td,th{border:.4pt solid #888}.v{writing-mode:vertical-rl;text-orientation:upright}"],
    ["옆으로 눕힌", "td,th{border:.4pt solid #888}.v{writing-mode:sideways-lr}"],
    ["선 밖에 세워 쓴", "td{border:.4pt solid #888}.v{writing-mode:vertical-rl}td:first-child{border:0}"],
  ])
    test(`${how} 머리도 제 숫자 위에 놓인다`, async () => {
      const { text } = await read(page(`<h1>지점별 관리비</h1>${upright}`, `table{font-size:8.5pt}td,th{padding:3pt 5pt;text-align:right}th{font-weight:normal}.v{height:48pt}${css}`));
      expect(broken(costs.slice(1), text)).toEqual([]);
      expect(text).toMatch(/^\| (?:지점)? ?\| 휘발유 \| 경유 \| 전기료 \| 수도료 \| 통신비 \| 청소비 \| 경비비 \|$/m);
    });

  for (const [how, css] of [["가운데", "vertical-align:middle"], ["위", "vertical-align:top"]])
    test(`선이 없는 표에서 두 줄로 쓴 이름은 ${how}에 놓인 제 숫자와 한 줄이 된다`, async () => {
      const rows = [
        ["경로", "올해", "지난해", "증감률"], ["수도권 대형마트 직영 매장, 신규 포함", "12,480", "11,902", "4.9%"], ["영남권 편의점", "8,310", "8,844", "-6.0%"], ["온라인 정기배송과 새벽배송을 합한 금액", "6,725", "3,118", "115.7%"],
        ["기타", "402", "517", "-22.2%"], ["해외 대리점(일본, 대만, 베트남, 인도네시아)", "2,966", "2,020", "46.8%"],
      ];
      const { text } = await read(page(`<h1>판매 경로별 매출</h1>${table(rows)}`, `table{width:380pt;font-size:9.5pt}td,th{padding:4pt 8pt;text-align:right;${css}}td:first-child,th:first-child{text-align:left;width:110pt;word-break:keep-all}`));
      expect(broken(rows, text)).toEqual([]);
    });

  test("선 모양, 빈칸, 이름의 길이가 달라도 숫자는 제 이름과 제 머리에 붙어 있다", async () => {
    const looks = [
      "table{border:1pt solid #000}td,th{border-left:.5pt solid #000;border-right:.5pt solid #000}th{border-bottom:.5pt solid #000}",
      "table{border:1pt solid #000}td,th{border:.5pt dotted #555}",
      "td{border-bottom:.5pt dashed #777}",
    ];
    const names = ["매출액", "판매비와관리비", "임차료와 관리비", "온라인 정기배송과 새벽배송을 합한 금액", "해외 대리점(일본, 대만, 베트남)", "이자비용", "기타"];
    for (let seed = 1; seed <= 12; seed++) {
      const roll = dice(seed * 977);
      const [cols, blanks, align] = [2 + Math.floor(roll() * 6), pick(roll, [0, 0.15, 0.3]), pick(roll, ["middle", "top"])];
      const rows = [["과목", ...Array.from({ length: cols }, (_, i) => `${2019 + i}년`)], ...Array.from({ length: 4 + Math.floor(roll() * 8) }, () => [pick(roll, names), amount(roll), ...Array.from({ length: cols - 1 }, () => (roll() < blanks ? "" : amount(roll)))])];
      const { text } = await read(page(table(rows), `table{font-size:${pick(roll, [8, 9, 10.5])}pt}td,th{padding:3pt 7pt;text-align:right;vertical-align:${align}}td:first-child,th:first-child{text-align:left;width:${pick(roll, [90, 130])}pt;word-break:keep-all}${looks[seed % 3]}`));
      const close = (cells: string[]) => cells.map((c) => c.replace(/\s/g, "")); // only a space may differ where a name goes on in the next line
      expect({ seed, broken: broken(rows.map(close), text.split("\n").map((l) => (l.startsWith("|") ? l.replace(/\s/g, "") : l)).join("\n")) }).toEqual({ seed, broken: [] });
    }
  });

  test("선 없이 바짝 붙은 숫자 칸은 한 칸으로 합치지 않는다", async () => {
    const roll = dice(30);
    const rows = Array.from({ length: 10 }, (_, i) => {
      const counts = Array.from({ length: 12 }, () => Math.floor(roll() * 60));
      return [`${i + 1}호기`, ...counts.map(String), String(counts.reduce((a, b) => a + b, 0))];
    });
    const all = [["라인", ...Array.from({ length: 12 }, (_, i) => `${i + 1}월`), "계"], ...rows];
    const { text } = await read(page(`<h1>월별 불량 수</h1>${table(all)}`, "table{font-size:9pt}td,th{padding:1.5pt 3pt;text-align:right}td:first-child{text-align:left}"));
    expect(broken(all, text)).toEqual([]);
  });
});

describe.skipIf(!chrome)("PDF의 그래프", () => {
  const [names, counts] = [["강남", "분당", "수원", "일산", "천안"], [62, 97, 41, 88, 15]];
  const word = (x: number, y: number, t: string | number) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="12">${t}</text>`;
  const bars = (more = "") => `<svg width="480" height="210" viewBox="0 0 480 210">${counts.map((n, i) => `<rect x="${24 + i * 88}" y="${180 - n * 1.5}" width="56" height="${n * 1.5}" fill="#469"/>${word(52 + i * 88, 174 - n * 1.5, n)}${word(52 + i * 88, 198, names[i])}`).join("")}${more}</svg>`;

  test("막대 위의 숫자는 막대 아래 이름과 짝을 짓는다", async () => {
    const { text, missed } = await read(page(`<h1>지점별 계약 건수</h1><p>상반기 계약 건수이다.</p>${bars()}<p>단위는 건이다.</p>`));
    expect(broken([names, counts.map(String)], text)).toEqual([]);
    expect(text.indexOf("상반기 계약")).toBeLessThan(text.indexOf("| 강남"));
    expect(text.indexOf("| 강남")).toBeLessThan(text.indexOf("단위는 건이다"));
    expect(missed).toEqual([]);
  });

  test("위 표의 숫자를 아래 표의 머리와 짝짓지 않는다", async () => {
    const [first, second] = [[["", "1월", "2월", "3월", "4월"], ["서울", "12", "", "35", ""], ["부산", "", "71", "", "94"]], [["", "5월", "6월", "7월", "8월"], ["서울", "18", "27", "36", "45"], ["부산", "81", "72", "63", "54"]]];
    const { text, missed } = await read(page(`${table(first)}<br>${table(second)}`, "td,th{padding:3pt 16pt;text-align:center}td:first-child{text-align:left}"));
    expect(broken(second, text)).toEqual([]);
    expect(text).not.toMatch(/^\| 12 \| 71 \| 35 \| 94 \|$/m);
    expect(missed).toEqual([]);
  });

  test("한 이름 위에 숫자가 여럿이면 짝을 짓지 않고, 원본에서 확인하라고 말한다", async () => {
    const { text, missed } = await read(page(`<h1>지점별 계약 건수</h1>${bars(counts.map((n, i) => word(52 + i * 88, 160 - n * 1.5, n + 200)).join(""))}`));
    for (const n of counts) for (const said of [n, n + 200]) expect(text).toMatch(new RegExp(`\\b${said}\\b`));
    expect(missed).toEqual(["1쪽의 그래프는 숫자와 이름이 떨어져 있어 따로따로 읽었습니다. 어느 숫자가 어느 이름의 것인지 원본에서 확인해 주세요."]);
  });
});
