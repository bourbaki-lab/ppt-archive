import { expect, test } from "bun:test";

test("누락 쪽을 복구할 때 원래 계획의 쪽·사실·사진 배열을 보존하면 재시도 때 누락을 숨기지 않는다", async () => {
  const matches = await (async () => {
    const { whole } = await import("../../src/make/plan.ts");
    const page = (no: number, title: string, words: string, pictures: string[] = []) => ({ no, title, words, pictures });
    const slide = (pages: number[], pictures: string[] = []) => ({
      pages,
      title: "슬라이드",
      say: "",
      facts: [] as string[],
      shows: "words",
      pictures,
    });
    const plan = (...slides: ReturnType<typeof slide>[]) => ({ title: "자료", audience: "", minutes: 5, aim: "", slides, telling: 2, designs: [] });
    const orig = (...pages: ReturnType<typeof page>[]) => ({ pages, logo: null, color: null });

    const p = plan(slide([1]));
    const o = orig(page(1, "표지", "앞"), page(2, "사진", "뒤", ["그림1"]));
    const snapshot = JSON.stringify(p);
    const result = whole(p, o);
    return JSON.stringify(p) === snapshot && result.slides[0].pictures.includes("그림1") && result.slides[0].pages?.length === 2;
  })();
  expect(matches).toBe(true);
});

test("본문이 없어도 제목만 있는 원본 쪽을 누락 검사와 복구에 포함한다", async () => {
  const matches = await (async () => {
    const { whole } = await import("../../src/make/plan.ts");
    const page = (no: number, title: string, words: string, pictures: string[] = []) => ({ no, title, words, pictures });
    const slide = (pages: number[], pictures: string[] = []) => ({
      pages,
      title: "슬라이드",
      say: "",
      facts: [] as string[],
      shows: "words",
      pictures,
    });
    const plan = (...slides: ReturnType<typeof slide>[]) => ({ title: "자료", audience: "", minutes: 5, aim: "", slides, telling: 2, designs: [] });
    const orig = (...pages: ReturnType<typeof page>[]) => ({ pages, logo: null, color: null });

    const p = plan(slide([1]));
    const o = orig(page(1, "첫 쪽", "자료"), page(2, "신규 공급처", ""), page(3, "", ""));
    let lost = false;
    try {
      whole(p, o, false);
    } catch (e) {
      lost = String(e).includes("2쪽");
    }
    const out = whole(p, o).slides[0];
    return lost && out.pages?.join() === "1,2" && out.facts.some((f) => f.includes("신규 공급처"));
  })();
  expect(matches).toBe(true);
});

test("다른 쪽 사진을 걸러낸 뒤에 사진 슬라이드인지 판정해 빈 그림틀을 방지한다", async () => {
  const matches = await (async () => {
    const { whole } = await import("../../src/make/plan.ts");
    const page = (no: number, title: string, words: string, pictures: string[] = []) => ({ no, title, words, pictures });
    const slide = (pages: number[], pictures: string[] = []) => ({
      pages,
      title: "슬라이드",
      say: "",
      facts: [] as string[],
      shows: "words",
      pictures,
    });
    const plan = (...slides: ReturnType<typeof slide>[]) => ({ title: "자료", audience: "", minutes: 5, aim: "", slides, telling: 2, designs: [] });
    const orig = (...pages: ReturnType<typeof page>[]) => ({ pages, logo: null, color: null });

    const p = plan(slide([1], ["그림2"]), slide([2]));
    const o = orig(page(1, "먼저", "가"), page(2, "나중", "나", ["그림2"]));
    const [a, b] = whole(p, o).slides;
    return a.pictures.length === 0 && a.shows === "words" && b.shows === "picture" && b.pictures.join() === "그림2";
  })();
  expect(matches).toBe(true);
});

test("계획의 쪽 번호에서 중복·소수·불리언을 제외해 실제 쪽과 대응시킨다", async () => {
  const matches = await (async () => {
    const { checkPlan } = await import("../../src/make/plan.ts");
    const slides = [
      { title: "앞", pages: ["1", 1, 1.2, false, true, 2, 2, "Infinity", null] },
      { title: "중간", pages: [true, 1.5] },
      { title: "끝" },
    ];
    const p = checkPlan({ title: "발표", slides, designs: ["swiss"] }, { sources: [], pictures: new Map() });
    return p.slides[0].pages?.join() === "1,2" && p.slides[1].pages === undefined;
  })();
  expect(matches).toBe(true);
});

