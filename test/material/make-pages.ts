import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { drawDeck } from "../../src/draw.ts";
import { deckToPptx } from "../../src/export.ts";
import { deckHtml } from "../../src/shell.ts";

/**
 * Files like the ones people attach, made up from nothing: every company, institute, place and number in here is
 * invented. The same call gives the same words every time.
 */

const FONT = `"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif`;

async function onPage<T>(browser: Browser, html: string, work: (page: Page) => Promise<T>): Promise<T> {
  const page = await browser.newPage({ viewport: { width: 900, height: 1270 } });
  try {
    await page.setContent(html);
    return await work(page);
  } finally {
    await page.close();
  }
}

export const printed = (browser: Browser, html: string, options: Parameters<Page["pdf"]>[0] = {}): Promise<Buffer> =>
  onPage(browser, html, (page) => page.pdf({ format: "A4", printBackground: true, ...options }));

// ---- a report ---------------------------------------------------------------------------------------------------

/** Seven A4 pages by an institute that does not exist. The running line at the top and the page number come on every page. */
export function shelterReport(browser: Browser): Promise<Buffer> {
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>무더위쉼터 이용 실태 보고서</title><style>
body{margin:0;font:10.5pt/1.75 ${FONT};color:#222}
section{break-after:page}section:last-child{break-after:auto}
h1{font-size:19pt;line-height:1.35;margin:0 0 14pt}h2{font-size:13.5pt;margin:18pt 0 6pt}p{margin:0 0 8pt;text-align:justify}
ul{margin:0 0 8pt;padding-left:16pt}li{margin-bottom:3pt}
.cover{padding-top:190pt;text-align:center}.cover h1{font-size:29pt}.cover p{text-align:center}
table{border-collapse:collapse;width:100%;font-size:9.5pt;margin:4pt 0 12pt}th,td{border:.7pt solid #555;padding:4pt 7pt;text-align:center}th{background:#e8edf3}
.open{border-top:1.4pt solid #222;border-bottom:1.4pt solid #222}.open th,.open td{border:0;border-bottom:.4pt solid #bbb;background:none;text-align:right}.open th:first-child,.open td:first-child{text-align:left}
.cap{font-weight:700;text-align:center;margin:10pt 0 2pt}
.two{columns:2;column-gap:22pt}.two h2{margin-top:0}
</style>
<section class="cover"><p>가상 자료 · 정책연구 2026-07</p><h1>무더위쉼터 이용 실태와<br>운영 개선 방안</h1><p>들꽃시민연구원 도시기후팀</p><p>2026년 11월</p></section>
<section><h1>요약</h1>
<p>들꽃시민연구원은 2026년 7월 1일부터 8월 31일까지 가람시의 무더위쉼터 214곳을 조사했다. 하루 평균 이용자는 쉼터 한 곳에 17.3명으로, 2025년의 12.8명보다 35.2% 늘었다. 그러나 이용자의 62.4%는 상위 40곳에 몰려 있었다.</p>
<p>가장 큰 문제는 문을 여는 시간이었다. 기온이 가장 높은 오후 2시부터 5시 사이에는 전체의 91.1%가 문을 열었지만, 오후 6시가 지나면 23.8%만 남았다. 열대야가 19일이나 이어진 해에 밤에 갈 곳이 없었다는 뜻이다.</p>
<h2>핵심 결과</h2>
<ul><li>쉼터에서 걸어서 10분 안에 사는 노인은 전체 노인의 71.6%이다.</li><li>야간에도 여는 쉼터는 51곳이고, 모두 주민센터와 도서관이다.</li><li>한 사람이 한 번 이용하는 데 드는 비용은 1,840원이다.</li></ul></section>
<section><h1>1. 조사 방법</h1><h2>1.1 조사 대상</h2>
<p>조사 대상은 가람시가 지정한 무더위쉼터 가운데 운영을 멈춘 9곳을 뺀 214곳이다. 조사원 26명이 두 사람씩 조를 이루어 한 곳을 네 번씩, 모두 856번 찾아갔다. 방문 시각은 오전 10시, 오후 2시, 오후 5시, 오후 8시로 나누었다.</p>
<h2>1.2 설문</h2>
<p>현장에서 만난 이용자 1,472명에게 물었고, 그중 1,308명이 끝까지 답했다. 응답률은 88.9%이다. 표본오차는 95% 신뢰수준에서 ±2.7%포인트이다. 쉼터를 이용하지 않는 노인 406명에게는 전화로 까닭을 물었다.</p>
<h2>1.3 한계</h2>
<p>비가 온 11일은 조사하지 못했다. 이 기간의 이용자 수는 앞뒤 사흘의 평균으로 채웠으므로 실제보다 많게 잡혔을 수 있다.</p></section>
<section><h1>2. 조사 결과</h1><h2>2.1 시설별 이용자</h2>
<p>경로당은 수가 가장 많지만 한 곳에 머무는 사람은 가장 적었다. 도서관은 14곳뿐인데 하루 평균 58.6명이 찾았다.</p>
<p class="cap">표 1. 시설 종류별 하루 평균 이용자</p>
<table><tr><th rowspan="2">시설</th><th rowspan="2">쉼터 수</th><th colspan="2">하루 평균 이용자</th><th rowspan="2">야간 운영</th></tr><tr><th>2025년</th><th>2026년</th></tr>
<tr><td>경로당</td><td>132</td><td>8.1명</td><td>10.4명</td><td>0곳</td></tr><tr><td>주민센터</td><td>37</td><td>15.9명</td><td>21.7명</td><td>37곳</td></tr><tr><td>은행</td><td>31</td><td>14.2명</td><td>18.8명</td><td>0곳</td></tr><tr><td>도서관</td><td>14</td><td>44.3명</td><td>58.6명</td><td>14곳</td></tr></table>
<h2>2.2 이용하지 않는 까닭</h2>
<p>쉼터에 가지 않는 노인에게 까닭을 하나만 고르게 했다. 어디 있는지 모른다는 답이 가장 많았다.</p>
<p class="cap">표 2. 이용하지 않는 까닭(406명)</p>
<table class="open"><tr><th>까닭</th><th>사람 수</th><th>비율</th></tr><tr><td>어디 있는지 모른다</td><td>143</td><td>35.2%</td></tr><tr><td>걸어가기에 멀다</td><td>97</td><td>23.9%</td></tr><tr><td>아는 사람이 없어 불편하다</td><td>84</td><td>20.7%</td></tr><tr><td>집에 냉방기가 있다</td><td>61</td><td>15.0%</td></tr><tr><td>그 밖</td><td>21</td><td>5.2%</td></tr></table></section>
<section><h1>3. 다른 도시의 사례</h1><div class="two">
<h2>3.1 솔빛시의 밤 쉼터</h2>
<p>솔빛시는 2024년부터 학교 체육관 12곳을 밤 11시까지 열었다. 첫해에는 하루에 9명밖에 오지 않았지만, 셔틀버스를 붙인 다음 해에는 46명으로 늘었다. 운영비는 한 곳에 한 달 380만 원이 들었다. 시는 이 돈의 절반을 재난관리기금에서 냈다.</p>
<p>주민들은 체육관이 넓어서 좋지만 바닥이 딱딱하다고 말했다. 시는 접이식 침대 240개를 새로 들였다.</p>
<h2>3.2 물결군의 이동 쉼터</h2>
<p>물결군은 버스 세 대를 고쳐 이동 쉼터로 쓴다. 버스는 하루에 마을 18곳을 돌고, 한 마을에 40분씩 머문다. 지난여름에는 모두 5,620명이 탔다. 타고 내리는 문턱이 높다는 불만이 많아 올해는 경사판을 달았다.</p>
<p>물결군은 버스마다 간호사 한 명을 태웠고, 온열질환이 의심되는 33명을 병원으로 옮겼다. 군은 내년에 버스를 두 대 더 늘릴 계획이다.</p></div></section>
<section><h1>4. 개선 방안</h1>
<p>첫째, 도서관과 주민센터 51곳의 문 닫는 시간을 밤 9시에서 밤 11시로 늦춘다. 여기에 드는 돈은 여름 두 달 동안 4억 7,300만 원이다. 둘째, 쉼터에서 먼 노인 2만 3,150명에게 문자로 가장 가까운 곳을 알린다. 셋째, 경로당 132곳 가운데 회원이 아닌 사람도 받는 곳을 지금의 28곳에서 90곳으로 늘린다.</p>
<p>이 세 가지를 모두 하면 이용자는 하루 3,702명에서 5,900명으로 늘어날 것으로 보인다.</p></section>
<section><h1>5. 결론</h1>
<p>쉼터는 모자란 것이 아니라 닫혀 있고 알려지지 않았다. 새 건물을 짓기 전에 이미 있는 214곳을 더 오래, 더 널리 여는 것이 먼저이다.</p>
<p>이 보고서의 기관과 지명, 숫자는 모두 지어낸 것이다.</p></section></html>`;
  const line = (words: string, side: string) => `<div style="width:100%;margin:0 56px;font:8px ${FONT.replace(/"/g, "'")};color:#666;text-align:${side}">${words}</div>`;
  return printed(browser, html, {
    displayHeaderFooter: true,
    headerTemplate: line("들꽃시민연구원 · 무더위쉼터 이용 실태와 운영 개선 방안", "right"),
    footerTemplate: line(`- <span class="pageNumber"></span> -`, "center"),
    margin: { top: "24mm", bottom: "22mm", left: "22mm", right: "22mm" },
  });
}

// ---- a scan -----------------------------------------------------------------------------------------------------

/** Two photographs of a notice from a village office, a little crooked as they come out of a scanner. No letter in it is text. */
export async function scannedNotice(browser: Browser): Promise<Buffer> {
  const sheet = (tilt: number, body: string) => `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#cfcdc6}.paper{width:900px;height:1270px;box-sizing:border-box;padding:110px 100px;background:#f7f5ee;transform:rotate(${tilt}deg);font:21px/1.9 "AppleMyungjo","Batang",serif;color:#26241f}
h1{text-align:center;font-size:38px;letter-spacing:.3em}.right{text-align:right}table{border-collapse:collapse;width:100%}td,th{border:1.5px solid #333;padding:6px 12px}</style><div class="paper">${body}</div>`;
  const pages = [
    sheet(0.6, `<p>가상 자료 · 새별면 공고 제2026-41호</p><h1>공고</h1><p>새별면 마을회관 수도관 교체 공사로 다음과 같이 물이 나오지 않으니 미리 물을 받아 두시기 바랍니다.</p><p>1. 날짜: 2026년 4월 14일(화) 09:00~17:00</p><p>2. 대상: 새별면 윗마을과 아랫마을 326가구</p><p>3. 물차: 마을회관 앞, 11시와 15시</p><p class="right">2026년 4월 2일<br>새별면장</p>`),
    sheet(-0.4, `<h1>붙임</h1><table><tr><th>마을</th><th>가구</th><th>다시 나오는 시각</th></tr><tr><td>윗마을</td><td>188</td><td>15:30</td></tr><tr><td>아랫마을</td><td>138</td><td>17:00</td></tr></table><p>문의: 새별면사무소 건설팀</p>`),
  ];
  const shots: string[] = [];
  for (const html of pages) shots.push(await onPage(browser, html, async (page) => (await page.screenshot({ type: "jpeg", quality: 70 })).toString("base64")));
  return printed(browser, `<style>body{margin:0}img{display:block;width:210mm;height:296.5mm;break-after:page}img:last-child{break-after:auto}</style>${shots.map((s) => `<img src="data:image/jpeg;base64,${s}">`).join("")}`);
}

// ---- slides -----------------------------------------------------------------------------------------------------

/** The deck someone made in a hurry: seven white slides full of words. */
export async function oldPitch(browser: Browser): Promise<Buffer> {
  const css = `.scene{background:#fff;color:#111;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif}
.scene h2{position:absolute;left:50px;top:34px;width:1180px;font-size:38px;font-weight:700;color:#1f3f8f}
.scene .p{position:absolute;left:50px;top:120px;width:1180px;font-size:22px;line-height:1.6}
.scene .no{position:absolute;right:40px;bottom:24px;font-size:16px;color:#777}
.scene table{position:absolute;left:50px;top:250px;width:1180px;border-collapse:collapse;font-size:22px}.scene td,.scene th{border:1px solid #888;padding:10px 14px;text-align:left}
.scene .chart{position:absolute;left:50px;top:230px;width:760px;height:420px}.scene .side{position:absolute;left:850px;top:250px;width:380px;font-size:22px;line-height:1.7}`;
  const slides: [title: string, body: string, notes: string][] = [
    ["동네세탁 온누리", `<p class="p">세탁물을 문 앞에서 받아 하루 만에 돌려주는 서비스<br>투자 설명 자료 · 2026년 9월 · 가상 자료</p>`, "인사하고 회사 이름의 뜻을 말한다."],
    ["문제: 세탁소는 줄고 빨래는 그대로다", `<p class="p">2015년부터 2025년까지 가람시의 세탁소는 1,120곳에서 640곳으로 줄었다. 남은 세탁소의 78%는 저녁 7시 전에 문을 닫는다. 맞벌이 가구는 세탁물을 맡기려고 한 달에 평균 2.6번 일찍 퇴근한다. 빨래방은 늘었지만 셔츠와 겉옷은 받지 않는다.</p>`, "본인 경험을 짧게 섞는다."],
    ["해결: 문 앞에 두면 다음 날 돌아온다", `<p class="p">앱으로 신청하고 봉투에 담아 문 앞에 둔다. 밤 10시부터 새벽 2시 사이에 거두어 공장에서 빨고, 다음 날 밤 11시까지 돌려준다. 셔츠 한 장에 1,900원, 겉옷 한 벌에 8,500원이다. 늦으면 값을 받지 않는다.</p>`, ""],
    ["매출은 여섯 분기 동안 네 배가 되었다", `<p class="p">2025년 1분기에 1.2억 원이던 매출이 2026년 2분기에는 4.9억 원이 되었다.</p><figure class="chart" aria-label="분기 매출" data-chart='${JSON.stringify({ type: "column", categories: ["25년 1분기", "2분기", "3분기", "4분기", "26년 1분기", "2분기"], series: [{ name: "매출(억 원)", values: [1.2, 1.7, 2.3, 2.9, 3.8, 4.9] }], labels: true, format: "0.0" })}'></figure><p class="side">다시 쓰는 손님의 비율은 64%이다. 손님 한 명을 얻는 데 드는 돈은 7,300원이다.</p>`, "성장의 까닭은 아파트 단지 계약 23건이다."],
    ["경쟁 서비스와 견주기", `<p class="p">가격은 비슷하지만 돌려주는 시간이 다르다.</p><table><tr><th>서비스</th><th>셔츠 한 장</th><th>돌려주는 시간</th><th>지역</th></tr><tr><td>온누리</td><td>1,900원</td><td>24시간</td><td>4개 구</td></tr><tr><td>빨래나라</td><td>2,200원</td><td>48시간</td><td>9개 구</td></tr><tr><td>동네 세탁소</td><td>2,500원</td><td>72시간</td><td>전국</td></tr></table>`, "지역이 좁다는 질문에 대비한다."],
    ["돈을 쓸 곳", `<p class="p">이번에 15억 원을 받으려 한다. 9억 원은 두 번째 공장에, 4억 원은 배송 차량 16대에, 2억 원은 앱 개발에 쓴다. 두 번째 공장이 돌아가면 하루에 처리하는 옷이 3,400벌에서 8,100벌로 는다. 손익분기점은 2027년 3분기로 본다.</p>`, ""],
    ["함께할 분을 찾습니다", `<p class="p">대표 한 사람과 직원 11명이 일한다. 공장장은 세탁 공장에서 22년을 일했다.<br>이 자료의 회사와 숫자는 모두 지어낸 것이다.</p>`, "질문을 받는다."],
  ];
  const body = slides.map(([title, words, notes], i) => `<section class="scene" aria-label="${i + 1}장 · ${title}"><h2>${title}</h2>${words}<p class="no">${i + 1}</p>${notes ? `<aside class="notes">${notes}</aside>` : ""}</section>`).join("\n");
  const dir = mkdtempSync(join(tmpdir(), "hanjang-pitch-"));
  try {
    const file = join(dir, "덱.html");
    await Bun.write(file, deckHtml({ title: "동네세탁 온누리", css, body }));
    await Bun.write(file, (await drawDeck(browser, file)).html);
    return (await deckToPptx(browser, file)).bytes;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- a web page -------------------------------------------------------------------------------------------------

/** A page saved from a company's wiki: a menu, a list of other pages, a chart that a script draws, and a tab that is shut. */
export function wikiPage(): string {
  const menu = ["홈", "인사", "총무", "개발", "디자인", "고객지원"].map((m) => `<li><a href="/wiki/${m}">${m}</a></li>`).join("");
  const others = ["2024년 창고 보고", "2025년 창고 보고", "반품 처리 안내", "택배사 연락처", "재고 조사 일정"].map((m) => `<li><a href="/wiki/page?id=${m}">${m}</a></li>`).join("");
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>창고 이전 결과 보고 - 새벽상사 위키</title>
<style>body{margin:0;font:16px/1.7 sans-serif}.top-nav ul{display:flex;gap:20px;list-style:none}.layout{display:flex}.sidebar{width:240px}.content{flex:1;padding:24px}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:6px 10px}.tab-pane{display:none}.tab-pane.active{display:block}.banner{position:fixed;bottom:0}</style></head>
<body>
<nav class="top-nav"><ul>${menu}</ul></nav>
<div class="layout">
<aside class="sidebar"><h3>이 공간의 문서</h3><ul>${others}</ul></aside>
<main class="content">
<h1>창고 이전 결과 보고</h1>
<p>이 문서는 <b>가상 자료</b>입니다. 새벽상사는 2026년 3월에 물류 창고를 가람시에서 솔빛시로 옮겼습니다. 옮기는 데 23일이 걸렸고, 비용은 예산 8억 4,000만 원보다 6,200만 원 적게 들었습니다.</p>
<h2>옮긴 뒤 달라진 점</h2>
<ul><li>주문에서 발송까지 걸리는 시간이 31시간에서 19시간으로 줄었습니다.</li><li>잘못 보낸 상자가 한 달 214개에서 57개로 줄었습니다.<ul><li>그중 41개는 주소를 잘못 적은 것입니다.</li></ul></li></ul>
<h2>창고 비교</h2>
<table><caption>옛 창고와 새 창고</caption><thead><tr><th rowspan="2">구분</th><th colspan="2">넓이와 사람</th><th rowspan="2">한 달 임대료</th></tr><tr><th>넓이(㎡)</th><th>직원</th></tr></thead><tbody><tr><td>옛 창고</td><td>3,300</td><td>48명</td><td>2,900만 원</td></tr><tr><td>새 창고</td><td>5,150</td><td>39명</td><td>3,450만 원</td></tr></tbody></table>
<h2>월별 발송량</h2>
<div id="chart"></div>
<script>
(function () {
  var data = [["1월", 41200], ["2월", 39800], ["3월", 22600], ["4월", 47300], ["5월", 55900], ["6월", 61400]];
  var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", 640); svg.setAttribute("height", 300); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "월별 발송 상자 수");
  data.forEach(function (d, i) {
    var h = d[1] / 300, x = 40 + i * 100;
    var bar = document.createElementNS(ns, "rect"); bar.setAttribute("x", x); bar.setAttribute("y", 260 - h); bar.setAttribute("width", 60); bar.setAttribute("height", h); svg.appendChild(bar);
    [[d[1].toLocaleString("en-US"), 252 - h], [d[0], 282]].forEach(function (t) { var e = document.createElementNS(ns, "text"); e.setAttribute("x", x + 30); e.setAttribute("y", t[1]); e.setAttribute("text-anchor", "middle"); e.textContent = t[0]; svg.appendChild(e); });
  });
  document.getElementById("chart").appendChild(svg);
})();
</script>
<h2>남은 일</h2>
<div class="tabs" role="tablist"><button role="tab" aria-controls="tab-now" aria-selected="true">이번 달</button><button role="tab" aria-controls="tab-next">다음 달</button></div>
<div class="tab-pane active" id="tab-now" role="tabpanel"><p>옛 창고의 선반 126개를 9월 30일까지 치웁니다.</p></div>
<div class="tab-pane" id="tab-next" role="tabpanel"><p>새 창고에 자동 포장기 2대를 들입니다. 값은 한 대에 7,800만 원입니다.</p></div>
<details><summary>비용을 줄인 방법</summary><p>짐을 주말에 나누어 옮겨 화물차 삯을 18% 아꼈습니다.</p></details>
</main></div>
<div class="cookie-banner banner">이 사이트는 쿠키를 씁니다. <button>동의</button></div>
<footer><p>새벽상사 총무팀 · 이 페이지는 사내용입니다.</p></footer>
</body></html>`;
}

// ---- by hand ----------------------------------------------------------------------------------------------------

/** A PDF out of its objects, the first of which is the catalogue. */
export function handmade(objects: (string | Buffer)[], more = ""): Buffer {
  const parts = [Buffer.from("%PDF-1.4\n")];
  const size = () => parts.reduce((n, p) => n + p.length, 0);
  const places = objects.map((o, i) => {
    const at = size();
    parts.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o as string), Buffer.from("\nendobj\n"));
    return `${String(at).padStart(10, "0")} 00000 n \n`;
  });
  return Buffer.concat([...parts, Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.join("")}trailer<</Size ${objects.length + 1}/Root 1 0 R${more}>>\nstartxref\n${size()}\n%%EOF`)]);
}
