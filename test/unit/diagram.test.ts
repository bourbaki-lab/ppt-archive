import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { roughWidth } from "../../src/chart/labels.ts";
import { contrast, rgbOf } from "../../src/color.ts";
import * as lib from "../../src/designs.ts";
import { PROVINCES } from "../../src/diagram/amount.ts";
import { drawDiagram } from "../../src/diagram/index.ts";
import { timeOf } from "../../src/diagram/order.ts";
import { Board, dress, lighter, spread, strong, wordy, wrap, type Look, type Style } from "../../src/diagram/kit.ts";
import { DIAGRAM_NAMES, parseDiagram, provinceOf, type DiagramType } from "../../src/diagram/spec.ts";

const style: Style = { main: "#2f5da8", point: "#d9480f", ink: "#1d2430", paper: "#ffffff", look: "soft", corner: 6, line: 2, size: 22 };
const draw = (spec: unknown, w = 1136, h = 440, over: Partial<Style> = {}) => drawDiagram(parseDiagram(JSON.stringify(spec)), w, h, { ...style, ...over }, "글꼴", roughWidth);
const guide = [...readFileSync(join(lib.HOME, "guide/diagrams.md"), "utf8").matchAll(/```json\n(.+?)\n```/gs)].map((m) => m[1]);
const number = (tag: string, name: string) => +(tag.match(new RegExp(`\\s${name}="(-?[\\d.]+)"`))?.[1] ?? 0);
type Shape = { x: number; y: number; w: number; h: number; key: string; fill: string };
/** The shapes one can tie a line to, in the order they were drawn. */
const shapes = (svg: string): Shape[] =>
  [...svg.matchAll(/<(rect|ellipse|polygon)\b[^>]*data-node="([^"]+)"[^>]*fill:(#\w+)[^>]*>/g)].map(([tag, kind, key, fill]) => {
    if (kind === "rect") return { x: number(tag, "x"), y: number(tag, "y"), w: number(tag, "width"), h: number(tag, "height"), key, fill };
    if (kind === "ellipse") return { x: number(tag, "cx") - number(tag, "rx"), y: number(tag, "cy") - number(tag, "ry"), w: 2 * number(tag, "rx"), h: 2 * number(tag, "ry"), key, fill };
    const at = tag.match(/points="([^"]+)"/)![1].split(" ").map((p) => p.split(",").map(Number));
    const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), key, fill };
  });
const apart = (a: Shape, b: Shape) => a.x + a.w <= b.x + 0.1 || b.x + b.w <= a.x + 0.1 || a.y + a.h <= b.y + 0.1 || b.y + b.h <= a.y + 0.1;
const said = (svg: string) => [...svg.matchAll(/<(?:text|tspan)\b[^>]*>([^<]+)</g)].map((m) => m[1]);

