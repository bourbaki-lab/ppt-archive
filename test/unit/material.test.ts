// What a model is given of long material: every number has to stand under its own page and its own file.
import { describe, expect, test } from "bun:test";
import type { Ask, Model } from "../../src/llm/types.ts";
import { fenced, fitted, inTime, mustHold, passages, pieces, readScans } from "../../src/make/material.ts";
import type { Source } from "../../src/material/index.ts";

const source = (name: string, text: string, scans: string[] = []): Source => ({ name, size: "", text, pictures: [], scans: scans.map((at) => ({ at, bytes: Buffer.alloc(0), ext: "png" as const })), missed: [] });
const asked: string[] = [];
const model = (room: number, answer: (a: Ask) => string, sees = true): Model => ({ name: "시험", sees, room, hands: 2, ask: async (a) => (asked.push(a.prompt), answer(a)) });
const slide = (...facts: string[]) => ({ title: "", say: "", facts, shows: "words", pictures: [] });
/** Every number with the page it stands under, as a reader of the piece would take it. */
const under = (part: string) => {
  let page = "", file = "";
  return part.split("\n").flatMap((line) => {
    file = line.match(/^\[파일: (.+)\]$/)?.[1] ?? file;
    page = line.match(/^\[(\d+)[쪽장]\]/)?.[1] ?? page;
    return [...line.matchAll(/값 (\d+)/g)].map((m) => ({ page, file, n: +m[1] }));
  });
};

test("줄을 그어 지운 글이 있으면 그렇다고 알려 준다", () => {
  expect(fenced("자료", "값은 ~~3만~~ 4만 원")).toContain("줄을 그어 지운 글");
  expect(fenced("자료", "값은 3~4만 원")).not.toContain("지운 글");
});
test("위 첨자와 합친 칸의 표시도, 자료에 있을 때만 뜻을 알려 준다", () => {
  expect(fenced("자료", "이용자는 51,077^1)명이다")).toContain("주석 번호는 뺀다");
  expect(fenced("자료", "| 조사 | 3.1억 | 〃 |")).toContain("합친 칸");
  expect(fenced("자료", "이용자는 51,077명이다")).not.toMatch(/첨자|합친/);
});
test("말이 없는 크롬은 치우고 기다리기를 그만둔다", async () => {
  let cleared = 0;
  const e = await inTime(() => new Promise(() => {}), 10, () => cleared++).catch((e: { why: string }) => e) as { why: string };
  expect([e.why, cleared]).toEqual(["network", 1]); // "other" would have the model asked for the same again
  expect(await inTime(async () => 3, 1000, () => cleared++)).toBe(3);
  await Bun.sleep(20);
  expect(cleared).toBe(1);
});

describe("긴 자료를 나눈다", () => {
  const pages = (k: number) => Array.from({ length: 60 }, (_, i) => `[${i + 1}쪽]\n\n# 보고 ${i + 1}\n${Array.from({ length: 12 }, (_, j) => `지점마다 센 값 ${k + (i + 1) * 100 + j}입니다.`).join("\n")}`).join("\n\n");
  test("조각마다 숫자가 제 쪽 아래에 있고, 빠진 것이 없다", () => {
    for (const size of [300, 900, 1800, 7000]) {
      const all = pieces(pages(0), size);
      for (const p of all) expect(p.length).toBeLessThanOrEqual(size + 80);
      const seen = all.flatMap(under);
      expect(seen).toHaveLength(720);
      expect(seen.filter((s) => Math.floor(s.n / 100) !== +s.page)).toEqual([]);
      expect(all.filter((p) => /\]\s*$/.test(p))).toEqual([]); // no mark is left behind at an end
    }
  });
  test("파일이 여럿이면 조각마다 파일 이름이 있다", () => {
    const text = `[파일: 2024년 결산.pdf]\n${pages(10000)}\n\n[파일: 2025년 결산.pdf]\n${pages(20000)}`;
    for (const { n, file, page } of pieces(text, 1500).flatMap(under)) expect([n, file, page]).toEqual([n, n < 20000 ? "2024년 결산.pdf" : "2025년 결산.pdf", String(Math.floor((n % 10000) / 100))]);
    const near = passages(text, [slide("값 20301 [2025년 결산.pdf 3쪽]")], 4000);
    expect(near).toContain("값 20301입");
    expect(under(near).filter((u) => u.file === "2025년 결산.pdf" && u.page === "3").length).toBeGreaterThan(5);
  });
  test("표가 잘리면 이어지는 조각에도 칸 이름을 적는다", () => {
    const table = `[시트: 매출]\n| 날짜 | 매출 |\n| --- | --- |\n${Array.from({ length: 200 }, (_, i) => `| ${i + 1}일 | ${1000 + i} |`).join("\n")}`;
    const all = pieces(table, 600);
    expect(all.length).toBeGreaterThan(4);
    for (const p of all) expect(p.startsWith("[시트: 매출]\n| 날짜 | 매출 |\n| --- | --- |\n| ")).toBe(true);
    expect(all.join("\n").match(/\| \d+일 \|/g)).toHaveLength(200);
  });
});

