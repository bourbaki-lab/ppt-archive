import { dress, heightOf, lighter, middle, mix, SMALL, sum, wordy, type Block, type Board, type Knot, type Skin } from "./kit.ts";

/** A box and what hangs below it. A kid that is only a name may be written as a plain string. */
export type Branch = { name: string; note?: string; on?: boolean; kids?: (Branch | string)[] };
type Grown = Omit<Branch, "kids"> & { kids: Grown[] };
const grow = (b: Branch | string): Grown => (typeof b === "string" ? { name: b, kids: [] } : { ...b, kids: (b.kids ?? []).map(grow) });
const flat = (n: Grown): Grown[] => [n, ...n.kids.flatMap(flat)];

/** 조직도. With `hang`, the lowest level is piled up under its parent instead of standing in a row. */
export function org(b: Board, spec: { root: Branch | string }, hang: boolean): number {
  const root = grow(spec.root);
  const isPile = (n: Grown) => hang && n !== root && n.kids.length > 0 && n.kids.every((k) => !k.kids.length);
  const units = (n: Grown): number => (!n.kids.length || isPile(n) ? 1 : sum(n.kids.map(units)));
  const depth = (n: Grown): number => (!n.kids.length || isPile(n) ? 1 : 1 + Math.max(...n.kids.map(depth)));
  const [cols, rows] = [units(root), depth(root)];
  const pile = Math.max(0, ...flat(root).filter(isPile).map((n) => n.kids.length));

  const gapX = cols > 6 ? 14 : 22;
  const w = Math.min((b.w - gapX * (cols - 1)) / cols, 250);
  const pitch = cols > 1 ? Math.min((b.w - w) / (cols - 1), w + 90) : 0;
  const [gapY, gapPile] = [rows > 3 ? 30 : 42, 12];
  const h = Math.min(b.s.size * 4, (b.h - gapY * (rows - 1) - gapPile * pile) / (rows + pile * 0.82));
  const hPile = h * 0.82;
  const tall = rows * h + (rows - 1) * gapY + pile * (hPile + gapPile);
  const top = Math.max(0, (b.h - tall) / 2);
  const left = (b.w - pitch * (cols - 1)) / 2;

  type Spot = { n: Grown; at: number; level: number; pile: number; up?: Spot };
  const spots: Spot[] = [];
  const place = (n: Grown, level: number, from: number, up?: Spot): Spot => {
    const spot: Spot = { n, at: from, level, pile: 0, up };
    spots.push(spot);
    if (isPile(n)) n.kids.forEach((k, j) => spots.push({ n: k, at: from, level, pile: j + 1, up: spot }));
    else if (n.kids.length) {
      let next = from;
      const kids = n.kids.map((k) => {
        const kid = place(k, level + 1, next, spot);
        next += units(k);
        return kid;
      });
      spot.at = (kids[0].at + kids.at(-1)!.at) / 2;
    }
    return spot;
  };
  place(root, 0, 0);

  const [pad, room] = [Math.max(12, w * 0.07), 12];
  const main = spots.filter((s) => !s.pile);
  const piled = spots.filter((s) => s.pile);
  const big = b.fit(main.map((s) => s.n), w - pad * 2, h - room);
  const small = piled.length ? b.fit(piled.map((s) => s.n), w - pad * 2, hPile - 8, Math.min(big.size, b.s.size)) : null;
  const knots = new Map<Spot, Knot>();
  const tie = mix(b.s.paper, b.s.main, 0.7);
  for (const s of [...main, ...piled]) {
    const y = top + s.level * (h + gapY) + (s.pile ? h + gapPile + (s.pile - 1) * (hPile + gapPile) : 0);
    const r = { x: left + s.at * pitch - w / 2, y, w, h: s.pile ? hPile : h };
    const skin = s.pile ? lighter(b.s, s.n.on) : s === main[0] ? dress(b.s, s.n.on, "solid") : dress(b.s, s.n.on);
    const knot = b.box(r, skin);
    knots.set(s, knot);
    b.label(s.pile ? small!.blocks[piled.indexOf(s)] : big.blocks[main.indexOf(s)], ...middle(r), skin.ink);
    if (!s.up) continue;
    const above = s.pile > 1 ? knots.get(spots[spots.indexOf(s) - 1])! : knots.get(s.up)!;
    b.wire(above, "bottom", knot, "top", { color: tie });
  }
  return Math.min(big.size, (small?.size ?? big.size) * 1.18);
}