describe("인포그래픽 안내서", () => {
  test("열일곱 가지에 보기가 하나씩 있고, 적힌 그대로 그려진다", () => {
    const types = new Set(guide.map((json) => parseDiagram(json).type));
    expect([...types].sort()).toEqual(Object.keys(DIAGRAM_NAMES).sort() as DiagramType[]);
    for (const json of guide) for (const look of ["soft", "solid", "line"] as Look[]) expect(draw(JSON.parse(json), 1136, 440, { look }).trouble, json.slice(0, 60)).toEqual([]);
  });
  test("받아들인 글은 모두 그림에 나온다. 나오지 않을 이름은 쓸 수 있는 이름과 함께 알린다", () => {
    for (const json of guide) {
      const spec = JSON.parse(json);
      const spots: Record<string, unknown>[] = [spec];
      const walk = (v: unknown, key = ""): unknown => {
        if (Array.isArray(v)) return v.map((x) => walk(typeof x === "string" && /^(items|kids|nodes|sets|fields)$/.test(key) ? { name: x } : x, key));
        if (!v || typeof v !== "object") return v;
        if ("name" in v) spots.push(v as Record<string, unknown>);
        return Object.assign(v, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)])));
      };
      walk(spec);
      const outcome = () => {
        try {
          return said(draw(spec, 1136, 520).svg).join("").replace(/\s/g, "");
        } catch (e) {
          return (e as Error).message;
        }
      };
      for (const spot of spots) {
        const where = `${spec.type} ${spot.name ?? "바깥"}`;
        const { note } = spot;
        spot.note = "덧붙인 말";
        expect(outcome(), where).toMatch(/덧붙인말|"note"는 그림에 나오지 않습니다\. 여기에 쓸 수 있는 이름: /);
        note === undefined ? delete spot.note : (spot.note = note);
        spot.sub = "덧붙인 말";
        expect(outcome(), where).toMatch(/"sub"는 그림에 나오지 않습니다\. 여기에 쓸 수 있는 이름: /);
        delete spot.sub;
      }
      expect(spots.length, spec.type).toBeGreaterThan(/sankey|korea/.test(spec.type) ? 0 : 1);
    }
  });
  test("모양 목록의 인포그래픽도 그대로 그려진다", () => {
    const listed = lib.charts().charts.filter((c) => c.diagram);
    expect(listed.length).toBeGreaterThanOrEqual(17);
    for (const c of listed) expect(draw(c.diagram).trouble, c.id).toEqual([]);
    expect(new Set(listed.map((c) => c.diagram!.type)).size).toBe(Object.keys(DIAGRAM_NAMES).length);
  });
});

