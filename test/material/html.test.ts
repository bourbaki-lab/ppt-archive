import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser } from "playwright-core";
import { openBrowser } from "../../src/browser.ts";
import { readFile } from "../../src/material/index.ts";
import { readHtml } from "../../src/material/html.ts";

setDefaultTimeout(60_000);
const chrome = await openBrowser().catch(() => null);
const browser = chrome as Browser;
afterAll(() => chrome?.close());

const page = (body: string, head = "") => Buffer.from(`<!doctype html><html lang="ko"><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`);
const read = (body: string, head = "") => readHtml(page(body, head), browser);
/** Enough ordinary words that nobody takes the page for an empty one. */
const LONG = "<main><h1>지점별 실적</h1><p>올해 상반기에는 새로 문을 연 지점의 매출이 고르게 늘었고, 물류 창고를 옮기는 일도 큰 탈 없이 끝났다. 하반기에는 직원 교육과 매장 배치를 손보기로 했으며, 자세한 계획은 다음 달에 열리는 회의에서 정한다. 이 글은 그 회의에 앞서 지난 일을 간추린 것이다. 숫자는 모두 회계팀이 확인한 것이고, 의견은 각 지점이 낸 것이다.</p></main>";

describe.skipIf(!chrome)("HTML의 긴 글", () => {
  test("아주 긴 표는 머리를 두고 줄 끝에서 자르고, 뒤따르는 글로 이어 간다", async () => {
    const rows = Array.from({ length: 2600 }, (_, i) => `<tr>${Array.from({ length: 8 }, (_, c) => `<td>${100000 + i * 8 + c}원</td>`).join("")}</tr>`).join("");
    const { text, missed } = await read(`<h1>거래 내역</h1><table><tr>${[..."가나다라마바사아"].map((h) => `<th>${h}</th>`).join("")}</tr>${rows}</table><h2>결론</h2><p>영업이익은 777억 원이다.</p>`);
    expect(text).toContain("| 가 | 나 | 다 | 라 | 마 | 바 | 사 | 아 |");
    expect(text).toContain("## 결론\n\n영업이익은 777억 원이다.");
    const kept = text.split("\n").filter((l) => /^\| \d/.test(l));
    expect(kept.every((l) => l.split("|").length === 10)).toBe(true);
    expect([text.length > 150_000, text.length <= 200_000, missed]).toEqual([true, true, [`'거래 내역' 아래의 긴 표에서 뒤쪽 ${(2600 - kept.length).toLocaleString()}줄이 빠졌습니다. 모두 쓰려면 나누어 저장해 올려 주세요.`]]);
  });
  test("넣지 못한 뒷부분은 제목으로 알린다", async () => {
    const part = (name: string) => `<h2>${name}</h2>${`<p>${"매출이 고르게 늘었다. ".repeat(60)}</p>`.repeat(100)}`;
    const { text, missed } = await read(["서울", "부산", "대구", "광주", "대전"].map(part).join(""));
    expect(text.length).toBeLessThan(200_100);
    expect(missed.join()).toMatch(/글이 길어 앞에서부터 [\d,]+자까지만 읽었습니다\. 빠진 부분은 '광주', '대전'입니다\./);
  });
});

describe.skipIf(!chrome)("HTML의 속 페이지", () => {
  const inner = `<h2>틀 안 표</h2><table><tr><th>해</th><th>매출</th></tr><tr><td>2025</td><td>9,871억</td></tr></table>`;
  test.each([
    ["srcdoc", `<iframe srcdoc="${Bun.escapeHTML(inner)}"></iframe>`],
    ["data: 주소", `<iframe src="data:text/html;charset=utf-8,${encodeURIComponent(inner)}"></iframe>`],
    ["base64", `<iframe src="data:text/html;base64,${Buffer.from(inner).toString("base64")}"></iframe>`],
    ["sandbox", `<iframe sandbox="allow-scripts" srcdoc="${Bun.escapeHTML(inner)}"></iframe>`],
    ["나중에 부르는 틀", `<div style="height:5000px"></div><iframe loading="lazy" srcdoc="${Bun.escapeHTML(inner)}"></iframe>`],
    ["틀 안의 틀", `<iframe srcdoc="${Bun.escapeHTML(`<iframe srcdoc="${Bun.escapeHTML(inner)}"></iframe>`)}"></iframe>`],
  ])("%s", async (_, frame) => {
    const { text, missed } = await read(`${LONG}${frame}<p>끝</p>`);
    expect(text).toContain("## 틀 안 표\n\n| 해 | 매출 |\n| --- | --- |\n| 2025 | 9,871억 |\n\n끝");
    expect(missed).toEqual([]);
  });
  test("표의 칸에 든 틀도 읽는다", async () => expect((await read(`${LONG}<table><tr><th>지점</th><th>매출</th></tr><tr><td>서울</td><td><iframe srcdoc="<b>311억 원</b>"></iframe></td></tr></table>`)).text).toContain("| 서울 | 311억 원 |"));
  test("비어 있는 틀은 읽지 못했다고 한 번만 말한다", async () => {
    const { missed } = await read(`${LONG}<iframe src="https://example.com/report"></iframe><iframe src="data:text/html;base64,%%%"></iframe><iframe src="https://example.com/dot" width="1" height="1"></iframe>`);
    expect(missed).toEqual(["다른 페이지를 끼워 넣은 자리 2곳은 읽지 못했습니다. 그 내용도 쓰려면 브라우저에서 PDF로 저장해 올려 주세요."]);
  });
});

