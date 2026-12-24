import { describe, expect, test } from "bun:test";
import { designs } from "../../src/designs.ts";
import { batches, forPeople } from "../../src/make/build.ts";
import { checkPlan, filled, spread } from "../../src/make/plan.ts";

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
