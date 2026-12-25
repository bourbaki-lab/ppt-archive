import { dress, heightOf, loud, middle, mix, SMALL, spread, wordy, type Board, type Rect, type Said } from "./kit.ts";

export type Item = Said & { on?: boolean };

/** 단계: arrows in a row, with what happens in each written below. */
export function steps(b: Board, spec: { items: Item[] }): number {
  const { items } = spec;
  const n = items.length;
  const gap = 8;
  const noted = items.some((i) => i.note);
  // An arrow that may grow stays longer than it is high.
  const tall = Math.min(b.s.size * (b.s.free ? 6 : 4.2), b.h * (noted ? 0.42 : 1), b.s.free ? Math.max((b.w / n) * 0.55, b.s.size * 4.2) : Infinity);
  const tip = Math.min(tall * 0.34, b.s.free ? 44 : 34);
  // Each arrow reaches into the next one's notch, so that the slanted gap is as wide as `gap`.
  const w = (b.w + (tip - gap) * (n - 1)) / n;
  const names = b.fit(items.map((i) => ({ name: i.name })), w - tip * 2 - 14, tall - 12, Math.round(b.s.size * 1.25));
  const notes = noted ? items.map((i) => (i.note ? b.lay({ name: i.note }, w - tip - 16, b.s.size) ?? b.lay({ name: i.note }, w - tip - 16, SMALL, true)! : [])) : [];
  const size = Math.min(b.s.size, ...notes.flatMap((q) => q.map((k) => k.size)));
  const texts = noted ? items.map((i) => (i.note ? b.lay({ name: i.note }, w - tip - 16, size, true)!.map((q) => ({ ...q, bold: false })) : [])) : [];
  const below = noted ? Math.max(...texts.map(heightOf)) + 18 : 0;
  if (tall + below > b.h + 1) b.blame(items.find((i) => i.note)!.note!);
  const y = Math.max(0, (b.h - tall - below) / 2);
  items.forEach((item, i) => {
    const x = i * (w - tip + gap);
    const skin = dress(b.s, item.on, b.s.look === "soft" && items.some((k) => k.on) ? "soft" : b.s.look);
    const [r, m] = [x + w, y + tall / 2];
    b.box({ x, y, w, h: tall }, skin, { form: "path", shape: [i ? "chevron" : "homePlate", tip], d: [[x, y], [r - tip, y], [r, m], [r - tip, y + tall], [x, y + tall], ...(i ? [[x + tip, m] as [number, number]] : [])] });
    b.label(names.blocks[i], x + w / 2 + (i ? 0 : -tip / 4), m, skin.ink);
    if (texts[i]?.length) b.label(texts[i], x + (i ? tip * 0.6 : 2), y + tall + 18, b.s.ink, "start", "top");
  });
  return Math.min(names.size, size);
}

/** 순환: steps that come round again. They stand on a ring as wide as the board allows. */
export function cycle(b: Board, spec: { items: Item[]; center?: string }): number {
  const { items } = spec;
  const n = items.length;
  const w = Math.min(b.w * (n > 5 ? 0.21 : 0.24), 250);
  const h = Math.min(b.h * (n > 4 ? 0.22 : 0.26), b.s.size * 4.6);
  const text = b.fit(items, w - 28, h - 12);
  const ry = (b.h - h) / 2;
  const rx = Math.min((b.w - w) / 2, ry * 2.3);
  const [cx, cy] = [b.w / 2, b.h / 2];
  const at = (t: number): [number, number] => [cx + rx * Math.sin(t), cy - ry * Math.cos(t)];
  const boxes = items.map((_, i): Rect => {
    const [x, y] = at((i / n) * Math.PI * 2);
    return { x: x - w / 2, y: y - h / 2, w, h };
  });
  items.forEach((item, i) => {
    const skin = dress(b.s, item.on);
    b.box(boxes[i], skin);
    b.label(text.blocks[i], ...middle(boxes[i]), skin.ink);
    // The arrow follows the ring from where it leaves this box to where it meets the next.
    const next = boxes[(i + 1) % n];
    const out = (r: Rect, [x, y]: [number, number], room: number) => x < r.x - room || x > r.x + r.w + room || y < r.y - room || y > r.y + r.h + room;
    const [a, z] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
    const ts = Array.from({ length: 121 }, (_, k) => a + ((z - a) * k) / 120);
    const free = ts.filter((t) => out(boxes[i], at(t), 9) && out(next, at(t), 9));
    if (free.length < 4) return;
    const [from, to] = [free[0], free.at(-1)!];
    const k = (4 / 3) * Math.tan((to - from) / 4);
    const [p, q] = [at(from), at(to)];
    const c1 = [p[0] + rx * Math.cos(from) * k, p[1] + ry * Math.sin(from) * k];
    const c2 = [q[0] - rx * Math.cos(to) * k, q[1] - ry * Math.sin(to) * k];
    b.path(`M${[p, c1, c2, q].map((v) => v.map((u) => +u.toFixed(1)).join(" ")).join(" ").replace(/^(\S+ \S+) /, "$1C")}`, { edge: mix(b.s.paper, b.s.main, 0.8), width: b.s.line * 1.5, arrow: true }, true);
  });
  if (spec.center) {
    const heart = b.fit([{ name: spec.center }], Math.max(60, rx * 2 - w - 60), Math.max(30, ry * 2 - h - 20), Math.round(b.s.size * 1.5));
    b.label(heart.blocks[0], cx, cy, wordy(b.s.main, b.s));
  }
  return text.size;
}

