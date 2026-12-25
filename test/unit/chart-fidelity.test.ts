import { expect, test } from "bun:test";

test("축 눈금 간격이 값보다 훨씬 커도 반올림으로 축의 폭이 0이 되는 것을 막는다", async () => {
  const matches = await (async () => {
    const { niceScale } = await import("../../src/chart/spec.ts");
    const pos = niceScale(0, 1e-9, { step: 100 });
    const neg = niceScale(-1e-9, 0, { step: 100 });
    return (
      niceScale(0, 0, { step: 1e15 }).max > 0 &&
      pos.max >= 1e-9 &&
      pos.min === 0 &&
      neg.min <= -1e-9 &&
      neg.max === 0 &&
      pos.ticks.length >= 2 &&
      neg.ticks.length >= 2
    );
  })();
  expect(matches).toBe(true);
});

test("산점도 세로축의 자동 범위를 구할 때 막대용 원점이 관측값에 섞이지 않게 한다", async () => {
  const matches = await (async () => {
    const { layoutChart } = await import("../../src/chart/svg.ts");
    const { roughWidth } = await import("../../src/chart/labels.ts");
    const { value, x } = layoutChart({ type: "scatter", series: [{ name: "점", x: [100, 102], values: [100, 102] }] }, 600, 350, 16, roughWidth);
    return value.min > 90 && value.min <= 100 && value.max >= 102 && value.min === x?.min;
  })();
  expect(matches).toBe(true);
});

test("음수가 있는 100% 누적 차트는 음수 쪽에도 비율 축을 확보한다", async () => {
  const matches = await (async () => {
    const { layoutChart } = await import("../../src/chart/svg.ts");
    const { roughWidth } = await import("../../src/chart/labels.ts");
    const frame = (v: number) =>
      layoutChart(
        {
          type: "column",
          stacked: "percent",
          categories: ["가"],
          series: [
            { name: "A", values: [v] },
            { name: "B", values: [3] },
          ],
        },
        500,
        300,
        16,
        roughWidth,
      ).value;
    return frame(-3).min <= -0.5 && frame(-3).max >= 0.5 && frame(3).min === 0 && frame(3).max === 1;
  })();
  expect(matches).toBe(true);
});

test("100% 누적 차트의 잘림 검사는 원래 값 대신 누적 비율과 사용자가 지정한 축 범위를 비교한다", async () => {
  const matches = await (async () => {
    const { chartProblems } = await import("../../src/chart/spec.ts");
    const errors = (max: number) =>
      chartProblems({
        type: "column",
        stacked: "percent",
        axis: { max },
        categories: ["합계"],
        series: [
          { name: "A", values: [20] },
          { name: "B", values: [80] },
        ],
      }).errors;
    return errors(0.9).some((m) => m.includes("axis.max")) && !errors(1).length;
  })();
  expect(matches).toBe(true);
});

test("원·도넛 차트의 계열별 숫자 서식이 비율인지 실제 수량인지 판단해 단위와 원래 값을 지킨다", async () => {
  const matches = await (async () => {
    const { drawChart } = await import("../../src/chart/svg.ts");
    const style = { size: 16, ink: "#111", font: "sans-serif" };
    const pie = (format: string) =>
      drawChart({ type: "pie", categories: ["가", "나"], series: [{ name: "수", values: [30, 10], format }] }, 500, 300, style);
    return pie('0"명"').includes(">30명</text>") && pie('0"명"').includes(">10명</text>") && pie("0.0%").includes(">75.0%</text>");
  })();
  expect(matches).toBe(true);
});

test("음수 막대도 양수 막대처럼 사용자가 축을 좁혔을 때 기준점 0을 포함한다", async () => {
  const matches = await (async () => {
    const { layoutChart } = await import("../../src/chart/svg.ts");
    const { roughWidth } = await import("../../src/chart/labels.ts");
    const range = (type: "bar" | "column" | "line") =>
      layoutChart({ type, categories: ["A", "B"], axis: { max: -5 }, series: [{ name: "값", values: [-20, -10] }] }, 600, 400, 18, roughWidth).value;
    return range("bar").max === 0 && range("column").max === 0 && range("line").max === -5;
  })();
  expect(matches).toBe(true);
});

test("큰 기준값 주변의 촘촘한 눈금을 유효숫자 12자리로 뭉개지 않고 구별한다", async () => {
  const matches = await (async () => {
    const { niceScale } = await import("../../src/chart/spec.ts");
    const start = 1e15;
    const { ticks } = niceScale(start, start + 8, { min: start, max: start + 8, step: 1 });
    return ticks.length === 9 && ticks.every((v, i) => v === start + i) && niceScale(0, 0.3, { step: 0.1, max: 0.3 }).ticks[3] === 0.3;
  })();
  expect(matches).toBe(true);
});

