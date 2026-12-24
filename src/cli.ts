#!/usr/bin/env bun
import { existsSync, mkdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { blankDeck } from "./blank.ts";
import { leave, openBrowser } from "./browser.ts";
import { checkDeck } from "./check.ts";
import { apart, labOf } from "./color.ts";
import * as lib from "./designs.ts";
import { drawDeck, hasDrawings } from "./draw.ts";
import { deckToPptx, flat } from "./export.ts";
import { outline } from "./outline.ts";
import { pptxToHtml } from "./import.ts";
import { putSlides } from "./put.ts";
import { recolorDeck, type Roles } from "./recolor.ts";

const HELP = `hanjang: HTML로 발표 자료를 만들고 파워포인트와 오간다

자료를 올려 만들기
  hanjang app                                             화면을 연다. 워드·파워포인트·엑셀·PDF·HTML을 올리면 견본 다섯 개를 보여 주고, 고른 것으로 만든다

고르기
  hanjang list [designs|charts|stories|palettes|looks]    목록 보기(없으면 디자인)
  hanjang show <이름>                                      하나를 자세히 보기

만들기
  hanjang start <디자인|blank> <새 덱.html> [--colors 색]    견본을 베껴 새 덱 만들기
  hanjang outline <덱.html>                               그림 속을 접고 글과 배치만 보기
  hanjang put <덱.html> <장들.html>                        새로 쓴 장들로 덱의 장을 모두 바꾸기
  hanjang draw <덱.html>                                  적어 넣은 내용으로 차트와 인포그래픽 그리기
  hanjang check <덱.html>                                 글자·겹침·대비를 재고 장마다 사진 찍기
  hanjang recolor <덱.html> <색> [새 덱.html]               색만 바꾸기

바꾸기
  hanjang pptx <덱.html> [발표.pptx] [--fonts keep]         HTML → 파워포인트
  hanjang html <발표.pptx> [덱.html]                       파워포인트 → HTML

색: 색 조합 이름(hanjang list palettes) 또는 #주색[,#보조색[,#경고색]]
--fonts keep: 이 컴퓨터의 글꼴 이름을 그대로 적는다(없으면 윈도우와 맥에 다 있는 글꼴로 바꾼다)
--force: 이미 있는 파일을 덮어쓴다`;

class Stop extends Error {}
let opt: { fonts?: string; colors?: string; force?: boolean; "under-parent"?: boolean; help?: boolean } = {};
let positionals: string[] = [];
try {
  ({ values: opt, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: { fonts: { type: "string" }, colors: { type: "string" }, force: { type: "boolean" }, "under-parent": { type: "boolean" }, help: { type: "boolean", short: "h" } },
  }));
} catch {
  console.error(`옵션을 잘못 적었습니다. 쓰는 법을 확인해 주세요.\n\n${HELP}`);
  process.exit(1);
}
const [command, ...args] = positionals;
// Not console.log: into a slow pipe it stops at 64 KB.
const say = (...lines: string[]) => process.stdout.write(lines.join("\n") + "\n");
process.stdout.on("error", () => process.exit()); // the reader has seen enough: `| head`

function input(at: number, kind: RegExp, what: string): string {
  const file = args[at];
  if (!file) throw new Stop(`${what}을 적어 주세요. 쓰는 법: hanjang --help`);
  if (!kind.test(file)) throw new Stop(`${what}이 아닙니다: ${file}`);
  if (!existsSync(file)) throw new Stop(`파일이 없습니다: ${file}`);
  return file;
}
function output(file: string): string {
  if (existsSync(file) && !opt.force) throw new Stop(`이미 있는 파일입니다: ${file}\n덮어쓰려면 --force를 붙여 주세요.`);
  mkdirSync(dirname(resolve(file)), { recursive: true });
  return file;
}
const HTML = /\.html?$/i;
const PPTX = /\.pptx$/i;

async function withBrowser<T>(work: (browser: Awaited<ReturnType<typeof openBrowser>>) => Promise<T>): Promise<T> {
  const browser = await openBrowser();
  try {
    return await work(browser);
  } finally {
    await browser.close();
  }
}

