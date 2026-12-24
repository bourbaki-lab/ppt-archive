// The picture catalogue: docs/gallery.html, one picture per design and the two pictures of the README.
//   bun docs/build.ts            everything
//   bun docs/build.ts page       only the page
//   bun docs/build.ts swiss zen  only the pictures of these and of the README, and the page
import { join } from "node:path";
import type { Browser } from "playwright-core";
import { leave, openBrowser, openDeck } from "../src/browser.ts";
import { parseChart } from "../src/chart/spec.ts";
import { drawChart } from "../src/chart/svg.ts";
import * as lib from "../src/designs.ts";
import { drawDiagram } from "../src/diagram/index.ts";
import { parseDiagram } from "../src/diagram/spec.ts";

const only = process.argv.slice(2);
const designs = lib.designs();
const here = import.meta.dir;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Four at a time. */
async function each<T>(list: T[], work: (one: T, i: number) => Promise<void>): Promise<void> {
  const queue = [...list.entries()];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await work(next[1], next[0]);
  }));
}

/** The first slide large, and three from the middle and the end below it. */
async function pictures(browser: Browser, ids: string[]): Promise<void> {
  const page = await browser.newPage();
  await each(ids, async (id) => {
    const deck = await openDeck(browser, lib.deckOf(id));
    const n = deck.count;
    const shots: string[] = [];
    for (const i of [0, 1, Math.floor(n / 2), n - 2]) {
      await deck.show(i);
      shots.push((await deck.page.screenshot()).toString("base64"));
    }
    await deck.close();
    const webp = await page.evaluate(async (list) => {
      const c = Object.assign(document.createElement("canvas"), { width: 720, height: 405 + 6 + 133 });
      const g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      for (const [i, data] of list.entries()) {
        const m = new Image();
        m.src = "data:image/png;base64," + data;
        await m.decode();
        if (i) g.drawImage(m, (i - 1) * 242, 411, 236, 133);
        else g.drawImage(m, 0, 0, 720, 405);
      }
      return c.toDataURL("image/webp", 0.82).split(",")[1];
    }, shots);
    await Bun.write(join(here, "previews", `${id}.webp`), Buffer.from(webp, "base64"));
  });
}

/** Twelve slides side by side for the README: "id" is the first slide of a design, "id/4" its fourth. */
async function sheet(browser: Browser, name: string, slides: string[]): Promise<void> {
  const shots: string[] = [];
  await each(slides, async (s, i) => {
    const [id, n = 1] = s.split("/");
    const deck = await openDeck(browser, lib.deckOf(id));
    await deck.show(+n - 1);
    shots[i] = (await deck.page.screenshot()).toString("base64");
    await deck.close();
  });
  const page = await browser.newPage();
  const webp = await page.evaluate(async (list) => {
    const [w, h, gap] = [392, 220.5, 10];
    const c = Object.assign(document.createElement("canvas"), { width: w * 4 + gap * 3, height: Math.round(h * 3 + gap * 2) });
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    for (const [i, data] of list.entries()) {
      const m = new Image();
      m.src = "data:image/png;base64," + data;
      await m.decode();
      g.drawImage(m, (i % 4) * (w + gap), Math.floor(i / 4) * (h + gap), w, h);
    }
    return c.toDataURL("image/webp", 0.86).split(",")[1];
  }, shots);
  await Bun.write(join(here, name), Buffer.from(webp, "base64"));
}

/** Good enough for a thumbnail: Hangul is about as wide as it is tall, the rest is about half of that. */
const measure = (t: string, size: number) => [...t].reduce((w, c) => w + (/[가-힣]/.test(c) ? 0.9 : 0.56), 0) * size;

