import { decimalsOf } from "../chart/spec.ts";
import { PROVINCES, type Crowd, type Icon } from "./amount.ts";
import { layersOf, type FlowLink, type FlowNode } from "./flow.ts";
import { strayKeys, type Keys } from "../keys.ts";
import type { Look } from "./kit.ts";
import { timeOf, type Item } from "./order.ts";
import type { Dot } from "./relate.ts";
import type { Branch } from "./tree.ts";

/**
 * One description of a drawing: what is in it and what belongs to what. Where things go is worked out from the
 * room it gets, so nobody has to write a coordinate.
 */
type Dress = { /** colours and shapes, when this drawing differs from the deck's own */ main?: string; point?: string; look?: Look; corner?: number; line?: number };
type Shapes = {
  org: { root: Branch; hang?: boolean };
  mindmap: { root: Branch };
  fishbone: { effect: string; note?: string; causes: Branch[] };
  steps: { items: Item[] };
  cycle: { items: Item[]; center?: string };
  pyramid: { items: Item[]; down?: boolean };
  timeline: { items: (Item & { at: string })[]; scale?: boolean };
  flow: { nodes: FlowNode[]; links: FlowLink[]; down?: boolean };
  venn: { sets: Item[]; overlaps?: (Item & { of: string[] })[] };
  matrix: { x: [string, string]; y: [string, string]; fields?: (Item | string)[]; points?: Dot[] };
  treemap: { items: { name: string; value: number; on?: boolean }[]; format?: string };
  sankey: { flows: [string, string, number][]; on?: string[]; format?: string };
  people: { groups: Crowd[]; icon?: Icon; unit?: string; row?: number };
  korea: { values: Record<string, number>; format?: string; on?: string[]; unit?: string };
  change: { ends: [string, string]; items: { name: string; from: number; to: number; on?: boolean }[]; format?: string; min?: number; max?: number };
  bullet: { items: { name: string; value: number; goal: number; on?: boolean }[]; format?: string; max?: number };
  heat: { cols: string[]; rows: { name: string; values: (number | null)[] }[]; format?: string; on?: [number, number][] };
};
export type DiagramType = keyof Shapes;
export type DiagramSpec = { [K in DiagramType]: { type: K } & Shapes[K] & Dress }[DiagramType];
export const DIAGRAM_NAMES: Record<DiagramType, string> = {
  org: "조직도", mindmap: "마인드맵", fishbone: "원인 갈래", steps: "단계", cycle: "순환", pyramid: "피라미드", timeline: "연표", flow: "순서도",
  venn: "벤 다이어그램", matrix: "2×2", treemap: "트리맵", sankey: "흐름의 양", people: "사람 수 그림", korea: "시도 지도", change: "두 때의 차이", bullet: "목표 대비", heat: "히트맵",
};

const DRESS: Keys<Dress> = { main: 1, point: 1, look: 1, corner: 1, line: 1 };
const KEYS: { [K in DiagramType]: Keys<Shapes[K]> } = {
  org: { root: 1, hang: 1 },
  mindmap: { root: 1 },
  fishbone: { effect: 1, note: 1, causes: 1 },
  steps: { items: 1 },
  cycle: { items: 1, center: 1 },
  pyramid: { items: 1, down: 1 },
  timeline: { items: 1, scale: 1 },
  flow: { nodes: 1, links: 1, down: 1 },
  venn: { sets: 1, overlaps: 1 },
  matrix: { x: 1, y: 1, fields: 1, points: 1 },
  treemap: { items: 1, format: 1 },
  sankey: { flows: 1, on: 1, format: 1 },
  people: { groups: 1, icon: 1, unit: 1, row: 1 },
  korea: { values: 1, format: 1, on: 1, unit: 1 },
  change: { ends: 1, items: 1, format: 1, min: 1, max: 1 },
  bullet: { items: 1, format: 1, max: 1 },
  heat: { cols: 1, rows: 1, format: 1, on: 1 },
};
/** The same for the things inside, where only a few drawings have room for a note. */
type Inside<K extends DiagramType, L extends keyof Shapes[K]> = Keys<Extract<NonNullable<Shapes[K][L]>, unknown[]>[number]>;
const ITEM: Keys<Item> = { name: 1, note: 1, on: 1 };
const BRANCH: Keys<Branch> = { ...ITEM, kids: 1 };
const EVENT: Inside<"timeline", "items"> = { at: 1, ...ITEM };
const NODE: Keys<FlowNode> = { ...ITEM, kind: 1, id: 1 };
const OVERLAP: Inside<"venn", "overlaps"> = { of: 1, ...ITEM };
const DOT: Keys<Dot> = { name: 1, x: 1, y: 1, on: 1 };
const TILE: Inside<"treemap", "items"> = { name: 1, value: 1, on: 1 };
const CROWD: Keys<Crowd> = { name: 1, n: 1, on: 1 };
const TWICE: Inside<"change", "items"> = { name: 1, from: 1, to: 1, on: 1 };
const AIM: Inside<"bullet", "items"> = { name: 1, value: 1, goal: 1, on: 1 };
const ROW: Inside<"heat", "rows"> = { name: 1, values: 1 };

