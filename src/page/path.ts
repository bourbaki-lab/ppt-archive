import type { Seg } from "../types.ts";

type P = [number, number];
const NUMBER = /^[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/i;
const FLAG = /^[\s,]*([01])/;

/** Split "M0 0a5 5 0 01 3 3" into commands. Arc flags may be glued together, so they are read one digit at a time. */
function tokens(d: string): { c: string; n: number[] }[] {
  const out: { c: string; n: number[] }[] = [];
  for (const [, c, args] of d.matchAll(/([a-zA-Z])([^a-df-zA-DF-Z]*)/g)) {
    const n: number[] = [];
    let rest = args;
    while (rest.trim()) {
      const isFlag = /a/i.test(c) && (n.length % 7 === 3 || n.length % 7 === 4);
      const m = rest.match(isFlag ? FLAG : NUMBER);
      if (!m || !Number.isFinite(+m[1])) {
        out.push({ c, n });
        return out;
      }
      n.push(+m[1]);
      rest = rest.slice(m[0].length);
    }
    out.push({ c, n });
  }
  return out;
}

/** SVG path grammar -> absolute moves, lines and cubic curves, the only pieces a PowerPoint shape needs. */
export function parsePath(d: string): Seg[] {
  const seg: Seg[] = [];
  let x = 0, y = 0; // where the pen is
  let sx = 0, sy = 0; // where this outline started
  let hx = 0, hy = 0; // last curve handle, for S and T
  let prev = "";
  for (const { c, n } of tokens(d)) {
    const C = c.toUpperCase();
    const size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[C];
    if (size === undefined || (!seg.length && C !== "M")) break;
    if (C === "Z") {
      seg.push(["Z"]);
      x = sx;
      y = sy;
      prev = C;
      continue;
    }
    for (let i = 0; i + size <= n.length; i += size) {
      const relative = c !== C;
      const X = relative ? x : 0;
      const Y = relative ? y : 0;
      const a = n.slice(i, i + size);
      const kind = C === "M" && i > 0 ? "L" : C; // extra pairs after M are lines
      if (kind === "M") {
        x = X + a[0];
        y = Y + a[1];
        sx = x;
        sy = y;
        seg.push(["M", x, y]);
      } else if (kind === "L") {
        x = X + a[0];
        y = Y + a[1];
        seg.push(["L", x, y]);
      } else if (kind === "H") {
        x = X + a[0];
        seg.push(["L", x, y]);
      } else if (kind === "V") {
        y = Y + a[0];
        seg.push(["L", x, y]);
      } else if (kind === "C" || kind === "S") {
        const smooth = kind === "S";
        const follows = /[CS]/.test(prev);
        const x1 = smooth ? (follows ? 2 * x - hx : x) : X + a[0];
        const y1 = smooth ? (follows ? 2 * y - hy : y) : Y + a[1];
        const [x2, y2, ex, ey] = smooth ? a : a.slice(2);
        hx = X + x2;
        hy = Y + y2;
        x = X + ex;
        y = Y + ey;
        seg.push(["C", x1, y1, hx, hy, x, y]);
      } else if (kind === "Q" || kind === "T") {
        const smooth = kind === "T";
        const follows = /[QT]/.test(prev);
        const qx = smooth ? (follows ? 2 * x - hx : x) : X + a[0];
        const qy = smooth ? (follows ? 2 * y - hy : y) : Y + a[1];
        const [ex, ey] = smooth ? a : a.slice(2);
        const nx = X + ex;
        const ny = Y + ey;
        seg.push(["C", x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny]);
        hx = qx;
        hy = qy;
        x = nx;
        y = ny;
      } else {
        const nx = X + a[5];
        const ny = Y + a[6];
        seg.push(...arc(x, y, a[0], a[1], a[2], a[3] === 1, a[4] === 1, nx, ny));
        x = nx;
        y = ny;
      }
      prev = kind;
    }
    if (!n.length || n.length % size !== 0) break;
  }
  return seg;
}

/** Endpoint arc -> cubic curves (SVG 1.1 appendix F.6). */
function arc(x: number, y: number, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, nx: number, ny: number): Seg[] {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (!rx || !ry || !Number.isFinite(rx) || !Number.isFinite(ry) || (nx === x && ny === y)) return [["L", nx, ny]];
  const phi = (turn * Math.PI) / 180;
  const co = Math.cos(phi);
  const si = Math.sin(phi);
  const dx = (x - nx) / 2;
  const dy = (y - ny) / 2;
  const chord = Math.hypot(dx, dy);
  if (!(chord > 0) || (rx > chord * 1e7 && ry > chord * 1e7)) return [["L", nx, ny]];
  const x1 = co * dx + si * dy;
  const y1 = -si * dx + co * dy;
  const mag = Math.hypot(rx, ry);
  const ax = rx / mag;
  const ay = ry / mag;
  const req = Math.hypot(x1 / ax, y1 / ay);
  if (!Number.isFinite(req)) return [["L", nx, ny]];
  if (req > mag) {
    rx = ax * req;
    ry = ay * req;
  }
  const u = x1 / rx;
  const v = y1 / ry;
  const d2 = u * u + v * v;
  if (!(d2 > 0) || !Number.isFinite(d2)) return [["L", nx, ny]];
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (1 - d2) / d2));
  const cx1 = (k * rx * y1) / ry;
  const cy1 = (-k * ry * x1) / rx;
  const cx = co * cx1 - si * cy1 + (x + nx) / 2;
  const cy = si * cx1 + co * cy1 + (y + ny) / 2;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return [["L", nx, ny]];
  let from = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
  let span = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - from;
  if (sweep && span < 0) span += 2 * Math.PI;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  const pieces = Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-6));
  const step = span / pieces;
  const handle = (4 / 3) * Math.tan(step / 4);
  const at = (t: number, u = 0): P => {
    const ex = rx * (Math.cos(t) - u * Math.sin(t));
    const ey = ry * (Math.sin(t) + u * Math.cos(t));
    return [cx + co * ex - si * ey, cy + si * ex + co * ey];
  };
  const out: Seg[] = [];
  for (let i = 0; i < pieces; i++, from += step)
    out.push(["C", ...at(from, handle), ...at(from + step, -handle), ...at(from + step)] as Seg);
  return out;
}

