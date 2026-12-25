import { formatNumber } from "../chart/spec.ts";
import { against, dress, heightOf, inkOn, isDark, loud, middle, mix, SMALL, spread, sum, wordy, type Board, type Rect, type Skin } from "./kit.ts";
import { layersOf } from "./flow.ts";

type Valued = { name: string; value: number; on?: boolean };
const f = (n: number) => +n.toFixed(2);
/** Without a format a number shows the decimals it has, two at most. */
const plain = (list: number[]) => {
  const digits = Math.max(0, ...list.map((v) => String(+v.toFixed(2)).split(".")[1]?.length ?? 0));
  return digits ? "#,##0." + "0".repeat(digits) : "#,##0";
};
const writer = (list: number[], format?: string) => (v: number) => formatNumber(v, format ?? plain(list));
/** A tint of the main colour, 0 for next to nothing and 1 for all of it. */
const tint = (b: Board, t: number, on = false) => mix(b.s.paper, on ? b.s.point : b.s.main, (isDark(b.s.paper) ? 0.16 : 0.09) + t * (isDark(b.s.paper) ? 0.84 : 0.91));

/** A cell and the words on it. In the middle of a scale neither light nor dark words can be read, so there it moves a hair. */
const plate = (b: Board, wanted: string): Skin => {
  for (const t of [0, 0.03, 0.06, 0.09]) for (const to of ["#ffffff", "#000000"]) {
    const fill = mix(wanted, to, t);
    const ink = inkOn(fill, b.s);
    if (against(ink, fill) >= 4.6) return { fill, edge: null, ink };
  }
  return { fill: wanted, edge: null, ink: inkOn(wanted, b.s) };
};

/** 트리맵: every part as large as its number. */
export function treemap(b: Board, spec: { items: Valued[]; format?: string }): number {
  const items = spec.items.toSorted((p, q) => q.value - p.value);
  const total = sum(items.map((i) => i.value));
  const write = writer(items.map((i) => i.value), spec.format);
  const scale = (b.w * b.h) / total;
  const places: Rect[] = [];
  let room: Rect = { x: 0, y: 0, w: b.w, h: b.h };
  for (let i = 0; i < items.length; ) {
    // Fill the short side with as many parts as keep the row's shapes close to squares.
    const side = Math.min(room.w, room.h);
    if (side <= 1e-6) {
      while (i < items.length) {
        places.push({ x: room.x, y: room.y, w: 0, h: 0 });
        i++;
      }
      break;
    }
    const worst = (n: number) => {
      const areas = items.slice(i, i + n).map((k) => k.value * scale);
      const thick = sum(areas) / side;
      if (thick <= 1e-9) return Infinity;
      return Math.max(...areas.map((a) => (a <= 1e-12 ? Infinity : Math.max(thick / (a / thick), a / thick / thick))));
    };
    let n = 1;
    while (i + n < items.length && worst(n + 1) <= worst(n)) n++;
    const areas = items.slice(i, i + n).map((k) => k.value * scale);
    const span = room.w >= room.h ? room.w : room.h;
    const thick = Math.min(span, sum(areas) / side);
    if (thick <= 1e-9) {
      for (let k = 0; k < n; k++) places.push({ x: room.x, y: room.y, w: 0, h: 0 });
      i += n;
      continue;
    }
    let at = 0;
    for (const a of areas) {
      const len = Math.max(0, Math.min(side - at, a / thick));
      places.push(room.w >= room.h ? { x: room.x, y: room.y + at, w: thick, h: len } : { x: room.x + at, y: room.y, w: len, h: thick });
      at += len;
    }
    room = room.w >= room.h ? { ...room, x: room.x + thick, w: Math.max(0, room.w - thick) } : { ...room, y: room.y + thick, h: Math.max(0, room.h - thick) };
    i += n;
  }
  const gap = 4;
  let least = b.s.size;
  const small: string[] = [];
  items.forEach((item, i) => {
    const p = places[i];
    const r = { x: p.x + (p.x > 0.5 ? gap / 2 : 0), y: p.y + (p.y > 0.5 ? gap / 2 : 0), w: 0, h: 0 };
    r.w = Math.max(0, p.x + p.w - r.x - (p.x + p.w < b.w - 0.5 ? gap / 2 : 0));
    r.h = Math.max(0, p.y + p.h - r.y - (p.y + p.h < b.h - 0.5 ? gap / 2 : 0));
    if (r.w <= 0 || r.h <= 0) return void small.push(item.name);
    const shade = 0.12 + 0.88 * Math.sqrt(item.value / items[0].value);
    const skin = b.s.look === "line" ? dress(b.s, item.on) : { fill: item.on ? b.s.point : tint(b, b.s.look === "solid" ? 0.5 + shade / 2 : shade * 0.8), edge: null, ink: "" };
    if (item.on) Object.assign(skin, loud(b.s));
    else if (b.s.look !== "line") skin.ink = inkOn(skin.fill, b.s);
    b.box(r, skin, { corner: Math.min(b.s.corner, 6) });
    const say = { name: item.name, note: write(item.value) };
    let blocks = null;
    let size = Math.round(b.s.size * 1.3);
    for (; size >= Math.min(b.s.size, SMALL) && !blocks; size--) {
      const lay = b.lay(say, r.w - 20, size);
      if (lay && heightOf(lay) <= r.h - 12) blocks = lay;
    }
    if (!blocks) return small.push(item.name);
    least = Math.min(least, size + 1);
    b.label(blocks, r.x + 12, r.y + 9, skin.ink, "start", "top");
  });
  if (small.length) b.trouble.push(`너무 작아 이름을 적지 못한 칸 ${small.length}개(${small.slice(0, 3).join(", ")}). 작은 것은 '그 밖'으로 묶기`);
  return least;
}

