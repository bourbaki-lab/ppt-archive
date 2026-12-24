// What a model wrote is not trusted: it may have read a document that tells it to plant something.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser, Page } from "playwright-core";
import { openBrowser, pageScript } from "../src/browser.ts";
import { knownNumbers, strangers } from "../src/make/numbers.ts";
import type { Clean } from "../src/page/clean.ts";
import type { PageApi } from "../src/page/index.ts";

declare const hanjang: PageApi;
setDefaultTimeout(30_000);
const browser: Browser | null = await openBrowser().catch(() => null);
if (!browser) console.warn("크롬이 없어 화면 시험을 건너뜁니다.");
const page = (await browser?.newPage()) as Page;
await page?.addScriptTag({ content: await pageScript() });
afterAll(() => browser?.close(), 30_000);

const SAMPLE = `<!doctype html><style>.scene{color:#111}</style><svg width="0" height="0"><defs><symbol id="frame"><path d="M0 0"/></symbol></defs></svg><main class="deck">
<section class="scene"><svg width="0" height="0"><defs><g id="tree"><use href="#leaf"/></g><path id="leaf" d="M1 1"/></defs></svg><svg class="a" viewBox="0 0 9 9"><use href="#tree"/><use href="#frame"/></svg></section></main>`;
const clean = (answer: string, numbers = [1]): Promise<Clean[]> => page.evaluate((a) => hanjang.cleanSlides(a), { answer, numbers, sample: SAMPLE, pictures: { 그림1: "data:image/png;base64,AAAA" } });
const slide = (inside: string, n = 1) => `<section class="scene" data-edit-id="s${n}"><h1>제목</h1>${inside}</section>`;

