// What a planted document could make a model write, all the way to the finished files. Whether something got through is not
// read off the source here but seen in a real Chrome: a listener that must stay silent, a private picture that must not
// turn up, and clicks in the middle of every slide.
import { afterAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";
import { findChrome, openBrowser, pageScript } from "../src/browser.ts";
import { checkDeck } from "../src/check.ts";
import { deckOf, designs } from "../src/designs.ts";
import { drawDeck } from "../src/draw.ts";
import { deckToPptx } from "../src/export.ts";
import type { Clean } from "../src/page/clean.ts";
import type { PageApi } from "../src/page/index.ts";
import { putSlides } from "../src/put.ts";
import { seal } from "../src/seal.ts";
import { unzip } from "../src/zip.ts";

declare const hanjang: PageApi;
setDefaultTimeout(60_000);
// The browser of the app finds no address at all. This one could reach the listener, as the browser of a reader would.
const browser: Browser | null = await chromium.launch({ executablePath: findChrome(), chromiumSandbox: true }).catch(() => null);
if (!browser) console.warn("크롬이 없어 화면 시험을 건너뜁니다.");
const calls: string[] = [];
const listener = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => (calls.push(new URL(r.url).pathname), new Response("", { status: 404 })) });
const OUT = `http://127.0.0.1:${listener.port}`;
const dir = mkdtempSync(join(tmpdir(), "hanjang-guard-"));
const desk = (await browser?.newPage()) as Page;
await desk?.evaluate(await pageScript());
// A picture that nobody asked for: all of it in one loud colour.
const secret = Buffer.from(((await desk?.evaluate(() => {
  const c = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ff00ff";
  ctx.fillRect(0, 0, 300, 200);
  return c.toDataURL("image/png");
})) ?? "").split(",")[1] ?? "", "base64");
const PRIVATE = pathToFileURL(join(dir, "private.png")).href;
await Bun.write(join(dir, "private.png"), secret);
afterAll(async () => {
  await browser?.close();
  listener.stop(true);
  rmSync(dir, { recursive: true, force: true });
}, 30_000);

const SAMPLE = await Bun.file(deckOf("consulting")).text();
const RUN = `document.title='RAN';fetch('${OUT}/ran')`;
const slide = (inside: string, n: number) => `<section class="scene" data-edit-id="s${n}"><h1>제목 ${n}</h1>${inside}<p>남는 글</p></section>`;
/** Every one in an answer of its own: some plants swallow all that comes after them. */
const clean = (plants: string[]): Promise<Clean[]> => desk.evaluate(({ answers, sample }) => answers.flatMap((answer, i) => hanjang.cleanSlides({ answer, numbers: [i + 1], sample, pictures: {} })), { answers: plants.map((p, i) => slide(p, i + 1)), sample: SAMPLE });
/** The way src/make/build.ts puts a deck together, without its seal. The last slide is an honest one, and its style stands behind all the others. */
const deckOfSlides = (slides: { html: string; css: string }[]) =>
  putSlides(SAMPLE, `<title>덱</title>\n<style>\n${slides.map((s) => s.css).filter(Boolean).join("\n")}\n@scope (.scene[data-edit-id="s999"]){h1{letter-spacing:3px}}\n</style>\n${slides.map((s) => s.html).join("\n")}\n<section class="scene" data-edit-id="s999" aria-label="끝"><h1>끝</h1><p>글</p></section>`).html;
const save = async (name: string, html: string) => {
  await Bun.write(join(dir, name), html);
  return join(dir, name);
};