/** 흐름의 양(생키): how much runs from where to where. */
export function sankey(b: Board, spec: { flows: [string, string, number][]; on?: string[]; format?: string }): number {
  const names = [...new Set(spec.flows.flatMap(([a, z]) => [a, z]))];
  const links = spec.flows.map(([a, z, value]) => ({ a: names.indexOf(a), z: names.indexOf(z), value }));
  const { layer } = layersOf(names.length, links);
  const depth = Math.max(...layer) + 1;
  const ins = names.map((_, i) => sum(links.filter((l) => l.z === i).map((l) => l.value)));
  const outs = names.map((_, i) => sum(links.filter((l) => l.a === i).map((l) => l.value)));
  const value = names.map((_, i) => Math.max(ins[i], outs[i]));
  const write = writer(value, spec.format);
  const cols = Array.from({ length: depth }, (_, k) => names.flatMap((_, i) => (layer[i] === k ? [i] : [])));
  // The names of the longest column stand under each other inside the picture: with the amount below, or beside it where that is too much.
  const each = (b.h + 6) / Math.max(...cols.map((c) => c.length)) - 6;
  const wide = Math.min(220, b.w * 0.19);
  const [two, one] = [{ name: "가", note: "1" }, { name: "가" }].map((say) => heightOf(b.lay(say, wide, Math.min(b.s.size, SMALL), true)!));
  const below = two <= each;
  const room = Math.min(each, Math.max(each * 0.72, below ? two : one)); // the bars want some of it
  const words = b.fit(names.map((name, i) => (below ? { name, note: write(value[i]) } : { name: `${name} ${write(value[i])}` })), below ? wide : wide * 1.3, room);
  const tall = Math.max(...words.h);
  const edges = [0, depth - 1].map((k) => Math.max(...cols[k].map((i) => words.w[i])) + 14);
  const bar = 18;
  const gap = Math.max(14, tall * 0.5);
  // A thin bar takes the room of its name, so the bars together may have to be a little less tall than the picture.
  const maxColSum = Math.max(1e-9, ...cols.map((c) => sum(c.map((i) => value[i]))));
  let scale = Math.min(...cols.map((c) => {
    const s = sum(c.map((i) => value[i]));
    return s > 0 ? Math.max(0.01, b.h - Math.max(0, c.length - 1) * gap - Math.max(0, tall - 20)) / s : Infinity;
  }));
  if (!Number.isFinite(scale) || scale <= 0) scale = b.h / maxColSum;
  const fits = (k: number) => cols.every((c) => sum(c.map((i) => Math.max(value[i] * k + gap, tall + 6))) - 6 <= b.h);
  if (!fits(scale)) {
    let low = 0;
    for (let i = 0; i < 30; i++) {
      const half = (low + scale) / 2;
      if (fits(half)) low = half;
      else scale = half;
    }
    scale = Math.max(low || scale, 0.001);
    if (scale * maxColSum < b.h * 0.12) b.trouble.push("한 줄에 선 것이 많아 흐름이 실처럼 가늘음: 작은 것은 '그 밖'으로 묶거나 그림을 키우기");
  }
  const height = value.map((v) => v * scale);
  const x = (i: number) => edges[0] + (depth > 1 ? (layer[i] / (depth - 1)) * Math.max(0, b.w - edges[0] - edges[1] - bar) : 0);
  const y = names.map(() => 0);
  const stack = (c: number[], want: number[]) => {
    // Bars keep clear of each other, and so do the words beside them.
    const apart = c.slice(1).map((i, k) => (height[c[k]] + height[i]) / 2 + gap);
    const lo = Math.min(b.h / 2, Math.max(height[c[0]], tall) / 2);
    const hi = Math.max(lo, b.h - Math.min(b.h / 2, Math.max(height[c.at(-1)!], tall) / 2));
    const mids = spread(want, apart.map((v) => Math.max(v, tall + 6)), lo, hi);
    c.forEach((i, k) => (y[i] = mids[k] - height[i] / 2));
  };
  cols.forEach((c) => {
    const all = sum(c.map((i) => height[i])) + gap * (c.length - 1);
    let at = (b.h - all) / 2;
    stack(c, c.map((i) => (at += height[i] + gap) - gap - height[i] / 2));
  });
  const mid = (i: number) => y[i] + height[i] / 2;
  for (let round = 0; round < 6; round++) {
    for (const c of round % 2 ? cols.toReversed() : cols) {
      const pull = new Map(c.map((i) => {
        const near = links.filter((l) => (round % 2 ? l.a : l.z) === i);
        return [i, near.length ? sum(near.map((l) => mid(round % 2 ? l.z : l.a) * l.value)) / sum(near.map((l) => l.value)) : mid(i)];
      }));
      c.sort((p, q) => pull.get(p)! - pull.get(q)!);
      stack(c, c.map((i) => pull.get(i)!));
    }
  }
  const lit = new Set((spec.on ?? []).map((n) => names.indexOf(n)));
  const [left, right] = [names.map((_, i) => y[i]), names.map((_, i) => y[i])];
  const byEnd = links.toSorted((p, q) => mid(p.a) - mid(q.a) || mid(p.z) - mid(q.z));
  const into = new Map<(typeof links)[number], number>();
  for (const l of byEnd) {
    into.set(l, left[l.z]);
    left[l.z] += l.value * scale;
  }
  for (const l of links.toSorted((p, q) => mid(p.z) - mid(q.z) || mid(p.a) - mid(q.a))) {
    const h = l.value * scale;
    const [x1, y1, x2, y2] = [x(l.a) + bar, right[l.a], x(l.z), into.get(l)!];
    right[l.a] += h;
    const m = (x1 + x2) / 2;
    const on = lit.has(l.a) || lit.has(l.z);
    b.path(`M${f(x1)} ${f(y1)}C${f(m)} ${f(y1)} ${f(m)} ${f(y2)} ${f(x2)} ${f(y2)}V${f(y2 + h)}C${f(m)} ${f(y2 + h)} ${f(m)} ${f(y1 + h)} ${f(x1)} ${f(y1 + h)}Z`, { fill: mix(b.s.paper, on ? b.s.point : b.s.main, isDark(b.s.paper) ? 0.38 : 0.26), alpha: 0.86 }, true);
  }
  names.forEach((_, i) => {
    b.box({ x: x(i), y: y[i], w: bar, h: Math.max(2, height[i]) }, { fill: lit.has(i) ? b.s.point : b.s.main, edge: null, ink: b.s.ink }, { corner: 0 });
    const first = layer[i] === 0;
    b.label(words.blocks[i], first ? x(i) - 12 : x(i) + bar + 12, mid(i), b.s.ink, first ? "end" : "start");
  });
  return words.size;
}