test("표현 방식 목록에서 객체의 상속 속성을 제외해 잘못된 그림 이름을 거부한다", async () => {
  const matches = await (async () => {
    const { knowsShow, showName } = await import("../../src/make/guide.ts");
    return knowsShow("picture") && knowsShow("column") && ["constructor", "toString", "__proto__"].every((k) => !knowsShow(k) && showName(k) === k);
  })();
  expect(matches).toBe(true);
});

test("차트와 도식 속성의 대소문자 및 등호 양쪽 공백을 허용해 재작성 안내를 찾는다", async () => {
  const matches = await (async () => {
    const { drawnIn } = await import("../../src/make/guide.ts");
    const got = drawnIn(`<figure DATA-DIAGRAM = '{"type":"steps"}'></figure><figure data-chart = "{&quot;type&quot;:&quot;column&quot;}"></figure>`);
    return got.join() === "steps,column";
  })();
  expect(matches).toBe(true);
});

test("시각 판독에서 같은 쪽이 중복되면 하나를 임의로 선택하지 않고 재질의한다", async () => {
  const matches = await (async () => {
    const { checkSeen } = await import("../../src/make/original.ts");
    if (checkSeen({ pages: [{ page: "1" }, { page: 2 }] }, [1, 2]).length !== 2) return false;
    try {
      checkSeen(
        {
          pages: [
            { page: 1, words: "앞" },
            { page: "1", words: "뒤" },
          ],
        },
        [1],
      );
      return false;
    } catch (e) {
      return String(e).includes("1쪽");
    }
  })();
  expect(matches).toBe(true);
});

test("로고나 삽화의 누락 좌표를 0으로 취급하지 않아 잘못된 영역을 잘라내지 않는다", async () => {
  const matches = await (async () => {
    const { checkSeen } = await import("../../src/make/original.ts");
    const logos = [null, "", false, "0", 0].map((x, i) => ({ name: String(i), box: [x, 0, 450, 400] }));
    const [s] = checkSeen({ pages: [{ page: 1, logos, drawings: [{ shows: "나무", box: [0, null, 500, 500] }] }] }, [1]);
    return s.logos.map((l) => l.name).join() === "3,4" && s.drawings.length === 0;
  })();
  expect(matches).toBe(true);
});

test("시각 판독이 빈 본문을 반환해도 파일에서 추출한 본문과 노트를 유지한다", async () => {
  const matches = await (async () => {
    const { study } = await import("../../src/make/original.ts");
    const leaves = [1, 2, 3].map((no) => ({ no, bytes: Buffer.alloc(0), fine: Buffer.alloc(0), ext: "jpeg" as const }));
    const s = {
      name: "report.pptx",
      size: "3장",
      text: "[1장]\n매출은 182건\n\n발표자 노트: 오전\n\n[2장]\n검토\n\n[3장]\n마침",
      pictures: [],
      scans: [],
      missed: [],
      leaves,
    };
    const model = {
      name: "mock",
      hands: 1,
      sees: true,
      room: 80000,
      ask: async () => JSON.stringify({ pages: [1, 2, 3].map((page) => ({ page, words: "" })) }),
    };
    const result = await study(
      { sources: [s], pictures: new Map() },
      model,
      async () => {
        throw Error("unexpected");
      },
      (fn) => fn(),
    );
    return result?.original.pages[0].words === "매출은 182건\n\n발표자 노트: 오전" && result?.original.pages[1].words === "검토";
  })();
  expect(matches).toBe(true);
});

test("윈도 줄바꿈을 쓰는 원본도 쪽별로 분리해 다음 쪽 본문이 섞이지 않게 한다", async () => {
  const matches = await (async () => {
    const { unseen } = await import("../../src/make/original.ts");
    const s = { name: "a.pptx", size: "3장", text: "[1장]\r\n첫째\r\n\r\n[2장]\r\n둘째\r\n\r\n[3장]\r\n셋째", pictures: [], scans: [], missed: [] };
    return (
      unseen({ sources: [s], pictures: new Map() })
        ?.pages.map((p) => p.words)
        .join() === "첫째,둘째,셋째"
    );
  })();
  expect(matches).toBe(true);
});