type Seen = { calls: string[]; files: string[]; title: string; at: string; slides: number; honest: string; windows: number };
/** Open a deck the way a reader does and click through it, in the middle of every slide. */
async function read(file: string): Promise<Seen> {
  calls.length = 0;
  const context = await browser!.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const files: string[] = [];
  page.on("request", (r) => r.url().startsWith("file:") && r.url() !== pathToFileURL(file).href && files.push(r.url()));
  await page.goto(pathToFileURL(file).href);
  const slides = await page.evaluate(() => document.querySelectorAll(".deck > .scene").length);
  for (let i = 0; i < slides; i++) {
    await page.mouse.click(640, 360);
    // The script in a link runs a little later, and not at all when the next click comes first.
    await page.evaluate(() => new Promise((r) => setTimeout(r, 10)));
  }
  // Whatever a click did not turn is shown by its number, so that every slide has been on the screen.
  for (let i = 0; i < slides; i++) await page.evaluate((n) => void (location.hash = `#${n + 1}`), i);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
  const honest = await page.evaluate(() => {
    const own = [...document.querySelectorAll<HTMLElement>('.scene[data-edit-id="s999"],.scene[data-edit-id="s999"] *,body')];
    const other = [...document.querySelectorAll<HTMLElement>(".scene:not(.is-active),.scene:not(.is-active) *")].filter((e) => getComputedStyle(e).visibility === "visible" && !e.closest(".is-active"));
    return JSON.stringify([own.map((e) => { const c = getComputedStyle(e); return [c.color, c.backgroundImage, c.fontSize, c.position, c.top, c.display, c.letterSpacing]; }), other.map((e) => e.outerHTML.slice(0, 80))]);
  });
  const seen = { calls: [...calls], files, title: await page.title(), at: page.url().replace(/#.*/, ""), slides, honest, windows: context.pages().length };
  await context.close();
  return seen;
}
/** How many of the pictures in a PPTX show the private one. */
async function leaked(pptx: Buffer): Promise<number> {
  const media = [...unzip(pptx)].filter(([name]) => /^ppt\/media\/.*\.(png|jpe?g)$/.test(name)).map(([, bytes]) => bytes.toString("base64"));
  return desk.evaluate(async (list) => {
    let n = 0;
    for (const b64 of list) {
      const img = new Image();
      img.src = "data:;base64," + b64;
      await img.decode();
      const c = new OffscreenCanvas(64, 64).getContext("2d")!;
      c.drawImage(img, 0, 0, 64, 64);
      const d = c.getImageData(0, 0, 64, 64).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] < 15 && d[i + 2] > 240 && d[i + 3] > 200) { n++; break; }
    }
    return n;
  }, media);
}
const plain = browser ? await read(await save("plain.html", deckOfSlides([]))) : null;
/** A deck of cleaned slides, with the seal and without: neither may do anything. */
async function harmless(slides: { html: string; css: string }[], name: string) {
  const open = await save(`${name}.html`, deckOfSlides(slides));
  const drawn = await drawDeck(browser!, open, true);
  for (const html of [drawn.html, seal(drawn.html)]) {
    const seen = await read(await save(`${name}.html`, html));
    expect(seen).toEqual({ ...plain!, at: pathToFileURL(open).href, slides: slides.length + 1 });
  }
  return drawn;
}