const K = 0.5522847498;
export const ellipsePath = (cx: number, cy: number, a: number, b: number): Seg[] => [
  ["M", cx + a, cy],
  ["C", cx + a, cy + b * K, cx + a * K, cy + b, cx, cy + b],
  ["C", cx - a * K, cy + b, cx - a, cy + b * K, cx - a, cy],
  ["C", cx - a, cy - b * K, cx - a * K, cy - b, cx, cy - b],
  ["C", cx + a * K, cy - b, cx + a, cy - b * K, cx + a, cy],
  ["Z"],
];
/** A rectangle, with a radius pair for each corner (top left, top right, bottom right, bottom left). */
export function rectPath(x: number, y: number, w: number, h: number, radii: P[] = []): Seg[] {
  if (!radii.some(([a, b]) => a && b)) return [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]];
  const [[tl, tl2], [tr, tr2], [br, br2], [bl, bl2]] = radii;
  const k = 1 - K;
  return [
    ["M", x + tl, y],
    ["L", x + w - tr, y],
    ["C", x + w - tr * k, y, x + w, y + tr2 * k, x + w, y + tr2],
    ["L", x + w, y + h - br2],
    ["C", x + w, y + h - br2 * k, x + w - br * k, y + h, x + w - br, y + h],
    ["L", x + bl, y + h],
    ["C", x + bl * k, y + h, x, y + h - bl2 * k, x, y + h - bl2],
    ["L", x, y + tl2],
    ["C", x, y + tl2 * k, x + tl * k, y, x + tl, y],
    ["Z"],
  ];
}

export const mapPath = (seg: Seg[], f: (x: number, y: number) => P): Seg[] =>
  seg.map((s) => {
    if (s[0] === "Z") return s;
    const out: number[] = [];
    for (let i = 1; i < s.length; i += 2) out.push(...f(s[i] as number, s[i + 1] as number));
    return [s[0], ...out] as Seg;
  });

export function bounds(seg: Seg[]) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const s of seg)
    for (let i = 1; i < s.length; i += 2) {
      l = Math.min(l, s[i] as number);
      r = Math.max(r, s[i] as number);
      t = Math.min(t, s[i + 1] as number);
      b = Math.max(b, s[i + 1] as number);
    }
  return { x: l, y: t, w: r - l, h: b - t };
}

/** Curves -> short straight pieces, one list of points per outline. */
export function flatten(seg: Seg[], steps = 14): { pts: P[]; closed: boolean }[] {
  const out: { pts: P[]; closed: boolean }[] = [];
  let cur: P[] = [];
  const end = (closed: boolean) => {
    if (cur.length > 1) out.push({ pts: cur, closed });
    cur = [];
  };
  for (const s of seg) {
    if (s[0] === "M") {
      end(false);
      cur = [[s[1], s[2]]];
    } else if (s[0] === "L") cur.push([s[1], s[2]]);
    else if (s[0] === "C") {
      const [x0, y0] = cur.at(-1) ?? [s[1], s[2]];
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        const mix = (a: number, b: number, c: number, d: number) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
        cur.push([mix(x0, s[1], s[3], s[5]), mix(y0, s[2], s[4], s[6])]);
      }
    } else {
      const start = cur[0];
      end(true);
      if (start) cur = [start];
    }
  }
  end(false);
  return out;
}