/** 피라미드: what carries what. The first item is the top. `down` turns it over. */
export function pyramid(b: Board, spec: { items: Item[]; down?: boolean }): number {
  const { items, down } = spec;
  const n = items.length;
  const gap = 6;
  const noted = items.some((i) => i.note);
  const base = noted ? Math.min(b.w * 0.52, b.h * 1.45) : Math.min(b.w, b.h * 1.75);
  const tipW = base * 0.3;
  const h = (b.h - gap * (n - 1)) / n;
  const x0 = noted ? 0 : (b.w - base) / 2;
  const cx = x0 + base / 2;
  const wide = (y: number) => tipW + (base - tipW) * (down ? 1 - y / b.h : y / b.h);
  const names = b.fit(items.map((i) => ({ name: i.name })), items.map((_, i) => wide(i * (h + gap) + (down ? h : 0)) - 24), h - 8, Math.round(b.s.size * 1.25));
  const nx = x0 + base + 44;
  const notes = noted ? b.fit(items.map((i) => ({ name: i.note ?? "" })), b.w - nx, h - 6) : null;
  items.forEach((item, i) => {
    const y = i * (h + gap);
    const [t, u] = [wide(y) / 2, wide(y + h) / 2];
    // Without a colour of its own, a level is the paler the further it is from the top.
    const strong = b.s.look === "solid" || item.on ? dress(b.s, item.on) : dress({ ...b.s, main: mix(b.s.paper, b.s.main, b.s.look === "soft" ? 1 - (i / n) * 0.5 : 1) }, false);
    b.box({ x: cx - Math.max(t, u), y, w: Math.max(t, u) * 2, h }, strong, { form: "path", ...(u > t ? { shape: ["trapezoid", u - t] } : {}), d: [[cx - t, y], [cx + t, y], [cx + u, y + h], [cx - u, y + h]] });
    b.label(names.blocks[i], cx, y + h / 2, strong.ink);
    if (!item.note) return;
    b.path(`M${cx + (t + u) / 2 + 10} ${y + h / 2}H${nx - 14}`, { edge: mix(b.s.paper, b.s.ink, 0.4), width: 1.5, dash: "2 5", cap: "round" }, true);
    b.label(notes!.blocks[i].map((q) => ({ ...q, bold: false })), nx, y + h / 2, b.s.ink, "start");
  });
  return Math.min(names.size, notes?.size ?? names.size);
}

/**
 * When something happened: "2019", "2019.3", "2026년 2분기", "3월 2일", "09:30", "오후 3시", "D-7". Of a span, its beginning.
 * Null when it is no time at all. What it counts in (years, hours, days) does not matter: only how far apart two of them are.
 */
export function timeOf(at: string): number | null {
  const [from] = at.split(/[~–—]|부터/);
  const clock = from.match(/(\d{1,2}):(\d{2})/) ?? from.match(/(\d{1,2})시(?!간)(?:\s*(\d{1,2})분)?/);
  if (clock) {
    const h = Number(clock[1]);
    const m = Number(clock[2] ?? 0);
    if (m >= 60 || h >= 24 || (/오전|오후/.test(from) && (h < 1 || h > 12))) return null;
  }
  const hour = clock ? Number(clock[1]) : 0;
  const local = hour === 12 && /오전|밤/.test(from) ? 0 : hour < 12 && /오후|저녁|밤/.test(from) ? hour + 12 : hour;
  const hours = clock && local + Number(clock[2] ?? 0) / 60;
  const day = clock ? from.replace(clock[0], "") : from;
  const parts = day.match(/\d+/g)?.map(Number);
  if (!parts) return hours;
  if (/기원전|BC/i.test(day)) return -parts[0];
  const date = (month = 1, of = 1, year?: number) => {
    const leap = year === undefined || (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0));
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month < 1 || month > 12 || of < 1 || of > days[month - 1]) return null;
    return (year ?? 0) + (month - 1) / 12 + (of - 1 + (hours ?? 0) / 24) / 366;
  };
  if (parts[0] >= 1000) {
    if (/분기/.test(day)) return parts.length >= 2 && parts[1] >= 1 && parts[1] <= 4 ? parts[0] + (parts[1] - 1) / 4 : null;
    if (/반기/.test(day)) return parts[0] + (/하반기/.test(day) ? 0.5 : 0);
    return date(parts[1], parts[2], parts[0]);
  }
  if (/월/.test(day)) return date(parts[0], parts[1]);
  return Number(day.match(/-?\d+(?:\.\d+)?/)![0]) + (hours ?? 0) / 24;
}

