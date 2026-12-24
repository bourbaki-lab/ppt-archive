import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import type { Browser } from "playwright-core";
import { openBrowser } from "../../src/browser.ts";
import { deckHtml } from "../../src/shell.ts";
import { unzip, zip } from "../../src/zip.ts";
import { readHtml, sayPlaces, shorten, table } from "../../src/material/html.ts";
import { readPdf } from "../../src/material/pdf.ts";
import { readPptx } from "../../src/material/pptx.ts";
import { Unreadable, type Reader } from "../../src/material/types.ts";
import { slideBox, slidesFile } from "./make-office.ts";
import { handmade, oldPitch, printed, scannedNotice, shelterReport, wikiPage } from "./make-pages.ts";

setDefaultTimeout(60_000);
const chrome = await openBrowser().catch(() => null);
const browser = chrome as Browser;
afterAll(() => chrome?.close());

const html = (body: string, head = "") => Buffer.from(`<!doctype html><html lang="ko"><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`);
const readPage = (body: string, head = "") => readHtml(html(body, head), browser);

/** Every one of these stands in the text, one after another. */
function inOrder(text: string, words: string[]) {
  let at = 0;
  for (const w of words) {
    const next = text.indexOf(w, at);
    if (next < 0) throw new Error(`"${w}" 이(가) 차례에 없습니다. 바로 앞: ${text.slice(Math.max(0, at - 60), at)}`);
    at = next + w.length;
  }
}
async function refusal(reader: Reader, bytes: Buffer): Promise<string> {
  try {
    await reader(bytes, browser);
  } catch (e) {
    if (e instanceof Unreadable) return e.message;
    throw e;
  }
  throw new Error("읽히면 안 되는 파일이 읽혔습니다.");
}

describe("나눠 쓰는 것", () => {
  test("쪽 번호를 짧게 말한다", () => expect(sayPlaces([1, 2, 3, 5, 8, 9], "쪽")).toBe("1~3·5·8~9쪽"));
  test("통째로 들어가는 데까지만 싣고 어디서 끊었는지 적는다", () => {
    const note = (n: number) => `(${n}까지)`;
    expect(shorten(["가".repeat(40), "나".repeat(40), "다".repeat(40)], 90, note)).toEqual({ text: `${"가".repeat(40)}\n\n${"나".repeat(40)}\n\n(2까지)`, kept: 2, cut: [] });
    expect(shorten(["가", "나"], 90, note)).toEqual({ text: "가\n\n나", kept: 2, cut: [] });
    expect(shorten(["가".repeat(500)], 90, note).text).toBe(`${"가".repeat(90)}\n\n(1까지)`);
  });
  test("표의 빈 줄과 빈 칸은 버리고, 세로줄 글자는 표를 깨지 않는다", () => expect(table([["가", "", "나|다"], ["", "", ""], ["1", "", "2\n3"]])).toBe("| 가 | 나\\|다 |\n| --- | --- |\n| 1 | 2<br>3 |"));
});

