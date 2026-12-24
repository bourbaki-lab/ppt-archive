import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser } from "playwright-core";
import { openBrowser } from "../../src/browser.ts";
import { readFile } from "../../src/material/index.ts";
import { readPdf } from "../../src/material/pdf.ts";
import { handmade, printed } from "./make-pages.ts";

setDefaultTimeout(60_000);
const chrome = await openBrowser().catch(() => null);
const browser = chrome as Browser;
afterAll(() => chrome?.close());

/** Draws a picture of its own size and colours into every <img data-size="w,h">, so that no two are the same. */
const PAINT = `<script>document.querySelectorAll("img[data-size]").forEach((img, n) => {
  const [w, h] = img.dataset.size.split(",").map(Number);
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h }), pen = canvas.getContext("2d");
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) (pen.fillStyle = "rgb(" + [(x * 7 + y * 3 + n * 40) % 256, (x * y) % 256, (y * 5) % 256] + ")"), pen.fillRect(x, y, 4, 4);
  img.src = canvas.toDataURL("image/jpeg", 0.8);
})</script>`;
const page = (body: string, css = "") => `<!doctype html><html lang="ko"><meta charset="utf-8"><style>body{margin:0;font:11pt/1.7 "Apple SD Gothic Neo","Malgun Gothic",sans-serif}${css}</style>${body}${PAINT}`;
const read = async (html: string, options: Parameters<typeof printed>[2] = {}) => readPdf(await printed(browser, html, options), browser);
const times = (text: string, words: string) => text.split(words).length - 1;

/** The middle dot of a picture, as red, green and blue. */
const middleOf = async (bytes: Buffer, ext: string) => {
  const p = await browser.newPage();
  const dot = await p.evaluate(async (src) => {
    const image = Object.assign(new Image(), { src });
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const pen = canvas.getContext("2d")!;
    pen.drawImage(image, 0, 0);
    return [...pen.getImageData(image.width >> 1, image.height >> 1, 1, 1).data].slice(0, 3);
  }, `data:image/${ext};base64,${bytes.toString("base64")}`);
  await p.close();
  return dot;
};

describe.skipIf(!chrome)("PDF의 그림", () => {
  test("사진이 큰 쪽을 찍고 나서도 그림을 모두, 금방 가져온다", async () => {
    const started = Date.now();
    const slides = [1, 2, 3].map((n) => `<section><h1>새 매장 ${n} 입구</h1><img data-size="660,400"></section>`).join("");
    const { text, pictures, missed } = await read(page(slides, "section{width:960px;height:540px;break-after:page}h1{margin:0;font-size:30px}img{display:block;width:900px;height:440px}"), { width: "960px", height: "540px", format: undefined });
    expect([pictures.map((p) => p.about), missed]).toEqual([["1쪽.", "2쪽.", "3쪽."], []]);
    for (const n of [1, 2, 3]) expect(text).toContain(`새 매장 ${n} 입구`);
    expect(Date.now() - started).toBeLessThan(25_000);
  });

  test("그림이 백오십 개를 넘으면 앞의 것만 가져오고 그렇다고 말한다", async () => {
    const { pictures, missed } = await read(page(`<p>지점마다 사진을 한 장씩 모았다. 모두 152장이고, 2026년 3월에 찍었다.</p>${Array.from({ length: 152 }, (_, i) => `<img data-size="${170 + i},130">`).join("")}`, "img{width:100pt;height:75pt;margin:8pt}"));
    expect([pictures.length, missed]).toEqual([150, ["그림이 많아 앞의 150개만 가져왔습니다."]]);
  });

  test("그림에 덧칠한 곳은 덧칠한 채로 가져온다", async () => {
    const { pictures } = await read(page(`<p>신분을 확인한 서류이다. 가운데에 있던 번호 330,112는 가렸다.</p><div style="position:relative;width:300pt"><img data-size="600,400" style="width:300pt;display:block"><i style="position:absolute;left:100pt;top:70pt;width:100pt;height:60pt;background:#000"></i></div>`));
    expect(pictures.length).toBe(1);
    expect(Math.max(...(await middleOf(pictures[0].bytes, pictures[0].ext)))).toBeLessThan(12);
  });
});