/** 연표. With `scale`, the dots stand as far apart as the times they mark. */
export function timeline(b: Board, spec: { items: (Item & { at: string })[]; scale?: boolean }): number {
  const { items } = spec;
  const n = items.length;
  const both = n > 4;
  const slot = b.w / n;
  const times = spec.scale ? items.map((i) => timeOf(i.at)) : [];
  const even = items.map((_, i) => slot * (i + 0.5));
  let dots = even;
  if (spec.scale) {
    if (times.some((t, i) => t === null || (i && t < times[i - 1]!))) b.trouble.push("연표의 at에서 때를 읽지 못했거나 순서가 섞임: '2019', '2019.3', '09:30'처럼 이른 것부터 적기");
    else {
      const [lo, hi] = [times[0]!, times.at(-1)!];
      const edge = Math.min(slot, 150) / 2;
      dots = times.map((t) => edge + ((b.w - edge * 2) * (t! - lo)) / (hi - lo || 1));
    }
  }
  const when = Math.round(b.s.size * 1.05);
  const wide = Math.min(both ? slot * 1.86 : slot - 18, 330);
  const reach = b.h / 2 - 32; // from the line to the edge, less the shortest stem
  const text = b.fit(items, wide, both ? reach - when * 1.4 : b.h - when * 1.5 - 44);
  const width = items.map((item, i) => Math.max(text.w[i], b.measure(item.at, when, true)));
  // Words stand over or under their dot, and give way only to each other and to the edge.
  const places = [...dots];
  for (const start of both ? [0, 1] : [0]) {
    const step = both ? 2 : 1;
    const row = items.map((_, i) => i).filter((i) => i % step === start % step);
    const room = row.slice(1).map((i, k) => (width[i] + width[row[k]]) / 2 + 22);
    const want = spread(row.map((i) => dots[i]), room, width[row[0]] / 2, b.w - width[row.at(-1)!] / 2);
    row.forEach((i, k) => (places[i] = want[k]));
  }
  const tall = Math.max(...text.h);
  const stem = both ? Math.min(64, Math.max(24, (reach + 24 - tall - when * 1.4) * 0.45)) : b.s.free ? Math.max(24, Math.min(44, (b.h - tall - when * 1.5) * 0.2)) : 24;
  const cy = both ? b.h / 2 : Math.max(when * 1.5 + 12, (b.h - tall - stem) / 2 + when * 0.4);
  const line = mix(b.s.paper, b.s.main, 0.75);
  b.path(`M0 ${cy}H${b.w}`, { edge: line, width: b.s.line * 1.8 }, true);
  items.forEach((item, i) => {
    const up = both && i % 2 === 0;
    const color = item.on ? b.s.point : b.s.main;
    const r = item.on ? 11 : 8;
    const [x, px] = [dots[i], places[i]];
    const skin = item.on ? { ...loud(b.s), line: b.s.line } : b.s.look !== "line" ? { fill: color, edge: null, ink: b.s.ink } : { fill: b.s.paper, edge: color, ink: b.s.ink };
    b.box({ x: x - r, y: cy - r, w: r * 2, h: r * 2 }, skin, { form: "ellipse" });
    const inks = [wordy(color, b.s), b.s.ink, b.s.ink];
    const at = { lines: [item.at], size: when, bold: true };
    if (both) {
      const foot = up ? cy - stem : cy + stem;
      b.path(`M${x} ${cy + (up ? -r : r)}L${px} ${foot}`, { edge: line, width: Math.max(1, b.s.line * 0.7) }, true);
      const blocks = [at, ...text.blocks[i]];
      b.label(blocks, px, up ? foot - 2 - heightOf(blocks) : foot + 2, inks, "middle", "top");
    } else {
      b.words([item.at], px, cy - r - when * 0.75, { size: when, bold: true, ink: inks[0], anchor: "middle" });
      if (Math.abs(x - px) > 6) b.path(`M${x} ${cy + r}L${px} ${cy + stem}`, { edge: line, width: Math.max(1, b.s.line * 0.7) }, true);
      b.label(text.blocks[i], px, cy + stem, b.s.ink, "middle", "top");
    }
  });
  return text.size;
}
