// A presentation somebody already has stays the same one: nothing that stood in it may be left behind unnoticed.
import { describe, expect, test } from "bun:test";
import type { Ask, Model } from "../../src/llm/types.ts";
import { checkSeen, gone, series, showOf, unseen, type Original } from "../../src/make/original.ts";
import { makePlan, whole } from "../../src/make/plan.ts";
import type { Plan } from "../../src/make/types.ts";
import type { Material, Source } from "../../src/material/index.ts";
import type { Picture } from "../../src/material/types.ts";

const source = (name: string, size: string, text: string): Source => ({ name, size, text, pictures: [], scans: [], missed: [] });
const material = (...sources: Source[]): Material => ({ sources, pictures: new Map() });
const pages = (n: number, letters: number) => Array.from({ length: n }, (_, i) => `[${i + 1}쪽]\n${"가".repeat(letters)}`).join("\n\n");

test("발표 자료 하나만 왔을 때 원본으로 본다", () => {
  const is = (...s: Source[]) => !!showOf(material(...s));
  expect(is(source("소개서.pdf", "19쪽", pages(19, 200)))).toBe(true);
  expect(is(source("보고.pptx", "24장", pages(24, 2000)))).toBe(true);
  expect(is(source("보고서.pdf", "19쪽", pages(19, 1500)))).toBe(false); // pages full of prose are read, not shown
  expect(is(source("소개서.pdf", "2쪽", pages(2, 100)))).toBe(false);
  expect([is(source("소개서.pdf", "60쪽", pages(60, 100))), is(source("소개서.pdf", "61쪽", pages(61, 100)))]).toEqual([true, false]); // no deck may be longer
  expect(is(source("메모.docx", "5쪽", pages(5, 100)))).toBe(false);
  expect(is(source("소개서.pdf", "19쪽", pages(19, 200)), source("메모.md", "글자 40자", "메모"))).toBe(false);
});

describe("쪽을 보고 적은 것", () => {
  const page = (no: number, more = {}) => ({ page: no, title: "빵", words: "식빵", pictures: [], logos: [], ...more });
  test("빠진 쪽이 있으면 다시 묻고, 묻지 않은 쪽은 버린다", () => {
    expect(() => checkSeen({ pages: [page(1)] }, [1, 2])).toThrow("2쪽이 빠졌습니다.");
    expect(checkSeen({ pages: [page(1), page(9)] }, [1]).map((s) => s.page)).toEqual([1]);
  });
  test("네모가 아닌 로고 자리는 버린다", () => {
    const [seen] = checkSeen({ pages: [page(1, { logos: [{ name: "해밀", box: [100, 100, 300, 200] }, { name: "뒤집힘", box: [300, 200, 100, 100] }, { name: "밖", box: [0, 0, 4000, 100] }, { name: "없음" }] })] }, [1]);
    expect(seen.logos).toEqual([{ name: "해밀", own: false, box: [0.1, 0.1, 0.3, 0.2] }]);
  });
});

test("눈이 없는 LLM에는 파일이 말한 쪽마다의 글과 그림으로 원본을 적는다", () => {
  const picture = (about: string): Picture => ({ name: "", bytes: Buffer.alloc(0), ext: "png", w: 1, h: 1, about });
  const original = unseen({ sources: [source("소개서.pdf", "3쪽", "[1쪽]\n해밀 베이커리\n\n[2쪽]\n식빵\n\n바게트\n\n[3쪽]\n고맙습니다")], pictures: new Map([["그림1", picture("2쪽.")], ["그림2", picture("2쪽. 바게트")]]) })!;
  expect(original.pages).toEqual([
    { no: 1, title: "", words: "해밀 베이커리", pictures: [] },
    { no: 2, title: "", words: "식빵\n\n바게트", pictures: ["그림1", "그림2"] },
    { no: 3, title: "", words: "고맙습니다", pictures: [] },
  ]);
});

test("원본에 있던 글이 장에서 사라지면 안다", () => {
  const table = { no: 1, title: "", words: "| 상표 | 파는 곳 |\n| --- | --- |\n| 해밀 식빵 | 온누리 백화점 지하 |\n| 두레 바게트 | 새벽 시장 |\n\n- 아침 일곱 시에 굽습니다.", pictures: [] };
  expect(gone([table], "해밀 식빵 온누리 백화점 지하 두레 바게트 새벽 시장 아침 7시, 일곱 시에 굽습니다")).toEqual([]); // the names of the columns may go
  expect(gone([table], "해밀 식빵 온누리 백화점 지하")).toEqual(["두레 바게트", "새벽 시장", "아침 일곱 시에 굽습니다."]);
  // Notes were never on the slide, and what the reader wrote for a chart is nobody's word.
  const shown = { ...table, words: "[차트: 빵 매출, 세로 막대]\n\n| | 매출 |\n| --- | --- |\n| 식빵 | 48 |\n\n갓 구운 빵 [그림: 오븐]\n\n발표자 노트: 천천히 말합니다.\n그리고 인사합니다." };
  expect(gone([shown], "")).toEqual(["식빵", "48", "갓 구운 빵"]);
});