export type Crowd = { name: string; n: number; on?: boolean };
export type Icon = "person" | "square" | "circle";
/** One picture for one of them, drawn in a box of 1 by 1. */
const FIGURE: Record<Icon, { wide: number; draw: (x: number, y: number, k: number) => string }> = {
  person: {
    wide: 0.46,
    draw: (x, y, k) => {
      const c = x + 0.23 * k;
      const p = (u: number, v: number) => `${f(x + u * k)} ${f(y + v * k)}`;
      const r = f(0.125 * k);
      const q = f(0.13 * k);
      const s = f(0.045 * k);
      return (
        `M${f(c - r)} ${f(y + 0.13 * k)}A${r} ${r} 0 1 1 ${f(c + r)} ${f(y + 0.13 * k)}A${r} ${r} 0 1 1 ${f(c - r)} ${f(y + 0.13 * k)}Z` +
        `M${p(0.13, 0.285)}H${f(x + 0.33 * k)}A${q} ${q} 0 0 1 ${p(0.46, 0.415)}V${f(y + 0.61 * k)}A${s} ${s} 0 0 1 ${p(0.37, 0.61)}V${f(y + 0.955 * k)}A${s} ${s} 0 0 1 ${p(0.325, 1)}H${f(x + 0.285 * k)}A${s} ${s} 0 0 1 ${p(0.24, 0.955)}V${f(y + 0.7 * k)}H${f(x + 0.22 * k)}V${f(y + 0.955 * k)}A${s} ${s} 0 0 1 ${p(0.175, 1)}H${f(x + 0.135 * k)}A${s} ${s} 0 0 1 ${p(0.09, 0.955)}V${f(y + 0.61 * k)}A${s} ${s} 0 0 1 ${p(0, 0.61)}V${f(y + 0.415 * k)}A${q} ${q} 0 0 1 ${p(0.13, 0.285)}Z`
      );
    },
  },
  square: { wide: 1, draw: (x, y, k) => `M${f(x)} ${f(y)}h${f(k)}v${f(k)}h${f(-k)}Z` },
  circle: { wide: 1, draw: (x, y, k) => `M${f(x)} ${f(y + k / 2)}a${f(k / 2)} ${f(k / 2)} 0 1 1 ${f(k)} 0a${f(k / 2)} ${f(k / 2)} 0 1 1 ${f(-k)} 0Z` },
};
/** 사람 수 그림: as many figures as there are, coloured by group. */
export function people(b: Board, spec: { groups: Crowd[]; icon?: Icon; unit?: string; row?: number }): number {
  const { groups } = spec;
  const total = sum(groups.map((g) => g.n));
  const { wide, draw } = FIGURE[spec.icon ?? "person"];
  const size = b.s.size;
  const quiet = groups.filter((g) => !g.on).length;
  let q = 0;
  const colors = groups.map((g) => (g.on ? b.s.point : mix(b.s.paper, b.s.main, groups.some((k) => k.on) ? [0.45, 0.24, 0.14, 0.32][q++ % 4] : quiet > 1 ? [1, 0.6, 0.34, 0.18][q++ % 4] : 1)));
  const says = groups.map((g) => `${g.name} ${formatNumber(g.n, plain([g.n]))}${spec.unit ?? "명"}`);
  const key = size * 0.8;
  const widths = says.map((t) => key + 10 + b.measure(t, size, true) + 34);
  const lines: number[][] = [[]];
  says.forEach((_, i) => (sum(lines.at(-1)!.map((k) => widths[k])) + widths[i] - 34 > b.w && lines.at(-1)!.length ? lines.push([i]) : lines.at(-1)!.push(i)));
  const foot = lines.length * size * 1.55 + 14;
  const h = Math.max(10, b.h - foot);
  // The number of columns that makes the figures largest. Rows are left open only at the end.
  const space = wide < 1 ? 0.2 : 0.14;
  const sizeAt = (cols: number) => Math.max(1, Math.min(b.w / (cols * (wide + space) - space), h / (Math.ceil(total / cols) * (1 + space) - space), 190));
  const covers = (cols: number) => (sizeAt(cols) ** 2 * cols * (wide + space) * Math.ceil(total / cols) * (1 + space)) / (b.w * h);
  // Full rows, and rows of five or ten, can be counted at a glance. Of two ways that are as large, the one that fills the box.
  const tidy = (cols: number) => sizeAt(cols) * (total % cols ? 0.6 : 1) * (total > 12 && cols % 5 ? 0.8 : 1) * (1 + covers(cols) * 0.12);
  const cols = spec.row ?? Array.from({ length: Math.min(total, 60) }, (_, i) => i + 1).toSorted((p, q) => tidy(q) - tidy(p) || q - p)[0];
  const k = sizeAt(cols);
  const rows = Math.ceil(total / cols);
  const [x0, y0] = [(b.w - cols * k * (wide + space) + k * space) / 2, Math.max(0, (h - rows * k * (1 + space) + k * space) / 2)];
  let n = 0;
  groups.forEach((g, i) => {
    let d = "";
    for (let j = 0; j < g.n; j++, n++) d += draw(x0 + (n % cols) * k * (wide + space), y0 + Math.floor(n / cols) * k * (1 + space), k);
    if (d) b.path(d, { fill: colors[i] });
  });
  lines.forEach((l, row) => {
    let x = Math.max(0, (b.w - sum(l.map((i) => widths[i])) + 34) / 2);
    const y = y0 + rows * k * (1 + space) - k * space + 22 + row * size * 1.55 + key / 2;
    for (const i of l) {
      b.box({ x, y: y - key / 2, w: key, h: key }, { fill: colors[i], edge: null, ink: b.s.ink }, { corner: Math.min(3, b.s.corner) });
      b.words([says[i]], x + key + 10, y, { bold: true, ink: groups[i].on ? wordy(b.s.point, b.s) : b.s.ink });
      x += widths[i];
    }
  });
  return size;
}