describe.skipIf(!chrome)("PDF", () => {
  test("보고서를 쪽마다 차례대로, 숫자와 표까지 읽는다", async () => {
    const { size, text, scans, missed, pictures } = await readPdf(await shelterReport(browser), browser);
    expect({ size, scans: scans.length, missed, pictures: pictures.length }).toEqual({ size: "7쪽", scans: 0, missed: [], pictures: 0 });
    inOrder(text, ["[1쪽]", "# 무더위쉼터 이용 실태와 운영 개선 방안", "2026년 11월", "[2쪽]", "# 요약", "214곳", "17.3명", "12.8명", "35.2%", "62.4%", "상위 40곳", "91.1%", "23.8%", "19일", "## 핵심 결과", "71.6%", "51곳", "1,840원"]);
    inOrder(text, ["[3쪽]", "9곳을 뺀 214곳", "26명", "856번", "1,472명", "1,308명", "88.9%", "±2.7%", "406명", "11일", "[4쪽]", "58.6명", "표 1.", "표 2.", "[5쪽]"]);
    inOrder(text, ["[6쪽]", "4억 7,300만 원", "2만 3,150명", "132곳", "28곳", "90곳", "3,702명", "5,900명", "[7쪽]", "214곳"]);
    expect(text).toContain("하루 평균 이용자는 쉼터 한 곳에 17.3명으로, 2025년의 12.8명보다 35.2% 늘었다. 그러나 이용자의 62.4%는 상위 40곳에 몰려 있었다.");
    expect(text).toContain(["| 시설 | 쉼터 수 | 하루 평균 이용자 | 하루 평균 이용자 | 야간 운영 |", "| --- | --- | --- | --- | --- |", "| 시설 | 쉼터 수 | 2025년 | 2026년 | 야간 운영 |", "| 경로당 | 132 | 8.1명 | 10.4명 | 0곳 |", "| 주민센터 | 37 | 15.9명 | 21.7명 | 37곳 |", "| 은행 | 31 | 14.2명 | 18.8명 | 0곳 |", "| 도서관 | 14 | 44.3명 | 58.6명 | 14곳 |"].join("\n"));
    expect(text).toContain(["| 까닭 | 사람 수 | 비율 |", "| --- | --- | --- |", "| 어디 있는지 모른다 | 143 | 35.2% |", "| 걸어가기에 멀다 | 97 | 23.9% |", "| 아는 사람이 없어 불편하다 | 84 | 20.7% |", "| 집에 냉방기가 있다 | 61 | 15.0% |", "| 그 밖 | 21 | 5.2% |"].join("\n"));
  });
  test("두 단은 왼쪽을 다 읽고 오른쪽으로 간다", async () => {
    const { text } = await readPdf(await shelterReport(browser), browser);
    const page = text.slice(text.indexOf("[5쪽]"), text.indexOf("[6쪽]"));
    inOrder(page, ["## 3.1 솔빛시의 밤 쉼터", "12곳", "9명", "46명", "380만 원", "재난관리기금", "240개", "## 3.2 물결군의 이동 쉼터", "18곳", "40분", "5,620명", "33명", "두 대 더"]);
    expect(page).not.toContain("|");
  });
  test("쪽마다 되풀이되는 줄은 한 번만, 쪽 번호는 싣지 않는다", async () => {
    const { text } = await readPdf(await shelterReport(browser), browser);
    expect(text.split("들꽃시민연구원 · 무더위쉼터").length).toBe(2);
    expect(text).not.toMatch(/^- \d -$/m);
  });
  test("사진뿐인 쪽은 사진으로 넘긴다", async () => {
    const { size, text, scans } = await readPdf(await scannedNotice(browser), browser);
    expect({ size, text, at: scans.map((s) => s.at) }).toEqual({ size: "2쪽", text: "", at: ["1쪽", "2쪽"] });
    const sizes = await sizesOf(scans.map((s) => s.bytes));
    for (const [w, h] of sizes) expect(Math.max(w, h)).toBe(1600);
  });
  test("글자의 이름을 잃은 파일은 글이 아니라 사진으로 넘긴다", async () => {
    const file = (await shelterReport(browser)).toString("latin1").replace(/\/ToUnicode \d+ 0 R/g, (m) => " ".repeat(m.length));
    const { text, scans } = await readPdf(Buffer.from(file, "latin1"), browser);
    expect({ text, scans: scans.length }).toEqual({ text: "", scans: 7 });
  });
  test("큰 제목을 단 위에 두고, 표 안의 표와 나란한 상자를 줄로 읽는다", async () => {
    const tiles = [["매출", "128억 원", "+12.5%"], ["영업이익", "19억 원", "+3.1%p"], ["직원", "342명", "-6명"]];
    const file = await printed(browser, `<meta charset="utf-8"><style>body{font:11pt/1.7 "Apple SD Gothic Neo","Malgun Gothic",sans-serif}h1{font-size:20pt;text-align:center}</style>
<h1 style="letter-spacing:.6em">보도자료</h1><p>가상 자료 · 배포일 2026. 8. 21.(금)</p>
<div style="display:flex;gap:20pt">${tiles.map(([a, v, c]) => `<div style="border:1px solid #999;padding:10pt;width:120pt"><div style="font-size:9pt">${a}</div><div style="font-size:20pt">${v}</div><div style="font-size:9pt">${c}</div></div>`).join("")}</div>
<p>넓이는 4,210m<sup>2</sup>이다. ${"무더위쉼터 운영 현황".normalize("NFD")}은 붙임<sup>3)</sup>에 있다. ﬁle</p>
<ol><li>첫째 항목은 2,500원이다.</li><li>둘째 항목은 3,700원이다.</li></ol>`);
    const { text } = await readPdf(file, browser);
    inOrder(text, ["# 보도자료", "2026. 8. 21.(금)", "| 매출 | 영업이익 | 직원 |", "| 128억 원 | 19억 원 | 342명 |", "| +12.5% | +3.1%p | -6명 |", "4,210m^2이다. 무더위쉼터 운영 현황은 붙임^3)에 있다. file", "1. 첫째 항목은 2,500원이다.", "2. 둘째 항목은 3,700원이다."]);
  });
  test("그림은 아래에 적힌 이름과 함께 가져온다", async () => {
    const { pictures } = await readPdf(await printed(browser, `<meta charset="utf-8"><p>가상 자료. 창고의 선반은 모두 412개이고, 직원 39명이 두 조로 나누어 일한다. 새 창고는 2026년 3월에 열었다.</p><img src="${await photo(640, 400)}" style="display:block;width:300pt"><p>그림 1. 새 창고의 입구</p><img src="${await photo(60, 60)}" style="width:20pt">`), browser);
    expect(pictures.map(({ about, ext, w, h }) => ({ about, ext, w, h }))).toEqual([{ about: "1쪽. 그림 1. 새 창고의 입구", ext: "jpeg", w: 640, h: 400 }]);
  });
  test("복사만 막은 파일은 읽고, 암호가 걸린 파일은 무엇을 할지 알려 준다", async () => {
    expect((await readPdf(locked("Sales 4,217 boxes", ""), browser)).text).toBe("[1쪽]\nSales 4,217 boxes");
    expect(await refusal(readPdf, locked("Sales 4,217 boxes", "1234"))).toBe("암호가 걸린 PDF입니다. PDF를 열어 암호 없이 다시 저장한 뒤 올려 주세요.");
  });
  test("글꼴이 들어 있지 않은 옛 한글 파일도 읽는다", async () => {
    const { text, scans } = await readPdf(oldKorean(["가상 자료. 똠방상회의 2004년 매출은 3억 1,250만 원이다.", "손님은 하루에 412명이었다."]), browser);
    expect({ text, scans: scans.length }).toEqual({ text: "[1쪽]\n가상 자료. 똠방상회의 2004년 매출은 3억 1,250만 원이다. 손님은 하루에 412명이었다.", scans: 0 });
  });
  test("망가졌거나 PDF가 아닌 파일은 그렇다고 말한다", async () => {
    expect(await refusal(readPdf, Buffer.from("%PDF-1.4\n엉망"))).toContain("망가져 열지 못했습니다");
    expect(await refusal(readPdf, Buffer.from("그냥 글"))).toContain("PDF 파일이 아닙니다");
    expect(await refusal(readPdf, Buffer.from("<## NASCA DRM FILE - VER1.00 ##>"))).toContain("문서 보안");
  });
});