const original: Original = {
  pages: [
    { no: 1, title: "해밀 베이커리", words: "회사소개서", pictures: [] },
    { no: 2, title: "빵", words: "| 식빵 | 온누리 |", pictures: ["그림1", "그림2", "로고2"] },
    { no: 3, title: "과자", words: "마들렌", pictures: ["그림3"] },
    { no: 4, title: "", words: "", pictures: [] },
  ],
  logo: "로고1", color: "#c2410c",
};
const slide = (title: string, pages?: number[], pictures: string[] = [], shows = "words") => ({ title, say: "", facts: [], shows, pictures, ...(pages ? { pages } : {}) });
const plan = (...slides: Plan["slides"]): Plan => ({ title: "해밀 베이커리", audience: "", minutes: 5, aim: "", slides, telling: 2, designs: [] });

describe("원본의 순서", () => {
  test("빠뜨린 쪽은 다시 묻고, 그래도 빠지면 앞 장에 붙인다", () => {
    const short = plan(slide("표지", [1]), slide("빵", [2]));
    expect(() => whole(short, original, false)).toThrow("원본의 3쪽이 어느 장에도 없습니다."); // an empty page is no loss
    const { slides } = whole(short, original);
    expect(slides[1]).toMatchObject({ pages: [2, 3], facts: ["원본의 제목: 빵\n| 식빵 | 온누리 |", "원본의 제목: 과자\n마들렌"], pictures: ["그림1", "그림2", "로고2", "그림3"], shows: "picture" });
  });
  test("적지 않은 사진은 그 쪽이 있는 장에 넣고, 다른 쪽의 것은 뺀다", () => {
    const { slides } = whole(plan(slide("표지", [1], ["로고1", "그림3"]), slide("빵 하나", [2], ["그림1"]), slide("빵 둘", [2]), slide("과자", [3])), original);
    expect(slides.map((s) => s.pictures)).toEqual([["로고1"], ["그림1", "로고2"], ["그림2"], ["그림3"]]);
  });
  test("쪽 번호를 적지 않아도 장수가 같으면 그대로 짝짓는다", () => {
    expect(whole(plan(slide("가"), slide("나"), slide("다"), slide("라")), original, false).slides.map((s) => s.pages)).toEqual([[1], [2], [3], [4]]);
  });
});

test("사진이 같은 자리에 놓인 장끼리 한 틀로 묶고, 가장 찬 장을 앞에 둔다", () => {
  const spots: [number, number][] = [[0.05, 0.3], [0.37, 0.3], [0.69, 0.3], [0.05, 0.65], [0.37, 0.65], [0.69, 0.65]];
  const pictures: Material["pictures"] = new Map();
  const at = (page: number, some: number[], by = 0, wide = 0.27) => some.map((i) => {
    const name = `그림${pictures.size + 1}`;
    pictures.set(name, { name, about: "", ext: "jpeg", bytes: Buffer.alloc(0), w: 10, h: 10, on: { page, box: [spots[i][0] + by, spots[i][1], spots[i][0] + by + wide, spots[i][1] + 0.25] } } as Picture);
    return name;
  });
  const slides = [
    slide("표지", [1], at(1, [1])), // a single photograph is no frame
    slide("넷", [2], at(2, [0, 1, 2, 3], 0.01)),
    slide("여섯", [3], [...at(3, [0, 1, 2, 3, 4, 5]), "로고1"]),
    slide("큰 사진 둘", [4], at(4, [0, 4], 0.1, 0.5)),
    slide("또 여섯", [5], at(5, [0, 1, 2, 3, 4, 5])),
    slide("두 쪽을 합친 장", [6, 7], [...at(6, [0, 1]), ...at(7, [0, 1])]),
  ];
  const said = (...titles: string[]): Original => ({ pages: titles.map((title, i) => ({ no: i + 1, title, words: "", pictures: [] })), logo: null, color: null });
  expect(series(slides, said(), pictures)).toEqual([[3, 5, 2]]);
  // Pages of words are one frame when they carry one title.
  expect(series([1, 2, 3, 4, 5].map((n) => slide("", [n])), said("하는 일", "연혁", "하는 일", "", ""), pictures)).toEqual([[1, 3]]);
});

test("원본을 살릴 때는 새 이야기를 짜라고 하지 않는다", async () => {
  const asked: Ask[] = [];
  const answer = JSON.stringify({ title: "해밀 베이커리", slides: [1, 2, 3].map((n) => ({ title: `${n}`, pages: [n] })), designs: [{ id: "swiss", why: "" }] });
  const model: Model = { name: "시험", sees: true, room: 100_000, hands: 1, ask: async (a) => (asked.push(a), answer) };
  const m = material(source("소개서.pdf", "4쪽", pages(4, 100)));
  await makePlan(model, m, "글", { words: "", slides: 0 }, undefined, original);
  await makePlan(model, m, "글", { words: "", slides: 3 }, undefined, original);
  await makePlan(model, m, "글", { words: "", slides: 3 });
  const [kept, fewer, anew] = asked;
  expect(kept.system).toContain("새 이야기를 쓰는 일이 아니다");
  expect(kept.prompt).toContain("원본은 4쪽이다. 위에 장수를 적었으면 그대로 따르고, 아니면 4장 그대로 한다.");
  expect(fewer.prompt).toContain("꼭 3장으로 맞춘다.");
  expect(anew.system).not.toContain("새 이야기를 쓰는 일이 아니다");
});
