import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import { blankDeck } from "../src/blank.ts";
import { findChrome, openBrowser } from "../src/browser.ts";
import { checkDeck } from "../src/check.ts";
import { luminance, rgbOf } from "../src/color.ts";
import { charts, deckOf, palettes } from "../src/designs.ts";
import { drawDeck } from "../src/draw.ts";
import { deckToPptx, flat, type Exported } from "../src/export.ts";
import { pptxToHtml } from "../src/import.ts";
import { get } from "../src/read/xml.ts";
import { recolorDeck } from "../src/recolor.ts";
import { deckHtml } from "../src/shell.ts";
import { unzip } from "../src/zip.ts";
import { likeness, shots } from "./tools/compare.ts";
import { packageProblems, slidesOf } from "./tools/package.ts";

// These need Chrome. Without it they are skipped, not passed.
setDefaultTimeout(20_000); // a busy machine is no failure
const browser: Browser | null = await openBrowser().catch(() => null);
if (!browser) console.warn("크롬이 없어 화면 시험을 건너뜁니다.");
const b = browser as Browser;
const dir = mkdtempSync(join(tmpdir(), "hanjang-test-"));
afterAll(async () => {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
}, 60_000);
const decks = join(import.meta.dir, "decks");

let made = 0;
/** A deck written for one test: the insides of its slides. */
async function deck(slides: string[], css = ""): Promise<string> {
  const file = join(dir, `t${++made}.html`);
  const body = slides.map((s, i) => `<section class="scene" aria-label="${i + 1}장" data-edit-id="s${i + 1}">${s}</section>`).join("\n");
  await Bun.write(file, deckHtml({ title: "시험", css: `.scene{background:#fff;color:#16181d;font:400 28px/1.5 "Apple SD Gothic Neo","Malgun Gothic",sans-serif;padding:60px 72px}${css}`, body }));
  return file;
}
const remarks = async (slides: string[], css?: string) => {
  const r = await checkDeck(b, await deck(slides, css));
  return { errors: [...r.errors, ...r.slides.flatMap((s) => s.errors)].join("\n"), warnings: [...r.warnings, ...r.slides.flatMap((s) => s.warnings)].join("\n") };
};
const svgOf = (exported: Exported) => exported.slides.flatMap((s) => flat(s.nodes));

describe.skipIf(!browser)("파워포인트로 갔다 와도 같은 화면이다", () => {
  const results = new Map<string, { exported: Exported; worst: number; missing: string[]; problems: string[] }>();
  const names = { probe: join(decks, "probe.html"), charts: join(decks, "charts.html"), "four-three": join(decks, "four-three.html"), diagrams: join(dir, "diagrams.html"), blank: join(dir, "blank.html"), chalkboard: deckOf("chalkboard"), finance: deckOf("finance") };
  beforeAll(async () => {
    await Bun.write(names.blank, blankDeck(palettes()[0].colors));
    // Every diagram of the guide, on light and on dark slides.
    const shown = charts().charts.filter((c) => c.diagram);
    const slides = shown.map((c, i) => `<section class="scene" aria-label="${i + 1}장"${i % 3 === 1 ? ' style="background:#10151f;color:#e8edf5;--fig-main:#6aa9ff;--fig-point:#ffb347"' : ""}><h2>${c.name}</h2><figure style="width:1130px;height:470px;margin:0;font-size:22px" aria-label="${c.name}" data-diagram='${JSON.stringify(c.diagram).replace(/'/g, "&#39;")}'></figure></section>`);
    await Bun.write(names.diagrams, deckHtml({ title: "인포그래픽", css: `.deck{--fig-main:#2f5da8;--fig-point:#d9480f}.scene{background:#fff;color:#16181d;font:400 24px/1.4 "Apple SD Gothic Neo","Malgun Gothic",sans-serif;padding:60px 72px}h2{margin:0 0 24px}`, body: slides.join("\n") }));
    await Promise.all([names.blank, names.diagrams].map(async (file) => Bun.write(file, (await drawDeck(b, file)).html)));
    await Promise.all(
      Object.entries(names).map(async ([name, file]) => {
        // This machine's own fonts: the shared ones are not here to be photographed.
        const exported = await deckToPptx(b, file, { fonts: "keep" });
        const back = await pptxToHtml(b, exported.bytes, name);
        const again = join(dir, `${name}-back.html`);
        await Bun.write(again, back.html);
        const [x, y] = await Promise.all([shots(b, file), shots(b, again)]);
        expect(y.png).toHaveLength(x.png.length);
        const page = await b.newPage();
        const scores: number[] = [];
        for (let i = 0; i < x.png.length; i++) scores.push((await likeness(page, x.png[i], y.png[i]))[0]);
        await page.close();
        results.set(name, { exported, worst: Math.min(...scores), missing: [...back.missing.keys()], problems: [...exported.problems, ...y.problems] });
      }),
    );
  }, 90_000);

  test.each(Object.keys(names))("%s", (name) => {
    const { exported, worst, missing, problems } = results.get(name)!;
    expect(problems).toEqual([]);
    expect(missing).toEqual([]);
    expect(packageProblems(exported.bytes)).toEqual([]);
    expect(worst).toBeGreaterThan(0.96);
  });
  test("인포그래픽은 사진이 되지 않는다", () => expect(results.get("diagrams")!.exported.tally).toMatchObject({ photos: [] }));
  test("차트는 엑셀 자료가 든 차트로, 표는 표로 들어간다", () => {
    const { exported } = results.get("blank")!;
    expect(exported.tally).toMatchObject({ charts: 1, tables: 1, notes: 1 });
    const files = [...unzip(exported.bytes).keys()];
    expect(files.some((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f))).toBe(true);
    expect(files.some((f) => /^ppt\/embeddings\/.+\.xlsx$/.test(f))).toBe(true);
  });
  test("장마다 제목 자리가 하나씩 있다", () => {
    for (const xml of slidesOf(results.get("blank")!.exported.bytes)) expect(JSON.stringify(xml).match(/"type":"title"/g)).toHaveLength(1);
  });
  test("4:3 덱은 4:3으로 저장된다", () => {
    const xml = unzip(results.get("four-three")!.exported.bytes).get("ppt/presentation.xml")!.toString();
    expect(xml).toMatch(/<p:sldSz cx="9144000" cy="6858000"/);
  });
});