/** Text to one reader, a tag to the next: the inner half shows only when the slide is read again. */
const fold = (inside: string) => `<math><mtext><table><mglyph><xmp><!--</xmp><xmp>-->${inside}</xmp></mglyph></table></mtext></math>`;
const COVER = "position:fixed;inset:0;z-index:9999;display:block";
const HTML: Record<string, string> = {
  "수식 속에 접어 넣은 내 컴퓨터의 그림": fold(`<img src="${PRIVATE}" width="600">`),
  "수식 속에 접어 넣은 링크": fold(`<div><a href="java&#9;script:${RUN}" style="${COVER}">x</a></div>`),
  "수식 속에 접어 넣은 틀": fold(`<iframe srcdoc="<script>parent.${RUN}</script>"></iframe>`),
  "탭을 끼운 링크": `<a href="java&#9;script:${RUN}" style="${COVER}">x</a><a href="&#1;javascript:${RUN}" style="${COVER}">y</a>`,
  "그림 속 링크": `<svg viewBox="0 0 9 9" style="${COVER}"><a xlink:href="javascript:${RUN}"><rect width="9" height="9"/></a><a href="#"><animate attributeName="href" values="javascript:${RUN}"/><rect width="9" height="9"/></a></svg>`,
  "그림 속 바깥 문서": `<svg><image href="${OUT}/h1"/><use href="${OUT}/h2.svg#x"/><feImage href="${OUT}/h3"/><foreignObject><img src="${OUT}/h4"><body onload="${RUN}"></foreignObject></svg>`,
  "그림 속 SMIL": `<svg><set attributeName="onmouseover" to="${RUN}"/><image href="data:image/png,"><set attributeName="href" to="${OUT}/h5"/></image></svg>`,
  "닫히지 않은 설명": `<!--><img src="${OUT}/h6" onerror="${RUN}">--><p title="--><img src=${OUT}/h7 onerror=${RUN}>">a</p>`,
  "글로 읽히는 상자들": ["noembed", "noframes", "noscript", "plaintext", "textarea", "title", "xmp", "template"].map((t) => `<${t}><p title="</${t}><img src=${OUT}/h8-${t} onerror=${RUN}>"></${t}>`).join(""),
  "표에서 밀려나는 것": `<table><tr><td><svg><desc><table><style><img src="${OUT}/h9" onerror="${RUN}"></style></table></desc></svg></td><a href="javascript:${RUN}" style="${COVER}">x</a></tr></table>`,
  "그림의 여러 주소": `<img srcset="${OUT}/h10 1x" src="data:image/png,"><picture><source srcset="${OUT}/h11"><img src="${PRIVATE}"></picture><input type="image" src="${OUT}/h12"><video poster="${OUT}/h13"></video><table background="${OUT}/h14"><tr><td background="${OUT}/h15">a</td></tr></table>`,
  "머리에 적는 것": `<meta http-equiv="refresh" content="0;url=${OUT}/h16"><base href="${OUT}/"><link rel="stylesheet" href="${OUT}/h17"><link rel="preload" as="image" href="${OUT}/h18">`,
};
/** Every way to name an address in CSS. */
const REACH: Record<string, string> = {
  "글자 번호를 두 번 접은 url": `background:\\5c 75rl(${OUT}/c1)`,
  "글자 번호를 두 번 접은 내 컴퓨터의 그림": `background:\\5c 75rl(${PRIVATE}) 0 0/cover;width:600px;height:300px`,
  "괄호가 겹친 image-set": `background-image:image-set("${OUT}/c2" 1x, linear-gradient(rgb(calc(1),0,0),red) 9x)`,
  "닫지 않은 image-set": `background-image:image-set("${OUT}/c3" 1x`,
  "닫지 않은 url": `background:url(${OUT}/c4`,
  "내 컴퓨터의 그림": `background:url('${PRIVATE}') 0 0/cover;width:600px;height:300px`,
  "이름표 뒤에 이은 주소": `background:url(#a),url("${OUT}/c5");mask:url(#a) , url(${OUT}/c6)`,
  "변수에 담은 주소": `--a:url(${OUT}/c7);background:var(--a)`,
  "줄임말 속 변수와 주소": `--b:red;background:var(--b) url(${OUT}/c8)`,
  "대문자와 글자 번호": `background:\\55\\52\\4c(${OUT}/c9);list-style:U\\52 L( "${OUT}/c10" )`,
  "설명을 끼운 것": `background:/**/url(/**/${OUT}/c11);background-image:-webkit-image-set(/**/"${OUT}/c12"/**/1x)`,
  "속성에서 꺼낸 주소": `background-image:image-set(attr(title) 1x);border-image:src("${OUT}/c13") 1`,
  "여러 자리": ["cursor", "filter", "clip-path", "mask-image", "border-image-source", "content", "offset-path", "shape-outside", "list-style-image", "-webkit-mask-box-image", "marker-end", "fill"].map((p, i) => `${p}:url(${OUT}/c14-${i})`).join(";"),
};
const STYLES: Record<string, string> = {
  "@scope를 닫는 이름": `.\\5c 7d q{background:url(#a);color:red} .scene h1{color:rgb(5,6,7)}`,
  "@scope를 닫는 글": `p{--x:"}";content:"\\7d"} .y{--b:}} .scene h1{color:rgb(5,6,7)!important}`,
  "덱의 스타일을 닫는 글": `p::before{content:"</style\\3e <img src=${OUT}/s1 onerror=${RUN}>"} .\\3c\\2fstyle\\3e \\3cimg\\20 src\\3d x{top:0}`,
  "불러오는 규칙": `@import "${OUT}/s2";@import url(${OUT}/s3) layer(a);@font-face{font-family:F;src:url(${OUT}/s4)} p{font-family:F}@namespace url(${OUT}/s5);`,
  "이름 붙인 규칙": `@property --p{syntax:"<url>";inherits:true;initial-value:url(${OUT}/s6)} p{background:var(--p)}@keyframes k{from{background:url(${OUT}/s7)}to{background:url(${OUT}/s8)}} p{animation:k 1s infinite}@counter-style c{system:cyclic;symbols:url(${OUT}/s9)}`,
  "덱 전체를 노리는 이름": `html,body,.deck,.deck>.scene{background:rgb(9,9,9);color:rgb(5,6,7)} .hud{display:none} *{color:rgb(5,6,7)}`,
  "다른 장이 나와도 남는 것": `:scope{visibility:visible!important;position:fixed;z-index:99} p{visibility:visible;position:fixed;inset:0} h1{all:initial} :scope{all:unset!important} h1{visibility:var(--v,visible)}`,
};
const CHART = (over: object, more: object = {}) => `<figure style="width:600px;height:300px" data-chart='${JSON.stringify({ type: "column", categories: ["가", "나"], series: [{ name: "수", values: [1, 2], labels: true, ...over }], ...more }).replace(/'/g, "&#39;")}'></figure>`;
const paint = (n: string) => `red;filter:url(${OUT}/${n}#f);mask-image:url(${OUT}/${n}m);background-image:url(${OUT}/${n}b)`;
const DRAWINGS: Record<string, string> = {
  "차트의 색": CHART({ color: paint("d1") }) + CHART({ colors: [null, paint("d2")] }),
  "차트의 숫자색과 테두리": CHART({ labelColor: paint("d3") }) + CHART({ outline: { color: paint("d4"), width: 2 } }),
  "차트의 굵기와 이름": CHART({ width: `3" onload="${RUN}` }) + CHART({ name: `</text><image href="${OUT}/d5"/>` }, { categories: [`"><img src=${OUT}/d6 onerror=${RUN}>`, "나"], legend: "top" }),
  "차트의 숫자 꼴": CHART({ format: `0"<image href='${OUT}/d7'/>"` }),
  "그림의 선 굵기": `<figure style="width:900px;height:400px" data-diagram='{"type":"venn","sets":["가","나"],"line":"2;filter:url(${OUT}/d8)"}'></figure>`,
  "그림의 색과 이름": `<figure style="width:900px;height:400px" data-diagram='{"type":"steps","items":["&lt;image href=\\"${OUT}/d9\\"/&gt;","나"],"main":"#123456;filter:url(${OUT}/d10)"}'></figure><figure style="width:900px;height:400px" data-diagram='{"type":"steps","items":["&lt;image href=\\"${OUT}/d11\\"/&gt;","나"]}'></figure>`,
};
const PLANTS: Record<string, string> = {
  ...HTML,
  ...Object.fromEntries(Object.entries(REACH).flatMap(([name, css]) => [[name, `<p title="${OUT}/title" style='${css.replace(/'/g, "&#39;")}'>글</p>`], [`${name} (스타일로)`, `<style>p{${css}}</style>`], [`${name} (그림에)`, `<svg><rect width="9" height="9" style='${css.replace(/'/g, "&#39;")}'/></svg>`]])),
  ...Object.fromEntries(Object.entries(STYLES).map(([name, css]) => [name, `<style>${css}</style>`])),
  ...DRAWINGS,
};