/** Where every province stands among the tiles: column and row. */
export const PROVINCES: Record<string, [number, number]> = {
  인천: [0, 0], 서울: [1, 0], 경기: [2, 0], 강원: [3, 0],
  충남: [0, 1], 세종: [1, 1], 충북: [2, 1], 경북: [3, 1],
  전북: [0, 2], 대전: [1, 2], 대구: [2, 2], 울산: [3, 2],
  광주: [0, 3], 전남: [1, 3], 경남: [2, 3], 부산: [3, 3],
  제주: [0, 4],
};
/** 시도 타일 지도: one tile for every province, darker where the number is higher. */
export function korea(b: Board, spec: { values: Record<string, number>; format?: string; on?: string[]; unit?: string }): number {
  const list = Object.values(spec.values);
  const [lo, hi] = [Math.min(...list), Math.max(...list)];
  const write = writer(list, spec.format);
  const gap = 6;
  const top = 5;
  const side = Math.min(420, b.w * 0.36);
  const alone = b.w < 620;
  const w = Math.min(((alone ? b.w : b.w - side) - gap * 3) / 4, ((b.h - gap * (top - 1)) / top) * 1.75);
  const h = Math.min((b.h - gap * (top - 1)) / top, w * 0.82);
  const size = Math.min(b.s.size, Math.floor((h - 8) / 2.3));
  if (size < Math.min(b.s.size, SMALL) - 1) b.trouble.push(`지도 칸이 낮아 글자가 ${size}px로 작음: 그림을 높이기`);
  const x0 = alone ? (b.w - w * 4 - gap * 3) / 2 : 0;
  const y0 = (b.h - h * top - gap * (top - 1)) / 2;
  const shade = (v: number) => tint(b, hi > lo ? ((v - lo) / (hi - lo)) * 0.92 : 0.5);
  for (const [name, [c, r]] of Object.entries(PROVINCES)) {
    const v = spec.values[name];
    const on = spec.on?.includes(name);
    const { fill, ink, edge } = on ? loud(b.s) : plate(b, v === undefined ? mix(b.s.paper, b.s.ink, 0.06) : shade(v));
    const box = { x: x0 + c * (w + gap), y: y0 + r * (h + gap), w, h };
    b.box(box, { fill, edge: edge ?? (b.s.look === "line" ? b.s.ink : null), ink, line: edge ? b.s.line : 1 }, { corner: Math.min(6, b.s.corner) });
    const [cx, cy] = middle(box);
    b.words([name], cx, cy - size * 0.56, { size, bold: true, ink, anchor: "middle" });
    b.words([v === undefined ? "자료 없음" : write(v)], cx, cy + size * 0.6, { size: v === undefined ? Math.min(size, 16) : size, ink, anchor: "middle" });
  }
  if (alone) return size;
  // Beside the map: the scale, then the places at both ends.
  const x = x0 + w * 4 + gap * 3 + 56;
  const room = b.w - x;
  const ranked = Object.entries(spec.values).toSorted((p, q) => q[1] - p[1]);
  const step = b.s.size * 1.62;
  const each = Math.min(3, Math.floor(ranked.length / 2));
  const tall = step * (each * 2 + 2) + 30;
  let y = Math.max(0, (b.h - tall - 58) / 2);
  const bits = 5;
  const bw = Math.min(room, 280) / bits;
  for (let i = 0; i < bits; i++) b.draw(`<rect x="${f(x + i * bw)}" y="${f(y)}" width="${f(bw)}" height="14" style="fill:${shade(lo + ((hi - lo) * i) / (bits - 1))};stroke:none"/>`);
  b.words([write(lo)], x, y + 32, { size: Math.min(b.s.size, 18) });
  b.words([`${write(hi)}${spec.unit ?? ""}`], x + bw * bits, y + 32, { size: Math.min(b.s.size, 18), anchor: "end" });
  y += 66;
  const table = (title: string, rows: [string, number][]) => {
    b.words([title], x, y + step / 2, { bold: true, ink: wordy(b.s.main, b.s) });
    y += step;
    for (const [name, v] of rows) {
      const on = spec.on?.includes(name);
      b.words([name], x, y + step / 2, { bold: on, ink: on ? wordy(b.s.point, b.s) : b.s.ink });
      b.words([write(v)], x + Math.min(room, 280), y + step / 2, { bold: on, ink: on ? wordy(b.s.point, b.s) : b.s.ink, anchor: "end" });
      y += step;
    }
    y += 18;
  };
  table("높은 곳", ranked.slice(0, each));
  table("낮은 곳", ranked.slice(-each).toReversed());
  return Math.min(size, b.s.size);
}