describe.skipIf(!browser)("글과 도형", () => {
  test("제목을 보이지 않는 장은 이름표가 숨긴 제목이 되고, 돌아와도 화면에 나오지 않는다", async () => {
    const file = await deck(["<h2>보이는 제목</h2>", `<svg width="300" height="120"><circle cx="60" cy="60" r="40"/></svg>`, "<h2 aria-label='골목 간판'><svg width='300' height='120'><text y='80' font-size='60'>골</text><text x='90' y='80' font-size='60'>목</text></svg></h2>"]);
    await Bun.write(file, (await Bun.file(file).text()).replace('aria-label="2장"', 'aria-label="2장 · 불 켜진 창"'));
    const { bytes } = await deckToPptx(b, file);
    const titles = slidesOf(bytes).map((s) => JSON.stringify(s).match(/"type":"title"/g)?.length);
    expect(titles).toEqual([1, 1, 1]);
    expect(packageProblems(bytes)).toEqual([]);
    const { html } = await pptxToHtml(b, bytes, "x");
    expect([...html.matchAll(/<section class="scene"[^>]*aria-label="([^"]*)"/g)].map((m) => m[1])).toEqual(["1장 · 보이는 제목", "2장 · 불 켜진 창", "3장 · 골목 간판"]);
    expect(html).not.toContain(">불 켜진 창<");
    expect((await checkDeck(b, file)).slides.flatMap((s) => s.warnings).join()).not.toContain("제목이 없음");
  });
  test("그림의 설명은 대체 텍스트가 되고, 꾸밈은 장식으로 표시되고, 아무 말 없는 그림은 그대로 비워 둔다", async () => {
    const drawing = (attrs: string, inside = "") => `<svg ${attrs} width="200" height="90"><rect width="90" height="60" fill="#345"/><circle cx="150" cy="40" r="30" fill="#c43"/>${inside}</svg>`;
    const file = await deck(["<h2>가게 그림</h2>" +
      drawing('role="img" aria-label="문 닫힌 가게"') + drawing('aria-hidden="true"') + drawing("") + drawing("", "<title>지붕 둘</title>") +
      '<div role="img" aria-label="쌓은 메모 두 장" style="width:300px"><p style="width:80px;height:30px;background:#fd5"></p><p style="width:80px;height:30px;background:#5fd"></p></div>' +
      drawing('data-decor role="img" aria-label="간판"', '<text x="10" y="80" font-size="10" fill="#fff">국수</text>')]);
    const { bytes } = await deckToPptx(b, file);
    const about = get(slidesOf(bytes)[0], "cSld", "spTree")!.kids.flatMap((k) => {
      const nv = get(k.kids.find((q) => /^nv/.test(q.name)), "cNvPr");
      return nv ? [nv.attr.descr ?? (JSON.stringify(nv).includes("decorative") ? "(장식)" : k.name === "grpSp" ? "(말 없음)" : "글")] : [];
    });
    expect(about).toEqual(["글", "문 닫힌 가게", "(장식)", "(말 없음)", "지붕 둘", "쌓은 메모 두 장", "(장식)", "간판", "(장식)"]);
    expect(packageProblems(bytes)).toEqual([]);
    // Back in HTML the small sign still belongs to its picture, so the check passes over it.
    const again = file.replace(".html", "-again.html");
    await Bun.write(again, (await pptxToHtml(b, bytes, "x")).html);
    expect(await Bun.file(again).text()).toContain('role="img" aria-label="문 닫힌 가게"');
    expect((await checkDeck(b, again)).slides[0].errors).toEqual([]);
    expect((await checkDeck(b, file)).slides[0].warnings.join()).toContain("꾸밈 표시(aria-hidden)도 없는 그림 1개");
  });
  test("글은 글로 남는다: 굵기, 색, 줄바꿈, 고리", async () => {
    const e = await deckToPptx(b, await deck([`<h2>첫 줄<br>둘째 줄</h2><p>보통 <b style="color:#c62828">굵고 빨간</b> <a href="https://example.com/a">고리</a></p>`]));
    const texts = svgOf(e).filter((n) => n.k === "text");
    const runs = texts.flatMap((n) => (n.k === "text" ? n.paras.flatMap((p) => p.lines.flat()) : []));
    expect(texts).toHaveLength(2);
    expect(runs.find((r) => r.t.includes("굵고"))).toMatchObject({ bold: true, color: { hex: "C62828", a: 1 } });
    expect(runs.find((r) => r.t.includes("고리"))?.link).toBe("https://example.com/a");
    expect(texts[0].k === "text" && texts[0].paras[0].lines).toHaveLength(2);
  });
  test("파워포인트에 없는 효과는 사진이 되고, 글은 그래도 글이다", async () => {
    const e = await deckToPptx(b, await deck([`<h2>제목</h2><div style="filter:blur(3px);background:#ffd54f;width:400px;height:200px;margin-top:40px"></div><p style="mix-blend-mode:multiply">섞은 글</p>`]));
    expect(e.tally.photos.length).toBeGreaterThan(0);
    expect(JSON.stringify(e.slides)).toContain("섞은 글");
  });
  test("빛나거나 옮겨 놓은 낱말도 제 문장 안에 남는다", async () => {
    const e = await deckToPptx(b, await deck([`<h2>오늘 <span style="filter:drop-shadow(0 0 6px #ff0)">가장</span> <span style="position:relative;top:-4px;transform:rotate(3deg)">큰</span> 숫자</h2>`]));
    const titles = svgOf(e).filter((n) => n.k === "text");
    expect(titles).toHaveLength(1);
    expect(titles[0].k === "text" && titles[0].paras[0].lines.map((l) => l.map((r) => r.t).join(""))).toEqual(["오늘 가장 큰 숫자"]);
  });
  test("속이 빈 글자는 테두리만 있는 글로 가고, 돌아와도 같아 보인다", async () => {
    const slides = [`<h2 style="font-size:120px;color:transparent;-webkit-text-stroke:3px #c2185b">빈 제목</h2><svg width="900" height="200"><text x="20" y="150" font-size="140" fill="none" stroke="#0d5c8c" stroke-width="4">HOLLOW</text></svg>`];
    const file = await deck(slides);
    const e = await deckToPptx(b, file, { fonts: "keep" });
    const runs = svgOf(e).flatMap((n) => (n.k === "text" ? n.paras[0].lines[0] : []));
    expect(runs.map((r) => [r.t, r.color.a, r.outline?.c.hex])).toEqual([["빈 제목", 0, "C2185B"], ["HOLLOW", 0, "0D5C8C"]]);
    const again = file.replace(".html", "-again.html");
    await Bun.write(again, (await pptxToHtml(b, e.bytes, "x")).html);
    const [x, y] = await Promise.all([shots(b, file), shots(b, again)]);
    const page = await b.newPage();
    expect((await likeness(page, x.png[0], y.png[0]))[0]).toBeGreaterThan(0.96);
    await page.close();
    expect((await remarks(slides)).errors).toBe("");
  });
  test("사이를 띄운 끝 글자는 제 너비를 갖고, 여러 부호로 된 그림 글자도 쪼개지지 않는다", async () => {
    const p = (words: string, after = "") => `<p style="font-size:60px">${words}${after && `<small style="margin-left:14px;font-size:20px">${after}</small>`}</p>`;
    const e = await deckToPptx(b, await deck([p("19번", "/ 21번") + p("번") + p("좋아요👍🏽", "12")]), { fonts: "keep" });
    const [score, alone, liked] = svgOf(e).flatMap((n) => (n.k === "text" ? n.paras.map((q) => q.lines[0]) : []));
    expect(score.map((r) => r.t)).toEqual(["19", "번", "/ 21번"]);
    expect(score[1].w! - 14).toBeCloseTo(alone[0].w!, 1);
    expect(liked.map((r) => r.t)).toEqual(["좋아요", "👍🏽", "12"]);
  });
  test("넘기기 스크립트를 잃은 덱도, 긴 문서로 펼친 덱도, 제 스크립트를 쓰는 덱도 모든 장이 그대로 나온다", async () => {
    const whole = await deck(["<h2>하나</h2><p>첫 장</p>", "<h2>둘</h2><p>둘째 장</p>", "<h2>셋</h2><p>셋째 장</p>"]);
    const html = await Bun.file(whole).text();
    const bare = html.replace(/<script>[\s\S]*?<\/script>/, "");
    expect(bare.length).toBeLessThan(html.length);
    const own = `<script>document.body.classList.add("on");const f=()=>document.querySelectorAll(".scene").forEach((s,i)=>s.classList.toggle("is-active",i===(parseInt(location.hash.slice(1))||1)-1));addEventListener("hashchange",f);f()</script></body>`;
    const forms = { bare, long: bare.replace(/\.is-deck/g, ".never").replace(' is-active"', '"'), own: bare.replace(/\.is-deck/g, "body.on").replace("</body>", own) };
    const slides = async (file: string) => JSON.stringify((await deckToPptx(b, file)).slides);
    const expected = await slides(whole);
    for (const [name, text] of Object.entries(forms)) {
      const file = whole.replace(".html", `-${name}.html`);
      await Bun.write(file, text);
      expect(await slides(file)).toBe(expected);
    }
    // One that cannot be shown at all is named, by both commands, and the others still come out.
    const lost = whole.replace(".html", "-lost.html");
    await Bun.write(lost, html.replace("</style>", ".scene:nth-child(2){display:none!important}</style>"));
    const made = await deckToPptx(b, lost);
    expect(made.slides).toHaveLength(3);
    expect(made.problems.join()).toContain("2장을 화면에 띄우지 못함");
    expect((await checkDeck(b, lost)).errors.join()).toContain("2장을 화면에 띄우지 못함");
  });
  test("svg의 테두리와 바탕색도 그린다", async () => {
    const e = await deckToPptx(b, await deck([`<h2>제목</h2><svg width="300" height="120" style="border:3px solid #16181d;background:#ffd54f"><circle cx="60" cy="60" r="40"/></svg>`]));
    const box = svgOf(e).find((n) => n.k === "shape" && JSON.stringify(n.fill).includes("FFD54F"));
    expect(box).toBeDefined();
    expect(JSON.stringify(box)).toContain("16181D");
  });
  test("안쪽 svg와 symbol의 틀 밖은 잘리고, 넘쳐도 된다고 한 것은 그대로 간다", async () => {
    const dot = `<circle cx="0" cy="50" r="40" fill="#d33"/>`;
    const on = (inside: string) => `<h2>틀</h2><svg style="position:absolute;left:0;top:0" width="1280" height="720" viewBox="0 0 1280 720">${inside}</svg>`;
    const frame = `x="300" y="200" width="400" height="400"`;
    const symbol = (more = "") => `<symbol id="dot" viewBox="0 0 100 100"${more}>${dot}</symbol><use href="#dot" ${frame}/>`;
    const slides = [on(`<svg ${frame} viewBox="0 0 100 100">${dot}</svg>`), on(symbol()), on(`<svg ${frame} viewBox="0 0 100 100" overflow="visible">${dot}</svg>`), on(symbol(` overflow="visible"`))];
    const lefts = await Promise.all(slides.map(async (s) => Math.min(...svgOf(await deckToPptx(b, await deck([s]))).flatMap((n) => (n.k === "shape" ? [n.x] : [])))));
    for (const [i, x] of [300, 300, 140, 140].entries()) expect(lefts[i], `${i + 1}번째`).toBeCloseTo(x, 0);
  });
  test("svg 상자와 원 한가운데의 글은 그 도형의 글이 된다", async () => {
    const e = await deckToPptx(b, await deck([`<h2>제목</h2><svg width="700" height="200" font-size="24"><rect width="200" height="80" rx="16" fill="#dfe8fb"/><text x="100" y="48" text-anchor="middle">둥근 상자</text><circle cx="300" cy="40" r="40" fill="#ffd54f"/><text x="300" y="49" text-anchor="middle">7</text><rect x="400" width="200" height="80" fill="#e8f3e4"/><text x="410" y="30">구석에 적은 글</text></svg>`]));
    const kids = svgOf(e).filter((n) => n.k === "shape");
    const said = (n: (typeof kids)[number]) => n.text?.paras.flatMap((p) => p.lines.flat()).map((r) => r.t).join("");
    expect(kids.map((n) => [n.geom, said(n)])).toEqual([["roundRect", "둥근 상자"], ["ellipse", "7"], ["rect", undefined]]);
    expect(kids[0].r).toBeCloseTo(16);
    expect(svgOf(e).flatMap((n) => (n.k === "text" ? [n.name] : []))).toEqual(["제목", "구석에 적은 글"]);
  });
  test("빈 칸도 표의 글자 크기를 갖는다", async () => {
    const e = await deckToPptx(b, await deck([`<h2>제목</h2><table style="font-size:20px;border-collapse:collapse"><tr><td style="width:200px">찬 칸</td><td style="width:200px;text-align:right;font-weight:700;padding:4px 9px"></td></tr><tr><td>아래</td><td>칸</td></tr></table>`]), { fonts: "keep" });
    const table = svgOf(e).find((n) => n.k === "table");
    expect(table?.k === "table" && table.cells[1]).toMatchObject({ para: null, pad: { r: 9 }, blank: { align: "r", run: { size: 20, bold: true } } });
  });
  test("숨긴 장은 넘길 때 건너뛰고, 파워포인트에서도 숨긴 장이다", async () => {
    const file = await deck(["<h2>하나</h2>", "<h2>둘</h2>", "<h2>셋</h2>"]);
    await Bun.write(file, (await Bun.file(file).text()).replace('aria-label="2장"', 'aria-label="2장" data-hidden'));
    const page = await b.newPage();
    await page.goto("file://" + file);
    const at = () => page.evaluate(() => document.querySelector(".scene.is-active")!.getAttribute("aria-label"));
    const seen = [await at()];
    for (const key of ["ArrowRight", "ArrowLeft"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(80);
      seen.push(await at());
    }
    await page.close();
    expect(seen).toEqual(["1장", "3장", "1장"]);
    expect((await deckToPptx(b, file)).slides.map((s) => !!s.hidden)).toEqual([false, true, false]);
  });
  test("큰 숫자와 넓은 줄도 갔다 오면 같은 높이에 있다", async () => {
    const file = await deck([
      `<h2 style="position:absolute;left:60px;top:20px;margin:0;line-height:1">제목</h2>` +
        ["Avenir Next", "Georgia", "Apple SD Gothic Neo"].map((font, i) => `<p style='position:absolute;left:${40 + i * 400}px;top:120px;margin:0;font:700 180px/1 "${font}"'>38</p>`).join("") +
        [1, 1.2, 1.7].map((line, i) => `<p style="position:absolute;left:${40 + i * 400}px;top:420px;width:300px;margin:0;font-size:40px;line-height:${line}">두 줄로 쓴<br>글 ${i}</p>`).join(""),
    ]);
    const made = await deckToPptx(b, file, { fonts: "keep" });
    const again = join(dir, "height-back.html");
    await Bun.write(again, (await pptxToHtml(b, made.bytes, "높이")).html);
    const [x, y] = await Promise.all([shots(b, file), shots(b, again)]);
    const page = await b.newPage();
    // Where the ink of each of the six begins and ends, counted in rows.
    const ink = (png: Buffer) =>
      page.evaluate(async (url) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
        const g = c.getContext("2d")!;
        g.drawImage(img, 0, 0);
        const k = img.width / 1280;
        return [[100, 390], [400, 640]].flatMap(([t, b]) =>
          [0, 1, 2].flatMap((i) => {
            const { data, width, height } = g.getImageData((30 + i * 400) * k, t * k, 390 * k, (b - t) * k);
            const dark = Array.from({ length: height }, (_, r) => data.subarray(r * width * 4, (r + 1) * width * 4).some((v, q) => q % 4 === 0 && v < 128));
            return [dark.indexOf(true) / k, dark.lastIndexOf(true) / k];
          }),
        );
      }, "data:image/png;base64," + png.toString("base64"));
    const [was, now] = [await ink(x.png[0]), await ink(y.png[0])];
    await page.close();
    for (const [i, v] of was.entries()) expect(Math.abs(now[i] - v)).toBeLessThanOrEqual(1.5);
  });
  test("곧은 선에는 칠이 없다", async () => {
    const e = await deckToPptx(b, await deck([`<h2>제목</h2><svg width="300" height="120"><path d="M0 10L200 10" stroke="#0b5fff"/><path d="M0 40L200 40L100 90" stroke="#0b5fff"/></svg>`]));
    expect(svgOf(e).flatMap((n) => (n.k === "shape" ? [n.fill !== null] : []))).toEqual([false, true]);
  });
  test("덱의 주색이 테마의 첫 강조색이 되고, 어두운 덱은 바탕과 글자색도 어두운 덱의 것이다", async () => {
    const e = await deckToPptx(b, await deck([`<h2 style="color:#f4f4f4">제목이 여기 있다</h2><svg width="600" height="300">${"<circle cx='9' cy='9' r='2' fill='#f7e9c8'/>".repeat(40)}<rect y="60" width="600" height="200" fill="#0d7a5f"/></svg>`], ".scene{background:#161616}"));
    const files = unzip(e.bytes);
    const theme = files.get("ppt/theme/theme1.xml")!.toString();
    expect(theme).toContain('<a:accent1><a:srgbClr val="0D7A5F"/>');
    expect(theme).toContain('<a:dk1><a:srgbClr val="161616"/>');
    expect(files.get("ppt/slideMasters/slideMaster1.xml")!.toString()).toContain('bg1="dk1" tx1="lt1"');
  });
  test("덱의 svg 규칙이 차트를 두 번 그리게 하지 않는다", async () => {
    const file = await deck([`<h2>제목</h2><figure class="chart" aria-label="x" style="width:600px;height:300px" data-chart='{"type":"column","categories":["서울","부산"],"series":[{"name":"수","values":[1,2]}],"labels":true}'></figure>`], ".scene svg{position:absolute}.scene svg text{font-size:60px;fill:red}");
    await Bun.write(file, (await drawDeck(b, file)).html);
    const e = await deckToPptx(b, file);
    expect(svgOf(e).map((n) => n.k).sort()).toEqual(["chart", "text"]);
  });
  test("바깥 주소는 부르지 않고 알린다", async () => {
    const e = await deckToPptx(b, await deck([`<h2>제목</h2><img src="https://example.com/x.png" alt="바깥 그림">`]));
    expect(e.problems.join()).toContain("외부 요청");
  });
});

describe.skipIf(!browser)("검사기가 잡아내는 것", () => {
  const title = "<h2>제목</h2>";
  const at = (style: string, text: string) => `<p style="position:absolute;${style}">${text}</p>`;
  test("멀쩡한 덱은 통과한다", async () => expect((await remarks([title + "<p>읽기 좋은 본문이다</p>"])).errors).toBe(""));
  test.each([
    ["화면 밖", title + at("left:1200px;top:300px;white-space:nowrap", "오른쪽으로 길게 나가는 글"), "화면 밖으로 나간 글자"],
    ["잘린 글자", title + `<div style="width:200px;height:40px;overflow:hidden;white-space:nowrap">상자보다 훨씬 긴 글이 여기에 있다</div>`, "상자에 잘린 글자"],
    ["크기를 적지 않은 그림", title + `<img alt="상표" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1100' height='500'/%3E">`, "크기를 정하지 않은 그림 '상표'"],
    ["작은 글자", title + at("left:80px;top:300px;font-size:11px", "작은 글"), "너무 작은 글자"],
    ["<use>로 그린 작은 글자", title + `<svg aria-hidden="true" width="0" height="0"><defs><g id="u"><text y="20" font-size="11">이름표</text></g></defs></svg><svg role="img" aria-label="문" width="200" height="90"><use href="#u" x="40" y="40"/></svg>`, "너무 작은 글자"],
    ["CSS가 넣은 흐린 글자", title + `<style>.n::before{content:"7";color:#d4d4d4}</style><p class="n">단계</p>`, "글자가 바탕과 비슷함 1.5:1(3 이상) '7'"],
    ["흐린 글자", title + at("left:80px;top:300px;color:#c9c9c9", "흐린 글"), "글자가 바탕과 비슷함"],
    ["그림 위 글자", title + `<svg width="600" height="200" style="position:absolute;left:60px;top:280px"><rect width="600" height="200" fill="#222"/></svg>` + at("left:80px;top:300px;color:#333", "검은 바탕 위 글"), "글자가 바탕과 비슷함"],
    ["겹친 글자", title + at("left:80px;top:300px", "먼저 쓴 글") + at("left:90px;top:304px", "나중에 쓴 글"), "겹친 글자"],
    ["가려진 글자", title + at("left:80px;top:300px;white-space:nowrap", "막대가 이 줄의 마지막 글자를 덮는다") + `<svg role="img" aria-label="막대" width="400" height="200" style="position:absolute;left:360px;top:280px"><rect width="400" height="200" fill="#0d7a5f"/></svg>`, "가려진 글자 '막대가 이 줄의 마지막 글자를 덮는다': 위에 <rect>이 덮음"],
    ["표에 걸친 글자", title + `<table style="position:absolute;left:60px;top:200px;width:600px;border-collapse:collapse"><tr><td style="height:80px;border:2px solid #333">첫 줄</td></tr><tr><td style="height:80px;border:2px solid #333">둘째 줄</td></tr></table>` + at("left:80px;top:340px", "표 밑에 놓으려던 글"), "표에 걸친 글자 '표 밑에 놓으려던 글'"],
    ["상자에 걸친 글자", title + `<div style="position:absolute;left:60px;top:200px;width:600px;height:120px;background:#ffe9a8"></div>` + at("left:80px;top:306px", "상자 밑에 놓으려던 글"), "상자 가장자리에 걸친 글자"],
    ["칸을 넘친 글자", title + at("left:0;top:200px;width:600px;height:70px;background:#ffe08a;padding:0 40px;display:flex;align-items:center", `<span style="line-height:44px">띠 하나에 두 줄까지만 들어가는데 글을 길게 써서 석 줄이 되고 말았다. 그래서 위아래로 넘친다</span>`), "넘친 글자"],
    ["한 줄만 묻힌 글자", title + at("left:0;top:240px;width:600px;height:90px;background:#16181d", "") + at("left:40px;top:200px;width:500px;line-height:44px;color:#fff", "첫 줄은 흰 바탕에 얹혀서 보이지 않고 나머지 두 줄은 검은 띠 위에 있어서 잘 보이는 흰 글이다"), "글자가 바탕과 비슷함"],
    ["바깥 요청", title + `<img alt="x" src="https://example.com/x.png">`, "외부 요청"],
    ["그리지 않은 차트", title + `<figure class="chart" aria-label="x" style="width:600px;height:300px" data-chart='{"type":"column","categories":["가"],"series":[{"name":"수","values":[1]}]}'></figure>`, "차트가 아직 그려지지 않음"],
    ["틀린 차트", title + `<figure class="chart" aria-label="x" style="width:600px;height:300px" data-chart='{"type":"column","categories":["가"],"series":[{"name":"수","values":[1,2]}]}'></figure>`, "1장의 차트"],
    ["잘린 막대", title + `<figure class="chart" aria-label="x" style="width:600px;height:300px" data-chart='{"type":"column","categories":["가"],"series":[{"name":"수","values":[90]}],"axis":{"max":80}}'></figure>`, "axis.max 80에 걸려 잘림"],
  ])("%s", async (_, slide, expected) => expect((await remarks([slide])).errors).toContain(expected));
  test("쉼표 없는 큰 숫자를 알린다", async () => {
    const chart = (format: string, value: number) => title + `<figure class="chart" aria-label="x" style="width:600px;height:300px" data-chart='{"type":"column","categories":["가"],"format":"${format}","series":[{"name":"수","values":[${value}]}]}'></figure>`;
    expect((await remarks([chart("0", 3400)])).warnings).toContain("쉼표가 없음");
    expect((await remarks([chart("#,##0", 3400), chart("0", 340)])).warnings).not.toContain("쉼표가 없음");
  });
  test("똑같은 장, 겹친 이름표", async () => {
    const { errors } = await remarks([title, title + `<p data-edit-id="s1"></p>`]);
    expect(errors).toContain("앞 장과 똑같음");
    expect(errors).toContain("같은 이름표가 두 번");
  });
  test("바짝 붙인 단위와 기운 도장의 두 줄은 겹친 글자가 아니다", async () => {
    const tight = '<p style="font-size:90px"><span style="letter-spacing:-.09em">49,000</span><span style="font-size:40px">원</span></p>';
    const seal = (gap: number) => `<div style="position:relative;width:200px;height:120px;transform:rotate(-16deg)"><b style="position:absolute;left:20px;top:10px;font-size:34px">백 년 가게</b><i style="position:absolute;left:20px;top:${gap}px;font-size:18px">1926–2026</i></div>`;
    expect((await remarks([title + tight + seal(58)])).errors).toBe("");
    expect((await remarks([title + tight + seal(24)])).errors).toContain("겹친 글자 '백 년 가게' × '1926–2026'");
  });
  test("글 뒤에 깔린 그림도, 글자색과 같은 칸에 놓인 단추도 글자를 가리지 않는다", async () => {
    const behind = `<svg role="img" aria-label="막대" width="700" height="80" style="position:absolute;left:60px;top:280px"><rect width="700" height="80" fill="#cfe3dc"/></svg>` + at("left:80px;top:300px", "막대 위에 쓴 글");
    const button = `<div class="phone" style="position:absolute;left:80px;top:420px;width:400px;height:200px"><p style="background:#ff6b55;color:#1b2233;margin:40px;text-align:center">먹었어요</p></div>`;
    expect((await remarks([title + behind + button], ".phone{background:#1b2233!important}")).errors).toBe("");
  });
  test("제목 없음, 가상 자료, 마지막 줄 한 글자는 주의로 알린다", async () => {
    const { warnings } = await remarks([`<p style="width:392px">이 줄은 폭이 좁아서 마지막 글자만 아래 줄로 떨어진다요</p><p>가상 자료</p>`]);
    expect(warnings).toContain("제목이 없음");
    expect(warnings).toContain("가상 자료");
  });
  test("파워포인트에서 똑같아 보일 굵기만의 강조를 알린다", async () => {
    const said = async (weight: number, inner: string) => (await remarks([title + `<p style="font-weight:${weight}">바탕 글 가운데 <b style="${inner}">이 말</b>이 도드라진다</p>`])).warnings;
    expect(await said(600, "font-weight:800")).toContain("굵기만 다른 강조 600과 800: 파워포인트에서는 똑같아 보임 '이 말'");
    expect(await said(400, "font-weight:500")).toContain("굵기만 다른 강조");
    for (const [weight, inner] of [[400, "font-weight:700"], [600, "font-weight:800;color:#a02020"], [600, "font-weight:800;font-size:30px"], [700, "font-weight:700"]] as const) expect(await said(weight, inner)).not.toContain("굵기만");
  });
  test("차트의 선이 숫자를 지나가면 알린다", async () => {
    const spec = { type: "column", stacked: true, categories: ["가", "나", "다"], series: [{ name: "수", values: [40, 42, 41] }, { name: "평균", values: [21, 21, 21], line: true, labels: false }], labels: [1], legend: "none" };
    const file = await deck([title + `<figure class="chart" aria-label="x" style="width:600px;height:300px" data-chart='${JSON.stringify(spec)}'></figure>`]);
    await Bun.write(file, (await drawDeck(b, file)).html);
    expect((await checkDeck(b, file)).slides[0].warnings.join()).toContain("선이 숫자를 지나감 '42'");
  });
  test("안내서의 차트는 숨은 장에 있어도 모두 그려지고, 재어도 걸리는 것이 없다", async () => {
    const all = charts().charts.filter((c) => c.chart);
    const file = await deck(all.map((c) => `<h2>${c.name}</h2><figure class="chart" aria-label="x" style="width:1000px;height:480px" data-chart='${JSON.stringify(c.chart)}'></figure>`), ".is-deck .scene{display:none}.is-deck .scene.is-active{display:block}");
    const { html, drawn, errors } = await drawDeck(b, file);
    expect([drawn, errors]).toEqual([all.length, []]);
    await Bun.write(file, html);
    const seen = await checkDeck(b, file);
    expect([...seen.errors, ...seen.slides.flatMap((s) => s.errors)]).toEqual([]);
  }, 30_000);
  test("범례가 차트보다 길면 알린다", async () => {
    const spec = (name: string) => ({ type: "column", categories: ["가"], series: [1, 2, 3].map((n) => ({ name: `${name} ${n}`, values: [n] })) });
    const chart = (name: string) => `<figure class="chart" aria-label="x" style="width:600px;height:200px" data-chart='${JSON.stringify(spec(name))}'></figure>`;
    const file = await deck([title + chart("아주 길어서 한 줄에 다 들어가지 않는 이름") + chart("짧은 이름")]);
    expect((await checkDeck(b, file)).warnings.filter((w) => w.includes("범례가 차트 밖으로"))).toEqual(["1장의 차트(덱 전체에서 1번째): 범례가 차트 밖으로 나감. 이름을 줄이거나 차트를 넓히기"]);
  });
  test("막대 밑에 매단 이름표는 넘친 글자가 아니다", async () => {
    const bar = `<div style="position:absolute;left:80px;top:240px;width:120px;height:200px;background:#0b5fff"><span style="position:absolute;left:0;top:208px;white-space:nowrap">3월 손님</span></div>`;
    expect((await remarks([title + bar])).errors).toBe("");
  });
  test("장마다 글 말고 무엇을 보여 주는지 센다. 작은 표시와 꾸밈은 세지 않는다", async () => {
    const steps = `<figure style="margin:0;width:900px;height:300px" aria-label="두 단계" data-diagram='{"type":"steps","items":["하나","둘"]}'></figure>`;
    const chart = `<figure style="margin:0;width:500px;height:200px" aria-label="수" data-chart='{"type":"column","categories":["가","나"],"series":[{"name":"수","values":[1,2]}]}'></figure>`;
    const picture = (w: number, how: string) => `<svg width="${w}" height="${w}" ${how}><circle cx="50%" cy="50%" r="40%"/></svg>`;
    const file = await deck([title + "<p>글뿐이다</p>", title + steps + chart, title + "<table><tr><td>가</td><td>나</td></tr></table>", title + '<table style="width:900px"><tr><td style="height:120px">가</td><td>나</td></tr></table>', title + picture(400, 'role="img" aria-label="해"'), title + picture(400, 'aria-hidden="true"') + picture(60, 'role="img" aria-label="별"')]);
    expect((await checkDeck(b, file)).slides.map((s) => s.holds)).toEqual([[], ["세로 막대", "단계"], [], ["표"], ["그림"], []]);
  });
  test("그림의 일부라고 적은 글자는 건너뛴다", async () => expect((await remarks([title + `<p data-decor style="font-size:9px">간판</p>`])).errors).toBe(""));
});

describe.skipIf(!browser)("인포그래픽", () => {
  const figure = (spec: unknown, box = "width:1100px;height:420px", more = "") => `<figure style="margin:20px 0 0;${box}" aria-label="무엇이 무엇과 이어지는지"${more} data-diagram='${JSON.stringify(spec).replace(/'/g, "&#39;")}'></figure>`;
  const drawn = async (slides: string[], css?: string) => {
    const file = await deck(slides, css);
    const report = await drawDeck(b, file);
    await Bun.write(file, report.html);
    return { file, ...report };
  };
  const review = { type: "flow", nodes: [{ name: "초안" }, { name: "고칠 곳이 있나?", kind: "ask" }, { name: "내보낸다", kind: "end", on: true }], links: [["초안", "고칠 곳이 있나?"], ["고칠 곳이 있나?", "내보낸다", "없다"], ["고칠 곳이 있나?", "초안", "있다"]] };
  test("상자는 글을 품은 도형으로, 선은 두 상자에 묶인 연결선으로 간다", async () => {
    const { file } = await drawn(["<h2>검토</h2>" + figure(review)]);
    const { bytes, tally } = await deckToPptx(b, file);
    expect(tally.photos).toEqual([]);
    expect(packageProblems(bytes)).toEqual([]);
    const xml = unzip(bytes).get("ppt/slides/slide1.xml")!.toString();
    const names = new Map([...xml.matchAll(/<p:sp>.*?<\/p:sp>/gs)].map(([sp]) => [sp.match(/<p:cNvPr id="(\d+)"/)![1], [sp.match(/prst="(\w+)"/)?.[1], [...sp.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1]).join("").replace(/\s/g, "")].join(" ")]));
    const wires = [...xml.matchAll(/<p:cxnSp>.*?<\/p:cxnSp>/gs)].map(([w]) => [...w.matchAll(/<a:(?:st|end)Cxn id="(\d+)"/g)].map((m) => names.get(m[1])));
    expect(wires.map((w) => w.join(" → ")).sort()).toEqual(["diamond 고칠곳이있나? → roundRect 내보낸다", "diamond 고칠곳이있나? → roundRect 초안", "roundRect 초안 → diamond 고칠곳이있나?"]);
    // The whole drawing is one group, so that it can be moved and resized as one thing.
    expect(xml.match(/<p:grpSp>/g)).toHaveLength(1);
  });
  test("색과 모양은 덱을 따르고, 장마다 바꿀 수 있고, 어두운 장에서도 읽힌다", async () => {
    const steps = { type: "steps", items: ["하나", { name: "둘", on: true }, "셋"] };
    const { html } = await drawn(
      ["<h2>밝은 장</h2>" + figure(steps), "<h2>어두운 장</h2>" + figure(steps), "<h2>이 그림만</h2>" + figure({ ...steps, main: "#7a1fa2" })],
      ".deck{--fig-main:#14746e;--fig-point:#c2410c;--fig-look:solid;--fig-corner:0}.scene:nth-child(2){background:#10151f;color:#e8edf5;--fig-main:#6aa9ff;--fig-look:soft}",
    );
    const fills = html.split("<section").slice(1).map((s) => [...s.matchAll(/data-node="[^"]+"[^>]*?fill:(#\w+)/g)].map((m) => m[1]));
    expect(fills[0]).toEqual(["#14746e", "#c2410c", "#14746e"]);
    expect(fills[2]).toEqual(["#7a1fa2", "#c2410c", "#7a1fa2"]);
    expect(fills[1][0]).not.toBe("#6aa9ff"); // soft on a dark ground: a dark tint of it
    const file = join(dir, "dressed.html");
    await Bun.write(file, html);
    expect((await checkDeck(b, file)).slides.flatMap((s) => s.errors)).toEqual([]);
  });
  test("바탕은 화면에서 잰다: 모눈, 번진 색, 밑에 깔린 종이 위에서도 읽히고, 그린 뒤에는 고칠 것이 없다", async () => {
    const steps = figure({ type: "steps", items: ["하나", { name: "둘", on: true }, "셋"] }, "position:absolute;left:90px;top:200px;width:1100px;height:400px");
    const sheet = (css: string) => `<div style="position:absolute;left:60px;top:170px;width:1160px;height:470px;${css}"></div>`;
    const { file, html } = await drawn(
      ["<h2>모눈</h2>" + sheet("background-image:linear-gradient(#c9d6e8 1px,transparent 1px),linear-gradient(90deg,#c9d6e8 1px,transparent 1px);background-size:24px 24px") + steps, "<h2>번진 색</h2>" + sheet("background:linear-gradient(90deg,#0b1f4a,#16356f)") + steps, "<h2>깔린 종이</h2>" + sheet("background:#14161a") + steps],
      ".deck{--fig-main:currentColor;--fig-point:#c2410c}",
    );
    const boxes = html.split("<section").slice(1).map((s) => [...s.matchAll(/data-node="[^"]+"[^>]*?fill:(#\w+)/g)].map((m) => luminance(rgbOf(m[1]))));
    // The ink of the deck is black. A soft tint of it is light on paper; on the dark sheets the ink turns white and its tint is dark.
    expect(Math.min(boxes[0][0], boxes[0][2])).toBeGreaterThan(0.6);
    expect(Math.max(boxes[1][0], boxes[2][0])).toBeLessThan(0.15);
    const seen = await checkDeck(b, file);
    expect([...seen.errors, ...seen.slides.flatMap((s) => s.errors)]).toEqual([]);
  });
  test("차트와 섞여 있어도 저마다 제 그림을 갖고, 고친 것만 새로 그린다", async () => {
    const chart = `<figure class="chart" aria-label="손님 수" style="width:500px;height:240px" data-chart='{"type":"column","categories":["가","나"],"series":[{"name":"수","values":[1,2]}]}'></figure>`;
    const cycle = (last: string) => figure({ type: "cycle", items: ["계획", "실행", last] }, "width:560px;height:300px");
    const { file, drawn: n, diagrams, changed } = await drawn(["<h2>섞은 장</h2>" + cycle("점검") + chart, "<h2>다음 장</h2>" + figure(review)]);
    expect([n, diagrams, changed]).toEqual([3, 2, 3]);
    expect((await drawDeck(b, file)).changed).toBe(0);
    await Bun.write(file, (await Bun.file(file).text()).replace('"점검"]', '"다시 보기"]'));
    expect((await checkDeck(b, file)).errors.join()).toContain("1장의 인포그래픽이 적은 내용과 다름");
    const again = await drawDeck(b, file);
    expect(again.changed).toBe(1);
    expect(again.html.match(/<svg[^>]*data-(?:chart|diagram)-key/g)).toHaveLength(3);
    const order = [...again.html.matchAll(/data-(chart|diagram)-key/g)].map((m) => m[1]);
    expect(order).toEqual(["diagram", "chart", "diagram"]);
    expect(again.html).toContain(">다시 보기<");
  });
  test("검사기가 그리지 않은 것, 틀린 것, 말 없는 것, 넘친 것을 알린다", async () => {
    const { errors, warnings } = await remarks([
      "<h2>아직</h2>" + figure(review),
      "<h2>틀림</h2>" + figure({ type: "steps", items: ["하나"] }),
      "<h2>말 없음</h2>" + figure(review).replace(/ aria-label="[^"]*"/, ""),
      "<h2>넘침</h2>" + figure({ type: "steps", items: Array.from({ length: 8 }, (_, i) => `아주 길게 늘어놓은 단계 ${i + 1}`) }, "width:420px;height:130px"),
    ]);
    expect(errors).toContain("1장의 인포그래픽이 아직 그려지지 않음");
    expect(errors).toContain("단계의 items가 1개뿐입니다. 2개부터 그립니다.");
    expect(errors).toContain("4장의 인포그래픽: 글이 칸에 넘침");
    expect(warnings).toContain("설명(aria-label)이 없는 인포그래픽");
  });
  test("밑에 깐 색을 재어, 그 위에서 읽히는 색으로 그린다", async () => {
    const panel = (color: string) => `<div style="position:absolute;left:40px;top:150px;width:1200px;height:500px;background:${color}"></div>`;
    const { file } = await drawn(["#1f3d2b", "#ffd500", "#b8532c", "#e9e2d0"].map((c, i) => `<h2>판 ${i + 1}</h2>` + panel(c) + figure(review, "position:absolute;left:72px;top:190px;width:1136px;height:420px")), ".deck{--fig-main:#14746e;--fig-point:#c2410c}");
    const seen = await checkDeck(b, file);
    expect([...seen.errors, ...seen.slides.flatMap((s) => s.errors)]).toEqual([]);
  });
  test("글자 크기는 적은 대로 두고, 적지 않으면 칸에 맞춰 키운다", async () => {
    const steps = { type: "steps", items: ["신청", { name: "심사", on: true }, "지급"] };
    const box = "width:1100px;height:420px";
    const { html } = await drawn(["<h2>저절로</h2>" + figure(steps), "<h2>적은 대로</h2>" + figure(steps, box + ";font-size:20px"), "<h2>덱이 정한 대로</h2>" + figure(steps, box, ' class="small"')], ".small{font-size:20px}");
    const sizes = [...html.matchAll(/data-diagram-key.*?<\/svg>/gs)].map(([svg]) => Math.max(...[...svg.matchAll(/font-size[=:]"?([\d.]+)/g)].map((m) => +m[1])));
    expect(sizes[1]).toBe(sizes[2]);
    expect(sizes[0]).toBeGreaterThan(sizes[1] * 1.3);
  });
  test("바탕을 어둡게 바꾸면 그림도 따라간다", async () => {
    const { file } = await drawn(["<h2>검토</h2><p>세 사람이 읽는다</p>" + figure(review)], ".deck{--fig-main:#14746e;--fig-point:#c2410c}h2{color:#14746e}");
    const { bg, ink, primary, accent, alert } = palettes().find((p) => p.id === "carbon")!.colors;
    const { html } = await recolorDeck(b, file, { bg, ink, primary, accent, alert });
    await Bun.write(file, html);
    await Bun.write(file, (await drawDeck(b, file)).html);
    const seen = await checkDeck(b, file);
    expect([...seen.errors, ...seen.slides.flatMap((s) => s.errors)]).toEqual([]);
    expect(await Bun.file(file).text()).not.toContain("#14746e");
  });
});

describe.skipIf(!browser)("색 바꾸기", () => {
  test("바탕을 어둡게 바꿔도 글이 읽힌다", async () => {
    const { bg, ink, primary, accent, alert } = palettes().find((p) => p.id === "carbon")!.colors;
    const { html, weak } = await recolorDeck(b, deckOf("editorial"), { bg, ink, primary, accent, alert });
    expect(weak).toEqual([]);
    const file = join(dir, "carbon.html");
    await Bun.write(file, html);
    expect((await checkDeck(b, file)).slides.flatMap((s) => s.errors)).toEqual([]);
    expect(html.toLowerCase()).toContain(bg.toLowerCase());
  }, 30_000);
});

test.skipIf(!browser)("크롬이 끝났다는 소식을 놓쳐도 명령은 할 일을 마치고 끝난다", async () => {
  const file = await deck(["<h2>하나</h2>", "<h2>둘</h2>"]);
  const root = join(import.meta.dir, "..");
  const cli = Bun.spawn([process.execPath, "--preload", join(root, "test/tools/lost.ts"), join(root, "src/cli.ts"), "pptx", file], { stdout: "pipe", stderr: "pipe" });
  const late = setTimeout(() => cli.kill(), 25_000);
  const said = await new Response(cli.stdout).text();
  expect(await cli.exited).toBe(0);
  clearTimeout(late);
  expect(said).toContain("2장");
  expect(packageProblems(Buffer.from(await Bun.file(file.replace(".html", ".pptx")).arrayBuffer()))).toEqual([]);
}, 30_000);

test.skipIf(!browser || process.platform === "win32")("뜨고도 말이 없는 크롬은 버리고 새로 띄운다. 새것도 말이 없으면 그렇다고 한다", async () => {
  const silent = join(dir, "silent-chrome");
  // The first time it only sleeps. After that it is the real one.
  await Bun.write(silent, `#!/bin/sh\n[ -e "$0.woken" ] && exec "${findChrome()}" "$@"\n: > "$0.woken"\nsleep 60\n`);
  const mute = join(dir, "mute-chrome");
  await Bun.write(mute, "#!/bin/sh\nsleep 60\n");
  for (const f of [silent, mute]) chmodSync(f, 0o755);
  const [second] = await Promise.all([openBrowser(silent, 5000), expect(openBrowser(mute, 1000)).rejects.toThrow("Timeout 1000ms exceeded")]);
  const page = await second.newPage();
  expect(await page.evaluate(() => 6 * 7)).toBe(42);
  await second.close();
}, 30_000);

test.skipIf(!browser)("크롬이 스스로도 바깥에 연결하지 못한다", async () => {
  const page = await b.newPage();
  await expect(page.goto("http://example.com/")).rejects.toThrow("ERR_NAME_NOT_RESOLVED");
  await page.close();
});