test("한글 자모의 유니코드 결합 방식을 통일해 원본과 동일한 표기가 누락으로 잡히지 않도록 한다", async () => {
  const matches = await (async () => {
    const { gone } = await import("../../src/make/original.ts");
    const pages = [{ no: 1, title: "", words: "식품도매".normalize("NFD"), pictures: [] }];
    return gone(pages, "식품도매").length === 0 && gone(pages, "소매영업").length === 1;
  })();
  expect(matches).toBe(true);
});

test("긴 줄을 분할할 때 UTF-16 서로게이트 쌍을 보호해 조각별로 인코딩해도 이모지와 확장 한자가 보존된다", async () => {
  const matches = await (async () => {
    const { pieces } = await import("../../src/make/material.ts");
    const text = "가나다라마바사아자🚀목표𠀋".repeat(7);
    return [1, 10, 16].every(
      (n) =>
        pieces(text, n)
          .map((p) => Buffer.from(p).toString())
          .join("") === text,
    );
  })();
  expect(matches).toBe(true);
});

test("발표자 노트의 계산 결과는 크기와 부호가 모두 일치해야 근거로 인정한다", async () => {
  const matches = await (async () => {
    const { knownNumbers, sums } = await import("../../src/make/numbers.ts");
    const known = knownNumbers("31건과 48건");
    return (
      sums("셈: 31 − 48 = 17", known).length === 0 &&
      sums("셈: 48 − 31 = -17", known).length === 0 &&
      sums("셈: 31 − 48 = −17", known).join() === "17" &&
      sums("셈: 48 − 31 = 17", known).join() === "17"
    );
  })();
  expect(matches).toBe(true);
});

test("십만·십억처럼 십을 곱한 단위는 실제 금액으로 환산하되 십으로 시작하는 낱말은 제외한다", async () => {
  const matches = await (async () => {
    const { knownNumbers, numbersIn, strangers } = await import("../../src/make/numbers.ts");
    const values = numbersIn("지원금 3십만 원, 총액 4십억 원");
    return (
      values.includes(300000) &&
      values.includes(4000000000) &&
      !numbersIn("3십자").includes(30) &&
      strangers("2십만 원", "", knownNumbers("2명")).length === 1 &&
      strangers("2십만 원", "", knownNumbers("200,000원")).length === 0
    );
  })();
  expect(matches).toBe(true);
});

test("오후 12시는 정오로 해석해 자정인 24시를 잘못 승인하지 않는다", async () => {
  const matches = await (async () => {
    const { knownNumbers, strangers } = await import("../../src/make/numbers.ts");
    const known = knownNumbers("오후 12시 개장, 오후 7시 폐장");
    return strangers("24시", "", known).join() === "24" && strangers("12시와 19시", "", known).length === 0;
  })();
  expect(matches).toBe(true);
});

test("쉼표가 천 단위 구분자가 아니면 나열된 숫자로 나누어 엉뚱한 합성 숫자를 거부한다", async () => {
  const matches = await (async () => {
    const { knownNumbers, numbersIn, strangers } = await import("../../src/make/numbers.ts");
    const values = numbersIn("28,49,51명 1,234,567.80원");
    return (
      numbersIn("28,49만").includes(490000) &&
      !numbersIn("28,49만").includes(28490000) &&
      numbersIn("34,48 million").includes(48000000) &&
      values.includes(28) &&
      values.includes(49) &&
      values.includes(51) &&
      !values.includes(284951) &&
      values.includes(1234567.8) &&
      strangers("28,49명", "", knownNumbers("28명 49명")).length === 0 &&
      strangers("2849명", "", knownNumbers("28,49명")).length === 1
    );
  })();
  expect(matches).toBe(true);
});

test("영문 표의 단위가 trillions라면 조 단위로 환산해 원본과 검증한다", async () => {
  const matches = await (async () => {
    const { knownNumbers, strangers } = await import("../../src/make/numbers.ts");
    const known = knownNumbers("Revenue (in trillions) 3.7");
    return strangers("매출 3조 7천억 원", "", known).length === 0 && strangers("매출 37조 원", "", known).length === 1;
  })();
  expect(matches).toBe(true);
});
