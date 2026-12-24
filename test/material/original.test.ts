// A brochure as companies have them: names only as logos, a photograph beside each. Made up, printed by Chrome, and looked at by a stand-in.
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser } from "playwright-core";
import { openBrowser } from "../../src/browser.ts";
import type { Ask, Model } from "../../src/llm/types.ts";
import { build, oneByOne, sampleFor } from "../../src/make/build.ts";
import { cutOut, study } from "../../src/make/original.ts";
import type { SlidePlan } from "../../src/make/types.ts";
import { gather, readFile, type Material } from "../../src/material/index.ts";
import { printed } from "./make-pages.ts";

setDefaultTimeout(60_000);
const chrome = await openBrowser().catch(() => null);
const browser = chrome as Browser;
afterAll(() => chrome?.close());

const photo = (hue: number, w = 320) => `<img class="photo" data-hue="${hue}" data-w="${w}">`;
const PAINT = `<script>document.querySelectorAll(".photo").forEach((img) => { const c = Object.assign(document.createElement("canvas"), { width: +img.dataset.w, height: 200 }), pen = c.getContext("2d"); for (let x = 0; x < c.width; x += 4) for (let y = 0; y < 200; y += 4) (pen.fillStyle = "hsl(" + (+img.dataset.hue + x / 8) + " 60% " + (30 + y / 5) + "%)"), pen.fillRect(x, y, 4, 4); img.src = c.toDataURL("image/jpeg", 0.9); })</script>`;
/** Letters drawn as shapes: nothing of them can be read out of the file. */
const mark = (color: string, style: string) => `<svg viewBox="0 0 120 40" style="position:absolute;${style}"><path fill="${color}" d="M0 0h12v14h16V0h12v40H28V24H12v16H0z"/><path fill="#333" d="M50 0h12v40H50zM72 0h40v10H72zM72 30h40v10H72z"/></svg>`;
const BROCHURE = `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:20px "Apple SD Gothic Neo","Malgun Gothic",sans-serif}section{position:relative;width:960px;height:540px;break-after:page;background:#fff}img{position:absolute;width:300px;height:190px}p{position:absolute;margin:0}</style>
<section>${mark("#c2410c", "left:300px;top:120px;width:360px;height:120px")}<p style="left:380px;top:330px">회사소개서</p><p style="left:380px;top:480px">Since 1987, 새벽길 12</p></section>
<section>${photo(20)}<p style="left:20px;top:240px">온누리 : 아침 빵 시간</p>${mark("#1d6fb8", "left:20px;top:300px;width:150px;height:50px")}${photo(200).replace("<img", '<img style="left:500px"')}<p style="left:520px;top:240px">두레 방송</p><p style="left:20px;top:500px">소개</p></section>
<section><p style="left:400px;top:250px">빵집 소개를 마칩니다</p><svg viewBox="0 0 200 200" style="position:absolute;left:100px;top:100px;width:200px;height:200px"><circle cx="100" cy="100" r="90" fill="#fff" stroke="#1d6fb8" stroke-width="12"/><text x="100" y="106" text-anchor="middle" font-size="18">새벽빵</text></svg></section>${PAINT}`;