test("산점도에서 가로축 눈금과 축선의 표시 설정을 각각 반영한다", async () => {
  const matches = await (async () => {
    const { drawChart } = await import("../../src/chart/svg.ts");
    const style = { size: 16, ink: "#111", font: "sans-serif" };
    const scatter = (hide: boolean, line: boolean) =>
      drawChart(
        { type: "scatter", axis: { hide: true }, xAxis: { hide, line, title: "가로" }, series: [{ name: "점", x: [2, 4], values: [3, 5] }] },
        600,
        400,
        style,
      );
    const hidden = scatter(true, true),
      bare = scatter(false, false);
    return (
      !/>[0-9.]+<\/text>/.test(hidden) &&
      hidden.includes(">가로</text>") &&
      hidden.includes("<line ") &&
      />[0-9.]+<\/text>/.test(bare) &&
      !bare.includes("<line ")
    );
  })();
  expect(matches).toBe(true);
});

test("음수 서식이 양수 서식과 같아도 두 번째 구간이 직접 지정된 경우 부호를 덧붙이지 않는다", async () => {
  const matches = await (async () => {
    const { formatNumber } = await import("../../src/chart/spec.ts");
    return formatNumber(-12, "0;0") === "12" && formatNumber(-12, "0") === "−12" && formatNumber(-12, "0;(0)") === "(12)";
  })();
  expect(matches).toBe(true);
});

test("숫자 서식의 필수 정수 자리 수를 반영해 앞자리 0을 보존한다", async () => {
  const matches = await (async () => {
    const { formatNumber } = await import("../../src/chart/spec.ts");
    return formatNumber(7, "000") === "007" && formatNumber(12.5, '0000.0"번"') === "0012.5번" && formatNumber(1234, "000") === "1234";
  })();
  expect(matches).toBe(true);
});

test("숫자 서식에서 따옴표나 이스케이프로 보호된 밑줄이 단위와 함께 사라지지 않도록 한다", async () => {
  const matches = await (async () => {
    const { formatNumber } = await import("../../src/chart/spec.ts");
    return formatNumber(25, '0"매출_원"') === "25매출_원" && formatNumber(3, "0\\_개") === "3_개" && formatNumber(9, "0_)") === "9";
  })();
  expect(matches).toBe(true);
});

test("차트의 논리값 옵션에 문자열 false가 들어가면 켜진 것으로 해석하지 않고 위치를 알려 준다", async () => {
  const matches = await (async () => {
    const { parseChart } = await import("../../src/chart/spec.ts");
    const rejects = (v: unknown) => {
      try {
        parseChart(JSON.stringify(v));
        return false;
      } catch (e) {
        return e instanceof Error && e.message.startsWith("data-chart:");
      }
    };
    const base = { type: "column", categories: ["A"], series: [{ name: "값", values: [1] }] };
    return (
      rejects({ ...base, grid: "false" }) &&
      rejects({ ...base, axis: { hide: "false" } }) &&
      rejects({ ...base, series: [{ values: [1], line: "false" }] }) &&
      !rejects({ ...base, grid: false, xAxis: { line: false, hide: null } })
    );
  })();
  expect(matches).toBe(true);
});

test("연표가 범위를 벗어난 시·분을 다음 시간으로 조용히 넘기지 않도록 검증한다", async () => {
  const matches = await (async () => {
    const { timeOf } = await import("../../src/diagram/order.ts");
    return (
      ["25:00", "10:65", "15시 60분", "오후 13시"].every((t) => timeOf(t) === null) &&
      timeOf("23:59") === 23 + 59 / 60 &&
      timeOf("오후 1시 30분") === 13.5
    );
  })();
  expect(matches).toBe(true);
});

test("한국어 오전 12시와 오후 12시가 연표에서 자정과 정오로 구별되도록 한다", async () => {
  const matches = await (async () => {
    const { timeOf } = await import("../../src/diagram/order.ts");
    return (
      timeOf("오전 12시") === 0 &&
      timeOf("오전 12시 30분") === 0.5 &&
      timeOf("오후 12시") === 12 &&
      timeOf("밤 12시") === 0 &&
      timeOf("12:15") === 12.25
    );
  })();
  expect(matches).toBe(true);
});

test("연표에서 존재하지 않는 월일을 거르고 윤년과 연도 미지정 2월 29일은 허용한다", async () => {
  const matches = await (async () => {
    const { timeOf } = await import("../../src/diagram/order.ts");
    return (
      ["2025년 2월 29일", "2100.2.29", "2024.13", "4월 31일", "0월 12일", "2024년 10월 0일"].every((t) => timeOf(t) === null) &&
      ["2000.2.29", "2024년 2월 29일", "2월 29일", "12월 31일"].every((t) => timeOf(t)! > 0)
    );
  })();
  expect(matches).toBe(true);
});

