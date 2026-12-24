import { describe, expect, test } from "bun:test";
import { clearOf, match, officeRow, pageRow, standOf, type Row } from "../../src/habits.ts";

// Where PowerPoint for Mac 16 puts the foot of an H, measured on 150 px letters: share of the size, from the top of the line.
const SEEN: [font: string, single: number][] = [["맑은 고딕", 0.985], ["바탕", 1.039], ["Arial", 0.978], ["궁서", 1.039], ["Consolas", 0.947], ["Bahnschrift Condensed", 0.962], ["Segoe UI", 0.978]];
// The same in pixels for 120 px letters, in lines that are squeezed more and more: 0.65, 0.72, 0.85 and 0.975 of 1.2.
const LINES = [93.6, 103.2, 122.4, 140.4];
const SQUEEZED: [font: string, feet: number[]][] = [
  ["맑은 고딕", [70.3, 77.1, 96.3, 114.3]],
  ["Arial", [70.3, 77.1, 96.3, 113.2]],
  ["Consolas", [70.3, 77.1, 92.9, 109.8]],
  ["Segoe UI", [70.3, 77.1, 96.3, 113.2]],
  ["Bahnschrift SemiCondensed", [70.3, 77.1, 94, 111]],
  ["Impact", [70.4, 77.1, 97.4, 114.4]],
  ["Arial Black", [70.3, 77.1, 92.9, 109.8]],
  ["Calibri Light", [70.5, 77.3, 93.1, 110]],
];
const foot = (font: string, line: number) => officeRow(0, line * 150, 1, 150, standOf(font).foot, 0).ink / 150;

describe("파워포인트가 글자를 놓는 높이", () => {
  test.each(SEEN)("%s: 줄 간격 100%%면 글꼴마다 다르고, 넓은 줄에서는 모두 같다", (font, single) => {
    expect(Math.abs(foot(font, 1.2) - single)).toBeLessThan(0.012);
    expect(Math.abs(foot(font, 1.5) - 1.122)).toBeLessThan(0.012);
  });
  test.each(SQUEEZED)("%s: 바짝 붙인 줄에서도 글자 바닥은 줄의 4분의 3보다 위로 올라가지 않는다", (font, feet) => {
    for (const [i, line] of LINES.entries()) expect(Math.abs(officeRow(0, line, 1, 120, standOf(font).foot, 0).ink - feet[i])).toBeLessThan(1.2);
  });
  test("어느 쪽인지 글꼴마다 갈리는 줄 간격은 쓰지 않는다", () => {
    for (let line = 30; line < 70; line += 0.25) {
      const share = clearOf(line, 40) / 48;
      expect(share <= 0.9851 || share >= 1.0449).toBe(true);
      expect(Math.abs(clearOf(line, 40) - line)).toBeLessThan(1.7);
    }
  });
});

describe("두 가지로 짠 글을 같은 자리에 놓기", () => {
  const ends = (rows: Row[], gaps: number[]) => {
    let y = 0;
    const inks = rows.map((r, i) => {
      const at = (y += gaps[i]) + r.ink;
      y += r.height;
      return at;
    });
    return { inks, end: y - rows.at(-1)!.tail };
  };
  const page = [pageRow(0, 60, 2, -3), pageRow(12, 40, 1, 1), pageRow(20, 33, 3, 2)];
  const office = [officeRow(0, 60, 2, 40, 0.217, 0.384), officeRow(12, 40, 1, 30, 0.217, 0.384), officeRow(20, 33, 3, 20, 0.217, 0.384)];
  const { gaps, low } = match(page, office, -Infinity);
  const [a, b] = [ends(page, page.map((r) => r.gap)), ends(office, gaps)];
  test("문단 사이를 고치면 글자가 모두 같은 만큼 어긋나고, 그만큼 상자를 옮기면 된다", () => {
    for (const [i, y] of b.inks.entries()) expect(y - low.t).toBeCloseTo(a.inks[i], 6);
  });
  test("가운데나 아래에 붙인 글은 글 전체의 높이도 셈에 넣는다", () => {
    // A box 400 high.
    for (const [i, y] of b.inks.entries()) {
      expect((400 - b.end) / 2 + y - low.ctr).toBeCloseTo((400 - a.end) / 2 + a.inks[i], 6);
      expect(400 - b.end + y - low.b).toBeCloseTo(400 - a.end + a.inks[i], 6);
    }
  });
});