/** 마인드맵: the subject in the middle, half of the branches on either side. */
export function mindmap(b: Board, spec: { root: Branch | string }): number {
  const root = grow(spec.root);
  const weight = (n: Grown) => Math.max(1, n.kids.length);
  const half = sum(root.kids.map(weight)) / 2;
  const sides: Grown[][] = [[], []];
  let before = 0;
  for (const k of root.kids) {
    sides[before + weight(k) / 2 <= half + 0.01 || !sides[0].length ? 0 : 1].push(k);
    before += weight(k);
  }
  const deep = root.kids.some((k) => k.kids.length);
  type Leaf = { n: Grown; blocks: Block[]; w: number; h: number };
  type Arm = Leaf & { kids: Leaf[]; tall: number };
  const plan = (size: number, force: boolean) => {
    const heart = b.lay(root, Math.min(230, b.w * 0.2), Math.round(size * 1.12), force);
    if (!heart) return null;
    const rw = b.widthOf(heart) + 44;
    const [near, far] = [Math.min(76, b.w * 0.06), Math.min(48, b.w * 0.04)];
    const half = (b.w - rw) / 2 - near;
    const most = deep ? half * 0.44 : half;
    const leaf = (n: Grown, w: number, pad: number): Leaf | null => {
      const blocks = b.lay(n, w - pad * 2, size, force);
      return blocks && { n, blocks, w: b.widthOf(blocks) + pad * 2, h: heightOf(blocks) + size * 0.7 };
    };
    const arms = sides.map((side) => side.map((n): Arm | null => {
      const own = leaf(n, most, 16);
      return own && { ...own, kids: [], tall: own.h };
    }));
    if (arms.flat().some((a) => !a)) return null;
    for (const side of arms as Arm[][]) {
      const w = Math.max(0, ...side.map((a) => a.w));
      for (const a of side) {
        a.w = w;
        const kids = a.n.kids.map((k) => leaf({ ...k, kids: [] }, half - w - far, 12));
        if (kids.some((k) => !k)) return null;
        a.kids = kids as Leaf[];
        a.tall = Math.max(a.h, sum(a.kids.map((k) => k.h)) + (a.kids.length - 1) * 7);
      }
    }
    const tall = (arms as Arm[][]).map((side) => sum(side.map((a) => a.tall)));
    const least = (arms as Arm[][]).map((side, i) => tall[i] + (side.length - 1) * 18);
    return { heart, rw, near, far, arms: arms as Arm[][], tall, fits: Math.max(...least) <= b.h };
  };
  let size = Math.round(b.s.size * 1.18);
  const floor = Math.min(b.s.size, SMALL);
  let p = plan(size, false);
  while ((!p || !p.fits) && size > floor) p = plan(--size, false);
  if (!p?.fits) {
    p ??= plan(size, true)!;
    b.blame(root.name);
  }
  const { heart, rw, near, far, arms, tall } = p;
  const rh = heightOf(heart) + size * 1.3;
  const skin = dress(b.s, root.on, "solid");
  const core = b.box({ x: (b.w - rw) / 2, y: (b.h - rh) / 2, w: rw, h: rh }, skin, { form: b.s.corner > 3 ? "pill" : "box" });
  b.label(heart, b.w / 2, b.h / 2, skin.ink);
  arms.forEach((side, i) => {
    const right = i === 0;
    const gap = side.length > 1 ? Math.min((b.h - tall[i]) / (side.length - 1), 44) : 0;
    let y = (b.h - tall[i] - gap * (side.length - 1)) / 2;
    for (const a of side) {
      const put = (l: Leaf, x: number, y: number, look: Skin, corner?: number) => {
        const r = { x: right ? x : b.w - x - l.w, y, w: l.w, h: l.h };
        const knot = b.box(r, look, { corner });
        b.label(l.blocks, ...middle(r), look.ink);
        return knot;
      };
      const color = a.n.on ? b.s.point : mix(b.s.paper, b.s.main, 0.7);
      const x = (b.w + rw) / 2 + near;
      const knot = put(a, x, y + (a.tall - a.h) / 2, dress(b.s, a.n.on));
      const [out, into] = right ? (["right", "left"] as const) : (["left", "right"] as const);
      b.wire(core, out, knot, into, { form: "curve", color, width: b.s.line * 1.25 });
      let at = y + (a.tall - sum(a.kids.map((k) => k.h)) - (a.kids.length - 1) * 7) / 2;
      for (const k of a.kids) {
        b.wire(knot, out, put(k, x + a.w + far, at, lighter(b.s, k.n.on)), into, { form: "curve", color });
        at += k.h + 7;
      }
      y += a.tall + gap;
    }
  });
  return size;
}