describe("한 번에 못 읽는 자료를 간추린다", () => {
  test("간추린 글이 길면 줄 끝에서 자르고 그렇게 말한다", async () => {
    const long = "매출이 늘었다는 이야기가 길게 이어진다.\n".repeat(3000);
    const { text, cut } = await fitted({ sources: [source("가.docx", long)], pictures: new Map() }, model(23_000, () => "간추린 줄입니다.\n".repeat(900)));
    expect(text.length).toBeLessThan(23_000 * 0.6);
    expect(cut).toContain("일부를 뺐습니다");
  });
  test("뒤에 올린 짧은 파일도 읽고, 덜 읽은 파일의 이름을 말한다", async () => {
    asked.length = 0;
    const big = "길게 이어지는 줄입니다.\n".repeat(16_000);
    const m = { sources: [source("가.pdf", big), source("나.pdf", big), source("핵심요약.docx", "영업이익 777억 원")], pictures: new Map() };
    const { cut } = await fitted(m, model(24_000, () => "짧게"));
    expect(asked.length).toBeLessThanOrEqual(15);
    expect(asked.some((a) => a.includes("777억"))).toBe(true);
    expect(cut).toMatch(/가\.pdf의 앞 \d+%, 나\.pdf의 앞 \d+%만/);
    expect(cut).not.toContain("핵심요약");
  });
  test("읽는 양이 너무 적은 모델은 시작하기 전에 거절한다", () => {
    expect(() => mustHold(model(5_700, () => ""))).toThrow("한 번에 읽을 수 있는 글이 적어");
    for (const room of [22_900, 24_000, 180_000]) expect(() => mustHold(model(room, () => ""))).not.toThrow();
  });
});

describe("사진으로 된 쪽", () => {
  const paper = source("계약.pdf", "[1쪽]\n앞 글\n\n[2쪽]\n\n[3쪽]\n뒤 글", ["2쪽"]);
  test("문서에 있던 꺾쇠괄호 줄을 쪽 표시로 여기지 않는다", async () => {
    const read = await readScans(paper, model(1, () => "**[2쪽]**\n# 계약서\n총 1,200만 원\n[별표 1]\n선반 | 340만 원\n[붙임]\n도장"));
    expect(read.text).toBe("[1쪽]\n앞 글\n\n[2쪽]\n# 계약서\n총 1,200만 원\n[별표 1]\n선반 | 340만 원\n[붙임]\n도장\n\n[3쪽]\n뒤 글");
    expect(read.missed).toEqual([]);
  });
  test("표시를 빠뜨린 답도 제자리에 넣고, 답이 없는 쪽은 말한다", async () => {
    expect((await readScans(paper, model(1, () => "옮긴 글"))).text).toContain("[2쪽]\n옮긴 글\n\n[3쪽]");
    const two = source("가.pdf", "[5쪽]\n\n[9쪽]\n", ["5쪽", "9쪽"]);
    const read = await readScans(two, model(1, () => "[9쪽]\n아홉"));
    expect(read.text).toContain("[9쪽]\n아홉");
    expect(read.missed.join()).toContain("5쪽은");
    expect((await readScans(two, model(1, () => "", false))).missed.join()).toContain("5·9쪽은");
  });
});