test("순서도에서 여러 노드를 가리키는 이름이나 ID를 연결에 사용하면 모호성을 알리고 고유 ID로 연결할 수 있게 한다", async () => {
  const matches = await (async () => {
    const { parseDiagram } = await import("../../src/diagram/spec.ts");
    const rejects = (v: unknown) => {
      try {
        parseDiagram(JSON.stringify(v));
        return false;
      } catch (e) {
        return e instanceof Error && e.message.startsWith("data-diagram:");
      }
    };
    const nodes = [{ name: "확인", id: "검토" }, { name: "확인", id: "승인" }, { name: "종료" }];
    return (
      rejects({ type: "flow", nodes, links: [["확인", "종료"]] }) &&
      rejects({ type: "flow", nodes: [{ name: "검토", id: "끝" }, "끝", "나"], links: [["나", "끝"]] }) &&
      !rejects({
        type: "flow",
        nodes,
        links: [
          ["검토", "승인"],
          ["승인", "종료"],
        ],
      })
    );
  })();
  expect(matches).toBe(true);
});

test("같은 벤 다이어그램 교집합에 두 설명이 포개질 때 집합 순서와 무관하게 중복을 알린다", async () => {
  const matches = await (async () => {
    const { parseDiagram } = await import("../../src/diagram/spec.ts");
    const rejects = (v: unknown) => {
      try {
        parseDiagram(JSON.stringify(v));
        return false;
      } catch (e) {
        return e instanceof Error && e.message.startsWith("data-diagram:");
      }
    };
    const data = { type: "venn", sets: ["가", "나", "다"] };
    const pair = { name: "공통", of: ["가", "나"] };
    return (
      rejects({ ...data, overlaps: [pair, { name: "중복", of: ["나", "가"] }] }) &&
      !rejects({ ...data, overlaps: [pair, { name: "다른 부분", of: ["나", "다"] }] })
    );
  })();
  expect(matches).toBe(true);
});

test("시도 지도의 정식 명칭과 약칭이 같은 지역을 가리키면 앞의 값을 덮어쓰지 않도록 중복을 경고한다", async () => {
  const matches = await (async () => {
    const { parseDiagram } = await import("../../src/diagram/spec.ts");
    const rejects = (v: unknown) => {
      try {
        parseDiagram(JSON.stringify(v));
        return false;
      } catch (e) {
        return e instanceof Error && e.message.startsWith("data-diagram:");
      }
    };
    return (
      rejects({ type: "korea", values: { 서울: 1, 서울특별시: 95, 경기: 2, 전북: 3 } }) &&
      rejects({ type: "korea", values: { 경상남도: 7, 경남: 5, 충북: 3, 서울: 2 } }) &&
      !rejects({ type: "korea", values: { 서울특별시: 1, 경기: 2, 전북: 3 } })
    );
  })();
  expect(matches).toBe(true);
});

test("히트맵 강조 좌표를 실제 행·열 범위 안의 정수 두 개로 제한해 표시 누락을 잡는다", async () => {
  const matches = await (async () => {
    const { parseDiagram } = await import("../../src/diagram/spec.ts");
    const rejects = (v: unknown) => {
      try {
        parseDiagram(JSON.stringify(v));
        return false;
      } catch (e) {
        return e instanceof Error && e.message.startsWith("data-diagram:");
      }
    };
    const data = {
      type: "heat",
      cols: ["가", "나"],
      rows: [
        { name: "주", values: [1, 2] },
        { name: "야", values: [3, 4] },
      ],
    };
    return (
      [[2, 0], [0, 2], [1.5, 0], [0, -1], [1], [1, 1, 0], ["1", 0]].every((p) => rejects({ ...data, on: [p] })) &&
      !rejects({
        ...data,
        on: [
          [0, 0],
          [1, 1],
        ],
      })
    );
  })();
  expect(matches).toBe(true);
});

test("목표 대비 도표에서 실제 값이나 목표가 범위를 넘어 잘리면 항목과 원인을 함께 알린다", async () => {
  const matches = await (async () => {
    const { parseDiagram } = await import("../../src/diagram/spec.ts");
    const { drawDiagram } = await import("../../src/diagram/index.ts");
    const style = { main: "#2F5DA8", point: "#D9480F", ink: "#111111", paper: "#FFFFFF", look: "soft" as const, corner: 6, line: 2, size: 20 };
    const report = (data: unknown) =>
      drawDiagram(parseDiagram(JSON.stringify(data)), 950, 420, style, "sans-serif", (t, s) => t.length * s * 0.6).trouble;
    const check = (value: number, goal: number) => report({ type: "bullet", max: 90, items: [{ name: "참여", value, goal }] });
    return (
      check(100, 90).some((m) => m.includes("참여") && m.includes("90")) &&
      check(80, 93).some((m) => m.includes("참여")) &&
      check(-5, 40).some((m) => m.includes("참여")) &&
      !check(90, 0).length
    );
  })();
  expect(matches).toBe(true);
});
