import { describe, expect, test } from "bun:test";
import { designs } from "../../src/designs.ts";
import { batches, forPeople } from "../../src/make/build.ts";
import { drawingHelp, drawnIn } from "../../src/make/guide.ts";
import { checkPlan, filled, spread, suited } from "../../src/make/plan.ts";

const by = new Map(designs().map((d) => [d.id, d]));
const list = (ids: string[]) => ids.map((id) => ({ id, why: "" }));

describe("견본 다섯 개", () => {
  test("LLM이 적게 골라도 다음 다섯 개까지 채운다", () => {
    const ten = filled(list(["consulting", "swiss", "newspaper", "magazine", "chalkboard"]));
    expect(new Set(ten.map((s) => s.id)).size).toBe(10);
    expect(ten.slice(0, 5).map((s) => s.id)).toEqual(["consulting", "swiss", "newspaper", "magazine", "chalkboard"]);
  });
  test("처음 다섯은 한 갈래에서 둘까지, 그림이 사진이 되는 것은 하나까지다", () => {
    const groups = Map.groupBy(designs(), (d) => d.group);
    const same = [...groups.values()].find((g) => g.length >= 6)!.slice(0, 6);
    const photos = designs().filter((d) => d.photos?.art && d.group !== same[0].group).slice(0, 3);
    const others = [...groups.values()].map((g) => g.find((d) => !d.photos?.art)!).filter((d) => d.group !== same[0].group);
    const all = list([...same, ...photos, ...others].map((d) => d.id));
    const first = spread(all).slice(0, 5).map((s) => by.get(s.id)!);
    expect(first.filter((d) => d.group === same[0].group).length).toBeLessThanOrEqual(2);
    expect(first.filter((d) => d.photos?.art).length).toBeLessThanOrEqual(1);
    expect(spread(all).map((s) => s.id).sort()).toEqual(all.map((s) => s.id).sort()); // only the order changes
  });
});

test("계획의 사실을 객체로 적거나 디자인을 적게 골라도 쓸 수 있다", () => {
  const slides = [1, 2, 3].map((n) => ({ title: `${n}장`, facts: [{ fact: "저녁 48건", place: "[3쪽]" }, "낮 31건 [3쪽]"], shows: "words" }));
  const plan = checkPlan({ title: "제목", slides, designs: [{ id: "swiss", why: "" }, { id: "없는 것" }, null] }, { sources: [], pictures: new Map() });
  expect(plan.slides[0].facts).toEqual(["저녁 48건 [3쪽]", "낮 31건 [3쪽]"]);
  expect(plan.designs.map((d) => d.id)).toEqual(["swiss"]);
  expect(() => checkPlan({ title: "제목", slides, designs: [] }, { sources: [], pictures: new Map() })).toThrow("designs");
});

test("장수를 고르면 그 수를 지키고, 고르지 않으면 자료를 따른다", () => {
  const none = { sources: [], pictures: new Map() };
  const plan = (n: number) => ({ title: "제목", slides: Array.from({ length: n }, (_, i) => ({ title: `${i + 1}장` })), designs: [{ id: "swiss", why: "" }] });
  expect(checkPlan(plan(60), none, 60).slides).toHaveLength(60);
  expect(() => checkPlan(plan(14), none, 20)).toThrow("20장으로 짜야 하는데 14장입니다.");
  expect(checkPlan(plan(14), none).slides).toHaveLength(14);
  expect(() => checkPlan(plan(61), none)).toThrow("60장을 넘길 수 없습니다.");

  const of = (name: string, size: string, letters: number) => ({ name, size, text: "가".repeat(letters), pictures: [], scans: [], missed: [] });
  const count = (...sources: ReturnType<typeof of>[]) => suited({ sources, pictures: new Map() });
  expect(count(of("회사소개서.pdf", "19쪽", 5616))).toBe(19); // it is a presentation already
  expect(count(of("분기 보고.pptx", "24장", 30_000))).toBe(24);
  expect(count(of("두꺼운 소개서.pdf", "80쪽", 20_000))).toBe(30);
  expect(count(of("메모.md", "글자 120자", 120))).toBe(5);
  expect(count(of("보고서.docx", "6쪽", 5000))).toBe(10);
  expect(count(of("책.pdf", "300쪽", 400_000))).toBe(20);
  expect(count(of("매출.xlsx", "시트 3개", 300_000))).toBe(11);
  expect(count(of("분기 보고.pptx", "12장", 4000), of("메모.md", "글자 600자", 600))).toBe(14);
});

test("사람에게 하는 말에는 HTML 이야기가 없다", () => {
  expect(forPeople("차트가 아직 그려지지 않음: hanjang draw로 그리기")).toBeNull();
  expect(forPeople("가려진 글자 '매출': 위에 <div class=\"box\">(s2-box)이 덮음")).toBe("가려진 글자 '매출'");
  expect(forPeople("차트: 값 4,812이 axis.max 4000에 걸려 잘림. axis.max를 지우기")).toBe("차트: 값 4,812이(가) 차트의 축을 벗어나 잘림");
  expect(forPeople("칸을 31px 넘친 글자 '가나다'")).toBe("칸을 31픽셀 넘친 글자 '가나다'");
  expect(forPeople("자료에서 찾지 못한 숫자: 512억")).toBe("자료에서 찾지 못한 숫자: 512억");
});

test("장은 두세 장씩 묶고, 한꺼번에 묻는 수를 넘기지 않아도 될 만큼만 나눈다", () => {
  expect(batches([1, 2, 3, 4, 5, 6, 7, 8, 9], 4).map((b) => b.length)).toEqual([2, 2, 2, 3]);
  expect(batches([1, 2], 4)).toEqual([[1, 2]]);
  for (const n of [1, 5, 12, 40]) for (const hands of [1, 3, 8]) expect(batches(Array.from({ length: n }, (_, i) => i), hands).flat()).toHaveLength(n);
});

test("장에 이미 그려 넣은 그림은 계획에 없던 것이어도 적는 법을 찾는다", () => {
  const html = `<figure data-diagram='{"type":"steps","items":["신청","지급"]}'></figure><figure data-chart="{&quot;type&quot;:&quot;column&quot;}"></figure><figure data-diagram='{"type":"없는그림"}'></figure>`;
  expect(drawnIn(html)).toEqual(["steps", "column"]);
  expect(drawingHelp(drawnIn(html))).toContain('{"type":"steps","items":[{"name":"신청"');
  expect(drawingHelp(drawnIn("<p>글뿐</p>"))).toBe("");
});
