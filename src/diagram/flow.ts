import { dress, middle, mix, portOf, spread, sum, wordy, type Board, type Knot, type Rect, type Said, type Side } from "./kit.ts";

export type FlowNode = Said & { id?: string; on?: boolean; /** `ask` is a question with several ways on, `end` a start or an end */ kind?: "ask" | "end" };
export type FlowLink = [from: string, to: string, label?: string];
type Link = { a: number; z: number; label?: string };

/** Which column every node stands in, and which links run back against the current. */
export function layersOf(n: number, links: Link[]): { layer: number[]; back: Set<Link> } {
  const state = Array<number>(n).fill(0);
  const back = new Set<Link>();
  const visit = (i: number) => {
    state[i] = 1;
    for (const l of links) {
      if (l.a !== i || l.z === i) continue;
      if (state[l.z] === 1) back.add(l);
      else if (!state[l.z]) visit(l.z);
    }
    state[i] = 2;
  };
  for (let i = 0; i < n; i++) if (!state[i] && !links.some((l) => l.z === i && l.a !== i)) visit(i);
  for (let i = 0; i < n; i++) if (!state[i]) visit(i);
  const ahead = links.filter((l) => !back.has(l) && l.a !== l.z);
  const layer = Array<number>(n).fill(0);
  for (let round = 0; round < n; round++) for (const l of ahead) layer[l.z] = Math.max(layer[l.z], layer[l.a] + 1);
  // Something that only feeds a late step stands right before that step.
  for (let i = 0; i < n; i++) {
    const next = ahead.filter((l) => l.a === i).map((l) => layer[l.z]);
    if (next.length && !ahead.some((l) => l.z === i)) layer[i] = Math.min(...next) - 1;
  }
  return { layer, back };
}

/** The order inside each column with the fewest crossings, and a row for every node. Rows are 1 apart. */
function rowsOf(layer: number[], links: Link[]): number[] {
  const count = Math.max(...layer) + 1;
  let cols = Array.from({ length: count }, (_, k) => layer.flatMap((l, i) => (l === k ? [i] : [])));
  const row = layer.map(() => 0);
  const seat = () => cols.forEach((c) => c.forEach((i, k) => (row[i] = k - (c.length - 1) / 2)));
  const near = (i: number, ahead: boolean) => links.flatMap((l) => (ahead ? (l.a === i ? [l.z] : []) : l.z === i ? [l.a] : [])).map((j) => row[j]);
  const mean = (v: number[], other: number) => (v.length ? sum(v) / v.length : other);
  const crossings = () => {
    let n = 0;
    links.forEach((p, i) => links.slice(i + 1).forEach((q) => {
      if (layer[p.a] < layer[q.z] && layer[q.a] < layer[p.z] && (row[p.a] - row[q.a]) * (row[p.z] - row[q.z]) < 0) n++;
    }));
    return n;
  };
  seat();
  let best = { n: crossings(), cols: cols.map((c) => [...c]) };
  for (let round = 0; round < 8; round++) {
    const ahead = round % 2 === 1;
    for (const c of ahead ? [...cols].reverse() : cols) {
      const want = new Map(c.map((i) => [i, mean(near(i, ahead), row[i])]));
      c.sort((p, q) => want.get(p)! - want.get(q)!);
      c.forEach((i, k) => (row[i] = k - (c.length - 1) / 2));
    }
    if (crossings() < best.n) best = { n: crossings(), cols: cols.map((c) => [...c]) };
  }
  cols = best.cols;
  seat();
  // Then every node moves to the height of its neighbours as far as the others in its column let it.
  for (let round = 0; round < 12; round++) {
    const ahead = round % 2 === 1;
    for (const c of ahead ? [...cols].reverse() : cols) {
      const put = spread(c.map((i) => mean(near(i, ahead), row[i])), 1, -99, 99);
      c.forEach((i, k) => (row[i] = +put[k].toFixed(3)));
    }
  }
  return row;
}

const orders = (n: number): number[][] => (n < 2 ? [[0].slice(0, n)] : orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, k) => [...o.slice(0, k), n - 1, ...o.slice(k)])));