describe.skipIf(!chrome)("이름 때문에 버려지던 글", () => {
  const says = async (body: string, words: string[]) => {
    const { text } = await read(LONG + body);
    for (const w of words) expect(text).toContain(w);
    return text;
  };
  test("카드의 아랫줄", () => says(`<div class="card"><div class="card-body">매출 311억 원</div><div class="card-footer">전년보다 12% 늘었다</div><div class="footer">직원은 그대로</div></div>`, ["전년보다 12% 늘었다", "직원은 그대로"]));
  test("동의라는 이름의 절", () => says(`<section id="informed-consent"><h2>동의</h2><p>참가자 214명 가운데 198명이 동의서에 서명했다.</p></section><section id="gdpr"><p>과징금 위험은 연 매출의 4%</p><p>담당자를 두기로 했다.</p></section>`, ["참가자 214명 가운데 198명이 동의서에 서명했다", "과징금 위험은 연 매출의 4%", "담당자를 두기로 했다"]));
  test("숫자를 말하는 꼬리말", () => says(`<div class="footer">2025년 환율 1,380원을 적용했다</div><footer>전망은 연 3.2% 성장을 놓고 셈했다.</footer><footer>요금은 앞으로 3년 동안 그대로 둔다.</footer><footer>2019-2025년 통계청 자료를 썼다.</footer>`, ["2025년 환율 1,380원을 적용했다", "연 3.2% 성장", "앞으로 3년 동안", "2019-2025년"]));
  test("회사 소개만 있는 꼬리말과 쿠키 창은 여전히 버린다", async () => {
    const text = await says(`<div class="cookie-banner" style="position:fixed;bottom:0">쿠키를 써도 될까요? <button>모두 허용</button></div><footer><p>여울상회 | 서울시 강남구 테헤란로 12, 3층 (06236)</p><p>여울상회 분당점 13529 경기도 성남시 분당구 판교역로12번길 3</p><p>사업자등록번호 123-45-67890 고객센터 02-1234-5678 평일 09:00~18:00</p><p>© 2025 여울상회. 모든 권리 보유</p></footer>`, []);
    expect(text).not.toMatch(/쿠키|여울상회|고객센터/);
  });
  test("쿠키라는 이름이 붙은 큰 틀은 본문이다", () => says(`<div class="cookie-consent-page"><p>${"본문이 이어진다. ".repeat(300)}</p><button>확인</button></div>`, ["본문이 이어진다."]));
  test("펼치는 단추는 그 아래 글의 이름이다", async () => {
    const text = await says(
      `<button class="accordion">서울 지점</button><div class="panel" style="display:none">매출은 311억 원이다.</div>
       <button type="button" class="collapsible">부산 지점</button><div class="content" style="max-height:0;overflow:hidden"><p>매출은 205억 원이다.</p></div>
       <div class="accordion-header"><button aria-expanded="false">대구 지점</button></div><div class="collapse" style="display:none">매출은 98억 원이다.</div>
       <h2 class="accordion-header"><button>광주 지점</button></h2><div class="accordion-collapse" style="display:none">매출은 77억 원이다.</div>`,
      ["[탭: 서울 지점]\n\n매출은 311억 원이다.", "[탭: 부산 지점]\n\n매출은 205억 원이다.", "[탭: 대구 지점]\n\n매출은 98억 원이다.", "## 광주 지점"],
    );
    expect(text).toContain("## 광주 지점\n\n매출은 77억 원이다.");
  });
  test("숫자가 든 단추와, 이름마다 링크가 걸린 표", () =>
    says(`<button class="tile"><b>1,204명</b><span>방문</span></button><button>인쇄</button><div class="links"><table><tr><td><a href="#a">서울 본점</a></td><td><a href="#b">311억</a></td></tr><tr><td><a href="#c">부산</a></td><td><a href="#d">205억</a></td></tr></table></div>`, ["1,204명", "| 서울 본점 | 311억 |", "| 부산 | 205억 |"]));
  test("줄을 그어 지운 글은 지운 글로 적는다", async () => {
    const text = await says(`<p>가격은 <s>12,000원</s> 9,900원</p><p>정원 <del>30</del><del>명</del> <ins>25명</ins></p><p style="text-decoration:line-through">행사는 <b>3월 2일</b>에 연다.</p><ul><li style="text-decoration:line-through">창고 이전</li></ul>`, ["가격은 ~~12,000원~~ 9,900원", "정원 ~~30명~~ 25명", "~~행사는 3월 2일에 연다.~~", "- ~~창고 이전~~"]);
    expect(text).not.toMatch(/[\u0001-\u0003]/);
  });
});