function list(what = "designs") {
  const row = (id: string, name: string, about: string) => `  ${id.padEnd(20)} ${name} · ${about}`;
  if (what === "designs") {
    const all = lib.designs();
    say(...lib.groups().flatMap((g) => ["", `■ ${g.name}: ${g.when}`, ...all.filter((d) => d.group === g.key).map((d) => row(d.id, d.name, `${d.fits}. ${d.mood}`))]).slice(1));
  } else if (what === "charts") {
    const { groups, charts } = lib.charts();
    const kind = (c: lib.Chart) => (c.chart ? "차트" : c.diagram ? "인포그래픽" : c.table ? "표" : "그림");
    say("[차트] 숫자를 적으면 그려지고, 파워포인트에서 숫자를 고친다", "[인포그래픽] 내용만 적으면 자리를 잡아 그려지고, 파워포인트에서 상자와 선을 고친다", "[표] HTML 표로 만든다", "[그림] guide/parts의 SVG를 가져와 고쳐 쓴다");
    for (const g of groups) say("", `■ ${g.title}: ${g.question}`, ...charts.filter((c) => c.group === g.key).map((c) => row(c.id, `[${kind(c)}] ${c.name}`, c.use)));
  } else if (what === "stories") {
    const { frames, devices } = lib.stories();
    say("■ 뼈대: 발표 전체의 순서", ...frames.map((f) => row(f.id, f.name, `${f.when}. ${f.minutes}`)), "", "■ 장치: 한두 장에 쓰는 기술", ...devices.map((d) => row(d.id, d.name, d.how)));
  } else if (what === "palettes") say(...lib.palettes().map((p) => row(p.id, p.name, Object.values(p.colors).join(" "))));
  else if (what === "looks") say("보고서 쪽이나 카드뉴스처럼 화면이 아닌 것을 짤 때 읽는다", ...lib.looks().map((l) => row(l.id, l.name, l.note.slice(0, 70))));
  else throw new Stop(`목록은 designs, charts, stories, palettes, looks 가운데 하나입니다: ${what}`);
}

const bullets = (title: string, items: string[]) => (items.length ? ["", title, ...items.map((s) => `  - ${s}`)] : []);

const about = {
  design: (d: lib.Design) => [
    `${d.name} (${d.id}) · ${d.nameEn}`,
    d.look,
    `어울리는 발표: ${d.fits}`,
    `느낌: ${d.mood}`,
    `색: ${d.colors.join(" ")}`,
    `파워포인트로 저장하면: ${d.photos?.art ? `글은 고칠 수 있고, 사진이 되는 그림이 있다(견본의 ${pages(d.photos.art)})` : `글과 그림을 모두 고칠 수 있다${d.photos ? ". 바탕의 무늬만 사진이 된다" : ""}`}`,
    `견본: ${lib.deckOf(d.id)}`,
    "",
    `견본 덱 「${d.sample}」의 순서`,
    ...d.slides.map((s, i) => `  ${i + 1}. ${s.title}${s.role ? `: ${s.role}` : ""}`),
    ...bullets("지킬 것", d.rules),
    ...bullets("피할 것", d.avoid),
  ],
  chart: (c: lib.Chart) => [
    `${c.name} (${c.id}) · ${c.nameEn}`,
    c.use,
    `필요한 자료: ${c.needs}`,
    `조심할 것: ${c.watch}`,
    ...(c.chart ? ["", "고유 차트로 넣기(<figure class=\"chart\" data-chart='…'>):", JSON.stringify(c.chart)] : []),
    ...(c.diagram ? ["", "내용만 적으면 그려진다(<figure data-diagram='…' aria-label=\"…\">). 적는 법: guide/diagrams.md", JSON.stringify(c.diagram)] : []),
    ...(c.table ? ["", "HTML <table>로 만들면 파워포인트에서도 표가 된다."] : []),
    ...(c.part ? ["", `본보기 그림: ${join(lib.HOME, "guide", c.part)}`] : []),
  ],
  frame: (f: lib.Frame) => [`${f.name} (${f.id}) · ${f.nameEn}`, `쓸 때: ${f.when} · ${f.minutes}`, "", "장마다 할 말 → 어울리는 그림(hanjang show <그림>)", ...f.slides.map((s, i) => `  ${i + 1}. ${s}`), ...bullets("요령", f.tips), "", `어울리는 디자인: ${f.designs.join(", ")}`],
  device: (d: lib.Device) => [`${d.name} (${d.id}) · ${d.nameEn}`, d.how, `쓰는 곳: ${d.slides}`, `보기: ${d.example}`, `조심할 것: ${d.watch}`],
  palette: (p: lib.Palette) => [`${p.name} (${p.id}) · ${p.nameEn}`, p.note, "", ...Object.entries(p.colors).map(([k, v]) => `  --${k}: ${v}`), "", `제목 글꼴: ${p.fonts.head}`, `본문 글꼴: ${p.fonts.body}`],
  look: (l: lib.Look) => [`${l.name} (${l.id}) · ${l.nameEn}`, l.note, `색: ${JSON.stringify(l.colors)}`, `글꼴: ${l.serif ? "명조" : "고딕"}`, ...bullets("지킬 것", l.rules), ...bullets("피할 것", l.avoid)],
};