describe.skipIf(!chrome)("HTML", () => {
  test("위키 문서에서 본문만, 표와 스크립트가 그린 차트와 닫힌 탭까지 읽는다", async () => {
    const { size, text, missed } = await readHtml(Buffer.from(wikiPage()), browser);
    expect(size).toMatch(/^글자 [\d,]+자$/);
    expect(missed).toEqual([]);
    inOrder(text, ["# 창고 이전 결과 보고", "23일", "8억 4,000만 원", "6,200만 원", "## 옮긴 뒤 달라진 점", "- 주문에서", "31시간에서 19시간", "214개에서 57개", "  - 그중 41개", "표: 옛 창고와 새 창고"]);
    expect(text).toContain(["| 구분 | 넓이와 사람 | 넓이와 사람 | 한 달 임대료 |", "| --- | --- | --- | --- |", "| 구분 | 넓이(㎡) | 직원 | 한 달 임대료 |", "| 옛 창고 | 3,300 | 48명 | 2,900만 원 |", "| 새 창고 | 5,150 | 39명 | 3,450만 원 |"].join("\n"));
    expect(text).toContain("1월: 41,200 | 2월: 39,800 | 3월: 22,600 | 4월: 47,300 | 5월: 55,900 | 6월: 61,400");
    inOrder(text, ["[탭: 이번 달]", "126개", "[탭: 다음 달]", "2대", "7,800만 원", "비용을 줄인 방법", "18%"]);
    for (const no of ["고객지원", "2024년 창고 보고", "쿠키", "사내용"]) expect(text).not.toContain(no);
  });
  test("옛 한글 부호와 두 바이트 유니코드를 제대로 푼다", async () => {
    const page = (charset: string) => `<html><head><meta http-equiv="Content-Type" content="text/html; charset=${charset}"></head><body><h1>똠방각하 판매 보고</h1><p>가상 자료. 이번 달 판매량은 4,217개이다.</p></body></html>`;
    const want = "# 똠방각하 판매 보고\n\n가상 자료. 이번 달 판매량은 4,217개이다.";
    const wide = (t: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, "utf16le")]);
    for (const bytes of [cp949(page("euc-kr")), cp949(page("ks_c_5601-1987")), Buffer.from(page("euc-kr")), wide(page("utf-8")), wide(page("utf-8")).swap16()]) expect((await readHtml(bytes, browser)).text).toBe(want);
  });
  test("말썽을 부리는 쪽도 글은 읽고, 밖으로는 아무것도 나가지 않는다", async () => {
    const asked: string[] = [];
    const server = Bun.serve({ port: 0, fetch: (r) => (asked.push(r.url), new Response("var x")) });
    const at = `http://127.0.0.1:${server.port}`;
    const words = "<h1>판매 보고</h1><p>가상 자료. 이번 달 판매량은 4,217개이고 반품은 46개로 줄었다.</p>";
    try {
      const tricks = [
        `alert(1);confirm(2);prompt(3);print();open("${at}/open")`,
        `location.href="${at}/away"`,
        `fetch("${at}/a?secret=1").catch(()=>{});new Image().src="${at}/b";navigator.sendBeacon("${at}/c","x");new WebSocket("${at.replace("http", "ws")}/d");new EventSource("${at}/e");new Worker(URL.createObjectURL(new Blob(['fetch("${at}/f")'])))`,
        `fetch("file:///etc/hosts").then(r=>r.text()).then(t=>document.body.append(t))`,
      ];
      for (const trick of tricks) expect((await readPage(`${words}<script>${trick}</script>`)).text).toBe("# 판매 보고\n\n가상 자료. 이번 달 판매량은 4,217개이고 반품은 46개로 줄었다.");
      expect((await readPage(words, `<meta http-equiv="refresh" content="0;url=${at}/go"><link rel="stylesheet" href="${at}/s.css">`)).text).toContain("4,217개");
      expect(asked).toEqual([]);
    } finally {
      server.stop(true);
    }
  });
  test("끝나지 않는 스크립트가 있어도 멈추지 않는다", async () => {
    const { text } = await readPage("<h1>재고</h1><p>가상 자료. 남은 상자는 1,204개이다.</p><script>while(true){}</script>");
    expect(text).toBe("# 재고\n\n가상 자료. 남은 상자는 1,204개이다.");
  });
  test("인터넷에서 불러와야 하는 것은 빠졌다고 말한다", async () => {
    const { missed } = await readPage(`<p>가상 자료. ${"매장은 모두 38곳이다. ".repeat(20)}</p><img src="https://example.invalid/a.png" width="400" height="300"><img src="사진.jpg" width="400" height="300">`);
    expect(missed).toEqual(["인터넷 주소에 있는 그림 1개는 가져오지 않았습니다. 그림도 쓰려면 브라우저에서 PDF로 저장해 올려 주세요.", "파일과 따로 저장된 그림 1개는 가져오지 못했습니다. 그림도 쓰려면 브라우저에서 PDF로 저장해 올려 주세요."]);
    expect(await refusal(readHtml, html(`<div id="root"></div><script src="https://example.invalid/app.js"></script>`, "<title>앱</title>"))).toContain("인터넷에서 내용을 불러와 보여 줍니다");
  });
  test("HTML이 아닌 파일은 무엇을 할지 알려 준다", async () => {
    expect(await refusal(readHtml, Buffer.from("From: <Saved by Blink>\nMIME-Version: 1.0\nContent-Type: multipart/related;\n\n<html>"))).toContain("MHTML");
    expect(await refusal(readHtml, Buffer.from("%PDF-1.7"))).toContain(".pdf로 바꿔");
    expect(await refusal(readHtml, Buffer.from("PK\x03\x04엑셀"))).toContain("원래 프로그램에서 다시 저장");
    expect(await refusal(readHtml, Buffer.from("그냥 글입니다."))).toContain("HTML 파일이 아닙니다");
  });
  test("나란한 상자, 뜻풀이 목록, 배치용 표를 읽는 차례로 적는다", async () => {
    const { text } = await readPage(`<h1>영업 현황판</h1><div style="display:flex">${[["매출", "128억"], ["이익", "19억"]].map(([a, v]) => `<div><div>${a}</div><div style="font-size:30px">${v}</div></div>`).join("")}</div>
<table><tr><td><h2>왼쪽</h2><p>먼저 읽는다.</p></td><td><h2>오른쪽</h2><ul><li>하나<li>둘</ul></td></tr></table><dl><dt>개업</dt><dd>2019년 4월</dd><div><dt>대출</dt><dd>56,100권</dd><p>지난달보다 +0.5%</p></div></dl><p>넓이 4,210m<sup>2</sup></p><p style="display:none">숨은 글</p>`);
    inOrder(text, ["# 영업 현황판", "매출 128억 | 이익 19억", "## 왼쪽", "먼저 읽는다.", "## 오른쪽", "- 하나\n- 둘", "- 개업: 2019년 4월", "- 대출: 56,100권; 지난달보다 +0.5%", "넓이 4,210m^2"]);
    expect(text).not.toContain("숨은 글");
  });
  test("덱은 장마다, 차트와 그림표의 숫자와 발표자 노트까지 읽는다", async () => {
    const chart = JSON.stringify({ type: "column", categories: ["서울", "부산"], series: [{ name: "손님", values: [1204, 877.25] }], format: '#,##0"명"' });
    const steps = JSON.stringify({ type: "steps", items: [{ name: "신청", note: "누리집에서" }, "심사"] });
    const slide = (n: number, body: string, more = "") => `<section class="scene" aria-label="${n}장 · 구역"${more}>${body}</section>`;
    const svg = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="teal"/><circle cx="90" cy="90" r="40"/></svg>');
    const file = deckHtml({ title: "덱", css: "", body: [slide(1, `<h1>가상 자료</h1><figure aria-label="지점 손님" data-chart='${chart}'></figure><aside class="notes">천천히 말한다.</aside>`), slide(2, `<h2>차례</h2><figure data-diagram='${steps}'></figure>`), slide(3, `<h2>안 쓰는 장</h2><p>묵은 숫자 33</p>`, " data-hidden"), slide(4, `<h2>사진</h2><img alt="입구" src="${await photo(400, 300)}"><img alt="지도" src="data:image/svg+xml,${svg}"><img alt="점" src="${await photo(20, 20)}">`)].join("") });
    const { size, text, pictures, missed } = await readHtml(Buffer.from(file), browser);
    expect({ size, missed }).toEqual({ size: "4장", missed: [] });
    inOrder(text, ["[1장]\n\n# 가상 자료\n\n[차트: 지점 손님, 세로 막대]\n\n|  | 손님 |\n| --- | --- |\n| 서울 | 1,204명 |\n| 부산 | 877.25명 |\n\n발표자 노트: 천천히 말한다.", "[2장]\n\n## 차례\n\n[그림: 단계]\n\n1. 신청: 누리집에서\n2. 심사", "[3장] (숨긴 장)\n\n## 안 쓰는 장\n\n묵은 숫자 33", "[4장]"]);
    expect(pictures.map((p) => `${p.about} ${p.ext}`)).toEqual(["4장. 입구 jpeg", "4장. 지도 png"]);
    expect(pictures[1].bytes.subarray(1, 4).toString()).toBe("PNG");
  });
});