describe.skipIf(!chrome)("상자로 만든 표", () => {
  const rows = [["지점", "9월", "10월", "11월"], ["강남", "120", "", "141"], ["분당", "", "88", "93"], ["일산", "", "", "57"]];
  const TABLE = "| 지점 | 9월 | 10월 | 11월 |\n| --- | --- | --- | --- |\n| 강남 | 120 |  | 141 |\n| 분당 |  | 88 | 93 |\n| 일산 |  |  | 57 |";
  const lines = (row: (cells: string) => string, cell = (t: string) => `<div>${t}</div>`) => rows.map((r) => row(r.map(cell).join(""))).join("");
  const cells = rows.flat().map((t) => `<div>${t}</div>`).join("");
  test.each([
    ["flex로 놓은 줄", ".r{display:flex}.r div{flex:1}", `<div>${lines((c) => `<div class="r">${c}</div>`)}</div>`],
    ["목록으로 만든 줄", ".r{display:flex}.r div{flex:1}", `<ul>${lines((c) => `<li class="r">${c}</li>`)}</ul>`],
    ["grid로 놓은 줄", ".r{display:grid;grid-template-columns:repeat(4,1fr)}", `<div>${lines((c) => `<div class="r">${c}</div>`)}</div>`],
    ["CSS 표", ".t{display:table}.r{display:table-row}.r div{display:table-cell}", `<div class="t">${lines((c) => `<div class="r">${c}</div>`)}</div>`],
    ["표라고 이름 붙인 상자", "", `<div role="table">${lines((c) => `<div role="row">${c}</div>`, (t) => `<div role="cell">${t}</div>`)}</div>`],
    ["줄 없이 칸만 늘어놓은 grid", ".g{display:grid;grid-template-columns:repeat(4,1fr)}", `<div class="g">${cells}</div>`],
    ["빈 칸을 아예 두지 않은 grid", ".g{display:grid;grid-template-columns:repeat(4,1fr)}", `<div class="g">${rows.flatMap((r, y) => r.flatMap((t, x) => (t ? [`<div style="grid-area:${y + 1}/${x + 1}">${t}</div>`] : []))).join("")}</div>`],
    ["닫힌 탭 안의 grid", ".g{display:grid;grid-template-columns:repeat(4,1fr)}.tab-pane{display:none}", `<div class="tab-pane"><div class="g">${cells}</div></div>`],
  ])("%s: 빈 칸이 제자리에 남는다", async (_, css, body) => {
    const { text, missed } = await read(LONG + body, `<style>${css}</style>`);
    expect(text).toContain(TABLE);
    expect(missed).toEqual([]);
  });
  test("여러 칸에 걸친 막대의 숫자는 한 번만 적는다", async () => {
    const { text } = await read(`${LONG}<div class="g">${["과제", "1월", "2월", "3월", "4월"].map((t) => `<b>${t}</b>`).join("")}<b style="grid-area:2/1">조사</b><i style="grid-area:2/2/auto/span 2">3.1억</i><b style="grid-area:3/1">공사</b><i style="grid-area:3/3/auto/span 3">5.4억</i></div>`, "<style>.g{display:grid;grid-template-columns:repeat(5,1fr)}</style>");
    expect(text).toContain("| 조사 | 3.1억 | 〃 |  |  |\n| 공사 |  | 5.4억 | 〃 | 〃 |");
  });
  test("빈 칸이 없는 카드는 표로 만들지 않고, 화면에 보이는 줄대로 적는다", async () => {
    const { text } = await read(`${LONG}<div class="g">${["매출 128억", "이익 19억", "직원 342명", "반품 3%", "재고 41일"].map((t) => `<div>${t}</div>`).join("")}</div>`, "<style>.g{display:grid;grid-template-columns:repeat(3,1fr)}</style>");
    expect(text).toContain("매출 128억 | 이익 19억 | 직원 342명\n반품 3% | 재고 41일");
    expect(text).not.toContain("| --- |");
  });
});