/** One straight cut: points with nx*x + ny*y <= d are kept. */
/** Nothing to fill: a straight line is black inside as far as the browser is concerned, and nobody sees it. */
export const isHair = (seg: Seg[]) =>
  flatten(seg).every(({ pts }) => {
    const [a] = pts;
    const far = pts.reduce((best, p) => (Math.hypot(p[0] - a[0], p[1] - a[1]) > Math.hypot(best[0] - a[0], best[1] - a[1]) ? p : best), a);
    const long = Math.hypot(far[0] - a[0], far[1] - a[1]) || 1;
    return pts.every((p) => Math.abs((far[0] - a[0]) * (p[1] - a[1]) - (far[1] - a[1]) * (p[0] - a[0])) / long < 0.05);
  });

export type Plane = [nx: number, ny: number, d: number];
/** A convex window, such as a rounded card with overflow:hidden. */
export type Clip = Plane[];

/** The cuts along a convex outline, whichever way round its points run. */
export function planesOf(pts: P[]): Clip {
  const cx = pts.reduce((n, p) => n + p[0], 0) / pts.length;
  const cy = pts.reduce((n, p) => n + p[1], 0) / pts.length;
  return pts.flatMap((a, i): Clip => {
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.01) return [];
    const n: P = [(b[1] - a[1]) / len, (a[0] - b[0]) / len];
    const d = n[0] * a[0] + n[1] * a[1];
    return [n[0] * cx + n[1] * cy <= d ? [n[0], n[1], d] : [-n[0], -n[1], -d]];
  });
}
const over = ([nx, ny, d]: Plane, [x, y]: P) => nx * x + ny * y - d;
const corners = (b: { x: number; y: number; w: number; h: number }): P[] => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
/** Nothing of the box can be seen. */
export const outside = (b: { x: number; y: number; w: number; h: number }, c: Clip) => c.some((p) => corners(b).every((q) => over(p, q) >= 0));
/** The cuts that really take something off the box. */
export const cutsOf = (b: { x: number; y: number; w: number; h: number }, c: Clip, slack = 0.6): Clip => c.filter((p) => corners(b).some((q) => over(p, q) > slack));

/** Cut a filled outline (Sutherland-Hodgman, one cut at a time). */
export function clipFill(seg: Seg[], clip: Clip): Seg[] {
  const out: Seg[] = [];
  for (const { pts } of flatten(seg)) {
    let poly = pts;
    for (const plane of clip) {
      const next: P[] = [];
      poly.forEach((p, i) => {
        const q = poly[(i + poly.length - 1) % poly.length];
        const [here, before] = [over(plane, p), over(plane, q)];
        if (here <= 0 !== before <= 0) {
          const t = before / (before - here);
          next.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]);
        }
        if (here <= 0) next.push(p);
      });
      poly = next;
    }
    if (poly.length < 3) continue;
    poly.forEach((p, i) => out.push([i ? "L" : "M", p[0], p[1]]));
    out.push(["Z"]);
  }
  return out;
}

/** Keep the parts of a stroked line that fall inside. */
export function clipStroke(seg: Seg[], clip: Clip): Seg[] {
  const out: Seg[] = [];
  for (const { pts, closed } of flatten(seg)) {
    const path = closed ? [...pts, pts[0]] : pts;
    let pen: P | null = null;
    for (let i = 1; i < path.length; i++) {
      const cut = clipSegment(path[i - 1], path[i], clip);
      if (!cut) {
        pen = null;
        continue;
      }
      if (!pen || Math.hypot(pen[0] - cut[0][0], pen[1] - cut[0][1]) > 1e-6) out.push(["M", ...cut[0]]);
      out.push(["L", ...cut[1]]);
      pen = cut[1];
    }
  }
  return out;
}

function clipSegment(a: P, b: P, clip: Clip): [P, P] | null {
  let from = 0;
  let to = 1;
  for (const plane of clip) {
    const [p, q] = [over(plane, a), over(plane, b)];
    if (p > 0 && q > 0) return null;
    if (p > 0) from = Math.max(from, p / (p - q));
    else if (q > 0) to = Math.min(to, p / (p - q));
  }
  const at = (t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return from > to ? null : [at(from), at(to)];
}