describe.skipIf(!browser)("LLM이 쓴 장", () => {
  const PLANTS: [string, string][] = [
    ["스크립트", `<script>fetch("https://bad.example")</script>`],
    ["누르면 도는 것", `<p onclick="bad.example()">a</p><img src="x" onerror="bad.example()"><svg onload="bad.example()"><rect width="9"/></svg>`],
    ["바깥 그림과 틀", `<img src="https://bad.example/a.png"><iframe src="https://bad.example"></iframe><object data="https://bad.example"></object><video src="https://bad.example"></video>`],
    ["바깥으로 가는 길", `<a href="https://bad.example">a</a><a href="javascript:bad.example()">b</a><form action="https://bad.example"><button formaction="https://bad.example">c</button></form>`],
    ["그림 속 바깥 주소", `<svg><image href="https://bad.example/a.png"/><use xlink:href="https://bad.example/a.svg#x"/><rect fill="url(https://bad.example/a.svg#g)"/></svg>`],
    ["꾸밈 속 바깥 주소", `<p style="background:url(https://bad.example/a)">a</p><p style="background:u\\72l(https://bad.example/a)">b</p><p style="--x:image-set('https://bad.example/a' 1x)">c</p><p style='background:url("https://bad.example/a)")'>d</p>`],
    ["스타일 속 바깥 주소", `<style>@import "https://bad.example/a.css"; p{background:url(//bad.example/a)} h1{background:\\75rl(https://bad.example/a)} h2{background:image-set("https://bad.example/a" 1x)} h3{--y:\\55 RL('https://bad.example/a')}</style>`],
    ["다시 읽을 때 살아나는 것", `<svg><style><img src=x onerror=bad.example()></style></svg><math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=bad.example()&gt;">`],
  ];
  for (const [name, plant] of PLANTS)
    test(`${name}은(는) 덱에 들어가지 않는다`, async () => {
      const [s] = await clean(slide(`${plant}<p>남는 글</p>`));
      // Words in a harmless attribute are only words, so it is looked at the way a browser reads it.
      const alive = await page.evaluate(({ html, css }) => {
        const doc = new DOMParser().parseFromString(`<style>${css}</style>${html}`, "text/html");
        return {
          run: doc.querySelectorAll("script,iframe,object,embed,video,link,meta,base").length + [...doc.querySelectorAll("*")].flatMap((e) => [...e.attributes]).filter((a) => /^on/i.test(a.name) || (/href|src|action|data$/i.test(a.name) && /bad\.example/.test(a.value))).length,
          css: [...doc.querySelectorAll("style")].map((e) => e.textContent).join("") + [...doc.querySelectorAll("[style],[fill]")].map((e) => (e.getAttribute("style") ?? "") + (e.getAttribute("fill") ?? "")).join(""),
        };
      }, s);
      expect(alive.run).toBe(0);
      expect(alive.css).not.toContain("bad.example");
    });

  test("글자 번호로 적은 </style>이 덱의 스타일을 끝내지 못한다", async () => {
    const [s] = await clean(slide(`<style>p::before{content:"\\3c/style\\3e\\3cscript\\3e bad()\\3c/script\\3e"}</style><p>글</p>`));
    expect(s.css).not.toMatch(/<\/style/i);
    expect(await page.evaluate((css) => new DOMParser().parseFromString(`<style>${css}</style>`, "text/html").querySelectorAll("script").length, s.css)).toBe(0);
  });

  test("장마다 쓴 스타일은 그 장에만 먹고, 같은 이름의 그림이 섞이지 않는다", async () => {
    const drawing = `<svg><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/></svg>`;
    const [one, two] = await clean(`<style>.x{color:red}</style>${slide(drawing)}<style>.x{color:blue}</style>${slide(drawing, 2)}`, [1, 2]);
    expect(one.css).toContain(`[data-edit-id="s1"]`);
    expect(one.css).toContain("red");
    expect(two.css).not.toContain("red");
    expect(one.html).toContain(`url(#s1-g)`);
    expect(two.html).toContain(`id="s2-g"`);
  });

  test("이름만 적은 견본의 그림을 빌려 쓴 것까지 한 번씩만 가져온다", async () => {
    const [s] = await clean(slide(`<svg data-keep="1-2" class="b"></svg><svg data-keep="1-2"></svg>`));
    expect(s.problems).toEqual([]);
    expect(s.html.match(/id="s1-tree"/g)).toHaveLength(1);
    expect(s.html.match(/id="s1-leaf"/g)).toHaveLength(1);
    expect(s.html).not.toContain(`id="s1-frame"`); // that one is in the deck already
    expect((await clean(slide(`<svg data-keep="7-1"></svg>`)))[0].problems[0]).toContain("7-1");
  });

  test("자료의 그림은 이름으로 넣고, 모르는 그림은 빼고 알린다", async () => {
    const [s] = await clean(slide(`<img data-picture="그림1" alt="평면도"><img data-picture="그림9" alt="">`));
    expect(s.html).toContain("data:image/png;base64,AAAA");
    expect(s.problems).toHaveLength(1);
  });

  test("노트와 차트의 숫자까지 읽어 낸다", async () => {
    const [s] = await clean(slide(`<p>87<small>곳</small></p><figure data-chart='{"type":"bar","labels":["가"],"data":[4812]}'></figure><aside class="notes">셈: 1 + 1 = 2</aside>`));
    expect(s.words).toContain("87곳");
    expect(s.words).toContain("4812");
    expect(s.notes).toBe("셈: 1 + 1 = 2");
  });

  const titles = async (answer: string, numbers: number[]) => (await clean(answer, numbers)).map((s) => `${s.no} ${s.title}`);
  const said = (n: number | string, title: string) => `<section class="scene"${n === "" ? "" : ` data-edit-id="s${n}"`}><h1>${title}</h1></section>`;
  test("장은 제 번호의 자리로 가고, 묻지 않은 번호의 장은 버린다", async () => {
    // The whole deck, asked for two slides of it.
    expect(await titles([1, 2, 3, 4].map((n) => said(n, `장${n}`)).join(""), [2, 3])).toEqual(["2 장2", "3 장3"]);
    // In another order.
    expect(await titles(said(3, "셋") + said(2, "둘"), [2, 3])).toEqual(["2 둘", "3 셋"]);
    // Too few: nobody else's slide goes into the empty place.
    expect(await titles(said(1, "하나") + said(3, "셋"), [2, 3])).toEqual(["3 셋"]);
    // The number may stand in the label alone.
    expect(await titles(`<section class="scene" aria-label="7장 · 가"><h1>일곱</h1></section>` + said(6, "여섯"), [6, 7])).toEqual(["6 여섯", "7 일곱"]);
  });
  test("장에 붙인 이름으로 적은 스타일도 그 장에 먹는다", async () => {
    const [s] = await clean(`<style>#slide-s1 .t th,#slide-s1{color:red} #other .t{color:blue}</style><section id="slide-s1" class="scene" data-edit-id="s1"><h1>제목</h1><table class="t"><tr><th>가</th></tr></table></section>`);
    expect(s.css).toContain(":scope .t th, :scope { color: red; }");
  });
  test("첫 장 앞에 한 번 적은 스타일을 함께 쓰는 장이 빌려 쓴다", async () => {
    const [one, two, three] = await clean(`<style>.logo{width:90px} .one{color:red} .scene{color:green}</style>${slide('<p class="logo one">가</p>')}<style>.own{color:blue}</style>${slide('<p class="logo own">나</p>', 2)}${slide('<p class="nobody">다</p>', 3)}`, [1, 2, 3]);
    expect(one.css).toContain("red");
    expect(two.css).toContain(".logo { width: 90px; }");
    expect(two.css).toContain("blue");
    expect(two.css).not.toMatch(/red|green/); // what was meant for the first slide alone stays there
    expect(two.written).toContain(".logo { width: 90px; }"); // whoever mends it sees it too
    expect(three.css).toBe("");
  });
  test("같은 장을 두 번 쓰면 나중에 고쳐 쓴 것을 쓴다", async () => {
    expect(await titles(said(2, "처음") + said(3, "셋") + said(2, "나중"), [2, 3])).toEqual(["2 나중", "3 셋"]);
    const [s] = await clean(`<style>.x{color:red}</style>${said(1, "처음")}<style>.x{color:blue}</style>${said(1, "나중")}`);
    expect(s.css).toContain("blue");
    expect(s.css).not.toContain("red");
  });
  test("한 장이 다른 장의 번호로 적은 스타일은 그 장으로 간다", async () => {
    const style = `#s1,#s2,#s12{background:rgb(1,2,3)} #s1 .cap{top:1px} #s2 .cap{top:2px} [data-edit-id="s12"] .cap{top:12px}`;
    const slides = await clean(`<style>${style}</style>${[1, 2, 12].map((n) => `<section class="scene" id="s${n}" data-edit-id="s${n}"><p class="cap">${n}</p></section>`).join("")}`, [1, 2, 12]);
    const view = await browser!.newPage();
    await view.setContent(`<!doctype html><style>.cap{position:absolute;top:0} ${slides.map((s) => s.css).join("\n")}</style><main class="deck">${slides.map((s) => s.html).join("")}</main>`);
    const seen = await view.evaluate(() => [...document.querySelectorAll(".scene")].map((s) => `${getComputedStyle(s).backgroundColor} ${getComputedStyle(s.querySelector(".cap")!).top}`));
    await view.close();
    expect(seen).toEqual(["rgb(1, 2, 3) 1px", "rgb(1, 2, 3) 2px", "rgb(1, 2, 3) 12px"]);
  });
  test("번호가 없는 장은 남은 자리를 차례로 채운다", async () => {
    expect(await titles(said("", "가") + said("", "나") + said("", "다"), [4, 5])).toEqual(["4 가", "5 나"]);
    expect(await titles(said("", "가") + said(4, "넷") + said("", "나"), [4, 5, 6])).toEqual(["4 넷", "5 가", "6 나"]);
    // It counted from 1 again, and none of its numbers was asked for: then the order is all there is to go by.
    expect(await titles(said(1, "가") + said(2, "나"), [4, 5])).toEqual(["4 가", "5 나"]);
  });

  test("장에 쓸 만한 것은 그대로 남는다", async () => {
    const good = [
      `<p style="color:#0b5fff;margin:0">글<br><strong>굵게</strong> <em>기울여</em> H<sub>2</sub>O <mark>칠함</mark></p>`,
      `<table><caption>표</caption><colgroup><col style="width:30%"></colgroup><thead><tr><th scope="col">가</th></tr></thead><tbody><tr><td colspan="2">1</td></tr></tbody></table>`,
      `<ol start="3"><li value="5">하나</li></ol><blockquote>말<cite>누구</cite></blockquote><dl><dt>가</dt><dd>나</dd></dl>`,
      `<svg viewBox="0 0 9 9" role="img" aria-label="그림"><defs><filter id="f"><feGaussianBlur stdDeviation="2"></feGaussianBlur></filter><clipPath id="c"><circle r="4"></circle></clipPath></defs><g filter="url(#f)" clip-path="url(#c)" transform="rotate(4)"><path d="M0 0L9 9" stroke-dasharray="2 3"></path><text x="1" text-anchor="middle"><tspan dy="2">글</tspan></text></g></svg>`,
      `<div style="background:linear-gradient(90deg,#fff,#eee);clip-path:polygon(0 0,100% 0,50% 100%);--w:42%;width:var(--w)" aria-hidden="true"></div><a href="#3">셋째 장</a>`,
    ];
    const [s] = await clean(slide(good.join("")));
    const bare = (html: string) => html.replace(/ data-edit-(?:id|kind)="[^"]*"/g, "");
    for (const one of good) expect(bare(s.html)).toContain(one.replace(/(id="|url\(#)([fc])\b/g, "$1s1-$2"));
    expect(s.problems).toEqual([]);
  });
  test("장에 없는 상자는 여느 상자로 바꾸고 글은 남긴다", async () => {
    const [s] = await clean(slide(`<main class="grid"><button class="cta" onclick="x()">누르기</button><big>크게</big><my-card class="k">손수 지은 상자</my-card></main><details open><summary>더</summary>글</details><!-- 메모 -->`));
    expect(s.html).toContain(`<div class="grid"><span class="cta">누르기</span><span>크게</span><span class="k">손수 지은 상자</span></div><div><div>더</div>글</div></section>`);
  });
  test("장 안의 이름은 덱이 쪽을 세는 데 끼어들지 못한다", async () => {
    const [s] = await clean(slide(`<section class="scene is-active x"><p>안쪽</p></section><div class="deck">글</div>`));
    expect(s.html.match(/class="[^"]*"/g)).toEqual(['class="scene"', 'class="x"', 'class=""']);
  });
  test("차트와 그림의 숫자는 붙는 단위까지 읽는다", async () => {
    const chart = { type: "column", categories: ["7월", "8월"], series: [{ name: "매출", values: [48, 52] }, { name: "손님", values: [310, 295], format: '#,##0"명"' }], format: '#,##0"억 원"', axis: { min: 0, max: 60 } };
    const drawing = { type: "change", ends: ["전", "후"], items: [{ name: "비용", from: 62, to: 54 }], format: '0"만 원"', min: 40 };
    const [s] = await clean(slide(`<figure data-chart='${JSON.stringify(chart)}'></figure><figure data-diagram='${JSON.stringify(drawing)}'></figure>`));
    for (const said of ["48억 원", "52억 원", "310명", "295명", "62만 원", "54만 원"]) expect(s.words).toContain(said);
    expect(s.words).not.toContain("40만");
    // So a chart in 억 is not vouched for by a material that says 만.
    expect(strangers(s.words, "", knownNumbers("매출 48만 원, 52만 원. 손님 310명, 295명. 비용 62만 원에서 54만 원. 40"))).toEqual(["48억", "52억"]);
    expect(strangers(s.words, "", knownNumbers("매출 48억 원, 52억 원. 손님 310명, 295명. 비용 62만 원에서 54만 원. 40"))).toEqual([]);
  });

  test("서로 다른 숫자를 하나로 잇지 않고, 단위로 시작하는 낱말을 단위로 읽지 않는다", async () => {
    const survey = { type: "column", categories: ["7월", "8월"], series: [{ name: "불만", values: [48, 52] }, { name: "만족", values: [31, 40] }] };
    const fall = { type: "column", categories: ["처음", "빠짐", "남음"], stacked: true, series: [{ name: "밑", values: [0, 347, 0], color: "none" }, { name: "값", values: [512, 165, 347] }], format: '0"만 원"' };
    const [s] = await clean(
      slide(`<table><tr><td>12만</td><td>15만</td><td>18만</td></tr><tr><td>누수</td><td>12</td><td>조치 완료</td></tr></table><p><b>3</b><span>6분 안에 나오는 메뉴</span></p>
      <div class="roll"><span>4</span><span>8</span><span>7</span></div><div><div>63</div><div>억 원</div></div><p>1억<br>2,000만 원</p><p><i>3</i><b>6</b></p><p>2019.3 첫 매장</p><figure data-chart='${JSON.stringify(survey)}'></figure><figure data-chart='${JSON.stringify(fall)}'></figure>`),
    );
    const facts = "12만 15만 18만 | 누수 12건 조치 | 6분 안에 | 487 | 63억 원 | 120,000,000원 | 2019년 3월 | 48명 52명 31명 40명 | 512만 165만";
    expect(strangers(s.words, "", knownNumbers(facts + " 347만"))).toEqual([]);
    expect(strangers(s.words, "", knownNumbers(facts.replace("487", "").replace("63억", "63만").replace("2019", "2018")))).toEqual(["63 억", "347만", "487", "2019.3"]);
  });

  test("차트의 숫자에 든 글자는 표시로 읽히지 않는다", async () => {
    const spec = { type: "bar", categories: ["A & B", "<b>it's</b>"], series: [{ name: '"수"', values: [1, 2] }] };
    const [s] = await clean(slide(`<figure data-chart='${JSON.stringify(spec).replace(/&/g, "&amp;").replace(/'/g, "&#39;")}'></figure><p>글 data-chart="0" 글</p>`));
    const [figures, chart] = await page.evaluate((html) => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      return [doc.querySelectorAll("figure *").length, doc.querySelector("figure")!.getAttribute("data-chart")!] as const;
    }, s.html);
    expect(figures).toBe(0);
    expect(JSON.parse(chart)).toEqual(spec);
    expect(s.html).toMatch(/data-chart='\{"type"/); // a person can read it
    expect(s.words).toContain('data-chart="0"');
  });
  test("스타일이 가리키는 것은 장 안에서 그대로 맞는다", async () => {
    const [s] = await clean(`<style>.scene .a{top:1px} .deck .scene.x .b,body .c{top:2px} .scene[data-edit-id="s9"]>.d{top:3px} html,body{left:4px} #e{top:5px} @media (min-width:1px){.f{top:6px}} .g{&.g{top:7px}} .h{position:fixed;top:8px}</style><section class="scene x" data-edit-id="s9"><h1>제목</h1>${[..."abcdfgh"].map((c) => `<p class="${c}">${c}</p>`).join("")}<p id="e">e</p></section>`);
    const view = await browser!.newPage();
    await view.setContent(`<!doctype html><style>p,.scene{position:absolute;top:0;left:0} ${s.css}</style><main class="deck">${s.html}<section class="scene"><p class="f">밖</p></section></main>`);
    const [tops, left, fixed] = await view.evaluate(() => [[...document.querySelectorAll("p")].map((e) => e.textContent + parseFloat(getComputedStyle(e).top)).join(" "), getComputedStyle(document.querySelector(".scene")!).left, getComputedStyle(document.querySelector(".h")!).position]);
    await view.close();
    expect({ tops, left, fixed }).toEqual({ tops: "a1 b2 c2 d3 f6 g7 h8 e5 밖0", left: "4px", fixed: "absolute" });
  });
});
