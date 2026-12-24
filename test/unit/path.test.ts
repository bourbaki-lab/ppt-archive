import { describe, expect, test } from "bun:test";
import { bounds, clipFill, clipStroke, cutsOf, ellipsePath, flatten, outside, parsePath, planesOf, rectPath } from "../../src/page/path.ts";

const close = (a: { x: number; y: number; w: number; h: number }, b: [number, number, number, number], by = 0.05) => [a.x, a.y, a.w, a.h].forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(by));
const square = planesOf([[0, 0], [100, 0], [100, 100], [0, 100]]);

describe("SVG 길 읽기", () => {
  test("상대 좌표와 이어 쓴 숫자", () => close(bounds(parsePath("m10 20 5-5 .5.5h10v-3z")), [10, 12.5, 15.5, 7.5]));
  test("H, V, S, T, Q를 곡선과 직선으로 바꾼다", () => expect(new Set(parsePath("M0 0H10V10Q20 20 30 10T50 10S60 0 70 10Z").map((s) => s[0]))).toEqual(new Set(["M", "L", "C", "Z"])));
  test("호는 원 위에 있다", () => close(bounds(parsePath("M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50Z")), [0, 0, 100, 100]));
  test("붙여 쓴 호의 깃발", () => close(bounds(parsePath("M0 50A50 50 0 01100 50")), [0, 0, 100, 50]));
  test("반지름이 짧은 호는 늘어난다", () => close(bounds(parsePath("M0 0A1 1 0 0 1 100 0")), [0, -50, 100, 50]));
  test("닫은 뒤의 상대 이동은 시작점에서 센다", () => close(bounds(parsePath("M10 10h10v10zm5 5h20")), [10, 10, 25, 10]));
});

describe("모양", () => {
  test("타원과 둥근 네모의 넓이가 맞다", () => {
    close(bounds(ellipsePath(50, 40, 30, 20)), [20, 20, 60, 40]);
    close(bounds(rectPath(5, 6, 100, 50, [[9, 9], [9, 9], [9, 9], [9, 9]])), [5, 6, 100, 50]);
  });
});

describe("자르기", () => {
  test("반만 걸친 네모는 걸친 만큼 남는다", () => close(bounds(clipFill(rectPath(50, 50, 100, 100), square)), [50, 50, 50, 50]));
  test("밖에 있으면 아무것도 남지 않는다", () => {
    expect(clipFill(rectPath(200, 0, 10, 10), square)).toHaveLength(0);
    expect(outside({ x: 200, y: 0, w: 10, h: 10 }, square)).toBe(true);
    expect(outside({ x: 90, y: 0, w: 20, h: 10 }, square)).toBe(false);
  });
  test("안에 다 들면 자를 면이 없다", () => expect(cutsOf({ x: 10, y: 10, w: 20, h: 20 }, square)).toHaveLength(0));
  test("선은 가로질러도 끊긴 자리에서 이어지지 않는다", () => {
    const cut = clipStroke(parsePath("M-50 50H50V-50H80V50H150"), square);
    expect(cut.filter((s) => s[0] === "M")).toHaveLength(2);
    expect(bounds(cut).x).toBeGreaterThanOrEqual(-0.01);
    expect(cut.some((s) => s[0] === "Z")).toBe(false);
  });
  test("돌린 창으로 잘라도 창을 넘지 않는다", () => {
    const diamond = planesOf([[50, 0], [100, 50], [50, 100], [0, 50]]);
    for (const { pts } of flatten(clipFill(rectPath(0, 0, 100, 100), diamond))) for (const [x, y] of pts) expect(Math.abs(x - 50) + Math.abs(y - 50)).toBeLessThan(50.1);
  });
});