/** 순서도·관계도: boxes and arrows, laid out from the links alone. */
export function flow(b: Board, spec: { nodes: FlowNode[]; links: FlowLink[] }, down: boolean): number {
  const { nodes } = spec;
  const find = new Map<string, number>();
  nodes.forEach((n, i) => find.set(n.name, i).set(n.id ?? n.name, i));
  const links: Link[] = spec.links.map(([a, z, label]) => ({ a: find.get(a)!, z: find.get(z)!, label })).filter((l) => l.a !== l.z);
  const { layer, back } = layersOf(nodes.length, links);
  const ahead = links.filter((l) => !back.has(l));
  const row = rowsOf(layer, ahead);
  const [low, high] = [Math.min(...row), Math.max(...row)];
  const [depth, span] = [Math.max(...layer) + 1, high - low];

  // "Along" is the way the arrows point, "across" the other one.
  const [along, across] = down ? [b.h, b.w] : [b.w, b.h];
  const size = b.s.size;
  const noted = Math.max(0, ...links.map((l) => (l.label ? b.measure(l.label, size * 0.92, true) : 0)));
  const least = noted ? (down ? size * 1.3 + 44 : noted + 66) : down ? 38 : 44;
  const homes = [...back].map((l) => {
    const between = row.filter((_, i) => layer[i] >= Math.min(layer[l.a], layer[l.z]) && layer[i] <= Math.max(layer[l.a], layer[l.z]));
    const [top, bottom] = [Math.min(...between), Math.max(...between)];
    return { l, under: 2 * bottom - row[l.a] - row[l.z] <= row[l.a] + row[l.z] - 2 * top + 0.01, top, bottom };
  });
  const lanes = (under: boolean) => homes.filter((q) => q.under === under).length;
  const margin = (n: number) => (n ? 12 + n * 18 + (down ? noted : homes.some((q) => q.l.label) ? size : 0) : 0);
  const room = across - margin(lanes(true)) - margin(lanes(false));
  const asks = nodes.some((n) => n.kind === "ask");
  const slim = asks && !down ? 1.45 : 1;
  const grow = b.s.free ? 1.35 : 1;
  // A question is longer than the rest. In the first or last column its point needs room of its own.
  const rims = [0, depth - 1].map((column) => (nodes.some((n, i) => n.kind === "ask" && layer[i] === column) ? 1 : 0));
  const [tip, more] = [down ? size / 2 : 0, 0.07];
  const maxStepGap = depth > 1 ? Math.max(4, (along - depth * 24 - tip * sum(rims)) / (depth - 1)) : 0;
  const stepGap = Math.min(least, maxStepGap);
  const lengthOf = Math.max(16, Math.min(down ? size * 3.8 : 230 * grow, (along - stepGap * (depth - 1) - tip * sum(rims)) / (depth + more * sum(rims))));
  const rim = lengthOf * more + tip;
  const safeRoom = Math.max(20, room);
  const thick = Math.max(16, Math.min(down ? 270 * grow : b.s.free ? Math.max(size * 3.4, Math.min(size * 6, lengthOf * 0.6)) : size * 4.2, (safeRoom - 20 * span) / (span * (asks && !down ? 1.2 : 1) + slim)));
  const pitch = span ? Math.max(thick + 4, Math.min(thick + 74, (Math.max(thick * slim, safeRoom) - thick * slim) / span)) : 0;
  const gap = depth > 1 ? Math.max(0, Math.min(stepGap * 1.7, (along - lengthOf * depth - rim * sum(rims)) / (depth - 1))) : 0;
  const start = (along - lengthOf * depth - gap * (depth - 1) + rim * (rims[0] - rims[1])) / 2;
  const base = margin(lanes(false)) + (room - pitch * span - thick * slim) / 2 + (thick * slim) / 2;

  const boxes = nodes.map((n, i): Rect => {
    const wide = n.kind === "ask" ? Math.min(gap * 0.36, lengthOf * 0.14) : 0;
    const tall = n.kind === "ask" && !down ? thick * slim : thick;
    const [p, q] = [start + layer[i] * (lengthOf + gap) + lengthOf / 2, base + (row[i] - low) * pitch];
    const bound = 2 * Math.min(p, along - p);
    const want = lengthOf + wide + (n.kind === "ask" && down ? Math.min(gap * 0.3, size) : 0);
    const l = Math.max(1, bound > 1 ? Math.min(want, bound) : want);
    return down ? { x: q - tall / 2, y: p - l / 2, w: tall, h: l } : { x: p - l / 2, y: q - tall / 2, w: l, h: tall };
  });
  const ask = (i: number) => nodes[i].kind === "ask";
  const text = b.fit(nodes, boxes.map((r, i) => (ask(i) ? r.w * 0.62 : r.w - 24)), boxes.map((r, i) => (ask(i) ? r.h * 0.46 : r.h - 8)));
  const knots: Knot[] = nodes.map((n, i) => {
    const skin = n.kind === "end" ? dress(b.s, n.on, n.on ? undefined : "solid") : dress(b.s, n.on);
    const knot = b.box(boxes[i], skin, { form: n.kind === "ask" ? "diamond" : n.kind === "end" ? "pill" : "box" });
    b.label(text.blocks[i], ...middle(boxes[i]), skin.ink);
    return knot;
  });

  // Where the lines run. First the free row for every link that passes over a column.
  const [out, into]: Side[] = down ? ["bottom", "top"] : ["right", "left"];
  const lie = (r: Rect) => (down ? { from: r.x, to: r.x + r.w, mid: r.x + r.w / 2 } : { from: r.y, to: r.y + r.h, mid: r.y + r.h / 2 });
  const taken: { from: number; to: number; at: number }[] = [];
  const runs = new Map<Link, number>();
  for (const l of ahead) {
    if (layer[l.z] - layer[l.a] < 2) continue;
    const passed = nodes.map((_, i) => i).filter((i) => layer[i] > layer[l.a] && layer[i] < layer[l.z]).map((i) => lie(boxes[i]));
    const free = (at: number) => passed.every((p) => at < p.from - 9 || at > p.to + 9) && taken.every((t) => t.to <= layer[l.a] || t.from >= layer[l.z] || Math.abs(t.at - at) > 9);
    const ends = [lie(boxes[l.a]).mid, lie(boxes[l.z]).mid];
    const spots = [...ends, ...passed.flatMap((p) => [p.from - 16, p.to + 16])].filter(free);
    const cost = (at: number) => Math.abs(at - ends[0]) + Math.abs(at - ends[1]) + (ends.includes(at) ? 0 : 30);
    const at = spots.toSorted((p, q) => cost(p) - cost(q))[0] ?? ends[1];
    taken.push({ from: layer[l.a], to: layer[l.z], at });
    runs.set(l, at);
  }
  // Then where in the gap between two columns each of them turns: right behind the box it leaves, or right before the
  // one it enters when several meet there. What lies between is kept free for the labels.
  type Turn = { l: Link; from: number; to: number; who: string; late: boolean; last: boolean };
  const turnAt = new Map<string, number>();
  const zones: { from: number; to: number }[] = [];
  const near = (l: Link) => layer[l.z] - layer[l.a] === 1;
  const isLate = (l: Link) => near(l) && ahead.filter((k) => k.z === l.z && near(k)).length > 1 && ahead.filter((k) => k.a === l.a).length === 1;
  for (let g = 0; g < depth - 1; g++) {
    const turns: Turn[] = [];
    for (const l of ahead) {
      const [y1, y2] = [lie(boxes[l.a]).mid, lie(boxes[l.z]).mid];
      const run = runs.get(l) ?? y2;
      const late = isLate(l);
      if (layer[l.a] === g && Math.abs(y1 - run) > 0.75) turns.push({ l, from: y1, to: run, who: late ? `z${l.z}` : `a${l.a}`, late, last: false });
      if (runs.has(l) && layer[l.z] - 1 === g && Math.abs(run - y2) > 0.75) turns.push({ l, from: run, to: y2, who: `z${l.z}`, late: true, last: true });
    }
    const labelled = ahead.some((l) => l.label && layer[l.a] === g);
    const spanOf = (w: string) => turns.filter((t) => t.who === w).flatMap((t) => [t.from, t.to]);
    const inside = (v: number, w: string) => v > Math.min(...spanOf(w)) - 1 && v < Math.max(...spanOf(w)) + 1;
    const crossed = (order: string[]) => {
      let n = 0;
      order.forEach((p, i) => order.slice(i + 1).forEach((q) => {
        n += turns.filter((t) => t.who === p && inside(t.to, q)).length + turns.filter((t) => t.who === q && inside(t.from, p)).length;
      }));
      return n;
    };
    /** Lines that would run on top of each other get lanes of their own, in the order that crosses least. */
    const lanesOf = (who: string[]) => {
      const clash = who.some((p, i) => who.slice(i + 1).some((q) => Math.max(...spanOf(p)) > Math.min(...spanOf(q)) - 4 && Math.max(...spanOf(q)) > Math.min(...spanOf(p)) - 4));
      const order = clash && who.length < 6 ? orders(who.length).map((o) => o.map((k) => who[k])).toSorted((p, q) => crossed(p) - crossed(q))[0] : who;
      return order.map((w, k) => ({ w, k: clash ? k : 0, n: clash ? who.length : 1 }));
    };
    const who = (late: boolean | null) => [...new Set(turns.filter((t) => late === null || t.late === late).map((t) => t.who))];
    const p = start + g * (lengthOf + gap) + lengthOf;
    // Questions reach into the gap with their points, and a line turns only once it is clear of them.
    const reach = (column: number, end: boolean) => boxes.flatMap((r, i) => (layer[i] === column ? [(down ? r.y : r.x) + (end ? (down ? r.h : r.w) : 0)] : []));
    const [left, right] = [Math.max(p, ...reach(g, true)), Math.min(p + gap, ...reach(g + 1, false))];
    const zone = { from: left + (down ? 0 : 4), to: right - 12 };
    const put = (w: string, at: number) => {
      for (const t of turns) if (t.who === w) turnAt.set(`${links.indexOf(t.l)}${t.last ? "z" : "a"}`, at);
      return at;
    };
    if (labelled) {
      for (const { w, k } of lanesOf(who(false))) zone.from = Math.max(zone.from, put(w, Math.max(p + 15, left + 8) + k * 12));
      for (const { w, k } of lanesOf(who(true))) zone.to = Math.min(zone.to, put(w, Math.min(p + gap - 24, right - 18) - k * 12));
    } else for (const { w, k, n } of lanesOf(who(null))) put(w, left + (right - left) * (0.2 + (n > 1 ? (k + 1) / (n + 1) : 0.45) * 0.6));
    zones.push(zone);
  }
  const tie = mix(b.s.paper, b.s.main, 0.8);
  const small = Math.max(Math.min(size, 17), Math.round(size * 0.92));
  const say = (words: string, x: number, y: number, anchor: "start" | "middle" | "end") => b.words([words], x, y, { size: small, bold: true, ink: wordy(b.s.main, b.s), anchor });
  for (const l of ahead) {
    const key = links.indexOf(l);
    const [first, second] = [turnAt.get(`${key}a`), turnAt.get(`${key}z`)];
    const run = runs.get(l);
    b.wire(knots[l.a], out, knots[l.z], into, { arrow: true, color: tie, ...(first !== undefined && second !== undefined && run !== undefined ? { via: [first, run, second] } : { at: first ?? second }) });
    if (!l.label) continue;
    const zone = zones[layer[l.a]];
    const middle = (zone.from + zone.to) / 2;
    const at = isLate(l) ? lie(boxes[l.a]).mid : (run ?? lie(boxes[l.z]).mid);
    if (down) say(l.label, at + 9, middle, "start");
    else say(l.label, middle, at - size * 0.7, "middle");
  }
  const lane = { true: 0, false: 0 };
  for (const { l, under, top, bottom } of homes.toSorted((p, q) => Math.abs(layer[p.l.a] - layer[p.l.z]) - Math.abs(layer[q.l.a] - layer[q.l.z]))) {
    const n = ++lane[`${under}`];
    const edge = base + ((under ? bottom : top) - low) * pitch;
    const at = edge + (under ? 1 : -1) * ((thick * slim) / 2 + 4 + n * 18);
    const side: Side = down ? (under ? "right" : "left") : under ? "bottom" : "top";
    b.wire(knots[l.a], side, knots[l.z], side, { arrow: true, color: tie, at, dash: true });
    if (!l.label) continue;
    const [p, q] = [portOf(knots[l.a], side), portOf(knots[l.z], side)];
    if (down) say(l.label, at + (under ? 9 : -9), (p[1] + q[1]) / 2, under ? "start" : "end");
    else say(l.label, (p[0] + q[0]) / 2, at + (under ? size * 0.75 : -size * 0.7), "middle");
  }
  return text.size;
}
