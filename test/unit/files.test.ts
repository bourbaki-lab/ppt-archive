import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blankDeck } from "../../src/blank.ts";
import { chartProblems, parseChart } from "../../src/chart/spec.ts";
import { sampleWords } from "../../src/check.ts";
import { contrast, rgbOf } from "../../src/color.ts";
import * as lib from "../../src/designs.ts";
import { DIAGRAM_NAMES, parseDiagram } from "../../src/diagram/spec.ts";
import { outline } from "../../src/outline.ts";
import { unzip, zip } from "../../src/zip.ts";

describe("디자인 견본", () => {
  const all = lib.designs();
  const keys = new Set(lib.groups().map((g) => g.key));
  test("폴더마다 덱과 설명이 있고 이름이 겹치지 않는다", () => {
    expect(all).toHaveLength(readdirSync(join(lib.HOME, "designs"), { withFileTypes: true }).filter((d) => d.isDirectory()).length);
    expect(new Set(all.map((d) => d.id)).size).toBe(all.length);
    expect(new Set(all.map((d) => d.name)).size).toBe(all.length);
  });
  test.each(all.map((d) => [d.id, d] as const))("%s", (id, d) => {
    expect(keys.has(d.group)).toBe(true);
    for (const text of [d.name, d.nameEn, d.look, d.fits, d.mood, d.sample]) expect(text.length).toBeGreaterThan(1);
    expect(d.rules.length).toBeGreaterThanOrEqual(3);
    expect(d.avoid.length).toBeGreaterThanOrEqual(1);
    expect(d.colors.length).toBeGreaterThanOrEqual(2);
    const html = readFileSync(lib.deckOf(id), "utf8");
    const slides = html.match(/<section class="scene/g)!.length;
    expect(slides).toBeGreaterThanOrEqual(5);
    expect(d.slides).toHaveLength(slides);
    for (const n of [...(d.photos?.art ?? []), ...(d.photos?.ground ?? [])]) expect(n >= 1 && n <= slides).toBe(true);
    // One self-contained file: no outside addresses except the SVG namespace.
    expect(html.match(/https?:\/\/(?!www\.w3\.org\/)[^\s"'<)]+/g)).toBeNull();
    expect(html).not.toMatch(/<(img|link|iframe)\b/);
    expect(html).toMatch(/<title>[^<]{4,}<\/title>/);
    expect(html).toContain("가상 자료");
    expect(html).toMatch(/<html[^>]*data-editable-document="v1"/);
    const ids = [...html.matchAll(/data-edit-id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(slides);
  });
});

describe("도움 자료", () => {
  const { groups, charts } = lib.charts();
  test("차트와 도해는 만드는 길이 하나는 있다", () => {
    expect(new Set(charts.map((c) => c.id)).size).toBe(charts.length);
    for (const c of charts) {
      expect(groups.some((g) => g.key === c.group)).toBe(true);
      expect(Boolean(c.chart || c.diagram || c.table || c.part), c.id).toBe(true);
      if (c.part) expect(existsSync(join(lib.HOME, "guide", c.part))).toBe(true);
      if (c.chart) parseChart(JSON.stringify(c.chart));
      if (c.diagram) parseDiagram(JSON.stringify(c.diagram));
    }
  });
  test("도해의 색은 모두 바꿀 수 있는 변수다", () => {
    for (const c of charts.filter((c) => c.part)) {
      const svg = readFileSync(join(lib.HOME, "guide", c.part!), "utf8");
      expect(svg.replace(/var\(--[a-z]+,\s*#[0-9a-f]{3,6}\)/gi, "")).not.toMatch(/#[0-9a-f]{6}\b/i);
      expect(svg).toMatch(/aria-label="[^"]{4,}"/);
      expect(svg).toStartWith('<svg xmlns="http://www.w3.org/2000/svg" '); // so that it also opens by itself
    }
  });
  test("안내서에 적힌 차트는 그대로 써도 된다", () => {
    const read = (f: string) => readFileSync(join(lib.HOME, f), "utf8");
    const examples = [...read("guide/charts.md").matchAll(/```json\n(.+?)\n```/gs), ...read("SKILL.md").matchAll(/data-chart='(\{.+?\})'/g)].map((m) => m[1]);
    expect(examples.length).toBeGreaterThan(7);
    for (const json of examples) expect(chartProblems(parseChart(json))).toEqual({ errors: [], warnings: [] });
  });
  test("설명서가 권하는 그림은 모두 있고, 인포그래픽은 한 가지도 빠지지 않는다", () => {
    const skill = readFileSync(join(lib.HOME, "SKILL.md"), "utf8");
    const rows = skill.slice(skill.indexOf("| 제목이 하는 말"), skill.indexOf("`hanjang show <그림>`")).match(/^\|.+\|$/gm)!.slice(2);
    const advised = rows.flatMap((r) => [...r.split("|")[2].matchAll(/`([\w-]+)`/g)].map((m) => m[1]));
    const known = new Set(charts.flatMap((c) => [c.id, c.chart?.type, c.diagram?.type]));
    expect(advised.filter((a) => !known.has(a))).toEqual([]);
    expect(Object.keys(DIAGRAM_NAMES).filter((t) => !advised.includes(t))).toEqual([]);
    for (const [, json] of skill.matchAll(/data-diagram='(\{.+?\})'/g)) parseDiagram(json);
    for (const f of lib.stories().frames) for (const s of f.slides) for (const form of s.split("→")[1]?.split(",") ?? []) expect(known.has(form.trim()), `${f.id}: ${form}`).toBe(true);
  });
  test("갤러리에 디자인, 차트, 인포그래픽, 도해, 색 조합이 빠짐없이 있다", () => {
    const page = readFileSync(join(lib.HOME, "docs/gallery.html"), "utf8");
    for (const d of lib.designs()) {
      expect(page).toContain(`href="../designs/${d.id}/deck.html"`);
      expect(existsSync(join(lib.HOME, "docs/previews", `${d.id}.webp`)), d.id).toBe(true);
    }
    for (const c of charts) expect(page).toContain(`data-edit-id="${c.chart ? "chart" : c.diagram ? "diagram" : "part"}-${c.id}"`);
    for (const p of lib.palettes()) expect(page).toContain(`data-edit-id="palette-${p.id}"`);
  });
  test("색 조합의 글자는 바탕에서 읽힌다", () => {
    for (const { id, colors: c } of lib.palettes()) for (const word of [c.ink, c.muted]) expect(contrast(rgbOf(word), rgbOf(c.bg)), `${id} ${word}`).toBeGreaterThanOrEqual(4.5);
  });
  test("뼈대가 권하는 디자인이 정말 있다", () => {
    const { frames, devices } = lib.stories();
    for (const f of frames) for (const d of f.designs) expect(lib.designs().some((x) => x.id === d), `${f.id} → ${d}`).toBe(true);
    expect(devices.length).toBeGreaterThan(5);
  });
  test("이름은 정확한 것이 먼저, 아니면 하나뿐일 때만 찾는다", () => {
    expect(lib.pick(lib.designs(), "Swiss")?.id).toBe("swiss");
    expect(lib.pick(lib.palettes(), "carbon")?.id).toBe("carbon");
    expect(lib.pick(lib.designs(), "e")).toBeNull();
    expect(lib.pick(lib.designs(), "없는 이름")).toBeNull();
  });
});

describe("덱 파일", () => {
  test("줄여 보기는 줄 번호를 지키고 그림 속을 접는다", () => {
    const html = "<h1>제목</h1>\n<svg viewBox='0 0 1 1'>\n<path/>\n<path/>\n</svg>\n<p>끝</p>";
    const rows = outline(html).split("\n");
    expect(rows[0]).toBe("    1  <h1>제목</h1>");
    expect(rows[1]).toStartWith("    2  <svg viewBox='0 0 1 1'>…");
    expect(rows[1]).not.toContain("<path");
    expect(rows.at(-1)).toBe("    6  <p>끝</p>");
  });
  test("긴 덱도 줄여 보기가 끝까지 나온다. 읽는 쪽이 늦거나 먼저 그만둬도 된다", async () => {
    const html = "<p>한 줄</p>\n".repeat(20_000);
    const file = join(mkdtempSync(join(tmpdir(), "hanjang-")), "긴덱.html");
    writeFileSync(file, html);
    const run = (reader: string) => Bun.spawnSync(["sh", "-c", `"$0" "$1" outline "$2" | (sleep 0.3; ${reader})`, process.execPath, join(lib.HOME, "src/cli.ts"), file], { stdout: "pipe", stderr: "pipe" });
    expect(run("cat").stdout.toString()).toBe(outline(html) + "\n");
    expect(run("head -1").stderr.toString()).toBe("");
  });
  test("기다릴 것이 남아 있어도 명령은 할 말을 다 하고 끝난다", async () => {
    const code = `import { leave } from ${JSON.stringify(join(lib.HOME, "src/browser.ts"))}; setInterval(() => {}, 1000); process.exitCode = 3; process.stdout.write("가".repeat(100_000)); leave();`;
    const p = Bun.spawn(["sh", "-c", `"$0" -e "$1" | (sleep 0.3; cat)`, process.execPath, code], { stdout: "pipe", stderr: "pipe" });
    expect(await new Response(p.stdout).text()).toBe("가".repeat(100_000));
    const alone = Bun.spawn([process.execPath, "-e", code], { stdout: "ignore", stderr: "ignore" });
    expect(await alone.exited).toBe(3);
  });
  test("빈 덱의 차트는 올바르다", () => {
    for (const p of lib.palettes()) {
      const html = blankDeck(p.colors);
      parseChart(html.match(/data-chart='([^']+)'/)![1]);
      parseDiagram(html.match(/data-diagram='([^']+)'/)![1]);
      expect(html.match(/<section class="scene/g)).toHaveLength(4);
    }
  });
  test("견본의 글은 짧은 말과 그림 속 글을 빼고 모은다", () => {
    const words = sampleWords("<body><h1>금리가 내려도 대출이 늘었다</h1><b>3.5%</b><svg><text>그림 속의 긴 글자입니다</text></svg></body>");
    expect([...words]).toEqual(["금리가 내려도 대출이 늘었다"]);
  });
  test("묶었다 풀어도 그대로다", () => {
    const files = { "a/가.txt": "안녕", "b.bin": new Uint8Array(70_000).map((_, i) => i % 251) };
    const back = unzip(zip(files));
    expect(back.get("a/가.txt")!.toString()).toBe("안녕");
    expect(Buffer.compare(back.get("b.bin")!, Buffer.from(files["b.bin"]))).toBe(0);
  });
});