/** One name can mean a design, a diagram and an order of telling at once: show them all. */
function show(name = "") {
  if (!name) throw new Stop("이름을 적어 주세요: hanjang show <이름>");
  const { frames, devices } = lib.stories();
  const seek = (find: <T extends { id: string; name: string; nameEn: string }>(list: T[]) => T[]) => [
    ...find(lib.designs()).map((d) => ["디자인", ...about.design(d)]),
    ...find(frames).map((f) => ["뼈대", ...about.frame(f)]),
    ...find(devices).map((d) => ["장치", ...about.device(d)]),
    ...find(lib.charts().charts).map((c) => ["차트와 인포그래픽", ...about.chart(c)]),
    ...find(lib.palettes()).map((p) => ["색 조합", ...about.palette(p)]),
    ...find(lib.looks()).map((l) => ["분위기", ...about.look(l)]),
  ];
  let found = seek((list) => lib.named(list, name));
  if (!found.length) found = lib.charts().charts.filter((c) => (c.chart ?? c.diagram)?.type === name).map((c) => ["차트와 인포그래픽", ...about.chart(c)]);
  if (!found.length) found = seek((list) => [lib.pick(list, name) ?? []].flat() as typeof list);
  if (!found.length) throw new Stop(`'${name}'을 찾지 못했습니다. hanjang list로 이름을 확인해 주세요.`);
  say(...found.flatMap(([kind, ...lines], i) => [...(i ? [""] : []), ...(found.length > 1 ? [`━━ ${kind}`] : []), ...lines]));
}