describe("인포그래픽의 자리", () => {
  const org = { type: "org", root: { name: "총회", kids: [{ name: "이사회", kids: [{ name: "운영", kids: ["매장", "물류", "회계"] }, { name: "조합원", kids: ["가입", "교육"] }] }, { name: "감사", on: true }] } };
  test("상자는 서로 겹치지 않고 칸 안에 있다", () => {
    const flow = { type: "flow", nodes: ["앱", "인증", "주문", "결제", "창고", "저장소", "알림"], links: [["앱", "인증"], ["앱", "주문"], ["주문", "결제"], ["주문", "창고"], ["결제", "저장소"], ["창고", "저장소"], ["인증", "저장소"], ["결제", "알림"]] };
    for (const [w, h] of [[1136, 440], [760, 520], [520, 560]])
      for (const spec of [org, flow, { type: "cycle", items: ["계획", "실행", "점검", "개선"] }]) {
        const boxes = shapes(draw(spec, w, h).svg);
        expect(boxes.length).toBeGreaterThan(3);
        for (const [i, a] of boxes.entries()) {
          expect(a.x >= -0.1 && a.y >= -0.1 && a.x + a.w <= w + 0.1 && a.y + a.h <= h + 0.1, `${spec.type} ${w}×${h}`).toBe(true);
          for (const b of boxes.slice(i + 1)) expect(apart(a, b), `${spec.type} ${w}×${h}`).toBe(true);
        }
      }
  });
  test("이어진 선은 양 끝이 있는 상자의 가장자리에 닿는다", () => {
    for (const json of guide.filter((j) => /"(org|flow|mindmap)"/.test(j))) {
      const { svg } = draw(JSON.parse(json));
      const boxes = new Map(shapes(svg).map((s) => [s.key, s]));
      const wires = [...svg.matchAll(/<path data-wire="[^"]+" data-from="(\S+) (\w+)" data-to="(\S+) (\w+)" d="([^"]+)"/g)];
      expect(wires.length).toBeGreaterThan(1);
      for (const [, from, , to, , d] of wires) {
        // H and V say only where they go, so follow the line to its end.
        let [x, y] = [0, 0];
        const ends: [number, number][] = [];
        for (const [, how, rest] of d.matchAll(/([MLHVC])([^MLHVC]*)/g)) {
          const n = rest.match(/-?[\d.]+/g)!.map(Number);
          if (how === "H") x = n[0];
          else if (how === "V") y = n[0];
          else [x, y] = n.slice(-2);
          ends.push([x, y]);
        }
        for (const [key, [px, py]] of [[from, ends[0]], [to, ends.at(-1)!]] as const) {
          const box = boxes.get(key)!;
          expect(box, `${from} → ${to}`).toBeDefined();
          const side = Math.min(Math.abs(px - box.x), Math.abs(px - box.x - box.w), Math.abs(py - box.y), Math.abs(py - box.y - box.h));
          expect(side).toBeLessThan(1.5);
          expect(px >= box.x - 1.5 && px <= box.x + box.w + 1.5 && py >= box.y - 1.5 && py <= box.y + box.h + 1.5).toBe(true);
        }
      }
    }
  });
  test("좁은 칸에서는 읽을 수 있는 쪽으로 돌려 놓는다", () => {
    const chain = { type: "flow", nodes: ["신청서를 받는다", "서류를 본다", "현장에 간다", "결과를 알린다", "돈을 보낸다"], links: [["신청서를 받는다", "서류를 본다"], ["서류를 본다", "현장에 간다"], ["현장에 간다", "결과를 알린다"], ["결과를 알린다", "돈을 보낸다"]] };
    const run = (w: number, h: number) => {
      const [a, b] = shapes(draw(chain, w, h).svg);
      return Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? "옆으로" : "아래로";
    };
    expect([run(1136, 300), run(420, 560)]).toEqual(["옆으로", "아래로"]);
  });
  test("들어가지 않으면 무엇이 넘쳤는지 말한다", () => {
    const { trouble } = draw({ type: "steps", items: ["아주 길게 늘어놓은 첫 단계의 이름", "아주 길게 늘어놓은 둘째 단계의 이름", "셋", "넷", "다섯", "여섯", "일곱", "여덟"] }, 420, 130);
    expect(trouble.join()).toContain("글이 칸에 넘침: '아주 길게");
  });
  test("한쪽으로만 흐르게 했는데 자리가 없으면, 그 말을 지우라고 한다", () => {
    const names = ["받는다", "살핀다", "고친다", "확인한다", "보낸다", "적는다"];
    const spec = { type: "flow", nodes: names, links: names.slice(1).map((n, i) => [names[i], n]) };
    expect(draw({ ...spec, down: true }, 1136, 260).trouble).toEqual(['이 칸에는 아래로 다 들어가지 않음: "down"을 지우면 옆으로 놓임']);
    expect(draw(spec, 1136, 260).trouble).toEqual([]);
  });
  test("알약 상자는 세로로 길어도 양 끝이 반원이다", () => {
    const round = (w: number, h: number) => {
      const board = new Board(400, 400, { ...style, line: 0 }, roughWidth, "t");
      board.box({ x: 10, y: 10, w, h }, { fill: "#eeeeee", ink: "#111111", edge: null }, { form: "pill" });
      return number(board.svg("").match(/<rect[^>]*data-node[^>]*>/)![0], "rx");
    };
    expect([round(200, 60), round(60, 200)]).toEqual([30, 30]);
  });
  test("띄엄띄엄 놓기는 차례를 지키고 되도록 제자리에 둔다", () => {
    expect(spread([10, 50, 90], 20, 0, 100)).toEqual([10, 50, 90]);
    expect(spread([50, 50, 50], 20, 0, 100)).toEqual([30, 50, 70]);
    expect(spread([95, 99], 20, 0, 100)).toEqual([80, 100]);
  });
  test("줄은 고르게 나누고, 한 낱말이 칸보다 길면 억지로 넣지 않는다", () => {
    const by = (t: string, s: number) => t.length * s;
    expect(wrap("가나 다라 마바 사아", 60, 10, by)).toEqual(["가나 다라", "마바 사아"]);
    expect(wrap("가나다라마바사", 40, 10, by)).toBeNull();
    expect(wrap("가나다라마바사", 40, 10, by, false, true)).toEqual(["가나다라", "마바사"]);
  });
});

describe("인포그래픽의 글자 크기", () => {
  const free = (spec: unknown, w = 1136, h = 440) => draw(spec, w, h, { free: true });
  const three = { type: "steps", items: ["신청", { name: "심사", on: true }, "지급"] };
  const tall = (svg: string) => Math.max(...shapes(svg).map((s) => s.h));
  test("덱이 정해 두지 않았으면 넓은 칸에서 커지고, 정한 크기는 지킨다", () => {
    expect(draw(three).size).toBe(22);
    expect(free(three).size).toBeGreaterThanOrEqual(28);
    expect(tall(free(three).svg)).toBeGreaterThan(tall(draw(three).svg) * 1.4);
  });
  test("커지느라 이름을 끊지는 않는다", () => {
    const names = ["신청서를 받는다", "서류를 본다", "현장에 간다", "결과를 알린다", "돈을 보낸다"];
    const spec = { type: "flow", nodes: names, links: names.slice(1).map((n, i) => [names[i], n]) };
    expect(said(free(spec).svg).length).toBeLessThanOrEqual(said(draw(spec).svg).length);
  });
  test("안내서의 보기는 저절로 고른 크기로도 넘치지 않고, 칸이 좁으면 작아진다", () => {
    for (const json of guide) expect(free(JSON.parse(json)).trouble, json.slice(0, 60)).toEqual([]);
    const six = { type: "steps", items: ["신청", "서류 심사", "면접", "선정", "협약", "지급"] };
    expect(free(six, 520, 200).size).toBeLessThan(free(six).size);
  });
  test("물음 상자는 맨 앞이나 맨 끝에 있어도 가운데 있을 때만큼 크다", () => {
    const asked = (at: number) => {
      const names = ["비가 온다", "창문을 닫는다"].toSpliced(at, 0, "바람이 세게 부나?");
      const spec = { type: "flow", nodes: names.map((name, i) => (i === at ? { name, kind: "ask" } : name)), links: [[names[0], names[1]], [names[1], names[2]]] };
      const { svg } = draw(spec, 560, 300);
      return { size: Math.min(...[...svg.matchAll(/<text\b[^>]*font-size[:=]"?([\d.]+)/g)].map((m) => +m[1])), w: shapes(svg)[at].w };
    };
    const [first, middle, last] = [0, 1, 2].map(asked);
    for (const one of [first, last]) {
      expect(one.size).toBe(middle.size);
      expect(one.w).toBeGreaterThan(middle.w * 0.95);
    }
  });
  test("물음 상자의 뾰족한 끝도 칸 안에 있다", () => {
    const names = ["비가 오나?", "바람이 세나?", "우산을 쓴다", "버스를 탄다", "걸어간다"];
    const spec = { type: "flow", nodes: names.map((name, i) => ({ name, kind: i < 2 ? "ask" : "end" })), links: [[names[0], names[1], "예"], [names[0], names[4], "아니오"], [names[1], names[2], "아니오"], [names[1], names[3], "예"]] };
    for (const [w, h] of [[1136, 440], [900, 380], [720, 420]])
      for (const { svg } of [draw(spec, w, h), draw(spec, w, h, { size: 30 }), free(spec, w, h)]) {
        const boxes = shapes(svg);
        expect(boxes).toHaveLength(5);
        for (const [i, a] of boxes.entries()) {
          expect(a.x >= -0.1 && a.y >= -0.1 && a.x + a.w <= w + 0.1 && a.y + a.h <= h + 0.1, `${a.key} ${w}×${h}`).toBe(true);
          for (const b of boxes.slice(i + 1)) expect(apart(a, b), `${w}×${h}`).toBe(true);
        }
      }
  });
});

describe("인포그래픽의 양", () => {
  const near = (a: number, b: number, by = 0.02) => expect(Math.abs(a / b - 1), `${a} : ${b}`).toBeLessThan(by);
  test("트리맵의 넓이는 값에 비례한다", () => {
    const values = [41, 18, 15, 9, 7, 5, 3, 2];
    const boxes = shapes(draw({ type: "treemap", items: values.map((value, i) => ({ name: `몫 ${i + 1}`, value })) }).svg);
    expect(boxes).toHaveLength(values.length);
    // The gaps between them are the same everywhere, so the small ones lose a little more.
    const each = boxes.map((b, i) => ((b.w + 4) * (b.h + 4)) / values[i]);
    for (const v of each) near(v, each[0], 0.06);
  });
  test("생키에서 막대의 키는 드나드는 양이다", () => {
    const { svg } = draw({ type: "sankey", flows: [["검색", "첫 화면", 5200], ["광고", "첫 화면", 3100], ["첫 화면", "상품", 5100], ["첫 화면", "떠남", 3200]] });
    const size = Object.fromEntries(shapes(svg).map((b, i) => [["검색", "첫 화면", "광고", "상품", "떠남"][i], b.h]));
    near(size["검색"] / size["광고"], 5200 / 3100);
    near(size["첫 화면"], size["검색"] + size["광고"]);
    near(size["첫 화면"], size["상품"] + size["떠남"]);
    expect(said(svg)).toContain("8,300");
  });
  test("사람 수만큼 그린다", () => {
    for (const icon of ["person", "square", "circle"]) {
      const { svg } = draw({ type: "people", icon, groups: [{ name: "예", n: 7, on: true }, { name: "아니오", n: 3 }] });
      const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
      const count = (d: string) => (icon === "person" ? d.match(/Z(?=M|$)/g)!.length / 2 : (d.match(/M/g) ?? []).length);
      expect(paths.map(count).filter((n) => n >= 1).slice(0, 2), icon).toEqual([7, 3]);
    }
  });
  test("때를 재는 연표는 실제로 벌어진 만큼 떨어진다", () => {
    const [a, b, c] = shapes(draw({ type: "timeline", scale: true, items: [{ at: "09:00", name: "시작" }, { at: "10:00", name: "가운데" }, { at: "12:00", name: "끝" }] }).svg).map((s) => s.x + s.w / 2);
    near((c - b) / (b - a), 2);
  });
  test("사람이 적는 여러 꼴의 때를 읽는다", () => {
    const gap = (a: string, b: string) => timeOf(b)! - timeOf(a)!;
    for (const [a, b, c, ratio] of [
      ["2019", "2020", "2022", 2],
      ["2026년 1월", "2026년 2월", "2026년 4월", 2],
      ["2026년 3분기", "2026년 4분기", "2027년 1분기", 1],
      ["2025년 상반기", "2025년 하반기", "2026년 상반기", 1],
      ["09:17", "09:47", "10:17", 1],
      ["09:17~09:20", "09:27~09:40", "09:47", 2],
      ["오전 11시", "오후 1시", "오후 2시 30분", 0.75],
      ["12월 10일 09:00", "12월 10일 21:00", "12월 11일 21:00", 2],
      ["D-7", "D-3", "D+1", 1],
      ["기원전 500년", "기원전 300년", "기원전 200년", 0.5],
      ["1970년대", "1990년대", "2000년대", 0.5],
    ] as const) expect(gap(b, c) / gap(a, b), a).toBeCloseTo(ratio, 4);
    expect(timeOf("3시간 뒤")).toBe(3);
    expect(timeOf("처음")).toBeNull();
  });
  test("시도 지도에는 열일곱 곳이 모두 있고, 이름은 길게 적어도 된다", () => {
    expect(Object.keys(PROVINCES)).toHaveLength(17);
    expect(["서울특별시", "전라남도", "강원특별자치도", "경기도", "세종특별자치시", "충청북도", "제주"].map(provinceOf)).toEqual(["서울", "전남", "강원", "경기", "세종", "충북", "제주"]);
    expect(provinceOf("런던")).toBeNull();
    const words = said(draw({ type: "korea", values: { 서울: 1, 부산: 2, 제주: 3 } }).svg).join(" ");
    for (const name of Object.keys(PROVINCES)) expect(words).toContain(name);
  });
  test("줄이 많아도 이름과 숫자가 위아래로 겹치거나 그림 밖으로 나가지 않는다", () => {
    const month = (i: number) => `${i + 1}월`;
    const make: Record<string, (n: number) => unknown> = {
      heat: (n) => ({ type: "heat", cols: ["해변점", "시청점", "대학점"], rows: Array.from({ length: n }, (_, i) => ({ name: month(i), values: [i * 1234567, 9e6 - i * 3e5, 5e6] })) }),
      sankey: (n) => ({ type: "sankey", flows: Array.from({ length: n }, (_, i) => [month(i), i % 2 ? "남음" : "떠남", 10 + i * i * 3]) }),
      bullet: (n) => ({ type: "bullet", items: Array.from({ length: n }, (_, i) => ({ name: month(i), value: 30 + i, goal: 50 })) }),
      change: (n) => ({ type: "change", ends: ["2024년", "2025년"], items: Array.from({ length: n }, (_, i) => ({ name: month(i), from: 10 + i, to: 60 - i * 2 })) }),
    };
    for (const [type, spec] of Object.entries(make)) for (const n of type === "bullet" ? [3, 6, 8, 10] : [3, 6, 8, 10, 12]) for (const [w, h] of [[1136, 440], [726, 426], [520, 300]]) {
      const { svg, trouble } = draw(spec(n), w, h);
      if (trouble.length) continue; // it says so itself
      // The body of a letter reaches from about 0.8 of its size above the line to 0.1 below it.
      const lines = [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" (?:text-anchor="(\w+)" )?style="[^"]*font-size:([\d.]+)px[^"]*">([^<]+)</g)].map(([, x, y, side, size, words]) => {
        const wide = roughWidth(words, +size);
        const from = side === "end" ? +x - wide : side === "middle" ? +x - wide / 2 : +x;
        return { words, from, to: from + wide, top: +y - +size * 0.8, low: +y + +size * 0.1 };
      });
      expect(lines.length, `${type} ${n}`).toBeGreaterThan(n);
      for (const [i, p] of lines.entries()) {
        expect(p.top > -4 && p.low < h + 4, `${type} ${n}개 ${w}×${h}: 밖으로 나간 ${p.words}`).toBe(true);
        for (const q of lines.slice(i + 1)) expect(p.to <= q.from + 2 || q.to <= p.from + 2 || p.low <= q.top + 1 || q.low <= p.top + 1, `${type} ${n}개 ${w}×${h}: ${p.words} × ${q.words}`).toBe(true);
      }
    }
    // Twelve months on half a slide are drawn without a word of complaint.
    expect(draw(make.heat(12), 726, 426).trouble).toEqual([]);
    expect(draw(make.bullet(10), 1136, 440).trouble).toEqual([]);
    expect(draw(make.sankey(12), 1136, 440).trouble).toEqual([]);
  });
  test("히트맵은 값이 클수록 진하다", () => {
    const cells = shapes(draw({ type: "heat", cols: ["월", "화", "수"], rows: [{ name: "낮", values: [1, 5, 9] }, { name: "밤", values: [2, 6, 8] }] }).svg);
    const dark = cells.map((c) => contrast(rgbOf(c.fill), [255, 255, 255]));
    expect(dark).toHaveLength(6);
    expect(dark[0]).toBeLessThan(dark[1]);
    expect(dark[1]).toBeLessThan(dark[2]);
    expect(dark[5]).toBeLessThan(dark[2]);
  });
});

describe("인포그래픽의 색", () => {
  const colors = ["#2f5da8", "#ffd500", "#d9480f", "#c6f24e", "#111111", "#ffffff", "#7a7a7a", "#0b7a75", "#ff8a1f", "#e6007e", "#5b3fd6", "#00a3e0"];
  const grounds = [["#ffffff", "#1d2430"], ["#10151f", "#e8edf5"], ["#f6f1e7", "#2b211a"], ["#ff8a1f", "#111111"], ["#3b5bdb", "#ffffff"], ["#ffe14d", "#111111"]];
  test("어떤 색을 골라도 상자 안의 글과 색 글자가 읽힌다", () => {
    for (const [paper, ink] of grounds)
      for (const main of colors)
        for (const look of ["soft", "solid", "line"] as Look[]) {
          const s: Style = { ...style, main, point: main, ink, paper, look };
          for (const skin of [dress(s), dress(s, true), lighter(s), lighter(s, true), strong(main, s)]) expect(contrast(rgbOf(skin.ink), rgbOf(skin.fill)), `${paper} ${main} ${look} ${skin.ink} 위 ${skin.fill}`).toBeGreaterThanOrEqual(4.45);
          expect(contrast(rgbOf(wordy(main, s)), rgbOf(paper)), `${paper} 위 ${main}`).toBeGreaterThanOrEqual(4.45);
        }
  });
  test("바탕에서 조금 흐린 덱의 글자색은 큰 글에 남고, 작은 글이 끼면 읽히는 색이 대신한다", () => {
    // 4.0:1, enough for large letters and too little for small ones
    const [ink, paper] = ["#ffffff", "#3f8f3a"];
    const line = { type: "timeline", items: [{ at: "3월", name: "심기" }, { at: "5월", name: "꽃" }, { at: "9월", name: "거두기" }] };
    const inks = (size: number) => new Set([...draw(line, 1136, 320, { ink, paper, size }).svg.matchAll(/<text\b[^>]*fill[:=]"?(#\w+)/g)].map((m) => m[1]));
    expect([...inks(26)]).toEqual([ink]);
    for (const small of inks(16)) expect(contrast(rgbOf(small), rgbOf(paper))).toBeGreaterThanOrEqual(4.45);
  });
  test("바탕과 같은 색을 골라도 그림이 보인다", () => {
    const { svg } = draw({ type: "steps", items: ["하나", "둘", "셋"], main: "#ffffff" }, 1136, 300, { look: "solid" });
    for (const s of shapes(svg)) expect(contrast(rgbOf(s.fill), [255, 255, 255])).toBeGreaterThan(2.5);
  });
  test("내용, 크기, 색이 바뀌면 지문도 바뀐다", () => {
    const spec = { type: "steps", items: ["하나", "둘", "셋"] };
    const keys = [draw(spec), draw(spec, 1000), draw(spec, 1136, 440, { main: "#14746e" }), draw({ ...spec, items: ["하나", "둘", "넷"] })].map((d) => d.key);
    expect(new Set(keys).size).toBe(4);
    expect(draw(spec).key).toBe(keys[0]);
  });
  test("글에 든 특수문자를 막는다", () => expect(draw({ type: "steps", items: ["<b>&\"", "둘"] }).svg).toContain("&lt;b&gt;&amp;&quot;"));
});

describe("잘못 적은 인포그래픽", () => {
  test.each([
    ["모르는 종류", { type: "circle" }, 'type은 org, mindmap'],
    ["빈 목록", { type: "steps", items: [] }, "단계의 items가 0개뿐입니다. 2개부터 그립니다."],
    ["너무 많은 단계", { type: "steps", items: Array(9).fill("하나") }, "9개라 많습니다. 8개까지"],
    ["없는 이름으로 이은 선", { type: "flow", nodes: ["가", "나"], links: [["가", "다"]] }, 'links의 "다"는 nodes에 없는 이름입니다.'],
    ["되돌아오는 흐름", { type: "sankey", flows: [["가", "나", 1], ["나", "가", 1]] }, "흐름이 되돌아옵니다"],
    ["너무 깊은 마인드맵", { type: "mindmap", root: { name: "가", kids: [{ name: "나", kids: [{ name: "다", kids: ["라"] }] }, "마"] } }, "마인드맵이 너무 깊습니다"],
    ["없는 시도", { type: "korea", values: { 서울: 1, 부산: 2, 런던: 3 } }, '"런던"는 시도 이름이 아닙니다'],
    ["숫자가 아닌 값", { type: "bullet", items: [{ name: "가입", value: "많음", goal: 3 }] }, '"가입"의 value가 숫자가 아닙니다'],
    ["읽을 수 없는 때", { type: "timeline", scale: true, items: [{ at: "봄", name: "가" }, { at: "2020", name: "나" }] }, '"봄"에서 때를 읽을 수 없습니다'],
    ["너무 많은 사람", { type: "people", groups: [{ name: "모두", n: 5000 }] }, "그릴 사람이 5000명입니다"],
    ["칸 수가 다른 히트맵", { type: "heat", cols: ["월", "화"], rows: [{ name: "낮", values: [1] }, { name: "밤", values: [1, 2] }] }, '"낮"의 values가 cols 2개와 맞지 않습니다'],
    ["틀린 색", { type: "steps", items: ["가", "나"], main: "파랑" }, "main는 #14746e처럼 여섯 자리 색이어야 합니다"],
    ["색이 든 목록", { type: "steps", items: ["가", "나"], point: ["#14746e"] }, "point는 #14746e처럼"],
    ["선 굵기에 붙인 꾸밈", { type: "venn", sets: ["가", "나"], line: "2;filter:url(//bad.example/a)" }, "line가 숫자가 아닙니다"],
    ["너무 굵은 선", { type: "steps", items: ["가", "나"], line: 900 }, "line에는 0에서 20 사이의 숫자를 적습니다"],
    ["모서리에 붙인 꾸밈", { type: "steps", items: ["가", "나"], corner: '6"/><script>' }, "corner가 숫자가 아닙니다"],
    ["처음부터 있던 이름", { type: "constructor" }, "type은 org"],
    ["처음부터 있던 시도", { type: "korea", values: { 서울: 1, 부산: 2, constructor: 3 } }, '"constructor"는 시도 이름이 아닙니다'],
    ["글이 아닌 단위", { type: "people", groups: [{ name: "가", n: 3 }], unit: { a: 1 } }, "unit에 글이 없습니다"],
    ["한 줄에 0명", { type: "people", groups: [{ name: "가", n: 3 }], row: 0 }, "row에는 1에서 200 사이의"],
    ["글이 아닌 숫자 꼴", { type: "treemap", items: [{ name: "가", value: 1 }, { name: "나", value: 2 }], format: 3 }, "format에는"],
    ["끝없이 긴 이름", { type: "steps", items: ["가".repeat(5000), "나"] }, "글이 너무 깁니다"],
    ["너무 큰 수", { type: "bullet", items: [{ name: "가입", value: 1e300, goal: 3 }] }, "너무 큽니다"],
    ["거꾸로 적은 끝", { type: "change", ends: ["전", "뒤"], items: [{ name: "가", from: 1, to: 2 }], min: 5, max: 1 }, "min은 max보다 작아야 합니다"],
  ])("%s", (_, spec, message) => expect(() => parseDiagram(JSON.stringify(spec))).toThrow(message));
  test("null과 빈 글은 적지 않은 것과 같다", () => {
    expect(parseDiagram('{"type":"flow","nodes":["가",{"name":"나","note":null}],"links":[["가","나",null]],"line":null,"corner":null}')).toEqual(parseDiagram('{"type":"flow","nodes":["가","나"],"links":[["가","나"]]}'));
  });
  test("JSON이 깨지면 그렇게 말한다", () => expect(() => parseDiagram("{type:")).toThrow("올바른 JSON이 아닙니다"));
});
