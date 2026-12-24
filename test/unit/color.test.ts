import { describe, expect, test } from "bun:test";
import { contrast, hexFromLab, hueGap, labOf, rgbOf } from "../../src/color.ts";
import { colorMap, eachColor, recolor, rolesOf } from "../../src/recolor.ts";
import type { Audit } from "../../src/page/audit.ts";

const slide = (flat: Record<string, number>, pairs: [string, string][], near = flat): Audit => ({ label: "", title: "", words: [], errors: [], warnings: [], holds: [], areas: { flat, near }, pairs: pairs.map(([fg, bg]) => ({ fg, bg, big: false, dim: 1 })) });
const near = (a: string, b: string) => rgbOf(a).every((v, i) => Math.abs(v - rgbOf(b)[i]) <= 2);

describe("색 셈", () => {
  test("LAB으로 갔다가 돌아와도 같은 색이다", () => {
    for (const hex of ["#000000", "#ffffff", "#0b5fff", "#c84326", "#7a7a7a", "#ffd42a", "#0d6b52"]) expect(hexFromLab(labOf(hex))).toBe(hex);
  });
  test("나타낼 수 없는 색도 색으로 돌아온다", () => expect(hexFromLab({ L: 0.9, a: 0.4, b: 0.1 })).toMatch(/^#[0-9a-f]{6}$/));
  test("흰색과 검정의 대비는 21이다", () => expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5));
});

describe("색의 역할", () => {
  test("넓은 색은 바탕, 또렷한 글자색은 먹색, 튀는 색은 주색", () => {
    const words: [string, string][] = [...Array(10)].map(() => ["#1a1a1a", "#ffffff"]);
    const captions: [string, string][] = [...Array(30)].map(() => ["#666666", "#ffffff"]);
    const r = rolesOf([slide({ "#ffffff": 0.8, "#c84326": 0.1, "#eeeeee": 0.1 }, [...words, ...captions])]);
    expect([r.bg, r.ink, r.primary]).toEqual(["#ffffff", "#1a1a1a", "#c84326"]);
  });
  test("색 있는 바탕의 옅고 짙은 색은 주색이 아니다", () => {
    const r = rolesOf([slide({ "#1f5e42": 0.7, "#2a6e50": 0.1, "#d9b65c": 0.05 }, [["#fffaf0", "#1f5e42"]])]);
    expect(r.primary).toBe("#d9b65c");
  });
});

describe("무늬가 있는 바탕", () => {
  const words: [string, string][] = [["#1a1a1a", "#ffe56e"]];
  const roles = (near: Record<string, number>) => rolesOf([slide({ "#ffe56e": 0.09, "#ffa3c4": 0.06, "#b98b5c": 0.01 }, words, near)]);
  test("비슷한 색을 모아 보면 넓은 색이 바탕이다", () => {
    const r = roles({ "#b98b5c": 0.45, "#ffe56e": 0.11 });
    expect([r.bg, r.primary]).toEqual(["#b98b5c", "#ffe56e"]);
  });
  test("그림뿐이라 모아 봐도 넓은 색이 없으면 그대로 둔다", () => expect(roles({ "#0f1b3f": 0.03, "#ffe56e": 0.02 }).bg).toBe("#ffe56e"));
});

describe("색 옮기기", () => {
  const from = { bg: "#ffffff", ink: "#16181d", primary: "#0b5fff", accent: "#ffb000" };
  const to = { bg: "#161616", ink: "#f4f4f4", primary: "#08bdba", accent: "#ff8389" };
  const map = colorMap(from, to);
  test("역할이 있는 색은 그 역할의 새 색이 된다", () => {
    for (const k of ["bg", "ink", "primary", "accent"] as const) expect(near(map(from[k]), to[k])).toBe(true);
  });
  test("회색은 바탕과 먹색 사이의 차례를 지킨다", () => {
    const L = ["#ffffff", "#dddddd", "#999999", "#555555", "#16181d"].map((h) => labOf(map(h)).L);
    expect([...L].sort((a, b) => a - b)).toEqual(L);
  });
  test("아주 옅은 옛 주색도 새 색을 따르고, 회색과 바탕의 색은 남는다", () => {
    const deck = { bg: "#ffffff", ink: "#0b1b30", primary: "#0f2c52" };
    const green = colorMap(deck, { ...deck, primary: "#106539" });
    for (const pale of ["#eaf2fc", "#d9e8f7", "#cdd6de"]) {
      const now = labOf(green(pale));
      expect(hueGap(now, labOf("#106539")), pale).toBeLessThan(0.1);
      expect(now.L).toBeCloseTo(labOf(pale).L, 2);
    }
    for (const kept of ["#ffffff", "#e5e7eb", "#d1d5db"]) expect(green(kept)).toBe(kept);
    // Cream paper under an orange deck is the paper's own colour.
    const paper = { bg: "#f6f1e7", ink: "#2b211a", primary: "#d2691e" };
    expect(colorMap(paper, { ...paper, primary: "#1f5fbf" })("#efe6d6")).toBe("#efe6d6");
  });
  test("새 색을 받지 못한 색은 그대로 남는다", () => expect(near(colorMap({ ...from, alert: "#c84326" }, { ...from, primary: "#7a1fa2" })("#c84326"), "#c84326")).toBe(true));
});

describe("회사 색 입히기", () => {
  const words = (n: number, fg: string, bg: string) => [...Array(n)].map((): [string, string] => [fg, bg]);
  const page = '<style>.a{color:#0b4a59}.b{color:#fff;background:#0b4a59}.c{background:#7fb4c0}.d{color:#c84326}.e{color:#1b2326;background:#fff}</style><p class="white">white</p>';
  const said = [...words(20, "#1b2326", "#ffffff"), ...words(4, "#0b4a59", "#ffffff"), ...words(3, "#ffffff", "#0b4a59"), ...words(2, "#c84326", "#ffffff")];
  const seen = [slide({ "#ffffff": 0.8, "#0b4a59": 0.1, "#7fb4c0": 0.04 }, said)];
  const bold = [slide({ "#ffffff": 0.8, "#0b4a59": 0.1 }, said)];
  const paint = (primary: string, source = page, slides = seen) => {
    const { weight, strong: _, ...from } = rolesOf(slides);
    return recolor(source, slides, from, weight, { ...from, primary });
  };
  test("적은 색이 그대로 들어가고, 상관없는 색과 이름과 글은 남는다", () => {
    const { html, main } = paint("#1f5fbf");
    expect(main).toBe("#1f5fbf");
    for (const kept of ["color:#1f5fbf", "background:#1f5fbf", "color:#c84326", "color:#1b2326", '<p class="white">white</p>']) expect(html).toContain(kept);
    expect(html).not.toContain("#0b4a59");
  });
  test("옅은 색은 옅은 채로 새 색을 따른다", () => {
    const pale = labOf(paint("#a85a16").map.get("#7fb4c0")!);
    expect(hueGap(pale, labOf("#a85a16"))).toBeLessThan(0.15);
    expect(pale.L).toBeGreaterThan(labOf("#a85a16").L + 0.1);
  });
  test("짙은 자리에 넣으면 글이 묻히는 밝은 색은, 옅은 색의 자리에 그대로 들어간다", () => {
    const { main, map } = paint("#ffd500");
    expect([main, map.get("#7fb4c0")]).toEqual(["#ffd500", "#ffd500"]);
    expect(contrast(rgbOf(map.get("#0b4a59")!), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
  });
  test("그럴 자리도 없으면 읽히는 데까지만 짙어진다", () => {
    const { main } = paint("#ffd500", page, bold);
    expect(hueGap(labOf(main!), labOf("#ffd500"))).toBeLessThan(0.2);
    const reads = contrast(rgbOf(main!), [255, 255, 255]);
    expect(reads).toBeGreaterThanOrEqual(4.5);
    expect(reads).toBeLessThan(5.5);
  });
  test("비치는 글자는 그만큼 더 또렷한 색을 받는다", () => {
    const dim = bold.map((s) => ({ ...s, pairs: s.pairs.map((p) => (p.fg === "#0b4a59" ? { ...p, dim: 0.6 } : p)) }));
    expect(contrast(rgbOf(paint("#ffd500", page, dim).main!), [255, 255, 255])).toBeGreaterThanOrEqual(4.5 / 0.6);
  });
  test("바탕과 글자색뿐인 디자인에는 들어갈 자리가 없다", () => {
    const plain = [slide({ "#ffffff": 0.9, "#1b2326": 0.1 }, words(9, "#1b2326", "#ffffff"))];
    const source = "<style>.e{color:#1b2326;background:#fff}</style>";
    expect(paint("#1f5fbf", source, plain)).toMatchObject({ main: null, html: source.replace("#fff", "#ffffff") });
  });
});

describe("파일 속 색 찾기", () => {
  const swap = (html: string) => eachColor(html, (hex) => (hex === "#ff0000" ? "#00ff00" : hex));
  test("여섯 자리, 세 자리, rgb를 모두 바꾼다", () => {
    expect(swap('<i style="color:#f00;background:rgba(255, 0, 0, .5)">')).toBe('<i style="color:#00ff00;background:rgba(0,255,0, .5)">');
    expect(swap("<style>a{color:#FF0000}</style>")).toBe("<style>a{color:#00ff00}</style>");
  });
  test("스크립트, 쪽 번호, 책상 색, 이름표는 건드리지 않는다", () => {
    for (const html of ["<script>const c='#ff0000'</script>", "<style>.hud{color:#ff0000}</style>", "<style>body{background:#ff0000}</style>", '<use href="#ff0000"/>', "<i style='fill:url(#ff0000)'>", "<style>#ff0000x{top:0}</style>"]) expect(swap(html)).toBe(html);
  });
  test("이름으로 적은 흰색은 색을 적는 자리에서만 바뀐다", () => {
    const dye = (html: string) => eachColor(html, (hex) => (hex === "#ffffff" ? "#ffe8a0" : hex));
    expect(dye('<path fill="white"/><p style="color:white;background:black">white</p>')).toBe('<path fill="#ffe8a0"/><p style="color:#ffe8a0;background:#000000">white</p>');
    for (const html of ['<p class="white card" title="white">white</p>', "<style>.white .card{top:0}</style>", `<figure data-chart='{"categories":["white","black"]}'></figure>`]) expect(dye(html)).toBe(html);
    expect(dye(`<figure data-chart='{"categories":["white"],"color":"#ffffff"}'></figure>`)).toBe(`<figure data-chart='{"categories":["white"],"color":"#ffe8a0"}'></figure>`);
  });
  test("속성으로 찾는 규칙은 속성과 함께 바뀐다", () => expect(swap('<style>text[fill="#ff0000"]{fill:#ff0000}</style><text fill="#ff0000">')).toBe('<style>text[fill="#00ff00"]{fill:#00ff00}</style><text fill="#00ff00">'));
  test("책상 색만 두고 글자색은 바꾼다", () => expect(swap("<style>html,body{background:#ff0000;color:#ff0000}</style>")).toBe("<style>html,body{background:#ff0000;color:#00ff00}</style>"));
  test("중괄호 없는 긴 그림에서도 느려지지 않는다", () => {
    const html = `<style>.hud{color:#fff}</style><svg><path d="${"M10 20L30 40".repeat(80_000)}"/></svg>`;
    const start = performance.now();
    eachColor(html, (h) => h);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