function colorsOf(name: string): Partial<Roles> & { primary: string } {
  if (name.startsWith("#")) {
    const parts = name.split(",").map((s) => s.trim());
    if (parts.length > 3 || !parts.every((c) => /^#[0-9a-f]{6}$/i.test(c))) throw new Stop(`색은 #1a2b3c 꼴로 최대 세 개까지 적어 주세요: ${name}`);
    const [primary, accent, alert] = parts;
    return { primary, ...(accent && { accent }), ...(alert && { alert }) };
  }
  const palette = lib.pick(lib.palettes(), name);
  if (!palette) throw new Stop(`'${name}'이라는 색 조합이 없습니다. hanjang list palettes`);
  const { bg, ink, primary, accent, alert } = palette.colors;
  return { bg, ink, primary, accent, alert };
}

async function start() {
  const [name, file] = args;
  if (!name || !file || !HTML.test(file)) throw new Stop("쓰는 법: hanjang start <디자인|blank> <새 덱.html>");
  if (name === "blank") {
    const palettes = lib.palettes();
    const palette = opt.colors ? lib.pick(palettes, opt.colors) : palettes.find((p) => p.id === "trust-blue");
    if (!palette) throw new Stop("빈 덱의 --colors에는 색 조합 이름을 적어 주세요. hanjang list palettes");
    await Bun.write(output(file), blankDeck(palette.colors));
    await withBrowser(async (b) => Bun.write(file, (await drawDeck(b, file)).html));
    return say(`빈 덱을 만들었습니다: ${file}`, `색 조합: ${palette.name}`);
  }
  const design = lib.pick(lib.designs(), name);
  if (!design) throw new Stop(`'${name}'이라는 디자인이 없습니다. hanjang list`);
  if (opt.colors) colorsOf(opt.colors);
  const source = await Bun.file(lib.deckOf(design.id)).text();
  await Bun.write(output(file), source.replace(/(<meta charset="[^"]+">)/, `$1\n<meta name="hanjang-design" content="${design.id}">`));
  if (opt.colors) await repaint(file, opt.colors, file);
  say(`${design.name} 디자인으로 새 덱을 만들었습니다: ${file}`, "", `순서와 지킬 것: hanjang show ${design.id}`, `글과 배치만 보기: hanjang outline ${file}`);
}

async function repaint(file: string, name: string, to: string) {
  const colors = colorsOf(name);
  const { html, weak, keptGround, main } = await withBrowser((b) => recolorDeck(b, file, colors));
  await Bun.write(to, html);
  await withBrowser(async (b) => Bun.write(to, (await drawDeck(b, to)).html));
  if (keptGround) say("이 디자인은 바탕까지 바꾸면 글이 묻혀, 바탕은 두고 강조색만 바꿨습니다.");
  if (!main) say("이 디자인은 바탕과 글자색뿐이라 적은 색이 들어갈 자리가 없습니다. 바탕까지 바꾸려면 색 조합을 고르세요(hanjang list palettes).");
  else if (apart(main, colors.primary) > 0.03) say(`${colors.primary} 그대로는 글이 묻히는 곳이 있어, 같은 색을 더 ${labOf(main).L > labOf(colors.primary).L ? "밝게" : "짙게"} 썼습니다: ${main}`);
  if (weak.length) say(`읽기 어려워진 글자 ${weak.length}곳: ${weak.slice(0, 3).join(" / ")}`);
}

async function put(file: string, pages: string) {
  const [deck, written] = await Promise.all([file, pages].map((f) => Bun.file(f).text()));
  let made: ReturnType<typeof putSlides>;
  try {
    made = putSlides(deck, written);
  } catch (e) {
    throw new Stop((e as Error).message);
  }
  await Bun.write(file, made.html);
  say(`장 ${made.slides}개를 넣었습니다: ${file}`, ...made.lost.map((l) => `✗ ${l.no}장의 그림 ${l.file}: 이 덱은 밖의 파일을 읽지 않아 보이지 않습니다. data: 주소로 넣으세요.`), `검사하기: hanjang check ${file}`);
  if (made.lost.length) process.exitCode = 1;
}

async function draw(file: string) {
  const { html, drawn, diagrams, changed, errors } = await withBrowser((b) => drawDeck(b, file));
  if (changed) await Bun.write(file, html);
  say(`차트 ${drawn - diagrams}개와 인포그래픽 ${diagrams}개 가운데 ${changed}개를 새로 그렸습니다.`, ...errors.map((e) => `✗ ${e}`));
  if (errors.length) process.exitCode = 1;
}

/** Remarks slide by slide. One that keeps coming back becomes a single line with the slide numbers. */
function gather(slides: string[][]): string[] {
  const all = slides.flatMap((list, i) => list.map((text) => ({ at: i + 1, text, kind: text.replace(/[\d.]+px|\s*'.*$|:.*$/g, "").trim() })));
  const kinds = [...new Set(all.map((m) => m.kind))].map((kind) => all.filter((m) => m.kind === kind));
  return kinds.flatMap((same) => (same.length < 4 ? same.map((m) => `${m.at}장 ${m.text}`) : [`${same[0].text} 따위 ${same.length}곳: ${pages(same.map((m) => m.at))}`]));
}

async function check(file: string) {
  const source = await Bun.file(file).text();
  const from = source.match(/<meta name="hanjang-design" content="([^"]+)">/)?.[1];
  const sample = from && existsSync(lib.deckOf(from)) ? await Bun.file(lib.deckOf(from)).text() : undefined;
  const { report, drawn } = await withBrowser(async (b) => {
    const drawn = hasDrawings(source) ? await drawDeck(b, file) : null;
    if (drawn?.changed) await Bun.write(file, drawn.html);
    return { report: await checkDeck(b, file, sample), drawn };
  });
  const folder = file.replace(HTML, "") + "-shots";
  mkdirSync(folder, { recursive: true });
  await Promise.all([...report.shots.map((s, i) => Bun.write(join(folder, `${String(i + 1).padStart(2, "0")}.png`), s)), Bun.write(join(folder, "sheet.png"), report.sheet)]);
  if (drawn?.changed) say(`차트와 인포그래픽 ${drawn.changed}개를 새로 그려 넣었습니다.`);
  const errors = [...report.errors, ...report.slides.flatMap((s, i) => s.errors.map((m) => `${i + 1}장 ${m}`))];
  const warnings = [...report.warnings, ...gather(report.slides.map((s) => s.warnings))];
  say(...errors.map((m) => `✗ ${m}`), ...warnings.map((m) => `· ${m}`), `${errors.length ? "고칠 곳이 있습니다" : "통과"}: ${report.slides.length}장, 오류 ${errors.length}, 주의 ${report.warnings.length + report.slides.reduce((n, s) => n + s.warnings.length, 0)}`, ...uses(report.slides), `사진: ${folder}/sheet.png (장마다 01.png부터)`);
  if (errors.length) process.exitCode = 1;
}

/** What every slide shows besides its words, and whether one thing comes too often. */
function uses(slides: { holds: string[] }[]): string[] {
  if (slides.length < 3) return [];
  const at = (what: string) => slides.flatMap((s, i) => (s.holds.includes(what) ? [i + 1] : []));
  // Tables and drawn scenes differ from slide to slide; a chart or a diagram of one kind looks the same every time.
  const often = [...new Set(slides.flatMap((s) => s.holds))].filter((k) => !/^(표|그림|도형)$/.test(k) && at(k).length > 2);
  const bare = slides.flatMap((s, i) => (s.holds.length ? [] : [i + 1]));
  return [
    `장마다 보여 주는 것: ${slides.map((s, i) => `${i + 1} ${s.holds.join("+") || "글"}`).join(", ")}`,
    ...often.map((k) => `  같은 그림이 ${at(k).length}번 나옵니다: ${k} ${pages(at(k))}`),
    ...(bare.length * 2 > slides.length ? [`  글만 있는 장이 절반을 넘습니다: ${pages(bare)}`] : []),
  ];
}

/** 1, 2, 3, 5 -> "1~3·5장" */
function pages(list: number[]): string {
  const runs: [number, number][] = [];
  for (const n of [...new Set(list)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? a : b === a + 1 ? `${a}·${b}` : `${a}~${b}`)).join("·") + "장";
}

async function pptx(file: string) {
  if (opt.fonts && opt.fonts !== "keep") throw new Stop("--fonts에는 keep만 쓸 수 있습니다.");
  const to = output(args[1] ?? file.replace(HTML, ".pptx"));
  const { bytes, tally: t, problems, slides } = await withBrowser((b) => deckToPptx(b, file, { fonts: opt.fonts as "keep" | undefined }));
  await Bun.write(to, bytes);
  const fonts = new Set(slides.flatMap((s) => flat(s.nodes)).flatMap((n) => (n.k === "text" ? n.paras : n.k === "shape" ? (n.text?.paras ?? []) : [])).flatMap((p) => p.lines.flat()).map((r) => r.ea));
  say(
    `저장했습니다: ${to}`,
    `${t.slides}장 · 글상자 ${t.texts} · 도형 ${t.shapes} · 표 ${t.tables} · 숫자를 고칠 수 있는 차트 ${t.charts} · 그림 ${t.pictures} · 발표자 노트 ${t.notes}장`,
    ...(t.photos.length ? [`파워포인트에 없는 효과라 사진으로 넣은 곳 ${t.photos.length}: ${[...Map.groupBy(t.photos, (p) => p.why)].map(([why, all]) => `${why} ${pages(all.map((p) => p.at))}`).join(", ")}`] : []),
    ...(slides.some((s) => s.hidden) ? [`숨긴 장: ${pages(slides.flatMap((s, i) => (s.hidden ? [i + 1] : [])))}`] : []),
    `글꼴: ${[...fonts].join(", ")}${opt.fonts ? ". 이 글꼴이 없는 컴퓨터에서는 다르게 보입니다" : ""}`,
    ...[...new Set(problems)].map((p) => `✗ ${p}`),
  );
}

async function html(file: string) {
  const to = output(args[1] ?? file.replace(PPTX, ".html"));
  const bytes = Buffer.from(await Bun.file(file).arrayBuffer());
  // Chrome only measures the fonts here, so it may be missing.
  const browser = await openBrowser().catch(() => null);
  const { html, slides, missing, size } = await pptxToHtml(browser, bytes, basename(file).replace(PPTX, "")).finally(() => browser?.close());
  await Bun.write(to, html);
  say(`저장했습니다: ${to}`, `${slides}장 · ${size.w}×${size.h}`, ...(missing.size ? [`옮기지 못한 것: ${[...missing].map(([what, n]) => `${what} ${n}`).join(", ")}`] : []));
}

async function recolor(file: string) {
  if (!args[1]) throw new Stop("쓰는 법: hanjang recolor <덱.html> <색 조합|#주색> [새 덱.html]");
  if (args[2] && !HTML.test(args[2])) throw new Stop(`새 덱은 .html 파일이어야 합니다: ${args[2]}`);
  colorsOf(args[1]);
  const to = args[2] ? output(args[2]) : file;
  await repaint(file, args[1], to);
  say(`색을 바꿨습니다: ${to}`);
}

/** The screen. Under a parent (the Mac app) it says its address on one line and ends when the parent does. */
async function app() {
  const { serve, openOutside } = await import("./app/server.ts");
  const running = await serve();
  const end = new Promise<void>((done) => {
    process.once("SIGINT", done).once("SIGTERM", done);
    if (opt["under-parent"]) process.stdin.on("end", done).on("close", done).on("error", done).resume();
  });
  if (opt["under-parent"]) say(JSON.stringify({ url: running.url }));
  else {
    openOutside(running.url);
    say("PPT 아카이브를 열었습니다. 브라우저에 뜨지 않으면 이 주소를 여세요. 끝내려면 Ctrl+C를 누르세요.", running.url);
  }
  await end;
  await running.stop();
}

const commands: Record<string, () => unknown> = {
  app,
  list: () => list(args[0]),
  show: () => show(args.join(" ")),
  start,
  outline: async () => say(outline(await Bun.file(input(0, HTML, "덱(.html)")).text())),
  put: () => put(input(0, HTML, "덱(.html)"), input(1, HTML, "장들을 적은 파일(.html)")),
  draw: () => draw(input(0, HTML, "덱(.html)")),
  check: () => check(input(0, HTML, "덱(.html)")),
  pptx: () => pptx(input(0, HTML, "덱(.html)")),
  html: () => html(input(0, PPTX, "파워포인트 파일(.pptx)")),
  recolor: () => recolor(input(0, HTML, "덱(.html)")),
};

if (!command || opt.help) say(HELP);
else if (!Object.hasOwn(commands, command)) {
  console.error(`'${command}'이라는 명령은 없습니다.\n\n${HELP}`);
  process.exitCode = 1;
} else
  try {
    await commands[command]();
  } catch (e) {
    console.error(e instanceof Stop ? e.message : e);
    process.exitCode = 1;
  }
leave();