function page(): string {
  const { groups, charts } = lib.charts();
  const card = (d: lib.Design) => `<article class="card" data-edit-id="design-${d.id}" data-edit-kind="card" data-edit-label="${esc(d.name)}">
<a href="../designs/${d.id}/deck.html"><img src="previews/${d.id}.webp" width="720" height="544" loading="lazy" alt="${esc(d.name)} 견본 네 장. ${esc(d.look)}"></a>
<h3>${esc(d.name)}</h3><code>${d.id}</code>
<p>${esc(d.fits)}</p>
<p class="soft">${esc(d.mood)}. ${d.slides.length}장</p>
</article>`;
  const native = charts.filter((c) => c.chart);
  const figures = charts.filter((c) => c.diagram);
  const drawn = charts.filter((c) => !c.chart && !c.diagram);
  const chart = (c: lib.Chart) => `<figure class="tile" data-edit-id="chart-${c.id}" data-edit-kind="chart" data-edit-label="${esc(c.name)}"><div class="plot">${drawChart(parseChart(JSON.stringify(c.chart)), 300, 170, { font: "inherit", size: 12, ink: "currentColor" }, measure)}</div><figcaption><b>${esc(c.name)}</b> <code>${c.id}</code><span>${esc(c.use)}</span></figcaption></figure>`;
  // Drawn as on a slide and shown smaller, so the words are too small to read here and the shape is what one sees.
  const paint = { main: "#3d63a8", point: "#d9480f", ink: "#16181d", paper: "#ffffff", look: "soft", corner: 6, line: 2, size: 26 } as const;
  const figure = (c: lib.Chart) => `<figure class="tile" data-edit-id="diagram-${c.id}" data-edit-kind="diagram" data-edit-label="${esc(c.name)}"><div class="plot small">${drawDiagram(parseDiagram(JSON.stringify(c.diagram)), 900, 510, paint, "gallery", measure).svg}</div><figcaption><b>${esc(c.name)}</b> <code>${c.id}</code><span>${esc(c.use)}</span></figcaption></figure>`;
  const part = (c: lib.Chart) => `<figure class="tile" data-edit-id="part-${c.id}" data-edit-kind="diagram" data-edit-label="${esc(c.name)}"><img src="../guide/${c.part}" width="300" height="170" loading="lazy" alt=""><figcaption><b>${esc(c.name)}</b> <code>${c.id}</code><span>${esc(c.use)}</span></figcaption></figure>`;
  const section = (id: string, title: string, note: string, body: string) => `<section id="${id}" data-edit-id="${id}" data-edit-kind="section" data-edit-label="${esc(title)}">
<h2 data-edit-id="${id}-title" data-edit-kind="heading">${esc(title)}</h2>
<p class="lead" data-edit-id="${id}-note" data-edit-kind="text">${note}</p>
${body}
</section>`;
  const byGroup = lib.groups().map((g) => ({ ...g, list: designs.filter((d) => d.group === g.key) }));
  return `<!doctype html>
<html lang="ko" data-editable-document="v1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PPT 아카이브 견본: 디자인 ${designs.length}종</title>
<!-- docs/build.ts가 만든 파일입니다. 고치려면 designs/*/design.json이나 docs/build.ts를 고치고 다시 만듭니다. -->
<style>
:root{--page-bg:#fff;--surface:#f3f4f6;--text:#16181d;--muted:#5c6370;--line:#d9dce1;--accent:#0b4fd6;--content-width:1480px}
@media (prefers-color-scheme:dark){:root{--page-bg:#15171b;--surface:#1f2227;--text:#eceef1;--muted:#a3aab6;--line:#363b43;--accent:#8fb4ff}}
*{box-sizing:border-box}
html{scroll-padding-top:76px}@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
body{margin:0;background:var(--page-bg);color:var(--text);font:400 16px/1.6 -apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;word-break:keep-all}
header,main{max-width:var(--content-width);margin:0 auto;padding:0 32px}
header{padding-top:72px;padding-bottom:40px}
h1{margin:0 0 16px;font-size:clamp(34px,5vw,60px);line-height:1.15;letter-spacing:-.035em}
header p{max-width:46em;margin:0 0 8px;font-size:18px}
nav{position:sticky;top:0;z-index:2;background:var(--page-bg);border-bottom:1px solid var(--line)}
nav div{max-width:var(--content-width);margin:0 auto;padding:10px 32px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 20px}
nav a{color:var(--text);text-decoration:none;padding:6px 0}
nav a:hover{color:var(--accent);text-decoration:underline;text-underline-offset:5px}
nav input{margin-left:auto;width:240px;max-width:100%;padding:7px 12px;font:inherit;color:inherit;background:var(--surface);border:1px solid var(--line);border-radius:6px}
nav input:focus-visible,a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
section{padding:64px 0 8px}
h2{margin:0 0 4px;font-size:30px;letter-spacing:-.025em}
.lead{margin:0 0 28px;color:var(--muted);max-width:50em}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:40px 28px}
.card img{display:block;width:100%;height:auto;background:var(--surface);outline:1px solid var(--line);outline-offset:-1px}
.card a:hover img{outline:3px solid var(--accent);outline-offset:0}
.card h3{display:inline-block;margin:14px 10px 2px 0;font-size:19px;letter-spacing:-.02em}
.card p{margin:0}.soft,.tile span{color:var(--muted)}
code{font:500 14px/1.4 ui-monospace,Menlo,Consolas,monospace;color:var(--muted)}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:32px 24px;margin-bottom:24px}
.tile{margin:0}.plot,.tile img{display:grid;place-items:center;width:100%;height:196px;padding:12px;background:#fff;color:#16181d;border:1px solid var(--line);object-fit:contain}
.plot svg{max-width:100%;height:auto}.small svg{width:100%}
.tile figcaption{padding-top:10px;font-size:15px;line-height:1.5}.tile span{display:block}
.palette{margin:0}.palette div{display:flex;height:84px;border:1px solid var(--line)}.palette i{flex:1}.palette i:first-child{flex:2.4}
.palette figcaption{padding-top:10px;font-size:15px;line-height:1.5}
.none{display:none;padding:48px 0;font-size:18px}
[hidden]{display:none!important}
footer{max-width:var(--content-width);margin:64px auto 0;padding:24px 32px 64px;border-top:1px solid var(--line);color:var(--muted)}
@media (max-width:700px){header,main,nav div,footer{padding-left:18px;padding-right:18px}nav{position:static}nav input{margin-left:0;width:100%}.grid{grid-template-columns:1fr}}
</style>
</head>
<body>
<header data-edit-id="top" data-edit-kind="header">
<h1 data-edit-id="top-title" data-edit-kind="heading">디자인 ${designs.length}종에서 고르기</h1>
<p data-edit-id="top-how" data-edit-kind="text">그림을 누르면 견본 덱이 열린다. 마음에 드는 것의 이름을 AI에게 말하거나 <code>hanjang start swiss 발표.html</code>처럼 적는다.</p>
<p class="soft" data-edit-id="top-note" data-edit-kind="text">견본의 회사, 사람, 숫자는 모두 지어낸 것이다.</p>
</header>
<nav aria-label="바로 가기" data-edit-id="nav" data-edit-kind="nav"><div>${byGroup.map((g) => `<a href="#${g.key}">${esc(g.name)}</a>`).join("")}<a href="#charts">차트</a><a href="#diagrams">인포그래픽</a><a href="#parts">도해</a><a href="#palettes">색 조합</a><input type="search" id="find" hidden placeholder="수업, 투자, 조용한…" aria-label="디자인 찾기"></div></nav>
<main>
${byGroup.map((g) => section(g.key, g.name, `${esc(g.when)}.`, `<div class="grid">\n${g.list.map(card).join("\n")}\n</div>`)).join("\n")}
<p class="none" id="none" data-edit-id="none" data-edit-kind="text">그런 말이 든 디자인이 없다. 더 짧게 적어 본다.</p>
${section("charts", `차트 ${native.length}종`, "파워포인트에서 데이터 편집을 누르면 숫자를 고칠 수 있다.", `<div class="tiles">\n${native.map(chart).join("\n")}\n</div>`)}
${section("diagrams", `인포그래픽 ${figures.length}종`, "무엇이 있고 무엇과 이어지는지만 적으면 자리를 잡아 그려진다. 파워포인트에서 상자를 옮기면 이어진 선이 따라온다.", `<div class="tiles">\n${figures.map(figure).join("\n")}\n</div>`)}
${section("parts", `표와 도해 ${drawn.length}종`, "표는 파워포인트에서도 표다. 나머지는 견본 그림을 가져다 글과 색을 고쳐 쓴다. 도형과 글로 풀려 하나씩 고칠 수 있다.", groups.map((g) => ({ g, list: drawn.filter((c) => c.group === g.key) })).filter((x) => x.list.length).map(({ g, list }) => `<h3 data-edit-id="parts-${g.key}" data-edit-kind="heading">${esc(g.title)}</h3>\n<div class="tiles">\n${list.map(part).join("\n")}\n</div>`).join("\n"))}
${section("palettes", `색 조합 ${lib.palettes().length}가지`, "어느 디자인에나 입힐 수 있다. 회사 색 하나만 주어도 된다: <code>--colors \"#0b5fff\"</code>", `<div class="tiles">\n${lib.palettes().map((p) => `<figure class="palette" data-edit-id="palette-${p.id}" data-edit-kind="figure" data-edit-label="${esc(p.name)}"><div>${Object.values(p.colors).map((c) => `<i style="background:${c}"></i>`).join("")}</div><figcaption><b>${esc(p.name)}</b> <code>${p.id}</code></figcaption></figure>`).join("\n")}\n</div>`)}
</main>
<footer data-edit-id="end" data-edit-kind="footer">그림은 모두 이 저장소의 견본 덱을 찍은 것이다.</footer>
<script>
const box = document.getElementById("find"), cards = [...document.querySelectorAll(".card")], parts = [...document.querySelectorAll("main > section")];
box.hidden = false;
box.addEventListener("input", () => {
  const words = box.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
  let left = 0;
  for (const c of cards) {
    const text = (c.textContent + c.querySelector("img").alt).toLowerCase();
    c.hidden = !words.every((w) => text.includes(w));
    if (!c.hidden) left++;
  }
  for (const p of parts) p.hidden = words.length > 0 && !p.querySelector(".card:not([hidden])");
  document.getElementById("none").style.display = words.length && !left ? "block" : "none";
});
</script>
</body>
</html>
`;
}

if (only[0] !== "page") {
  // One Chrome for all of it: Bun cuts off a new one when an old one, slow to shut, is gone at last.
  const browser = await openBrowser();
  await pictures(browser, only.length ? only : designs.map((d) => d.id));
  await sheet(browser, "cover.webp", ["executive-summary", "cutout", "recipe", "swiss", "walking-map", "newspaper", "manifesto", "sketchnote", "chalkboard", "exhibition", "carbon-bento", "paper-fold"]);
  await sheet(browser, "diagrams.webp", ["status-page/3", "docs-guide/2", "forum/2", "data-story/4", "digital-garden/5", "job-posting/4", "fundraising/5", "listing/3", "forum/5", "link-in-bio/2", "event-program/5", "web-book/3"]);
  await browser.close();
}
await Bun.write(join(here, "gallery.html"), page());
console.log(`디자인 ${designs.length} · 견본 ${designs.reduce((n, d) => n + d.slides.length, 0)}장`);
leave();