test.skipIf(!chrome)("쪽을 눈으로 보고 상표와 사진의 짝, 로고, 회사 색을 가져온다", async () => {
  const file = await readFile({ name: "해밀 소개서.pdf", bytes: await printed(browser, BROCHURE, { width: "960px", height: "540px", format: undefined, printBackground: true }) }, browser);
  expect(file.leaves!.map((l) => l.no)).toEqual([1, 2, 3]);
  expect(file.pictures.map((p) => p.on!.page)).toEqual([2, 2]);
  expect(file.pictures[1].on!.box[0]).toBeCloseTo(500 / 960, 1);

  const asked: Ask[] = [];
  const box = (x: number, y: number, w: number, h: number) => [x / 0.96, y / 0.54, (x + w) / 0.96, (y + h) / 0.54];
  const answer = {
    pages: [
      { page: 1, title: "해밀", words: "**HAEMIL**\n회사소개서", pictures: [], logos: [{ name: "해밀 Haemil Bakery", own: true, box: box(320, 130, 330, 100) }] }, // pointed at only roughly
      { page: 2, title: "빵", words: "| 상표 | 방송 |\n| --- | --- |\n| 온빵 | 온누리 : 아침 빵 시간 |", pictures: [{ name: "그림1", shows: "식빵", beside: "온빵, 온누리 : 아침 빵 시간" }, { name: "그림2", shows: "무늬", beside: "두레 방송", decor: true }], logos: [{ name: "온빵", box: box(15, 296, 150, 58) }] },
      { page: 3, title: "", words: "빵집 소개를 마칩니다", pictures: [], logos: [], drawings: [{ shows: "빈 접시", beside: "", inside: "새벽빵", box: box(98, 102, 206, 200) }] },
    ],
  };
  const model: Model = { name: "시험", sees: true, room: 100_000, hands: 1, ask: async (a) => (asked.push(a), JSON.stringify(answer)) };
  const got = (await study(gather([file]), model, async () => browser, (w) => w()))!;
  expect([asked.length, asked[0].images!.length]).toEqual([1, 3]);
  expect(asked[0].prompt).toMatch(/그림1: 왼쪽 0~3\d%/);

  expect(got.original.pages.map((p) => p.pictures)).toEqual([[], ["그림1", "로고2"], ["그림3"]]);
  expect(got.material.pictures.get("그림1")!.about).toBe("2쪽. 식빵. 딸린 글: 온빵, 온누리 : 아침 빵 시간");
  expect(got.material.sources[0].text).toContain("[2쪽]\n# 빵\n\n| 상표 | 방송 |");
  expect(got.original.pages[0].words).toBe("회사소개서\n- Since 1987, 새벽길 12"); // the stand-in left it out; what the logo says is not said twice
  expect(got.original.pages[1].words).toEndWith("| 온빵 | 온누리 : 아침 빵 시간 |\n- 두레 방송"); // but not '소개', which every page has somewhere: a piece of a menu
  expect(got.material.sources[0].heard).toContain("두레 방송");
  // Notes come along as notes, for the eyes cannot see them.
  const told = gather([{ ...file, text: file.text.replace("빵집 소개를 마칩니다", "$&\n\n발표자 노트: 천천히 인사합니다.") }]);
  expect((await study(told, model, async () => browser, (w) => w()))!.original.pages[2].words).toBe("빵집 소개를 마칩니다\n\n발표자 노트: 천천히 인사합니다.");
  // A drawing made of shapes is cut out of the page: what is round it is gone, and what is white within it stays white.
  const plate = got.material.pictures.get("그림3")!;
  expect(plate.about).toStartWith("3쪽. 빈 접시. 사진이 아니라 오려 낸 그림");
  expect(plate.about).toContain("이미 적힌 글자: 새벽빵.");
  expect([file.text.includes("새벽빵"), got.original.pages[2].words]).toEqual([true, "빵집 소개를 마칩니다"]); // it is on the plate, not beside it
  const see = await browser.newPage();
  const alphas = await see.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const pen = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
    pen.drawImage(image, 0, 0);
    return [[4, 4], [image.width >> 1, image.height >> 2]].map(([x, y]) => pen.getImageData(x, y, 1, 1).data[3]);
  }, plate.bytes.toString("base64"));
  await see.close();
  expect([plate.w / plate.h > 0.97 && plate.w / plate.h < 1.03, ...alphas]).toEqual([true, 0, 255]);
  // The whole logo, and nothing but the logo.
  const own = got.material.pictures.get("로고1")!;
  expect(own.w / own.h).toBeCloseTo(112 / 40, 1);
  expect(got.original.logo).toBe("로고1");
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(got.original.color!.slice(i, i + 2), 16));
  expect(Math.max(Math.abs(r - 0xc2), Math.abs(g - 0x41), Math.abs(b - 0x0c))).toBeLessThan(12);

  // The design takes on that colour, and a second look costs nothing.
  const dressed = await sampleFor(browser, "swiss", got.original.color, (w) => w());
  expect(dressed.html).not.toBe((await sampleFor(browser, "swiss", null, (w) => w())).html);
  expect(await sampleFor(browser, "swiss", got.original.color, () => Promise.reject(new Error("again")))).toBe(dressed);

  // A plate stays whole, and a line that runs on beside the logo is not part of it.
  const page = await browser.newPage({ viewport: { width: 800, height: 400 } });
  await page.setContent(`<style>body{margin:0;background:#f4f1ea}i,b{position:absolute}</style><i style="left:100px;top:100px;width:200px;height:80px;background:#0b5394"></i><b style="left:120px;top:115px;color:#fff;font:700 40px Arial">PLATE</b><i style="left:0;top:300px;width:800px;height:3px;background:#444"></i><i style="left:500px;top:240px;width:40px;height:50px;background:#a21caf"></i><i style="left:560px;top:250px;width:90px;height:40px;background:#a21caf"></i>`);
  const fine = await page.screenshot({ type: "jpeg", quality: 92 });
  await page.close();
  const at = (x: number, y: number, w: number, h: number): [number, number, number, number] => [x / 800, y / 400, (x + w) / 800, (y + h) / 400];
  const [patch, lined, nothing] = await cutOut(browser, [at(104, 104, 190, 70), at(495, 236, 160, 60), at(20, 20, 60, 40)].map((box) => ({ leaf: { no: 1, ext: "jpeg", bytes: fine, fine }, box })));
  expect([patch!.w, patch!.h].map((n) => Math.round((n - 4) / 10) * 10)).toEqual([200, 80]);
  expect([lined!.w, lined!.h].map((n) => Math.round((n - 4) / 10) * 10)).toEqual([150, 50]);
  expect(nothing).toBeNull();

  expect(await study(gather([file]), { ...model, sees: false }, async () => browser, (w) => w())).toBeNull();
});