describe.skipIf(!chrome)("PPTX", () => {
  test("발표 자료를 장마다 제목, 글, 차트 숫자, 표, 노트까지 읽는다", async () => {
    const { size, text, missed, leaves } = await readPptx(await oldPitch(browser), browser);
    // Every slide is photographed as it looks, for when the same presentation gets a new design.
    expect(leaves!.map((l) => l.no)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(leaves!.map((l) => Bun.hash(l.bytes))).size).toBe(7);
    expect({ size, missed }).toEqual({ size: "7장", missed: [] });
    inOrder(text, ["[1장]\n\n## 동네세탁 온누리", "발표자 노트: 인사하고", "[2장]", "1,120곳에서 640곳", "78%", "2.6번", "[3장]", "1,900원", "8,500원", "[4장]", "1.2억 원", "4.9억 원", "분기 매출"]);
    expect(text).toContain("| 25년 1분기 | 1.2 |\n| 2분기 | 1.7 |\n| 3분기 | 2.3 |\n| 4분기 | 2.9 |\n| 26년 1분기 | 3.8 |\n| 2분기 | 4.9 |");
    expect(text).toContain("| 서비스 | 셔츠 한 장 | 돌려주는 시간 | 지역 |\n| --- | --- | --- | --- |\n| 온누리 | 1,900원 | 24시간 | 4개 구 |\n| 빨래나라 | 2,200원 | 48시간 | 9개 구 |\n| 동네 세탁소 | 2,500원 | 72시간 | 전국 |");
    inOrder(text, ["7,300원", "단지 계약 23건", "[5장]", "[6장]", "15억 원", "9억 원", "4억 원", "16대", "2억 원", "3,400벌에서 8,100벌", "2027년 3분기", "[7장]", "11명", "22년"]);
  });
  test("숨긴 장을 표시하고, 그림으로 바꾸지 못한 스마트아트와 새 차트도 글과 숫자를 읽는다", async () => {
    const { text, missed } = await readPptx(withSmartArt(await oldPitch(browser)), browser);
    const slide = text.slice(text.indexOf("[3장]"), text.indexOf("[4장]"));
    expect(missed).toEqual([]);
    inOrder(slide, ["[3장] (숨긴 장)", "8,500원", "[그림: 스마트아트]\n\n- 신청\n  - 수거 22시\n- 세탁", "[차트: 현금 흐름]", "| 시작 | 120 |\n| 늘어남 | 37.5 |\n| 끝 | 157.5 |"]);
  });
  test("위에 작게 단 글자가 앞의 숫자에 붙지 않는다", async () => {
    const up = ' baseline="30000"';
    const { text } = await readPptx(slidesFile([slideBox(2, [40, 20, 900, 60], [[["실험 결과"]]]) + slideBox(3, [40, 150, 900, 600], [[["세포 1.5×10"], ["6", up], ["개"]], [["오차 10"], ["-3", up], [" 이하"]], [["이용자 51,077"], ["1)", up], ["명"]]])]), browser);
    inOrder(text, ["세포 1.5×10^6개", "오차 10^-3 이하", "이용자 51,077^1)명"]);
  });
  test("상자를 줄 맞춰 놓은 표는 빈 자리를 남긴다", async () => {
    const rows = [["", "2024", "2025", "2026"], ["쌀", "310", "", "402"], ["콩", "", "77", "81"], ["팥", "12", "15", ""]];
    const boxes = rows.flatMap((r, y) => r.map((t, x) => (t ? slideBox(10 + y * 10 + x, [60 + x * 220, 180 + y * 150, 200, 80], [[[t]]]) : "")));
    const { text } = await readPptx(slidesFile([slideBox(2, [40, 20, 900, 60], [[["판매 비교"]]]) + boxes.join("")]), browser);
    expect(text).toContain("|  | 2024 | 2025 | 2026 |\n| --- | --- | --- | --- |\n| 쌀 | 310 |  | 402 |\n| 콩 |  | 77 | 81 |\n| 팥 | 12 | 15 |  |");
  });
  test("옛 형식, 암호, 망가진 파일은 무엇을 할지 알려 준다", async () => {
    const box = (name: string) => Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.from(name, "utf16le")]);
    expect(await refusal(readPptx, box("PowerPoint Document"))).toBe("옛 파워포인트(.ppt) 형식입니다. 파워포인트에서 열어 .pptx로 다시 저장해 올려 주세요.");
    expect(await refusal(readPptx, box("EncryptedPackage"))).toBe("암호가 걸린 파일입니다. 파워포인트에서 암호를 없애고 다시 저장해 올려 주세요.");
    expect(await refusal(readPptx, Buffer.from("?"))).toContain("파일이 망가졌거나");
  });
});