describe.skipIf(!chrome)("CSS가 적는 글자", () => {
  const css = (rules: string) => `<style>${rules}</style>`;
  const line = async (rules: string, body: string) => (await read(LONG + body, css(rules))).text.split("지난 일을 간추린 것이다.")[1].split("\n").slice(1).join("\n").trim();
  test("숫자 앞의 빼기표와 오르내림표", async () => {
    const rules = '.neg::before{content:"-"}.dn::before{content:"▼"}.up::before{content:"▲"}.loss::before{content:"("}.loss::after{content:")"}.pm::before{content:"±"}';
    expect(await line(rules, '<p>영업이익은 <b class="neg">320</b>억 원이다. 주가는 <b class="dn">3.2</b> 내렸고 환율은 <i class="up"></i>4.1 올랐다. 순손실 <b class="loss">87</b>, 오차 <b class="pm">2.7</b>%p.</p>')).toBe("영업이익은 -320억 원이다. 주가는 ▼3.2 내렸고 환율은 ▲4.1 올랐다. 순손실 (87), 오차 ±2.7%p.");
    expect(await line(rules, '<table><tr><th>지점</th><th>이익</th><th>주가</th></tr><tr><td>강남</td><td class="neg">320</td><td class="dn">3.2</td></tr></table>')).toContain("| 강남 | -320 | ▼3.2 |");
    expect(await line(".neg::before{content:'-'}", '<ul><li class="neg">320억</li><li>210억</li></ul>')).toBe("- -320억\n- 210억");
  });
  test("칸에 홀로 선 표시와 찍은 목록", async () => {
    expect(await line('.ok::before{content:"✓"}.no::before{content:"-"}', '<table><tr><th>기능</th><th>기본</th><th>고급</th></tr><tr><td>백업</td><td class="no"></td><td class="ok"></td></tr></table>')).toContain("| 백업 | - | ✓ |");
    expect(await line('li{list-style:none}.y::before{content:"☑ "}.n::before{content:"☐ "}', '<ul><li class="y">소화기 확인</li><li class="n">비상구 확인</li></ul>')).toBe("- ☑ 소화기 확인\n- ☐ 비상구 확인");
  });
  test("줄머리 점은 숫자의 빼기표가 되지 않는다", async () => {
    expect(await line('li{list-style:none}li::before{content:"-"}', "<ul><li>320억 매출</li><li>41일 재고</li></ul>")).toBe("- 320억 매출\n- 41일 재고");
    expect(await line('p.d::before{content:"- "}', '<div><p class="d">2025년 매출 320억</p><p class="d">2026년 매출 410억</p></div>')).not.toMatch(/- 20/);
  });
  test("번호는 센 값으로 적고, 규칙의 글자는 새어 나오지 않는다", async () => {
    const rules = 'body{counter-reset:a}h2{counter-increment:a;counter-reset:b}h2::before{content:"제" counter(a) "조 "}h3{counter-increment:b}h3::before{content:counter(a) "." counter(b,upper-roman) " "}';
    const text = await line(rules, "<h2>목적</h2><h3>범위</h3><h3>기간</h3><h2>계약 금액</h2>");
    expect(text).toBe("## 제1조 목적\n\n### 1.I 범위\n\n### 1.II 기간\n\n## 제2조 계약 금액");
  });
  test("동그라미 안의 번호와 표의 줄 번호는 뒤따르는 숫자에 붙지 않는다", async () => {
    const steps = "ol{list-style:none;counter-reset:s}li{counter-increment:s}li::before{content:counter(s);border-radius:50%;margin-right:8px}";
    const text = await line(steps, "<ol><li>서류를 낸다</li><li>3개월 안에 보완한다</li><li>50만 원을 입금한다</li></ol>");
    expect(text).toMatch(/2\.? 3개월 안에/);
    expect(text).toMatch(/3\.? 50만 원을/);
    expect(await line("body{counter-reset:h}h2{counter-increment:h}h2::before{content:counter(h) '.';margin-right:6px}", "<h2>2025년 매출 목표</h2><h2>30대 고객</h2>")).toBe("## 1. 2025년 매출 목표\n\n## 2. 30대 고객");
  });
  test("떨어져 선 줄표는 빼기표가 아니고, 붙어 선 줄표만 빼기표다", async () => {
    expect(await line('.d::before{content:"-";margin-right:6px}', '<p>모집 인원</p><p class="d">300명</p><p>교육비</p><p class="d">50만 원</p>')).toBe("모집 인원\n\n300명\n\n교육비\n\n50만 원");
    expect(await line('dd::before{content:"- "}', "<dl><dt>모집 인원</dt><dd>300명</dd></dl>")).not.toContain("-300");
    expect(await line('.v::before{content:"-";padding:0 6px}', '<p><b>참가비</b><span class="v">50,000원</span></p>')).toBe("참가비 50,000원");
    expect(await line('li{list-style:none}li::before{content:">"}', "<ul><li>300명 새로 채용</li><li>12곳 새로 열기</li></ul>")).toBe("- 300명 새로 채용\n- 12곳 새로 열기");
    expect(await line('.minus::before{content:"- "}', '<table><tr><th>지점</th><th>이익</th></tr><tr><td>강남</td><td class="minus">320</td></tr></table>')).toContain("| 강남 | - 320 |");
  });
  test("여닫는 제목의 +와 −는 숫자의 부호가 아니다", async () => {
    const rules = 'summary{list-style:none}summary::before{content:"+"}.q{display:flex;justify-content:space-between}.q::after{content:"+"}.c::after{content:"+"}';
    expect(await line(rules, '<details open><summary>2023년</summary><p>창업했다.</p></details><div class="q">2024</div><p>고객 <b class="c">1,200</b></p>')).toBe("**2023년**\n\n창업했다.\n\n2024\n\n고객 1,200+");
  });
  test("이름이 붙은 작은 화살표 그림", async () => {
    const arrow = '<svg width="12" height="12" role="img" aria-label="감소"><path d="M0 0h9l-4 9z"/></svg>';
    expect(await line("", `<table><tr><th>지점</th><th>주가</th></tr><tr><td>강남</td><td>${arrow}3.2%</td></tr></table>`)).toContain("| 강남 | 감소 3.2% |");
  });
  test("한 자리씩 굴리는 숫자는 한 수로 읽는다", async () => {
    const reel = [..."0123456789"].join("\\a ");
    const { text } = await read(`${LONG}<div class="n">${[..."12480"].map((d) => `<div>${d}</div>`).join("")}</div>`, css(`.n{display:flex}.n div{width:11px;height:24px;overflow:hidden}.n div::after{content:"${reel}";white-space:pre}`));
    expect(text).toMatch(/\n12480$/);
  });
});