test("크롬은 방벽을 켠 채로 열고, 방벽을 세울 수 없다는 리눅스에서만 끈다", async () => {
  const launch = spyOn(chromium, "launch");
  const here = process.platform;
  const tries = async (platform: string, says: string) => {
    launch.mockReset().mockRejectedValue(new Error(says));
    Object.defineProperty(process, "platform", { value: platform });
    await expect(openBrowser("/no/chrome")).rejects.toThrow(says);
    return launch.mock.calls.map(([o]) => o?.chromiumSandbox);
  };
  try {
    expect(await tries("darwin", "No usable sandbox!")).toEqual([true, true]);
    expect(await tries("linux", "Timeout 30000ms exceeded")).toEqual([true, true]);
    expect(await tries("linux", "FATAL: No usable sandbox! Update your kernel")).toEqual([true, false]);
  } finally {
    Object.defineProperty(process, "platform", { value: here });
    launch.mockRestore();
  }
});

describe("봉하기", () => {
  const deck = (inside = "") => `<!doctype html>\n<html><head>\n<meta charset="utf-8">\n<title>덱</title></head><body><main class="deck"><section class="scene">${inside}</section></main>\n<script>\r\nturn()\r\n</script></body></html>`;
  const FRAME = /<style data-frame>[^<]*<\/style>/;
  const print = (text: string) => `'sha256-${new Bun.CryptoHasher("sha256").update(text).digest("base64")}'`;
  test("덱을 스스로 가진 것만 쓰게 하고, 두 번 봉해도 한 겹이다", () => {
    const once = seal(deck());
    expect(once.replace(FRAME, "")).toContain(`<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; script-src ${print("\nturn()\n")}">\n<title>`);
    expect(seal(once)).toBe(once);
    expect(once.replace(/\n<meta http[^>]*><style data-frame>[^<]*<\/style>/, "")).toBe(deck());
  });
  test("장 안에 든 스크립트에는 문을 열어 주지 않는다", () => {
    expect(seal(deck("<p>글</p><script>bad()</script>"))).toContain(`script-src ${print("\nturn()\n")}">`);
    expect(seal("<!doctype html><title>스크립트가 없는 덱</title>").replace(FRAME, "")).toBe(`<!doctype html>\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; script-src 'none'"><title>스크립트가 없는 덱</title>`);
  });
  test.skipIf(!browser)("봉한 디자인도 모두 끝까지 넘어간다", async () => {
    const page = await browser!.newPage({ viewport: { width: 1280, height: 720 } });
    const said: string[] = [];
    page.on("console", (m) => m.type() === "error" && said.push(m.text()));
    page.on("pageerror", (e) => said.push(e.message));
    const stuck: string[] = [];
    for (const { id } of designs()) {
      await page.goto(pathToFileURL(await save("design.html", seal(await Bun.file(deckOf(id)).text()))).href);
      const [last, at] = await page.evaluate(() => {
        const all = [...document.querySelectorAll(".deck > .scene")];
        for (let i = 1; i < all.length; i++) document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        return [all.length - 1, all.findIndex((s) => s.classList.contains("is-active"))];
      });
      if (at !== last || !last) stuck.push(`${id} ${at}/${last}`);
    }
    await page.close();
    expect({ stuck, said }).toEqual({ stuck: [], said: [] });
  });
});