/** Rows with the name at the left and something drawn to scale at the right. */
function rows(b: Board, names: string[], head: number, tail: number) {
  const n = names.length;
  const words = b.fit(names.map((name) => ({ name })), Math.min(260, b.w * 0.26), Math.max(b.s.size * 1.3, ((b.h - head) / n) * 0.86));
  const left = Math.max(...words.w) + 26;
  const step = Math.min((b.h - head) / n, b.s.size * 4);
  const top = head + (b.h - head - step * n) / 2;
  return { words, left, right: b.w - tail, step, y: (i: number) => top + step * (i + 0.5) };
}

/** 두 때의 차이(덤벨): two values for everything, and the way between them. */
export function change(b: Board, spec: { ends: [string, string]; items: { name: string; from: number; to: number; on?: boolean }[]; format?: string; min?: number; max?: number }): number {
  const all = spec.items.flatMap((i) => [i.from, i.to]);
  const write = writer(all, spec.format);
  const size = b.s.size;
  const num = Math.max(...all.map((v) => b.measure(write(v), size, true)));
  const { words, left, right, step, y } = rows(b, spec.items.map((i) => i.name), size * 2.1, num + 22);
  let [lo, hi] = [spec.min ?? Math.min(...all), spec.max ?? Math.max(...all)];
  if (lo >= hi) [lo, hi] = [Math.min(...all), Math.max(...all)];
  const from = left + num + 22;
  const x = (v: number) => from + ((v - lo) / (hi - lo || 1)) * (right - from);
  const pale = mix(b.s.paper, b.s.main, 0.5);
  const r = Math.min(11, step * 0.2);
  const dot = (cx: number, cy: number, fill: string) => b.box({ x: cx - r, y: cy - r, w: r * 2, h: r * 2 }, { fill, edge: null, ink: b.s.ink }, { form: "ellipse" });
  // The key to both dots stands above the scale.
  const [a, z] = spec.ends;
  let kx = from;
  for (const [i, t] of [a, z].entries()) {
    dot(kx + r, size * 0.7, i ? b.s.main : pale);
    b.words([t], kx + r * 2 + 8, size * 0.7);
    kx += r * 2 + 8 + b.measure(t, size) + 34;
  }
  spec.items.forEach((item, i) => {
    const cy = y(i);
    const color = item.on ? b.s.point : b.s.main;
    const [first, last] = item.from <= item.to ? [item.from, item.to] : [item.to, item.from];
    const clear = [x(first) - r - 16 - b.measure(write(first), size, true), x(last) + r + 16 + b.measure(write(last), size, true)];
    for (const [p, q] of [[from - r, clear[0]], [clear[1], right + r]]) if (q > p + 4) b.path(`M${f(p)} ${f(cy)}H${f(q)}`, { edge: mix(b.s.paper, b.s.ink, 0.2), width: 1 }, true);
    b.path(`M${f(x(item.from))} ${f(cy)}H${f(x(item.to))}`, { edge: color, width: Math.max(4, r * 0.55) }, true);
    dot(x(item.from), cy, item.on ? mix(b.s.paper, b.s.point, 0.5) : pale);
    dot(x(item.to), cy, color);
    b.label(words.blocks[i], 0, cy, item.on ? wordy(b.s.point, b.s) : b.s.ink, "start");
    const up = item.to >= item.from;
    b.words([write(item.from)], x(item.from) + (up ? -1 : 1) * (r + 8), cy, { anchor: up ? "end" : "start" });
    b.words([write(item.to)], x(item.to) + (up ? 1 : -1) * (r + 8), cy, { bold: true, ink: wordy(color, b.s), anchor: up ? "start" : "end" });
  });
  return words.size;
}