describe.skipIf(!chrome)("위에 작게 단 글자", () => {
  test("주석 표시와 거듭제곱이 앞의 숫자에 붙지 않는다", async () => {
    const { text } = await read(`${LONG}<table><tr><th>해</th><th>이용자</th></tr>${[["2024", "51,077<sup>1)</sup>"], ["2025", "345<sup>2)</sup>"], ["2026<sup>p</sup>", "52,930<sup>3</sup>"]].map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table><p>오차 10<sup>-3</sup>, 세포 1.5×10<sup>6</sup>개, 표본 214<sup>*</sup>곳, 별마루<sup>TM</sup>의 1<sup>st</sup> 매장</p>`);
    expect(text).toContain("| 2024 | 51,077^1) |\n| 2025 | 345^2) |\n| 2026^p | 52,930^3 |");
    expect(text).toContain("오차 10^-3, 세포 1.5×10^6개, 표본 214^*곳, 별마루TM의 1st 매장");
  });
});

describe.skipIf(!chrome)("상자로 만든 표의 둘레", () => {
  const css = ".tr{display:flex}.tr>div,.k>div{flex:1}.k{display:flex}.box{position:relative;margin-top:40px}.unit{position:absolute;right:0;top:-22px}.g{display:grid;grid-template-columns:repeat(3,1fr)}";
  const tell = async (body: string) => (await read(LONG + body, `<style>${css}</style>`)).text.split("지난 일을 간추린 것이다.").at(-1)!;
  const rows = (list: string[][]) => list.map((r) => `<div class="tr">${r.map((c) => `<div>${c}</div>`).join("")}</div>`).join("");
  const TABLE = "| 지점 | 3월 | 4월 |\n| --- | --- | --- |\n| 서울 |  | 1,310 |\n| 부산 | 950 | 880 |";
  const list = [["지점", "3월", "4월"], ["서울", "", "1,310"], ["부산", "950", "880"]];
  test("모서리에 띄워 둔 단위는 표 앞에 남는다", async () => {
    expect(await tell(`<div class="box"><div><span class="unit">단위: 백만 원</span>${rows(list.slice(0, 1))}</div><div>${rows(list.slice(1))}</div></div>`)).toEndWith(`단위: 백만 원\n\n${TABLE}`);
    expect(await tell(`<div class="g box"><span class="unit">단위: 백만 원</span>${list.flat().map((c) => `<div>${c}</div>`).join("")}</div>`)).toEndWith(`단위: 백만 원\n\n${TABLE}`);
  });
  test("줄마다 띄워 둔 순위와 단추에 적힌 값도 남는다", async () => {
    const ranked = await tell([["서울", "", "320억"], ["부산", "김영현", "210억"]].map((r, i) => `<div class="tr" style="position:relative;padding-left:40px"><span style="position:absolute;left:0">${i + 1}위</span>${r.map((c) => `<div>${c}</div>`).join("")}</div>`).join(""));
    for (const said of ["1위", "2위", "320억", "210억"]) expect(ranked).toContain(said);
    const menu = await tell(`<div class="g">${[["아메리카노", "355ml", "4,500원"], ["라떼", "", "5,000원"]].map(([a, b, c]) => `<div>${a}</div><div>${b}</div><button>${c} 담기</button>`).join("")}</div>`);
    for (const said of ["4,500원", "5,000원"]) expect(menu).toContain(said);
  });
  test("표 위의 숫자 띠와 카드 줄은 아래 줄의 머리가 되지 않는다", async () => {
    const strip = await tell(`<div class="k"><div>매출 320억</div><div>이익 24억</div><div>직원 214명</div></div><div>${rows(list.map((r) => [r[0], r[1].replace("3월", "매출"), r[2].replace("4월", "이익")]))}</div>`);
    expect(strip).toContain("| 지점 | 매출 | 이익 |\n| --- |");
    expect(strip).toContain("매출 320억 | 이익 24억 | 직원 214명");
    const tile = (a: string, b: string) => `<div style="width:31%;flex:none"><div>${a}</div><div>${b}</div></div>`;
    const row = (inside: string) => `<div class="tr" style="justify-content:space-between">${inside}</div>`;
    expect(await tell(row(tile("서울", "24억") + tile("부산", "12억") + tile("대구", "8억")) + row(tile("광주", "5억") + tile("제주", "3억")))).not.toContain("| --- |");
  });
  test("닫힌 탭 안에서 칸을 합친 grid는 자리를 어림잡지 않는다", async () => {
    const text = await tell(`<style>.tab-pane{display:none}.g4{display:grid;grid-template-columns:repeat(4,1fr)}</style><div class="tab-pane"><div class="g4"><b>지점</b><b style="grid-column:span 2">매출</b><b>직원</b><i>서울</i><i style="grid-column:span 2">131억</i><i>44명</i><i>부산</i><i>85억</i><i>신규</i><i>25명</i></div></div>`);
    expect(text).not.toContain("| --- |");
    for (const said of ["131억", "44명", "85억", "25명"]) expect(text).toContain(said);
  });
  test("숨은 글에 든 반올림한 숫자도 숨은 숫자로 센다", async () => {
    const { missed } = await read(`${LONG}<div style="display:none">지난해 매출은 320억 원, 이익률 50%, 직원 190명이었다고 한다.</div>`);
    expect(missed.join()).toContain("숫자가 든 숨은 글 1곳");
  });
  test("줄을 맞추려고 조금 올린 숫자는 거듭제곱이 아니고, 막대의 반올림한 값은 되풀이하지 않는다", async () => {
    const text = await tell('<p>이용률 <b style="vertical-align:1px">12.5%</b>, 가입자 <b style="vertical-align:1px">1,234명</b>, 넓이 5m<span style="vertical-align:6px;font-size:10px">2</span></p><p>스마트공장 75.3%</p><div role="progressbar" aria-valuenow="75" aria-valuemax="100"></div>');
    expect(text).toContain("이용률 12.5%, 가입자 1,234명, 넓이 5m^2");
    expect(text).not.toMatch(/75%/);
  });
});