// ---- made by hand -----------------------------------------------------------------------------------------------

async function sizesOf(shots: Buffer[]): Promise<number[][]> {
  const page = await browser.newPage();
  try {
    return await page.evaluate((list) => Promise.all(list.map(async (data) => {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${data}`;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    })), shots.map((s) => s.toString("base64")));
  } finally {
    await page.close();
  }
}

/** Something with as many colours as a photograph. */
async function photo(w: number, h: number): Promise<string> {
  const page = await browser.newPage();
  try {
    return await page.evaluate(([w, h]) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
      const pen = canvas.getContext("2d")!;
      for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) (pen.fillStyle = `rgb(${(x * 7 + y * 3) % 256},${(x * y) % 256},${(y * 5) % 256})`), pen.fillRect(x, y, 4, 4);
      return canvas.toDataURL("image/jpeg", 0.8);
    }, [w, h]);
  } finally {
    await page.close();
  }
}

/** Nothing here writes CP949, so its table is read backwards. */
let table949: Map<string, Buffer> | undefined;
function cp949(text: string): Buffer {
  if (!table949) {
    table949 = new Map();
    const decoder = new TextDecoder("euc-kr");
    for (let a = 0x81; a <= 0xfd; a++) for (let b = 0x41; b <= 0xfe; b++) {
      const pair = Buffer.from([a, b]);
      const c = decoder.decode(pair);
      if (c.length === 1 && c !== "\ufffd") table949.set(c, pair);
    }
  }
  return Buffer.concat([...text].map((c) => (c < "\x80" ? Buffer.from(c) : table949!.get(c)!)));
}

const PAD = Buffer.from("28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a", "hex");
const md5 = (...parts: Buffer[]) => createHash("md5").update(Buffer.concat(parts)).digest();
function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i);
  const swap = (i: number, j: number) => ([s[i], s[j]] = [s[j], s[i]]);
  for (let i = 0, j = 0; i < 256; i++) swap(i, (j = (j + s[i] + key[i % key.length]) & 255));
  let [i, j] = [0, 0];
  return Buffer.from(data.map((c) => {
    swap((i = (i + 1) & 255), (j = (j + s[i]) & 255));
    return c ^ s[(s[i] + s[j]) & 255];
  }));
}

/** One page under the oldest lock PDF knows. Printing and copying are forbidden; opening asks for the password, if there is one. */
function locked(words: string, password: string): Buffer {
  const [id, rights] = [Buffer.alloc(16, 7), Buffer.alloc(4)];
  rights.writeInt32LE(-64);
  const owner = rc4(md5(PAD).subarray(0, 5), Buffer.concat([Buffer.from(password), PAD]).subarray(0, 32));
  const key = md5(Buffer.concat([Buffer.from(password), PAD]).subarray(0, 32), owner, rights, id).subarray(0, 5);
  const stream = rc4(md5(key, Buffer.from([4, 0, 0, 0, 0])).subarray(0, 10), Buffer.from(`BT /F1 24 Tf 72 700 Td (${words}) Tj ET`));
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", Buffer.concat([Buffer.from(`<</Length ${stream.length}>>\nstream\n`), stream, Buffer.from("\nendstream")]), "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>", `<</Filter/Standard/V 1/R 2/O<${owner.toString("hex")}>/U<${rc4(key, PAD).toString("hex")}>/P -64>>`];
  const seal = `/ID[<${id.toString("hex")}><${id.toString("hex")}>]`;
  return handmade(objects, `/Encrypt 6 0 R${seal}`);
}

/** An old Korean file: its font is not inside, and its letters are codes from a table that pdf.js has to look up. */
function oldKorean(lines: string[]): Buffer {
  const stream = `BT /F1 12 Tf 72 700 Td 20 TL ${lines.map((l) => `<${cp949(l).toString("hex")}> Tj T*`).join(" ")} ET`;
  return handmade([
    "<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, "<</Type/Font/Subtype/Type0/BaseFont/HYSMyeongJo-Medium/Encoding/KSCms-UHC-H/DescendantFonts[6 0 R]>>",
    "<</Type/Font/Subtype/CIDFontType0/BaseFont/HYSMyeongJo-Medium/CIDSystemInfo<</Registry(Adobe)/Ordering(Korea1)/Supplement 1>>/DW 1000/W[1 95 500]/FontDescriptor 7 0 R>>",
    "<</Type/FontDescriptor/FontName/HYSMyeongJo-Medium/Flags 6/FontBBox[0 -148 1001 880]/ItalicAngle 0/Ascent 880/Descent -120/CapHeight 880/StemV 80>>",
  ]);
}

/** The third slide hidden, with a SmartArt drawing and a waterfall that have only their data. */
function withSmartArt(pptx: Buffer): Buffer {
  const files = unzip(pptx);
  const change = (name: string, how: (text: string) => string) => files.set(name, Buffer.from(how(files.get(name)?.toString() ?? "")));
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const frame = (id: number, uri: string, inner: string) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="틀 ${id}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="600000" y="3600000"/><a:ext cx="5000000" cy="2400000"/></p:xfrm><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></p:graphicFrame>`;
  const point = (id: string, t: string, type = "node") => `<dgm:pt modelId="${id}" type="${type}"><dgm:t><a:p><a:r><a:t>${t}</a:t></a:r></a:p></dgm:t></dgm:pt>`;
  const under = (up: string, down: string, order: number) => `<dgm:cxn srcId="${up}" destId="${down}" srcOrd="${order}"/>`;
  const points = (list: (string | number)[]) => `<cx:lvl>${list.map((v, i) => `<cx:pt idx="${i}">${v}</cx:pt>`).join("")}</cx:lvl>`;
  change("ppt/slides/slide3.xml", (t) => t.replace("<p:sld ", '<p:sld show="0" ').replace("</p:spTree>", `${frame(90, "http://schemas.openxmlformats.org/drawingml/2006/diagram", '<dgm:relIds r:dm="rId90"/>')}${frame(91, "http://schemas.microsoft.com/office/drawing/2014/chartex", '<cx:chart r:id="rId91"/>')}</p:spTree>`));
  change("ppt/slides/_rels/slide3.xml.rels", (t) => t.replace("</Relationships>", `<Relationship Id="rId90" Type="${rel}/diagramData" Target="../diagrams/data1.xml"/><Relationship Id="rId91" Type="http://schemas.microsoft.com/office/2014/relationships/chartEx" Target="../charts/chartEx1.xml"/></Relationships>`));
  change("ppt/diagrams/data1.xml", () => `<dgm:dataModel><dgm:ptLst>${point("0", "", "doc")}${point("1", "신청")}${point("2", "수거 22시")}${point("3", "세탁")}</dgm:ptLst><dgm:cxnLst>${under("0", "3", 1)}${under("0", "1", 0)}${under("1", "2", 0)}</dgm:cxnLst></dgm:dataModel>`);
  change("ppt/charts/chartEx1.xml", () => `<cx:chartSpace><cx:chartData><cx:data id="0"><cx:strDim type="cat">${points(["시작", "늘어남", "끝"])}</cx:strDim><cx:numDim type="val">${points([120, 37.5, 157.5])}</cx:numDim></cx:data></cx:chartData><cx:chart><cx:title><cx:tx><cx:txData><cx:v>현금 흐름</cx:v></cx:txData></cx:tx></cx:title></cx:chart></cx:chartSpace>`);
  return zip(Object.fromEntries(files));
}