/** 원인 갈래(피시본): causes slant into the spine that runs to the effect. */
export function fishbone(b: Board, spec: { effect: string; note?: string; causes: Branch[] }): number {
  const causes = spec.causes.map(grow);
  const cols = Math.ceil(causes.length / 2);
  const headW = Math.min(230, b.w * 0.21);
  const cy = b.h / 2;
  const [slant, end] = [Math.min(70, b.h * 0.16), 26];
  const w = (b.w - headW - end) / cols;
  const head = b.fit([{ name: spec.effect, note: spec.note }], headW - 32, b.h * 0.42, Math.round(b.s.size * 1.3));
  const hh = Math.max(b.s.size * 3.4, head.h[0] + 36);
  const face = dress(b.s, true);
  const skull = { x: b.w - headW, y: cy - hh / 2, w: headW, h: hh };
  b.box(skull, face);
  b.label(head.blocks[0], ...middle(skull), face.ink);
  const bone = mix(b.s.paper, b.s.main, 0.8);
  b.path(`M0 ${cy}H${skull.x}`, { edge: bone, width: b.s.line * 1.8 }, true);

  const names = b.fit(causes, Math.max(20, w - 40), Math.max(12, Math.min(b.s.size * 2.9, cy - 12)));
  const boxH = Math.min(Math.max(12, cy - 14), Math.max(...names.h) + b.s.size * 0.6);
  const run = Math.max(1, cy - boxH); // from the box down to the spine
  const twigs = causes.flatMap((c) => c.kids);
  const most = Math.max(1, ...causes.map((c) => c.kids.length));
  const step = Math.max(1, (run - 12) / most);
  const small = twigs.length ? b.fit(twigs, Math.max(20, w - slant - 38), Math.max(8, step - 5), b.s.size) : null;
  causes.forEach((c, i) => {
    const up = i % 2 === 0;
    const x = Math.floor(i / 2) * w + w - 8; // where the bone meets the spine
    const y = (v: number) => (up ? v : b.h - v);
    const skin = dress(b.s, c.on);
    const bw = Math.max(16, Math.min(w - 16, names.w[i] + 36));
    const box = { x: x - slant - bw / 2, y: up ? 0 : b.h - boxH, w: bw, h: boxH };
    if (box.x < 0) box.x = 0;
    const color = c.on ? b.s.point : bone;
    b.path(`M${x - slant} ${y(boxH)}L${x} ${cy}`, { edge: color, width: b.s.line * 1.3 }, true);
    b.box(box, skin);
    b.label(names.blocks[i], ...middle(box), skin.ink);
    c.kids.forEach((k, j) => {
      const t = small!.blocks[twigs.indexOf(k)];
      // The words stand on their twig, so above the spine it runs below them and below the spine behind them.
      const foot = boxH + 10 + step * j + (up ? heightOf(t) : 0);
      const bx = x - slant + (slant * (foot - boxH)) / run;
      const tw = b.widthOf(t);
      const clear = 10 + (up ? (slant * heightOf(t)) / run : 0); // above the spine the bone leans over the words
      b.path(`M${bx - tw - clear - 6} ${y(foot)}H${bx}`, { edge: mix(b.s.paper, k.on ? b.s.point : b.s.main, 0.45), width: Math.max(1, b.s.line * 0.6) }, true);
      b.label(t, bx - clear, y(foot) - heightOf(t) / 2 - 2, k.on ? wordy(b.s.point, b.s) : b.s.ink, "end");
    });
  });
  return Math.min(names.size, small?.size ?? names.size);
}