describe.skipIf(!chrome)("고르고 적어 넣은 것", () => {
  const says = async (body: string, words: string) => expect((await read(LONG + body)).text).toContain(words);
  test("찍은 칸과 고른 단추", async () => {
    await says('<table><tr><th>물음</th><th>예</th><th>아니오</th></tr><tr><td>헬멧을 썼다</td><td><input type="radio" name="a" checked></td><td><input type="radio" name="a"></td></tr></table>', "| 헬멧을 썼다 | ☑ | ☐ |");
    await says('<ul><li><label><input type="checkbox" checked> 소화기</label></li><li><label><input type="checkbox"> 비상구</label></li></ul>', "- ☑ 소화기\n- ☐ 비상구");
    await says('<p><span role="checkbox" aria-checked="true">환기</span> <span role="checkbox" aria-checked="false">소독</span></p>', "☑ 환기 ☐ 소독");
  });
  test("고른 값", async () => {
    await says("<p>기준 월 <select><option>2026년 9월</option><option selected>2026년 10월</option></select></p>", "기준 월 2026년 10월");
    await says('<table><tr><th>품목</th><th>납기</th></tr><tr><td>의자</td><td><select><option>3일</option><option selected>7일</option></select></td></tr></table>', "| 의자 | 7일 |");
  });
  test("막대의 값은 적되, 옆에 적힌 숫자를 되풀이하지 않는다", async () => {
    await says('<p>진행률 <progress value="62" max="100"></progress></p>', "진행률 62%");
    await says('<p>반영률 <progress value="0.4"></progress> 40%</p>', "\n반영률 40%");
    await says('<p>강도 <input type="range" min="0" max="10" value="7"></p>', "강도 7");
  });
  test("단추로 만든 사람 이름은 읽고, 시키는 단추와 태그는 읽지 않는다", async () => {
    const { text } = await read(`${LONG}<h2>기술본부</h2><button><b>하예준</b><span>팀장</span></button><div>${["서도연", "임가람", "길다온"].map((n) => `<button>${n}</button>`).join("")}</div><div><button>인쇄</button><button>주소 복사</button><button>PDF 저장</button></div><div>${["#빠른 배송", "#새 옷", "#할인"].map((n) => `<button>${n}</button>`).join("")}</div>`);
    expect(text).toMatch(/하예준 팀장[^]*서도연[^]*임가람[^]*길다온/);
    expect(text).not.toMatch(/인쇄|복사|저장|#빠른|#할인/);
  });
});

describe.skipIf(!chrome)("숨은 숫자와 움직이는 숫자", () => {
  const HOW = "필요하면 브라우저에서 모두 펼친 뒤 PDF로 저장해 올려 주세요.";
  test("숨긴 줄과 숨긴 글에 숫자가 있으면 그렇다고 말한다", async () => {
    const { text, missed } = await read(`${LONG}<table><tr><th>지점</th><th>매출</th></tr><tr><td>강남</td><td>120</td></tr><tr style="display:none"><td>일산</td><td>57</td></tr></table><h2>계약</h2><p style="display:none">계약금은 3억 4,500만원이다.</p>`);
    expect(text).not.toMatch(/일산|4,500/);
    expect(missed).toEqual([`표에서 숨긴 줄 1개는 뺐습니다. ${HOW}`, `숫자가 든 숨은 글 1곳('계약' 아래)은 뺐습니다. ${HOW}`]);
  });
  test("보이는 글에 이미 있는 숫자가 숨어 있을 때는 말하지 않는다", async () => {
    const { missed } = await read(`${LONG}<p>매출은 1,287억 원이다.</p><p style="display:none">매출 1,287억 원</p>`);
    expect(missed).toEqual([]);
  });
  test("누르면 열리는 글은 단추의 이름 아래에 적는다", async () => {
    const { text, missed } = await read(`${LONG}<button onclick="document.getElementById('more').style.display='block'">자세히 보기</button><p>안내는 아래에 있다.</p><p>끝</p><div id="more" style="display:none">참여한 사람은 1,287명이다.</div>`);
    expect(text).toContain("[탭: 자세히 보기]\n\n참여한 사람은 1,287명이다.");
    expect(missed).toEqual([]);
  });
  const climb = (ms: number) => `const go = () => { const from = performance.now(); const step = (now) => { const part = Math.min(1, (now - from) / ${ms}); n.textContent = Math.round(48210 * part).toLocaleString("en"); if (part < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); };`;
  test("화면에 들어와야 세기 시작하는 숫자는 끝까지 센 값을 읽는다", async () => {
    const { text, missed } = await read(`${LONG}<div style="height:3000px"></div><p>누적 이용자 <b id="n">0</b>명</p><script>${climb(900)} new IntersectionObserver((seen, eye) => { if (seen.some((s) => s.isIntersecting)) { eye.disconnect(); go(); } }).observe(n);</script>`);
    expect(text).toContain("누적 이용자 48,210명");
    expect(missed).toEqual([]);
  });
  test("5초 동안 올라가는 숫자도 끝 값을 읽는다", async () => expect((await read(`${LONG}<p>누적 이용자 <b id="n">0</b>명</p><script>${climb(5000)} go();</script>`)).text).toContain("누적 이용자 48,210명"));
  test("멈추지 않는 숫자는 읽은 때를 알리고, 오래 붙들지 않는다", async () => {
    const began = Date.now();
    const { missed } = await read(`${LONG}<h2>방문</h2><p>지금 <b id="n">1,000</b>명</p><p>시각 <i id="t">09:00:01</i></p><script>let i = 0; setInterval(() => { n.textContent = (1000 + ++i * 7 % 900).toLocaleString("en"); t.textContent = new Date().toTimeString().slice(0, 8); }, 40);</script>`);
    expect(missed).toHaveLength(1);
    expect(missed[0]).toMatch(/^'방문' 아래의 '1,\d+'은 숫자가 아직 바뀌는 중에 읽었습니다\. 끝 값과 다를 수 있으니 확인해 주세요\.$/);
    expect(Date.now() - began).toBeLessThan(15_000);
  });
  test("0에 머문 숫자는 페이지에 적힌 목표 값을 읽는다", async () => expect((await read(`${LONG}<p>이용자 <b data-target="48210">0</b>명, 사고 <b>0</b>건</p>`)).text).toContain("이용자 48210명, 사고 0건"));
});

describe.skipIf(!chrome)("다 읽지 못했을 때", () => {
  test("끝나지 않는 프로그램은 끄고 읽고, 그렇다고 말한다", async () => {
    const { text, missed } = await read(`${LONG}<p id="sum"></p><script>document.getElementById("sum").textContent = "매출 6,543억 원"; addEventListener("load", () => { for (;;); });</script>`);
    expect(text).toContain("지점별 실적");
    expect(missed).toEqual(["페이지 안의 프로그램이 멈추지 않아 끄고 읽었습니다. 프로그램이 채우는 글과 숫자는 빠졌을 수 있습니다. 브라우저에서 PDF로 저장해 올리면 보이는 대로 읽습니다."]);
  });
  test("그림은 앞의 150개만 가져오고, 그렇다고 말한다", async () => {
    const { pictures, missed } = await read(`${LONG}<div id="all"></div>`, `<script>addEventListener("DOMContentLoaded", () => { for (let n = 0; n < 155; n++) { const c = Object.assign(document.createElement("canvas"), { width: 200, height: 150 }), pen = c.getContext("2d"); pen.fillStyle = "hsl(" + n * 2.3 + " 60% 50%)"; pen.fillRect(0, 0, 200, 150); all.append(Object.assign(new Image(), { src: c.toDataURL() })); } })</script>`);
    expect([pictures.length, missed]).toEqual([150, ["그림이 많아 앞의 150개만 가져왔습니다."]]);
  });
  test("점이 아주 많은 차트는 앞부분만 옮기고, 그렇다고 말한다", async () => {
    const { text, missed } = await read(`${LONG}<div id="chart" style="width:400px;height:300px"></div>`, `<script>addEventListener("DOMContentLoaded", () => { window.Highcharts = { charts: [{ renderTo: chart, title: { textStr: "방문" }, xAxis: [{}], series: [{ name: "명", data: Array.from({ length: 1500 }, (_, i) => ({ x: i, y: i * 3 })) }] }] }; })</script>`);
    expect([text.includes("| 999 | 2997 |"), text.includes("| 1000 | 3000 |"), missed]).toEqual([true, false, ["점이 아주 많은 차트 1개는 앞의 1,000개까지만 옮겼습니다."]]);
  });
  test("그만두라고 하면 곧바로 그만둔다", async () => {
    const stop = new AbortController();
    const reading = readFile({ name: "끝없음.html", bytes: page(`${LONG}<script>for (;;);</script>`) }, browser, stop.signal);
    setTimeout(() => stop.abort(new Error("그만")), 700);
    const began = Date.now();
    await expect(reading).rejects.toThrow("그만");
    expect(Date.now() - began).toBeLessThan(3000);
  });
});