describe.skipIf(!chrome)("PDF의 글", () => {
  test("쪽 번호만 다른 줄은 되풀이로, 숫자가 다른 줄은 글로 본다", async () => {
    const months = Array.from({ length: 4 }, (_, i) => `<section><header><span>한빛유통 2026년 사업 보고서</span><span>${i + 1}</span></header><p>${i + 4}월에는 매장이 ${312 + i * 17}곳이었다.</p><div class="gap"></div><p>직원은 ${1450 + i * 31}명이었다.</p></section>`).join("");
    const { text } = await read(page(months, "section{height:1080px;break-after:page;padding:20px 50px 0}section:last-of-type{break-after:auto}header{display:flex;justify-content:space-between;font-size:9pt}p{margin:6px 0}.gap{height:950px}"), { margin: {} });
    expect(times(text, "한빛유통 2026년 사업 보고서")).toBe(1);
    for (let i = 0; i < 4; i++) for (const said of [`${i + 4}월에는 매장이 ${312 + i * 17}곳이었다.`, `직원은 ${1450 + i * 31}명이었다.`]) expect(text).toContain(said);
  });

  test("쪽을 넘어가는 표는 쪽마다 머리를 지니고, 비고가 여러 줄이어도 갈라지지 않는다", async () => {
    const remark = ["하반기에 새 매장이 문을 열면서 매출이 크게 늘었고 직원도 함께 늘었다", "", "원자재 값이 올라 이익은 제자리이다"];
    const rows = Array.from({ length: 50 }, (_, i) => `<tr><td>${"가나다라마바사아자차"[i % 10]} 지점</td><td>${1200 + i * 37}</td><td>${1350 + i * 41}</td><td>${1490 + i * 43}</td><td class="r">${remark[i % 3]}</td></tr>`).join("");
    for (const lines of ["", "tr{border-bottom:.5pt solid #999}"]) {
      const { text } = await read(page(`<table><thead><tr><th>구분</th><th>2023</th><th>2024</th><th>2025</th><th>비고</th></tr></thead>${rows}</table>`, `table{border-collapse:collapse;width:100%}tr{break-inside:avoid}td,th{text-align:left;padding:3pt 14pt}.r{width:100pt}${lines}`), { margin: { top: "12mm", bottom: "12mm", left: "15mm", right: "15mm" } });
      for (let i = 0; i < 50; i++) expect(text).toContain(`| ${1200 + i * 37} | ${1350 + i * 41} | ${1490 + i * 43} | ${remark[i % 3]} |`);
      expect(times(text, "| 구분 | 2023 | 2024 | 2025 | 비고 |")).toBe(times(text, "쪽]"));
    }
  });

  test("덮어 가린 글은 넘기지 않고 그렇다고 말한다. 형광펜과 테두리는 가린 것이 아니다", async () => {
    const box = (style: string) => `<i style="position:absolute;inset:0;${style}"></i>`;
    const line = (words: string, style: string) => `<p style="position:relative;width:260pt">${words}${box(style)}</p>`;
    const { text, missed } = await read(page(`<h1>계약 요약</h1>${line("옛 매출 9,999억 원", "background:#000")}${line("담당자 전화 010-5550-1234", "background:#fff")}${line("올해 매출 1,204억 원", "background:rgba(255,235,0,.4)")}${line("내년 목표 1,350억 원", "border:2pt solid #c00")}${line("고객 만족도 92점", "background:#ff0;mix-blend-mode:multiply")}`));
    expect(text).not.toMatch(/9,999|5550|담당자/);
    for (const said of ["올해 매출 1,204억 원", "내년 목표 1,350억 원", "고객 만족도 92점"]) expect(text).toContain(said);
    expect(missed).toEqual(["1쪽에는 색을 덮어 가린 글이 있습니다. 가려진 글은 넣지 않았습니다."]);
  });

  test("붙은 메모는 넣지 않았다고 말한다", async () => {
    const stream = "BT /F1 18 Tf 72 700 Td (Sales grew by 12.4 percent in 2026) Tj ET";
    const mark = (kind: string, words: string) => `<</Type/Annot/Subtype/${kind}/Rect[72 690 300 720]/QuadPoints[72 720 300 720 72 690 300 690]/Contents(${words})>>`;
    const { text, missed } = await readPdf(handmade([
      "<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Annots[6 0 R 7 0 R 8 0 R]/Resources<</Font<</F1 5 0 R>>>>>>",
      `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
      mark("Text", "It is 13.1 in the new count"), mark("Highlight", "grew by 12.4"), mark("Highlight", "check this"),
    ]), browser);
    expect(text).toContain("12.4 percent");
    expect(missed).toEqual(["1쪽에 붙은 메모 2개는 넣지 않았습니다. 필요한 내용은 글로 적어 주세요."]);
  });
});

describe.skipIf(!chrome)("그만 읽기", () => {
  test("읽는 도중에 그만두라고 하면 곧바로 멈춘다", async () => {
    const files = { "끝없는.html": Buffer.from("<p>매출 311억 원<script>for(;;);</script>"), "두꺼운.pdf": await printed(browser, page(`<p>매출 311억 원</p>`.repeat(4000))) };
    for (const [name, bytes] of Object.entries(files)) {
      const stop = new AbortController();
      const reading = readFile({ name, bytes }, browser, stop.signal).catch((e) => e);
      setTimeout(() => stop.abort(new Error("그만")), 300);
      const started = Date.now();
      expect((await reading).message).toBe("그만");
      expect(Date.now() - started).toBeLessThan(2500);
    }
    expect((await readFile({ name: "짧은.html", bytes: Buffer.from("<p>매출 311억 원</p>") }, browser, new AbortController().signal)).text).toBe("매출 311억 원");
  });
});