/** "전라남도", "강원특별자치도" and the like, the way the map writes them. */
export function provinceOf(name: string): string | null {
  const short = name.trim().replace(/(특별자치시|특별자치도|특별시|광역시|도|시)$/, "");
  const own = short.replace(/^(전라|경상|충청)(남|북)$/, (_, a: string, b: string) => ({ 전라: "전", 경상: "경", 충청: "충" })[a]! + b);
  return Object.hasOwn(PROVINCES, own) ? own : null;
}

/** No name, note or number format in a drawing needs more letters than this, and longer ones only keep the computer busy. */
const LONG = 400;
/** Beyond this a number is no longer written out digit by digit. */
const HUGE = 1e18;

type Raw = Record<string, unknown>;
/** Reads and checks what somebody wrote. Every message says what to mend. */
export function parseDiagram(json: string): DiagramSpec {
  const fail = (m: string): never => {
    throw new Error("data-diagram: " + m);
  };
  let raw: Raw;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return fail("올바른 JSON이 아닙니다: " + (e as Error).message);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("{ } 안에 적어야 합니다.");
  const type = raw.type as DiagramType;
  if (typeof type !== "string" || !Object.hasOwn(DIAGRAM_NAMES, type)) fail(`type은 ${Object.keys(DIAGRAM_NAMES).join(", ")} 가운데 하나여야 합니다(지금 "${raw.type}").`);
  const label = DIAGRAM_NAMES[type];
  const known = (one: object, names: object, where: string) => {
    const odd = strayKeys(one, names, where);
    if (odd) fail(odd);
  };
  known(raw, { type: 1, ...KEYS[type], ...DRESS }, label);
  if (raw.look !== undefined && !["soft", "solid", "line"].includes(raw.look as string)) fail(`look은 soft, solid, line 가운데 하나여야 합니다(지금 "${raw.look}").`);
  for (const key of ["main", "point"]) if (raw[key] !== undefined && (typeof raw[key] !== "string" || !/^#[0-9a-f]{6}$/i.test(raw[key]))) fail(`${key}는 #14746e처럼 여섯 자리 색이어야 합니다(지금 "${raw[key]}").`);

  const list = (key: string, min: number, max: number, of: unknown = raw[key], where = key): unknown[] => {
    if (!Array.isArray(of)) return fail(`${label}에는 ${where} 목록이 있어야 합니다.`);
    if (of.length < min || of.length > max) fail(`${label}의 ${where}${of.length < min ? `가 ${of.length}개뿐입니다. ${min}개부터` : `가 ${of.length}개라 많습니다. ${max}개까지`} 그립니다.`);
    return of;
  };
  const words = (v: unknown, where: string): string => {
    const text = typeof v === "string" && v.trim() ? v : typeof v === "number" ? String(v) : fail(`${where}에 글이 없습니다.`);
    return text.length > LONG ? fail(`${where}에 적은 글이 너무 깁니다. 그림에는 짧은 말만 적으세요.`) : text;
  };
  const number = (v: unknown, where: string): number => (typeof v !== "number" || !Number.isFinite(v) ? fail(`${where}가 숫자가 아닙니다(지금 ${JSON.stringify(v)}).`) : Math.abs(v) > HUGE ? fail(`${where}가 너무 큽니다. 억이나 조로 줄여 적으세요.`) : v);
  /** What may be left out. null and "" say the same as leaving it out. */
  const maybe = <T>(of: Raw, key: string, check: (v: unknown, where: string) => T, where = key) => {
    if (of[key] === null || of[key] === "") delete of[key];
    if (of[key] !== undefined) of[key] = check(of[key], where);
  };
  const between = (lo: number, hi: number) => (v: unknown, where: string) => (number(v, where) < lo || (v as number) > hi ? fail(`${where}에는 ${lo}에서 ${hi} 사이의 숫자를 적습니다(지금 ${v}).`) : v);
  const item = (v: unknown, where: string, names: object = ITEM): Raw => {
    const one: Raw = typeof v === "string" ? { name: v } : v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Raw) } : fail(`${where}를 읽을 수 없습니다.`);
    known(one, names, `${label}의 ${where}`);
    one.name = words(one.name, `${where}의 name`);
    maybe(one, "note", words, `"${one.name}"의 note`);
    return one;
  };
  const items = (key: string, min: number, max: number, names?: object) => (raw[key] = list(key, min, max).map((v, i) => item(v, `${key} ${i + 1}번째`, names))) as Raw[];
  const pair = (key: string, what: string) => {
    if (!Array.isArray(raw[key]) || (raw[key] as unknown[]).length !== 2) fail(`${label}의 ${key}에는 ${what} 둘을 적어야 합니다.`);
    raw[key] = (raw[key] as unknown[]).map((v) => words(v, key));
  };
  const tree = (v: unknown, where: string, deep: number, left: { n: number }): Raw => {
    const one = item(v, where, BRANCH);
    if (--left.n < 0) fail(`${label}의 칸이 너무 많습니다. 두 장으로 나누세요.`);
    if (one.kids === undefined) return one;
    if (!Array.isArray(one.kids)) fail(`"${one.name}"의 kids는 목록이어야 합니다.`);
    if (deep <= 1 && (one.kids as unknown[]).length) fail(`${label}${type === "mindmap" ? "이" : "가"} 너무 깊습니다. "${one.name}" 아래는 다른 장으로 나누세요.`);
    one.kids = (one.kids as unknown[]).map((k, i) => tree(k, `"${one.name}"의 kids ${i + 1}번째`, deep - 1, left));
    return one;
  };

  // Every one of these ends up in the drawing's own source, so none may be anything but what it says.
  maybe(raw, "line", between(0, 20));
  maybe(raw, "corner", between(0, 200));
  maybe(raw, "row", (v, where) => (Number.isInteger(between(1, 200)(v, where)) ? v : fail(`${where}에는 한 줄에 놓을 수를 정수로 적습니다(지금 ${v}).`)));
  for (const key of ["min", "max"]) maybe(raw, key, number);
  for (const key of ["note", "center", "unit"]) maybe(raw, key, words);
  maybe(raw, "format", (v, where) => (typeof v !== "string" ? fail(`${where}에는 "#,##0"처럼 숫자 꼴을 적습니다(지금 ${JSON.stringify(v)}).`) : v.length > 200 || v.split(";").some((part) => decimalsOf(part) > 12) ? fail(`${where}이 너무 깁니다.`) : v));

  switch (type) {
    case "org":
    case "mindmap":
      if (!raw.root) fail(`${label}에는 root가 있어야 합니다: {"root":{"name":"…","kids":[…]}}`);
      raw.root = tree(raw.root, "root", type === "org" ? 5 : 3, { n: 32 });
      if (type === "mindmap") list("kids", 2, 8, (raw.root as Raw).kids, "root의 kids");
      break;
    case "fishbone":
      raw.effect = words(raw.effect, "effect");
      raw.causes = list("causes", 2, 8).map((v, i) => tree(v, `causes ${i + 1}번째`, 2, { n: 6 }));
      break;
    case "steps": items("items", 2, 8); break;
    case "cycle": items("items", 3, 8); break;
    case "pyramid": items("items", 2, 7); break;
    case "timeline":
      for (const [i, one] of items("items", 2, 12, EVENT).entries()) one.at = words(one.at, `items ${i + 1}번째의 at`);
      if (raw.scale) for (const one of raw.items as Raw[]) if (timeOf(one.at as string) === null) fail(`"${one.at}"에서 때를 읽을 수 없습니다. scale을 쓰려면 "2019", "2019.3", "3월 2일", "09:30"처럼 적으세요.`);
      break;
    case "flow": {
      const nodes = items("nodes", 2, 18, NODE);
      const there = new Set(nodes.flatMap((n) => [n.name, n.id].filter(Boolean)));
      for (const n of nodes) if (n.kind !== undefined && n.kind !== "ask" && n.kind !== "end") fail(`"${n.name}"의 kind는 ask(물음)나 end(시작과 끝)여야 합니다.`);
      for (const l of list("links", 1, 40) as unknown[][]) {
        if (!Array.isArray(l) || l.length < 2 || l.length > 3) fail(`links에는 ["여기","저기"]나 ["여기","저기","예"]처럼 적습니다(지금 ${JSON.stringify(l)}).`);
        if (l[2] === null || l[2] === "") l.length = 2;
        if (l.length === 3) l[2] = words(l[2], `links "${l[0]} → ${l[1]}"`);
        for (const end of l.slice(0, 2)) {
          if (!there.has(end)) fail(`links의 "${end}"는 nodes에 없는 이름입니다.`);
          if (nodes.filter((n) => n.name === end || n.id === end).length > 1) fail(`links의 "${end}"는 여러 칸에 해당합니다. 고유한 id를 쓰세요.`);
        }
      }
      break;
    }
    case "venn": {
      const names = items("sets", 2, 3).map((s) => s.name);
      if (new Set(names).size !== names.length) fail("sets에 같은 이름이 겹쳤습니다.");
      if (raw.overlaps !== undefined && !Array.isArray(raw.overlaps)) fail("overlaps는 목록이어야 합니다.");
      const regions = new Set<string>();
      raw.overlaps = ((raw.overlaps as unknown[]) ?? []).map((v, i) => {
        const one = item(v, `overlaps ${i + 1}번째`, OVERLAP);
        const ofList = one.of;
        if (!Array.isArray(ofList) || ofList.length < 2 || ofList.length > names.length) return fail(`overlaps "${one.name}"의 of에는 겹치는 것들의 이름을 적습니다.`);
        if (new Set(ofList).size !== ofList.length) return fail(`overlaps "${one.name}"의 of에 같은 이름이 겹쳤습니다.`);
        for (const n of ofList) if (!names.includes(n)) fail(`overlaps의 "${n}"는 sets에 없는 이름입니다.`);
        const region = ofList.map((n) => names.indexOf(n)).sort().join(",");
        if (regions.has(region)) fail(`overlaps의 "${one.name}"에 해당하는 교집합을 두 번 적었습니다.`);
        regions.add(region);
        return one;
      });
      break;
    }
    case "matrix":
      pair("x", "왼쪽과 오른쪽 이름");
      pair("y", "아래와 위 이름");
      if (raw.fields !== undefined) raw.fields = list("fields", 4, 4).map((v, i) => (v ? item(v, `fields ${i + 1}번째`) : null));
      if (raw.points !== undefined) for (const [i, p] of items("points", 1, 14, DOT).entries()) for (const k of ["x", "y"]) if (number(p[k], `points ${i + 1}번째의 ${k}`) < 0 || (p[k] as number) > 100) fail(`points "${p.name}"의 ${k}는 0에서 100 사이여야 합니다.`);
      if (!raw.fields && !raw.points) fail("2×2에는 fields(네 칸의 이름)나 points(점)가 있어야 합니다.");
      break;
    case "treemap":
      for (const one of items("items", 2, 24, TILE)) if (number(one.value, `"${one.name}"의 value`) <= 0) fail(`"${one.name}"의 value는 0보다 커야 합니다.`);
      break;
    case "sankey": {
      const flows = list("flows", 1, 40) as unknown[][];
      for (const l of flows) {
        if (!Array.isArray(l) || l.length !== 3) fail(`flows에는 ["여기","저기",120]처럼 적습니다(지금 ${JSON.stringify(l)}).`);
        for (const end of [0, 1]) l[end] = words(l[end], "flows의 이름");
        if (number(l[2], `flows "${l[0]} → ${l[1]}"의 양`) <= 0) fail(`flows "${l[0]} → ${l[1]}"의 양은 0보다 커야 합니다.`);
      }
      const names = [...new Set(flows.flatMap((l) => [l[0], l[1]]))];
      if (layersOf(names.length, flows.map((l) => ({ a: names.indexOf(l[0]), z: names.indexOf(l[1]) }))).back.size || flows.some((l) => l[0] === l[1])) fail("흐름이 되돌아옵니다. 한쪽으로만 흐르게 적으세요.");
      maybe(raw, "on", (v) => (Array.isArray(v) ? v : [v]));
      for (const n of (raw.on as unknown[]) ?? []) if (!names.includes(n)) fail(`on의 "${n}"는 flows에 없는 이름입니다.`);
      break;
    }
    case "people": {
      const groups = items("groups", 1, 6, CROWD);
      for (const g of groups) if (!Number.isInteger(number(g.n, `"${g.name}"의 n`)) || (g.n as number) < 0) fail(`"${g.name}"의 n은 0보다 큰 정수여야 합니다. 큰 수는 "한 명이 1만 명"처럼 줄여 적습니다.`);
      const total = groups.reduce((n, g) => n + (g.n as number), 0);
      if (total < 1 || total > 200) fail(`그릴 사람이 ${total}명입니다. 1명에서 200명 사이로 줄여 적으세요.`);
      if (raw.icon !== undefined && !["person", "square", "circle"].includes(raw.icon as string)) fail(`icon은 person, square, circle 가운데 하나여야 합니다(지금 "${raw.icon}").`);
      break;
    }
    case "korea": {
      if (!raw.values || typeof raw.values !== "object") fail('시도 지도에는 values가 있어야 합니다: {"values":{"서울":12.3,"부산":9.8}}');
      const place = (name: string) => provinceOf(name) ?? fail(`"${name}"는 시도 이름이 아닙니다. ${Object.keys(PROVINCES).join(", ")}로 적으세요.`);
      const values: Record<string, number> = {};
      for (const [key, v] of Object.entries(raw.values as Raw)) {
        const name = place(key);
        if (Object.hasOwn(values, name)) fail(`values에 "${name}" 지역을 두 번 적었습니다.`);
        values[name] = number(v, `"${key}"의 값`);
      }
      raw.values = values;
      if (Object.keys(raw.values as Raw).length < 3) fail("시도가 세 곳보다 적으면 막대그래프가 낫습니다.");
      if (raw.on !== undefined) raw.on = (Array.isArray(raw.on) ? raw.on : [raw.on]).map((n) => place(String(n)));
      break;
    }
    case "change":
      pair("ends", "두 때의 이름");
      for (const one of items("items", 1, 12, TWICE)) for (const k of ["from", "to"]) number(one[k], `"${one.name}"의 ${k}`);
      if ((raw.min as number) >= (raw.max as number)) fail("min은 max보다 작아야 합니다.");
      break;
    case "bullet":
      for (const one of items("items", 1, 10, AIM)) for (const k of ["value", "goal"]) number(one[k], `"${one.name}"의 ${k}`);
      if ((raw.max as number) <= 0) fail("max는 0보다 커야 합니다.");
      break;
    case "heat": {
      const cols = (raw.cols = list("cols", 2, 16).map((c) => words(c, "cols"))) as string[];
      for (const row of items("rows", 2, 14, ROW)) {
        if (!Array.isArray(row.values) || row.values.length !== cols.length) fail(`"${row.name}"의 values가 cols ${cols.length}개와 맞지 않습니다.`);
        for (const v of row.values as unknown[]) if (v !== null) number(v, `"${row.name}"의 값`);
      }
      const inside = (v: unknown, count: number) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < count;
      const rows = (raw.rows as Raw[]).length;
      maybe(raw, "on", (v) =>
        Array.isArray(v) && v.every((p) => Array.isArray(p) && p.length === 2 && inside(p[0], rows) && inside(p[1], cols.length))
          ? v
          : fail(`on에는 줄(0~${rows - 1})과 칸(0~${cols.length - 1})의 차례를 [[0,1]]처럼 적습니다.`),
      );
      break;
    }
  }
  return raw as unknown as DiagramSpec;
}