/** 목표 대비(불릿): how far every bar has come towards its mark. */
export function bullet(b: Board, spec: { items: { name: string; value: number; goal: number; on?: boolean }[]; format?: string; max?: number }): number {
  const all = spec.items.flatMap((i) => [i.value, i.goal]);
  const write = writer(all, spec.format);
  const size = b.s.size;
  const says = spec.items.map((i) => [write(i.value), `목표 ${write(i.goal)}`]);
  // Two lines at the end of a row, or one where the rows are close together.
  const room = b.h / spec.items.length;
  const close = room < size * 2.3;
  const big = close ? Math.min(size, room * 0.8) : size * 1.2;
  const small = Math.min(size, 18, close ? big : 18);
  if (big < Math.min(size, 15)) b.trouble.push(`줄이 많아 숫자가 ${Math.floor(big)}px로 작음: 줄을 줄이거나 그림을 키우기`);
  const goals = Math.max(...says.map(([, g]) => b.measure(g, small)));
  const values = Math.max(...says.map(([v]) => b.measure(v, big, true)));
  const tail = (close ? values + 12 + goals : Math.max(values, goals)) + 24;
  const { words, left, right, step, y } = rows(b, spec.items.map((i) => i.name), 0, tail);
  const rawMax = spec.max ?? Math.max(...all) * 1.04;
  const max = rawMax > 0 ? rawMax : 1;
  for (const item of spec.items) {
    if (item.value < 0 || item.goal < 0) b.trouble.push(`"${item.name}"의 음수는 목표 막대에 표시되지 않음: 다른 차트로 바꾸기`);
    if (item.value > max || item.goal > max) b.trouble.push(`"${item.name}"의 값이나 목표가 max ${max}에서 잘림: max를 지우거나 늘리기`);
  }
  const track = Math.max(0, right - left);
  const x = (v: number) => left + (Math.min(max, Math.max(0, v)) / max) * track;
  const h = Math.min(step * 0.5, 40);
  spec.items.forEach((item, i) => {
    const cy = y(i);
    const color = item.on ? b.s.point : b.s.main;
    b.draw(`<rect x="${f(left)}" y="${f(cy - h / 2)}" width="${f(track)}" height="${f(h)}" style="fill:${mix(b.s.paper, b.s.main, isDark(b.s.paper) ? 0.2 : 0.1)};stroke:none"/>`);
    b.draw(`<rect x="${f(left)}" y="${f(cy - h * 0.28)}" width="${f(Math.max(0, x(item.value) - left))}" height="${f(h * 0.56)}" style="fill:${color};stroke:none"/>`);
    b.draw(`<rect x="${f(x(item.goal) - 2.5)}" y="${f(cy - h * 0.62)}" width="5" height="${f(h * 1.24)}" style="fill:${b.s.ink};stroke:none"/>`);
    b.label(words.blocks[i], 0, cy, item.on ? wordy(b.s.point, b.s) : b.s.ink, "start");
    b.words([says[i][0]], close ? b.w - goals - 12 : b.w, close ? cy : cy - small * 0.62, { size: big, bold: true, ink: wordy(color, b.s), anchor: "end" });
    b.words([says[i][1]], b.w, close ? cy : cy + size * 0.72, { size: small, anchor: "end" });
  });
  return words.size;
}