test.skipIf(!chrome)("원본에서 한 틀이던 장은 먼저 만든 장의 틀을 따른다", async () => {
  const page = await browser.newPage({ viewport: { width: 60, height: 40 } });
  const bytes = await page.screenshot();
  await page.close();
  const pictures = new Map(Array.from({ length: 6 }, (_, i) => [`그림${i + 1}`, { name: "", about: "사진", ext: "png" as const, bytes, w: 60, h: 40, on: { page: 2 + (i >> 1), box: [i % 2 ? 0.55 : 0.05, 0.3, i % 2 ? 0.95 : 0.45, 0.8] as [number, number, number, number] } }]));
  const source = { name: "해밀.pdf", size: "4쪽", text: "빵", pictures: [], scans: [], missed: [] };
  const material = { sources: [source], pictures } as unknown as Material;
  const slides: SlidePlan[] = [1, 2, 3, 4].map((no) => ({ title: `${no}쪽 제목`, say: "", facts: [], shows: "words", pages: [no], pictures: no > 1 ? [`그림${no * 2 - 3}`, `그림${no * 2 - 2}`] : [] }));
  const events: string[] = [];
  const asked = new Map<number, string>();
  const model: Model = {
    name: "시험", sees: false, room: 200_000, hands: 3,
    ask: async ({ prompt }) => {
      if (!prompt.includes("# 네가 쓸 장")) return "좋음";
      const mine = [...prompt.matchAll(/^## (\d+)장/gm)].map((m) => +m[1]);
      for (const n of mine) events.push(`${n} 시작`), asked.set(n, prompt);
      await Bun.sleep(mine.includes(2) ? 300 : 0);
      return mine.map((n) => `<style>.frame${n}{left:80px}</style><section class="scene" data-edit-id="s${n}"><h2>${n}쪽 제목</h2>${n === 1 ? said.slice(0, -1).map((l) => `<p>${l}</p>`).join("") : ""}${slides[n - 1].pictures.map((p) => `<img data-picture="${p}" alt="사진" style="width:300px;height:200px">`).join("")}</section>`).join("\n");
    },
  };
  const said = ["식빵", "바게트", "단팥빵", "소금빵", "크루아상", "치아바타", "호밀빵", "모닝롤", "카스텔라", "스콘", "새벽 배송"];
  const original = { pages: slides.map((s, i) => ({ no: i + 1, title: s.title, words: i ? "" : said.map((l) => `- ${l}`).join("\n"), pictures: s.pictures })), logo: null, color: null };
  const plan = { title: "해밀", audience: "", minutes: 5, aim: "", slides, telling: 2, designs: [] };
  const work = { model, browser, material, text: "빵", plan, original, wish: { words: "", slides: 0 }, onStep: (s: { no: number; state: string }) => void (s.state === "done" && !events.includes(`${s.no} 끝`) && events.push(`${s.no} 끝`)) };
  const done = await build(work, "swiss", oneByOne());
  expect(done.slides.map((s) => s.no)).toEqual([1, 2, 3, 4]);
  expect(done.look.filter((l) => l.what.startsWith("원본에 있던 글이"))).toEqual([{ no: 1, what: "원본에 있던 글이 빠짐: '새벽 배송'" }]); // one line of eleven is told too
  // The second slide is finished before the third and the fourth begin, and they get to see it.
  expect(events.indexOf("2 끝")).toBeLessThan(Math.min(events.indexOf("3 시작"), events.indexOf("4 시작")));
  expect(asked.get(2)).toContain("3, 4장이 이 장의 틀을 그대로 따라 쓴다.");
  for (const n of [3, 4]) {
    expect(asked.get(n)).toContain("원본에서 2장과 같은 틀이다.");
    expect(asked.get(n)).toContain(".frame2{left:80px}");
    expect(asked.get(n)).not.toContain("[견본 1장");
  }

  // What they leave unsaid they have from the second slide.
  for (const no of [3, 4]) expect(done.slides.find((s) => s.no === no)!.css).toContain(`@scope (.scene[data-edit-id="s${no}"]){\n.frame2 { left: 80px; }\n}`);

  // One that the person has seen and picked leads the others.
  asked.clear();
  const seen = done.slides.find((s) => s.no === 4)!;
  await build(work, "swiss", oneByOne(), [seen]);
  expect([...asked.keys()].sort()).toEqual([1, 2, 3]);
  expect(asked.get(2)).toContain("원본에서 4장과 같은 틀이다.");
});