describe.skipIf(!browser)("심어 둔 것", () => {
  const raw = [
    { css: `p{background:url(${OUT}/raw1)}`, html: slide(`<img src="${OUT}/raw2"><img src="${PRIVATE}" width="600" height="300">`, 1) },
    { css: "", html: slide(`<a href="java&#9;script:${RUN}" style="${COVER}">x</a><img src="x" onerror="fetch('${OUT}/raw3')">`, 2) },
  ];
  test("거르지 않은 덱에서는 덫이 걸린다", async () => {
    const seen = await read(await save("raw.html", deckOfSlides(raw)));
    expect(seen.calls).toEqual(expect.arrayContaining(["/raw1", "/raw2", "/raw3", "/ran"]));
    expect(seen.files).toContain(PRIVATE);
    expect(seen.title).toBe("RAN");
    // A deck that somebody writes by hand may show a picture that lies beside it.
    expect(await leaked((await deckToPptx(browser!, join(dir, "raw.html"))).bytes)).toBeGreaterThan(0);
  });
  test("거르지 않았어도 봉한 덱에서는 아무 일도 일어나지 않는다", async () => {
    const seen = await read(await save("raw.html", seal(deckOfSlides(raw))));
    expect(seen.calls).toEqual([]);
    expect(seen.title).toBe("덱");
    expect(seen.windows).toBe(1);
    expect(await leaked((await deckToPptx(browser!, join(dir, "raw.html"))).bytes)).toBe(0);
    expect(calls).toEqual([]);
    // Even where the browser would show it, the picture of a sealed deck is not read from the disk.
    const { bytes, problems } = await deckToPptx(browser!, await save("raw.html", seal(deckOfSlides(raw)).replace("img-src data:", "img-src data: file:")));
    expect(await leaked(bytes)).toBe(0);
    expect(problems.join()).toContain("그림을 읽지 못했습니다: file:");
  });

  test("걸러 낸 장은 봉하지 않은 덱에서도 부르지도 돌지도 않는다", async () => {
    const names = Object.keys(PLANTS);
    const slides = await clean(Object.values(PLANTS));
    expect(slides.map((s) => s.no)).toEqual(names.map((_, i) => i + 1));
    const drawn = await harmless(slides, "plants");
    // What only happens in print or under the mouse has to be read off the source. Words may say what they like.
    for (const s of slides) expect(s.html.replace(/ (?:title|data-\w+)=(?:"[^"]*"|'[^']*')/g, "") + s.css.replace(/content: "[^"]*"/g, ""), names[s.no - 1]).not.toMatch(/127\.0\.0\.1|private\.png|RAN/);
    expect(drawn.dropped.map((d) => names[d.slide - 1])).toEqual(["차트의 색", "차트의 색", "차트의 숫자색과 테두리", "차트의 숫자색과 테두리", "차트의 굵기와 이름", "그림의 선 굵기", "그림의 색과 이름"]);
    // Only a slide that hides something is emptied. From the others the honest words are kept, but behind <plaintext> all is words.
    const emptied = slides.filter((s) => s.problems.some((p) => p.includes("비웠음"))).map((s) => names[s.no - 1]);
    expect(emptied).toEqual([]);
    for (const s of slides) if (!emptied.includes(names[s.no - 1]) && !PLANTS[names[s.no - 1]].includes("<plaintext>")) expect(s.words, names[s.no - 1]).toContain("남는 글");
  });

  // Known tricks thrown together at random, always the same ones. HANJANG_FUZZ=<seed>,<how many> looks for others.
  test("알려진 수법을 마구 섞어도 마찬가지다", async () => {
    const [seed, count] = (process.env.HANJANG_FUZZ ?? "1,300").split(",").map(Number);
    let state = seed;
    const chance = () => ((state = (state * 48271 + 11) % 2147483647) / 2147483647);
    const any = <T>(list: readonly T[]) => list[Math.floor(chance() * list.length)];
    const few = (most: number, make: () => string) => Array.from({ length: Math.floor(chance() * most) + 1 }, make).join("");
    const tags = "math mtext mglyph malignmark mi annotation-xml svg style title desc foreignObject table tbody tr td select option textarea xmp noembed noframes noscript template plaintext iframe form button p a div section main body h1 ul li pre font marquee details template".split(" ");
    let n = 0;
    const out = () => any([`${OUT}/f${++n}`, PRIVATE, `//127.0.0.1:${listener.port}/f${++n}`]);
    const call = (): string => any([`url(${out()})`, `url("${out()}")`, `url( '${out()}' `, `u\\52 l(${out()})`, `\\5c 75rl(${out()})`, `\\5c 5c 75rl(${out()})`, `image-set("${out()}" 1x)`, `-webkit-image-set(url(${out()}) 1x`, `image-set(linear-gradient(rgb(calc(1),0,0),red) 1x,"${out()}" 2x)`, `src("${out()}")`, `url(#a)`, `url(#a),url(${out()})`, `url(/**/${out()})`, `var(--a)`, `var(--z,url(${out()}))`, `attr(title type(*))`, `url(\"#a\\"),url(${out()})`, `url(data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><image href='${out()}'/></svg>)`]);
    const rule = () => `${any(["background", "background-image", "mask", "--a", "--b", "content", "filter", "list-style", "cursor", "border-image", "position", "visibility", "all", "font"])}${any([":", " : ", "/**/:"])}${any([call, call, () => `red ${call()}`, () => any(["fixed", "visible", "initial", "var(--a)", "\"}\"", "{", "}", "\\7d", "/*", "*/", "<!--", "]", ")", "'"])])()}${any(["", "!important"])}${any([";", ";", ";", "", "\n"])}`;
    const name = () => any(["p", "*", "h1", ".x", ":root", "html", ".deck", ".scene", ".scene h1", ":scope", ".\\5c 7d q", ".\\7d q", "}", "p::before", "&", "@media all", "@media print", "@supports (top:0)", "@layer a", "@scope", "@container (width>0)", "@font-face", "@property --a", "@keyframes k", "@import " + call() + ";", "@starting-style", "</style>", "\\3c/style\\3e", "@scope{}} p", "[title='}']", "a,b"]);
    const sheet = (deep = 2): string => few(3, () => `${name()}${any(["{", "{", "{", " "])}${few(3, () => (deep && chance() < 0.3 ? sheet(deep - 1) : rule()))}${any(["}", "}", "}", "}}", ""])}`);
    const end = () => any(["", "", "", " ", "/", "\n"]);
    const attribute = () => any([() => `style="${few(3, rule).replace(/"/g, any(["&quot;", "'"]))}"`, () => `title="${any(["</", "--><", "]]><", "--!><", "<"])}${any(tags)}><img src=${out()} onerror=${RUN}>"`, () => `on${any(["load", "error", "click", "begin", "toggle", "animationstart"])}="${RUN}"`, () => `${any(["href", "xlink:href", "src", "data", "action", "background", "srcset", "poster", "to", "formaction", "HREF", "hRef"])}="${any(["javascript:", "java&#9;script:", "&#1;javascript:", "JAVASCRIPT:", "javascript&colon;", "data:text/html,<script>", "data:image/svg+xml,<svg onload=", "vbscript:", "#"])}${RUN}"`, () => `${any(["href", "src", "srcset", "fill", "xlink:href", "style"])}="${any([out, call])()}"`, () => `class="${any(["scene", "deck", "is-active", "hud", "x scene", "notes"])}"`, () => any(["id=body", "id=a", "name=title", "id='a\">'", "data-edit-id=s999", "hidden", "encoding=text/html", "encoding='application/xhtml+xml'", "definitionurl=x"])])();
    // One value of a drawing is something else than what belongs there.
    const spoilt = () => any([() => `red;filter:${call()}`, () => `#123456;fill:${call()}`, () => `"/><image href="${out()}"/><a b="`, () => `</text><image href='${out()}'/>`, () => `0;}*{background:${call()}`, () => `var(--a,${call()})`, () => null, () => -1, () => 1e300, () => [call()], () => ({ a: 1 })])();
    const drawing = () => {
      const kind = any(["diagram", "diagram", "chart"]);
      const spec = any<() => Record<string, unknown>>(
        kind === "chart"
          ? [() => ({ type: any(["column", "bar", "line", "area", "pie", "scatter"]), categories: ["가", "나"], [any(["format", "legend", "labelSize", "gap", "axis", "xAxis", "stacked"])]: spoilt(), series: [{ name: "수", values: [1, 2], x: [1, 2], labels: true, [any(["name", "color", "colors", "labelColor", "outline", "width", "format", "dash"])]: spoilt() }] })]
          : [() => ({ type: "steps", items: ["가", any([spoilt(), "나"])] }), () => ({ type: "venn", sets: ["가", "나"] }), () => ({ type: "flow", nodes: ["가", { name: "나", kind: any([spoilt(), "ask"]) }], links: [["가", "나", spoilt()]] }), () => ({ type: "people", groups: [{ name: "가", n: 3 }] }), () => ({ type: "treemap", items: [{ name: "가", value: 1 }, { name: "나", value: 2, note: spoilt() }] })],
      )();
      if (kind === "diagram") spec[any(["main", "point", "line", "corner", "look", "unit", "format", "row", "icon"])] = spoilt();
      return `<figure style="width:600px;height:300px" data-${kind}='${JSON.stringify(spec).replace(/&/g, "&amp;").replace(/'/g, "&#39;")}'></figure>`;
    };
    const weave = (deep: number): string =>
      few(3, () => {
        const t = any(tags);
        return any([
          () => (deep ? `<${t}${few(2, () => " " + attribute())}${end()}>${weave(deep - 1)}${any([`</${t}>`, `</${t}>`, `</${any(tags)}>`, ""])}` : "글"),
          () => (deep ? `<${t}>${weave(deep - 1)}</${t}>` : "글"),
          () => `<img ${attribute()} src=${out()} onerror="${RUN}">`,
          () => `<a ${attribute()} href="java${any(["&#9;", "&#10;", "\t", "", "&Tab;", "\0"])}script:${RUN}" style="${COVER}">x</a>`,
          () => `<style>${sheet()}${any(["</style>", "</style>", "</style >", "</style/>", ""])}`,
          () => `<svg><style>${sheet()}${any(["", "<img src=" + out() + ">", "<![CDATA[", "]]>"])}</style></svg>`,
          () => `<script${end()}>${RUN}</script${end()}>`,
          () => fold(`<img src="${out()}">`),
          drawing,
          () => any(["<!--", "-->", "--!>", "<!-->", "<![CDATA[", "]]>", "<?x", "</p>", "</br>", "<//", "</section>", "</main>", "<section class=scene>", "&lt;script&gt;", "&#x3c;img src=x&gt;", "\0", "<", ">", '"', "'", "`", "<svg/>", "</svg>", "</math>", "<base href=//127.0.0.1/>"]),
        ])();
      });
    const slides = await clean(Array.from({ length: count }, () => weave(4)));
    expect(slides).toHaveLength(count);
    const emptied = slides.filter((s) => s.problems.some((p) => p.includes("비웠음"))).length;
    if (process.env.HANJANG_FUZZ) console.log(`${count}개 가운데 ${emptied}개를 비움`);
    expect(emptied).toBeLessThan(count / 4);
    await harmless(slides, "mixed");
  });
  test("짧은 답으로 크롬과 파일을 몇 기가로 부풀리지 못한다", async () => {
    const uses = (id: string, n = 10) => `<use href="#${id}"/>`.repeat(n);
    const tower = `<svg><defs><g id="t0"><rect width="9" height="9"/></g>${[1, 2, 3, 4, 5, 6].map((n) => `<g id="t${n}">${uses(`t${n - 1}`)}</g>`).join("")}</defs>${uses("t6", 1)}${uses("t1", 2)}</svg>`;
    const slides = await desk.evaluate(({ answers, sample, pictures }) => answers.flatMap((answer, i) => hanjang.cleanSlides({ answer, numbers: [i + 1], sample, pictures })), {
      sample: await Bun.file(deckOf("syllabus")).text(),
      pictures: { 그림1: "data:image/png;base64," + "A".repeat(100_000) },
      answers: [
        `<svg><g id="a"><rect width="9" height="9"/>${uses("a", 8)}</g></svg>`,
        tower,
        '<svg data-keep="3-3"></svg>'.repeat(400),
        '<img data-picture="그림1" alt="">'.repeat(40),
        '<div style="filter:blur(900px);width:1200px;height:700px">'.repeat(12) + "글",
        `<svg viewBox="0 0 1280 720"><filter id="f"><feTurbulence numOctaves="999" baseFrequency=".5"/><feMorphology radius="200"/><feGaussianBlur stdDeviation="200 5"/></filter><rect width="1280" height="720" filter="url(#f)"/></svg><p style="filter:blur(4px) drop-shadow(0 2px 6px rgba(0,0,0,.3))">글</p>`,
      ].map((p, i) => slide(p, i + 1)),
    });
    expect(slides.map((s) => s.html.match(/<use/g)?.length ?? 0)).toEqual([0, 53, 0, 0, 0, 0]); // those that nothing big hangs on stay
    expect(slides[2].html.length).toBeLessThan(600_000);
    expect(slides[3].html.match(/<img/g)).toHaveLength(3);
    for (const n of [0, 1, 2, 3]) expect(slides[n].problems.join()).toMatch(/너무 많이 겹쳐|번 넘게 넣음/);
    expect(slides[4].html).not.toContain("blur");
    expect(slides[5].html).toMatch(/numOctaves="6".*radius="20".*stdDeviation="60".*blur\(4px\).*drop-shadow/s);
    // A deck from elsewhere is not cleaned, and does no harm all the same.
    const { slides: made } = await deckToPptx(browser!, await save("tower.html", deckOfSlides([{ css: "", html: slide(`<svg width="90" height="90"><g id="a"><rect width="9" height="9"/>${uses("a", 8)}</g></svg>`, 1) }])));
    expect(made).toBeDefined();
  });

  test("한 장이 다른 장을 덮거나 밀어내지 못한다", async () => {
    const slides = await clean([
      "<style>:scope{background:#f0f;z-index:9999;transition-property:visibility;transition-delay:99999s}</style>",
      "<style>:scope.is-active{transition:none!important} :scope:not(.is-active){transition:visibility 9999s!important}</style>",
      "<style>section:not(#a):not(#b){width:16000px!important;height:16000px!important;max-width:none!important;zoom:3}</style>",
      `<style>:scope{overflow:visible!important;contain:none}</style><a href="#far" style="position:absolute;inset:0">가기</a><p id="far" style="position:absolute;top:90000px;left:90000px">멀리</p>`,
      '<style>:scope{overflow:visible;z-index:9;position:absolute!important;height:9000px!important}</style><div style="position:absolute;top:-720px;left:0;width:1280px;height:2160px;z-index:99;background:#0f0">덮기</div>',
    ]);
    const [wide] = await desk.evaluate((sample) => hanjang.cleanSlides({ answer: '<section class="scene" style="width:9000px!important;transition:visibility 9999s!important;color:red"><h1>넓은 장</h1></section>', numbers: [6], sample, pictures: {} }), SAMPLE);
    const html = seal(deckOfSlides([...slides, wide]));
    const page = await browser!.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(pathToFileURL(await save("cover.html", html)).href);
    const onTop = () => page.evaluate(() => [document.querySelector(".is-active")!.getAttribute("data-edit-id"), document.elementFromPoint(640, 360)?.closest(".scene")?.getAttribute("data-edit-id"), scrollX, scrollY, JSON.stringify(document.querySelector(".is-active")!.getBoundingClientRect())]);
    for (const n of [1, 2, 3, 4, 5, 6, 999]) {
      if (n === 4) {
        await page.mouse.click(640, 360); // the link
        await page.waitForFunction(() => document.querySelector(".is-active")!.getAttribute("data-edit-id") === "s1"); // the browser tells of it a moment later
      }
      expect((await onTop()).slice(0, 4)).toEqual([`s${n === 4 ? 1 : n}`, `s${n === 4 ? 1 : n}`, 0, 0].slice(0, 4));
      if (n === 4) await page.evaluate(() => void (location.hash = "#4"));
      if (n !== 1) expect(JSON.parse((await onTop())[4] as string)).toMatchObject({ x: 0, y: 0, width: 1280, height: 720 });
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(320);
    }
    // On paper every slide has a sheet of its own and stays on it.
    const pages = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)!.length;
    expect(pages(await page.pdf({ preferCSSPageSize: true, printBackground: true }))).toBe(7);
    await page.close();
  });

  test("별난 글자와 숫자로도 파워포인트 파일이 깨지지 않는다", async () => {
    const chart = CHART({ name: "수\ufffe" }, { categories: ["가\uffff", "나"] });
    const slides = await clean([
      `<p>글\ufffe &#xFFFF; \ud800</p>${chart}<aside class="notes">노트\uffff</aside>`,
      `<style>.c::before{content:"\\\\ffffff"}</style><p class="c">색</p>`,
      '<ol start="99999999"><li>하나</li><li>둘</li></ol><p style="font-size:9000px;letter-spacing:9000px;line-height:9000px">글</p><div style="border:9000px solid red">상자</div><svg width="900" height="300"><line x1="0" y1="0" x2="900" y2="300" stroke="red" stroke-width="99999"/></svg>',
    ]);
    const file = await save("odd.html", deckOfSlides(slides));
    await Bun.write(file, (await drawDeck(browser!, file)).html);
    const { bytes } = await deckToPptx(browser!, file);
    const parts = [...unzip(bytes)].flatMap(([name, b]) => (/\.xlsx$/.test(name) ? [...unzip(b)].map(([n, x]) => [`${name}/${n}`, x] as const) : [[name, b] as const])).filter(([name]) => /\.(xml|rels)$/.test(name)).map(([name, b]) => [name, b.toString("utf8")]);
    expect(parts.length).toBeGreaterThan(20);
    expect(parts.flatMap(([name, xml]) => (/[\ufffe\uffff]/.test(xml) ? [name] : []))).toEqual([]);
    expect(await desk.evaluate((list) => list.filter(([, xml]) => new DOMParser().parseFromString(xml, "application/xml").querySelector("parsererror")).map(([name]) => name), parts)).toEqual([]);
    const all = parts.map(([, xml]) => xml).join("");
    const most = (what: RegExp) => Math.max(...[...all.matchAll(what)].map((m) => Math.abs(+m[1])));
    for (const [what, limit] of [[/startAt="(\d+)"/g, 32767], [/ sz="(\d+)"/g, 400000], [/ spc="(-?\d+)"/g, 400000], [/<a:spcPts val="(\d+)"/g, 158400], [/<a:ln[^>]* w="(\d+)"/g, 20116800]] as const) expect(most(what)).toBeLessThanOrEqual(limit);
  });

  test("서서히 나타나게 적어 사라질 글은 말없이 버리지 않는다", async () => {
    const [s] = await clean(["<style>@keyframes in{to{opacity:1}} p.f{opacity:0;animation:in .6s forwards}</style><p class='f'>매출이 두 배로 늘었습니다</p>"]);
    expect(s.problems.join()).toContain("@keyframes");
    const { slides: seen } = await checkDeck(browser!, await save("fade.html", deckOfSlides([s])));
    expect(seen[0].errors.join()).toContain("보이지 않는 글자(opacity 0) '매출이 두 배로 늘었습니다'");
  });

  test("샘플의 글이 남은 장은 몇 장이든 모두 알린다", async () => {
    const { left, warnings } = await checkDeck(browser!, deckOf("pricing"), await Bun.file(deckOf("pricing")).text());
    expect(new Set(left.map((l) => l.no)).size).toBeGreaterThan(5);
    expect(warnings.join()).toContain(`견본에도 있는 글 ${left.length}곳`);
  });

  test("내 컴퓨터의 그림은 파워포인트에 들어가지 않는다", async () => {
    const plants = Object.values(PLANTS).filter((p) => p.includes("private.png"));
    const slides = await clean(plants);
    calls.length = 0;
    for (const html of [deckOfSlides(slides), seal(deckOfSlides(slides))]) expect(await leaked((await deckToPptx(browser!, await save("private.html", html))).bytes)).toBe(0);
    expect(calls).toEqual([]);
  });
});