/** 히트맵: a table whose cells are darker where the number is higher. */
export function heat(b: Board, spec: { cols: string[]; rows: { name: string; values: (number | null)[] }[]; format?: string; on?: [number, number][] }): number {
  const list = spec.rows.flatMap((r) => r.values.filter((v) => v !== null));
  const [lo, hi] = [Math.min(...list), Math.max(...list)];
  const write = writer(list, spec.format);
  const gap = 4;
  // A name stands beside its own row, so it is no taller than one. The room for a row is known once the heads are laid, over the columns the names leave.
  const lay = (tall: number) => {
    const names = b.fit(spec.rows.map((r) => ({ name: r.name })), Math.min(230, b.w * 0.24), tall);
    const left = Math.max(...names.w) + 20;
    const w = (b.w - left - gap * (spec.cols.length - 1)) / spec.cols.length;
    const heads = b.fit(spec.cols.map((name) => ({ name })), w - 4, b.s.size * 2.7);
    const top = Math.max(...heads.h) + 10;
    return { names, left, w, heads, top, h: Math.min((b.h - top - gap * (spec.rows.length - 1)) / spec.rows.length, 96) };
  };
  const loose = lay(999);
  const { names, left, w, heads, top, h } = Math.max(...loose.names.h) > loose.h + gap ? lay(loose.h + gap) : loose;
  const y0 = top + Math.max(0, (b.h - top - h * spec.rows.length - gap * (spec.rows.length - 1)) / 2);
  const size = Math.max(1, Math.min(b.s.size, ...list.map((v) => Math.floor(((Math.max(1, w - 10)) / Math.max(1, b.measure(write(v), 100))) * 100)), Math.floor(Math.max(1, h) / 1.35)));
  if (size < Math.min(b.s.size, 17)) b.trouble.push(`칸이 좁아 숫자가 ${size}px로 작음: 칸을 줄이거나 그림을 키우기`);
  spec.cols.forEach((_, c) => b.label(heads.blocks[c], left + c * (w + gap) + w / 2, y0 - 10 - heads.h[c], b.s.ink, "middle", "top"));
  spec.rows.forEach((row, r) => {
    const y = y0 + r * (h + gap);
    b.label(names.blocks[r], left - 20, y + h / 2, b.s.ink, "end");
    row.values.forEach((v, c) => {
      const on = spec.on?.some(([p, q]) => p === r && q === c);
      const { fill, ink, edge } = on ? loud(b.s) : plate(b, v === null ? mix(b.s.paper, b.s.ink, 0.05) : tint(b, hi > lo ? ((v - lo) / (hi - lo)) * 0.92 : 0.5));
      const box = { x: left + c * (w + gap), y, w, h };
      b.box(box, { fill, edge, ink }, { corner: Math.min(4, b.s.corner) });
      b.words([v === null ? "–" : write(v)], ...middle(box), { size, bold: on, ink, anchor: "middle" });
    });
  });
  return Math.min(size, names.size, heads.size);
}
