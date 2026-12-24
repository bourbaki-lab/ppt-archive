import { all, get, num, type El } from "./xml.ts";

export type Outline = {
  /** SVG path data */
  d: string;
  /** where text may go, as insets from the box */
  inset?: { l: number; t: number; r: number; b: number };
  /** outlines that are only stroked, such as braces */
  open?: boolean;
};

const n2 = (v: number) => String(+v.toFixed(2));
const at = (x: number, y: number) => `${n2(x)} ${n2(y)}`;
const poly = (...p: [number, number][]) => "M" + p.map(([x, y]) => at(x, y)).join("L") + "Z";
const line = (...p: [number, number][]) => "M" + p.map(([x, y]) => at(x, y)).join("L");
const even = (v: number) => ({ l: v, t: v, r: v, b: v });

/** Rounded or cut corners, clockwise from top left. */
function corners(w: number, h: number, sizes: [number, number, number, number], cut = false): string {
  const [a, b, c, d] = sizes;
  const turn = (r: number, x: number, y: number) => (r ? (cut ? `L${at(x, y)}` : `A${n2(r)} ${n2(r)} 0 0 1 ${at(x, y)}`) : "");
  return `M${at(a, 0)}L${at(w - b, 0)}${turn(b, w, b)}L${at(w, h - c)}${turn(c, w - c, h)}L${at(d, h)}${turn(d, 0, h - d)}L${at(0, a)}${turn(a, a, 0)}Z`;
}
const regular = (w: number, h: number, sides: number, inner = 0, turn = -90): string => {
  const points: [number, number][] = [];
  const count = inner ? sides * 2 : sides;
  for (let i = 0; i < count; i++) {
    const t = ((turn + (360 / count) * i) * Math.PI) / 180;
    const k = inner && i % 2 ? inner : 1;
    points.push([w / 2 + (w / 2) * k * Math.cos(t), h / 2 + (h / 2) * k * Math.sin(t)]);
  }
  return poly(...points);
};
/** Point on an ellipse by angle in 60,000ths of a degree. */
const onEllipse = (cx: number, cy: number, rx: number, ry: number, ang: number): [number, number] => {
  const t = (ang / 60000) * (Math.PI / 180);
  return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
};
const sweepOf = (from: number, to: number) => (to - from + 21600000) % 21600000 || 21600000;

/** The shapes people actually use. Anything else becomes a rectangle and is reported. */
export function presetOutline(geom: El, w: number, h: number): Outline | null {
  const name = geom.attr.prst;
  const given = all(get(geom, "avLst"), "gd");
  const raw = (i: number, fallback: number) => {
    const g = given.find((q) => q.attr.name === (i ? `adj${i}` : "adj")) ?? (i ? given[i - 1] : given[0]);
    return g ? num(g.attr.fmla.split(/\s+/)[1], fallback) : fallback;
  };
  const adj = (i: number, fallback: number) => raw(i, fallback * 1e5) / 1e5;
  const m = Math.min(w, h);
  const rect = poly([0, 0], [w, 0], [w, h], [0, h]);
  const ellipse = `M${at(0, h / 2)}A${n2(w / 2)} ${n2(h / 2)} 0 1 1 ${at(w, h / 2)}A${n2(w / 2)} ${n2(h / 2)} 0 1 1 ${at(0, h / 2)}Z`;
  const round = { l: w * 0.146, t: h * 0.146, r: w * 0.146, b: h * 0.146 };

  switch (name) {
    case "rect": case "flowChartProcess": case "actionButtonBlank":
      return { d: rect };
    case "roundRect": case "flowChartAlternateProcess": {
      const r = Math.min(0.5, adj(0, 0.16667)) * m;
      return { d: corners(w, h, [r, r, r, r]), inset: even(r * 0.29) };
    }
    case "round1Rect": return { d: corners(w, h, [0, adj(0, 0.16667) * m, 0, 0]) };
    case "round2SameRect": { const a = adj(1, 0.16667) * m, b = adj(2, 0) * m; return { d: corners(w, h, [a, a, b, b]) }; }
    case "round2DiagRect": { const a = adj(1, 0.16667) * m, b = adj(2, 0) * m; return { d: corners(w, h, [a, b, a, b]) }; }
    case "snip1Rect": return { d: corners(w, h, [0, adj(0, 0.16667) * m, 0, 0], true) };
    case "snip2SameRect": { const a = adj(1, 0.16667) * m, b = adj(2, 0) * m; return { d: corners(w, h, [a, a, b, b], true) }; }
    case "snip2DiagRect": { const a = adj(1, 0) * m, b = adj(2, 0.16667) * m; return { d: corners(w, h, [a, b, a, b], true) }; }
    case "flowChartTerminator": { const r = m / 2; return { d: corners(w, h, [r, r, r, r]), inset: even(r * 0.29) }; }
    case "ellipse": case "flowChartConnector": return { d: ellipse, inset: round };
    case "triangle": case "flowChartExtract": return { d: poly([w * adj(0, 0.5), 0], [w, h], [0, h]), inset: { l: w * 0.25, t: h * 0.5, r: w * 0.25, b: 0 } };
    case "flowChartMerge": return { d: poly([0, 0], [w, 0], [w / 2, h]), inset: { l: w * 0.25, t: 0, r: w * 0.25, b: h * 0.5 } };
    case "rtTriangle": return { d: poly([0, 0], [w, h], [0, h]), inset: { l: w * 0.08, t: h * 0.58, r: w * 0.42, b: h * 0.08 } };
    case "diamond": case "flowChartDecision": return { d: poly([w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]), inset: { l: w / 4, t: h / 4, r: w / 4, b: h / 4 } };
    case "parallelogram": case "flowChartInputOutput": { const q = name === "parallelogram" ? adj(0, 0.25) * m : w / 5; return { d: poly([q, 0], [w, 0], [w - q, h], [0, h]), inset: { l: q * 0.6, t: 0, r: q * 0.6, b: 0 } }; }
    case "trapezoid": { const q = adj(0, 0.25) * m; return { d: poly([q, 0], [w - q, 0], [w, h], [0, h]), inset: { l: (q * 2) / 3, t: (h * q * 2) / (w * 3 || 1), r: (q * 2) / 3, b: 0 } }; }
    case "flowChartManualOperation": return { d: poly([0, 0], [w, 0], [w * 0.8, h], [w * 0.2, h]), inset: { l: w / 5, t: 0, r: w / 5, b: 0 } };
    case "pentagon": return { d: regular(w, h, 5) };
    case "hexagon": case "flowChartPreparation": { const q = name === "hexagon" ? adj(1, 0.25) * m : w / 5; return { d: poly([q, 0], [w - q, 0], [w, h / 2], [w - q, h], [q, h], [0, h / 2]), inset: { l: q * 0.6, t: h * 0.1, r: q * 0.6, b: h * 0.1 } }; }
    case "octagon": { const q = adj(0, 0.29289) * m; return { d: corners(w, h, [q, q, q, q], true), inset: even(q / 2) }; }
    case "homePlate": case "flowChartOffpageConnector": { const q = adj(0, 0.5) * m; return { d: poly([0, 0], [w - q, 0], [w, h / 2], [w - q, h], [0, h]), inset: { l: 0, t: 0, r: q / 2, b: 0 } }; }
    case "chevron": { const q = adj(0, 0.5) * m; return { d: poly([0, 0], [w - q, 0], [w, h / 2], [w - q, h], [0, h], [q, h / 2]), inset: q < w / 2 ? { l: q, t: 0, r: q, b: 0 } : even(0) }; }
    case "rightArrow": case "leftArrow": case "leftRightArrow": case "notchedRightArrow": {
      const half = (h * adj(1, 0.5)) / 2, q = Math.min(w, adj(2, 0.5) * m), y0 = h / 2 - half, y1 = h / 2 + half;
      if (name === "leftArrow") return { d: poly([w, y0], [q, y0], [q, 0], [0, h / 2], [q, h], [q, y1], [w, y1]), inset: { l: q / 2, t: y0, r: 0, b: y0 } };
      if (name === "leftRightArrow") return { d: poly([0, h / 2], [q, 0], [q, y0], [w - q, y0], [w - q, 0], [w, h / 2], [w - q, h], [w - q, y1], [q, y1], [q, h]), inset: { l: q / 2, t: y0, r: q / 2, b: y0 } };
      const notch: [number, number][] = name === "notchedRightArrow" ? [[(q * half) / (h / 2), h / 2]] : [];
      return { d: poly([0, y0], [w - q, y0], [w - q, 0], [w, h / 2], [w - q, h], [w - q, y1], [0, y1], ...notch), inset: { l: 0, t: y0, r: q / 2, b: y0 } };
    }
    case "upArrow": case "downArrow": case "upDownArrow": {
      const half = (w * adj(1, 0.5)) / 2, q = Math.min(h, adj(2, 0.5) * m), x0 = w / 2 - half, x1 = w / 2 + half;
      if (name === "upArrow") return { d: poly([w / 2, 0], [w, q], [x1, q], [x1, h], [x0, h], [x0, q], [0, q]), inset: { l: x0, t: q / 2, r: x0, b: 0 } };
      if (name === "downArrow") return { d: poly([x0, 0], [x1, 0], [x1, h - q], [w, h - q], [w / 2, h], [0, h - q], [x0, h - q]), inset: { l: x0, t: 0, r: x0, b: q / 2 } };
      return { d: poly([w / 2, 0], [w, q], [x1, q], [x1, h - q], [w, h - q], [w / 2, h], [0, h - q], [x0, h - q], [x0, q], [0, q]), inset: { l: x0, t: q / 2, r: x0, b: q / 2 } };
    }
    case "bentUpArrow": { const t = adj(1, 0.25) * m, a = adj(2, 0.25) * m, q = adj(3, 0.25) * m; return { d: poly([0, h - t], [w - a - t / 2, h - t], [w - a - t / 2, q], [w - a * 2, q], [w - a, 0], [w, q], [w - a + t / 2, q], [w - a + t / 2, h], [0, h]) }; }
    case "star4": return { d: regular(w, h, 4, adj(0, 0.12500) * 2) };
    case "star5": return { d: regular(w, h, 5, adj(0, 0.19098) * 2) };
    case "star6": return { d: regular(w, h, 6, adj(0, 0.28868) * 2) };
    case "star7": return { d: regular(w, h, 7, adj(0, 0.34601) * 2) };
    case "star8": case "star10": case "star12": case "star16": case "star24": case "star32": return { d: regular(w, h, +name.slice(4), adj(0, 0.375) * 2) };
    case "plus": case "mathPlus": {
      const q = name === "plus" ? adj(0, 0.25) * m : (m - adj(1, 0.2352) * m) / 2;
      const o = name === "plus" ? 0 : m * 0.1325;
      return { d: poly([q, o], [w - q, o], [w - q, q], [w - o, q], [w - o, h - q], [w - q, h - q], [w - q, h - o], [q, h - o], [q, h - q], [o, h - q], [o, q], [q, q]) };
    }
    case "mathMinus": { const t = (h * adj(1, 0.2352)) / 2; return { d: poly([w * 0.1325, h / 2 - t], [w * 0.8675, h / 2 - t], [w * 0.8675, h / 2 + t], [w * 0.1325, h / 2 + t]) }; }
    case "donut": { const q = adj(0, 0.25) * m; return { d: ellipse + `M${at(q, h / 2)}A${n2(w / 2 - q)} ${n2(h / 2 - q)} 0 1 0 ${at(w - q, h / 2)}A${n2(w / 2 - q)} ${n2(h / 2 - q)} 0 1 0 ${at(q, h / 2)}Z`, inset: round }; }
    case "frame": { const q = adj(1, 0.125) * m; return { d: rect + `M${at(q, q)}L${at(q, h - q)}L${at(w - q, h - q)}L${at(w - q, q)}Z`, inset: even(q) }; }
    case "halfFrame": { const a = adj(1, 0.33333) * m, b = adj(2, 0.33333) * m; return { d: poly([0, 0], [w, 0], [w - (a * w) / h, a], [b, a], [b, h - (b * h) / w], [0, h]) }; }
    case "corner": { const a = adj(1, 0.5) * m, b = adj(2, 0.5) * m; return { d: poly([0, 0], [b, 0], [b, h - a], [w, h - a], [w, h], [0, h]) }; }
    case "pie": case "chord": case "arc": {
      const from = raw(1, name === "arc" ? 16200000 : name === "pie" ? 0 : 2700000);
      const to = raw(2, name === "arc" ? 0 : 16200000);
      const big = sweepOf(from, to) > 10800000 ? 1 : 0;
      const curve = `M${at(...onEllipse(w / 2, h / 2, w / 2, h / 2, from))}A${n2(w / 2)} ${n2(h / 2)} 0 ${big} 1 ${at(...onEllipse(w / 2, h / 2, w / 2, h / 2, to))}`;
      return name === "arc" ? { d: curve, open: true } : { d: curve + (name === "pie" ? `L${at(w / 2, h / 2)}Z` : "Z") };
    }
    case "blockArc": {
      const from = raw(1, 10800000), to = raw(2, 0), q = adj(3, 0.25) * m, big = sweepOf(from, to) > 10800000 ? 1 : 0;
      const outer = (a: number) => at(...onEllipse(w / 2, h / 2, w / 2, h / 2, a));
      const inner = (a: number) => at(...onEllipse(w / 2, h / 2, w / 2 - q, h / 2 - q, a));
      return { d: `M${outer(from)}A${n2(w / 2)} ${n2(h / 2)} 0 ${big} 1 ${outer(to)}L${inner(to)}A${n2(w / 2 - q)} ${n2(h / 2 - q)} 0 ${big} 0 ${inner(from)}Z` };
    }
    case "teardrop": return { d: `M${at(0, h / 2)}A${n2(w / 2)} ${n2(h / 2)} 0 0 1 ${at(w / 2, 0)}Q${at(w * 0.75, 0)} ${at(w, 0)}Q${at(w, h * 0.25)} ${at(w, h / 2)}A${n2(w / 2)} ${n2(h / 2)} 0 0 1 ${at(w / 2, h)}A${n2(w / 2)} ${n2(h / 2)} 0 0 1 ${at(0, h / 2)}Z`, inset: round };
    case "heart": return { d: `M${at(w / 2, h / 4)}C${at(w * 0.71, -h * 0.33)} ${at(w * 1.52, h / 4)} ${at(w / 2, h)}C${at(-w * 0.52, h / 4)} ${at(w * 0.29, -h * 0.33)} ${at(w / 2, h / 4)}Z` };
    case "can": case "flowChartMagneticDisk": {
      const q = (name === "can" ? Math.min(0.5, adj(0, 0.25)) * m : h / 3) / 2;
      const arc = (x: number, y: number, s: number) => `A${n2(w / 2)} ${n2(q)} 0 0 ${s} ${at(x, y)}`;
      return { d: `M${at(0, q)}${arc(w, q, 1)}L${at(w, h - q)}${arc(0, h - q, 1)}ZM${at(0, q)}${arc(w, q, 0)}`, inset: { l: 0, t: q * 2, r: 0, b: q } };
    }
    case "cube": { const q = adj(0, 0.25) * m; return { d: poly([0, q], [q, 0], [w, 0], [w, h - q], [w - q, h], [0, h]) + line([0, q], [w - q, q], [w, 0]) + line([w - q, q], [w - q, h]), inset: { l: 0, t: q, r: q, b: 0 } }; }
    case "cloud": case "cloudCallout": {
      const c = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => `C${at(w * x1, h * y1)} ${at(w * x2, h * y2)} ${at(w * x, h * y)}`;
      return { d: `M${at(w * 0.1, h * 0.6)}${c(-0.04, 0.55, -0.02, 0.3, 0.12, 0.32)}${c(0.12, 0.08, 0.32, 0.04, 0.38, 0.16)}${c(0.46, -0.02, 0.64, 0, 0.67, 0.12)}${c(0.8, -0.02, 0.96, 0.12, 0.9, 0.32)}${c(1.03, 0.4, 1.02, 0.68, 0.87, 0.7)}${c(0.86, 0.92, 0.68, 0.96, 0.6, 0.85)}${c(0.52, 1.05, 0.34, 1.02, 0.31, 0.87)}${c(0.16, 0.96, 0.05, 0.8, 0.1, 0.6)}Z`, inset: round };
    }
    case "wedgeRectCallout": case "wedgeRoundRectCallout": case "wedgeEllipseCallout": {
      const tx = w / 2 + w * adj(1, -0.20833), ty = h / 2 + h * adj(2, 0.625);
      if (name === "wedgeEllipseCallout") {
        const a = Math.atan2((ty - h / 2) / h, (tx - w / 2) / w), p = (t: number): [number, number] => [w / 2 + (w / 2) * Math.cos(t), h / 2 + (h / 2) * Math.sin(t)];
        return { d: `M${at(tx, ty)}L${at(...p(a + 0.19))}A${n2(w / 2)} ${n2(h / 2)} 0 1 1 ${at(...p(a - 0.19))}Z`, inset: round };
      }
      const sideways = Math.abs(tx - w / 2) / w > Math.abs(ty - h / 2) / h, low = (v: number, size: number) => (v < size / 2 ? [size / 6, (size * 5) / 12] : [(size * 7) / 12, (size * 5) / 6]);
      const [p, q] = sideways ? low(ty, h) : low(tx, w);
      const base: [number, number][] = sideways ? (tx < 0 ? [[0, p], [0, q]] : [[w, p], [w, q]]) : ty < 0 ? [[p, 0], [q, 0]] : [[p, h], [q, h]];
      const r = name === "wedgeRoundRectCallout" ? adj(3, 0.16667) * m : 0;
      return { d: corners(w, h, [r, r, r, r]) + poly(base[0], [tx, ty], base[1]), inset: even(r * 0.29) };
    }
    case "flowChartDocument": return { d: `M0 0H${n2(w)}V${n2(h * 0.8)}C${at(w * 0.5, h * 0.8)} ${at(w * 0.5, h * 1.1)} ${at(0, h * 0.93)}Z`, inset: { l: 0, t: 0, r: 0, b: h * 0.2 } };
    case "flowChartPredefinedProcess": return { d: rect + line([w / 8, 0], [w / 8, h]) + line([(w * 7) / 8, 0], [(w * 7) / 8, h]), inset: { l: w / 8, t: 0, r: w / 8, b: 0 } };
    case "flowChartDelay": return { d: `M0 0H${n2(w / 2)}A${n2(w / 2)} ${n2(h / 2)} 0 0 1 ${at(w / 2, h)}H0Z` };
    case "leftBracket": case "rightBracket": case "bracketPair": case "leftBrace": case "rightBrace": case "bracePair": {
      const pair = name.endsWith("Pair"), brace = /[bB]race/.test(name);
      const span = pair ? Math.max(m * adj(0, brace ? 0.08333 : 0.16667) * (brace ? 2 : 1), 1) : w;
      const r = Math.min(h / (brace ? 4 : 2), pair ? span : m * adj(brace ? 1 : 0, 0.08333));
      const left = (x: number, dir: number) => {
        const X = (v: number) => x + dir * v;
        const s = dir > 0 ? 0 : 1;
        if (!brace) return `M${at(X(span), 0)}A${n2(span)} ${n2(r)} 0 0 ${s} ${at(X(0), r)}L${at(X(0), h - r)}A${n2(span)} ${n2(r)} 0 0 ${s} ${at(X(span), h)}`;
        const mid = h * (pair ? 0.5 : adj(2, 0.5)), half = span / 2;
        return `M${at(X(span), 0)}A${n2(half)} ${n2(r)} 0 0 ${s} ${at(X(half), r)}L${at(X(half), mid - r)}A${n2(half)} ${n2(r)} 0 0 ${1 - s} ${at(X(0), mid)}A${n2(half)} ${n2(r)} 0 0 ${1 - s} ${at(X(half), mid + r)}L${at(X(half), h - r)}A${n2(half)} ${n2(r)} 0 0 ${s} ${at(X(span), h)}`;
      };
      return { d: (pair || name.startsWith("left") ? left(0, 1) : "") + (pair || name.startsWith("right") ? left(w, -1) : ""), open: true };
    }
    case "line": case "straightConnector1": return { d: line([0, 0], [w, h]), open: true };
    case "bentConnector2": return { d: line([0, 0], [w, 0], [w, h]), open: true };
    case "bentConnector3": { const x = w * adj(1, 0.5); return { d: line([0, 0], [x, 0], [x, h], [w, h]), open: true }; }
    case "bentConnector4": { const x = w * adj(1, 0.5), y = h * adj(2, 0.5); return { d: line([0, 0], [x, 0], [x, y], [w, y], [w, h]), open: true }; }
    case "bentConnector5": { const x = w * adj(1, 0.5), y = h * adj(2, 0.5), x2 = w * adj(3, 0.5); return { d: line([0, 0], [x, 0], [x, y], [x2, y], [x2, h], [w, h]), open: true }; }
    case "curvedConnector2": return { d: `M0 0C${at(w / 2, 0)} ${at(w, h / 2)} ${at(w, h)}`, open: true };
    case "curvedConnector3": case "curvedConnector4": case "curvedConnector5": { const x = w * adj(1, 0.5); return { d: `M0 0C${at(x / 2, 0)} ${at(x, h / 4)} ${at(x, h / 2)}C${at(x, h * 0.75)} ${at((x + w) / 2, h)} ${at(w, h)}`, open: true }; }
    default:
      return null;
  }
}

/** Free drawings, including the small formula language their guides are written in. */
export function customOutline(geom: El, w: number, h: number): Outline {
  const E = 9525;
  const value = guides([...all(get(geom, "avLst"), "gd"), ...all(get(geom, "gdLst"), "gd")], w * E, h * E);
  const d = all(get(geom, "pathLst"), "path").map((path) => {
    const pw = num(path.attr.w) || w * E;
    const ph = num(path.attr.h) || h * E;
    const sx = pw ? w / pw : 0;
    const sy = ph ? h / ph : 0;
    let cx = 0;
    let cy = 0;
    const point = (e: El) => {
      cx = value(e.attr.x) * sx;
      cy = value(e.attr.y) * sy;
      return at(cx, cy);
    };
    return path.kids
      .map((c) => {
        if (c.name === "moveTo") return c.kids[0] ? "M" + point(c.kids[0]) : "";
        if (c.name === "lnTo") return c.kids[0] ? "L" + point(c.kids[0]) : "";
        if (c.name === "cubicBezTo") return "C" + c.kids.map(point).join(" ");
        if (c.name === "quadBezTo") return "Q" + c.kids.map(point).join(" ");
        if (c.name === "close") return "Z";
        if (c.name !== "arcTo") return "";
        const rx = value(c.attr.wR) * sx;
        const ry = value(c.attr.hR) * sy;
        let a = (value(c.attr.stAng) * Math.PI) / 108e5;
        const turn = (value(c.attr.swAng) * Math.PI) / 108e5;
        const ox = cx - rx * Math.cos(a);
        const oy = cy - ry * Math.sin(a);
        const parts = Math.abs(turn) > Math.PI * 1.99 ? [turn / 2, turn / 2] : [turn]; // SVG drops a full circle drawn in one arc
        return parts
          .map((t) => {
            a += t;
            cx = ox + rx * Math.cos(a);
            cy = oy + ry * Math.sin(a);
            return `A${n2(rx)} ${n2(ry)} 0 ${Math.abs(t) > Math.PI ? 1 : 0} ${t > 0 ? 1 : 0} ${at(cx, cy)}`;
          })
          .join("");
      })
      .join("");
  });
  const r = get(geom, "rect")?.attr;
  const inset = r && { l: value(r.l) / E, t: value(r.t) / E, r: w - value(r.r) / E, b: h - value(r.b) / E };
  return { d: d.join(""), inset: inset && Object.values(inset).every(Number.isFinite) ? inset : undefined };
}

function guides(list: El[], w: number, h: number): (name: string) => number {
  const v: Record<string, number> = { w, h, l: 0, t: 0, r: w, b: h, hc: w / 2, vc: h / 2, ss: Math.min(w, h), ls: Math.max(w, h), cd2: 108e5, cd4: 54e5, cd8: 27e5, "3cd4": 162e5, "3cd8": 81e5, "5cd8": 135e5, "7cd8": 189e5 };
  for (const k of [2, 3, 4, 5, 6, 8, 10, 12, 32]) Object.assign(v, { [`wd${k}`]: w / k, [`hd${k}`]: h / k, [`ssd${k}`]: Math.min(w, h) / k });
  const value = (s: string) => v[s] ?? num(s);
  const R = Math.PI / 108e5;
  for (const g of list) {
    if (!g.attr.fmla) continue;
    const [op, ...args] = g.attr.fmla.trim().split(/\s+/);
    const [a, b, c] = args.map(value);
    const formula: Record<string, () => number> = {
      val: () => a,
      "*/": () => (a * b) / (c || 1),
      "+-": () => a + b - c,
      "+/": () => (a + b) / (c || 1),
      "?:": () => (a > 0 ? b : c),
      abs: () => Math.abs(a),
      sqrt: () => Math.sqrt(a),
      max: () => Math.max(a, b),
      min: () => Math.min(a, b),
      pin: () => Math.max(a, Math.min(b, c)),
      sin: () => a * Math.sin(b * R),
      cos: () => a * Math.cos(b * R),
      tan: () => a * Math.tan(b * R),
      at2: () => Math.atan2(b, a) / R,
      mod: () => Math.hypot(a, b, c),
      cat2: () => a * Math.cos(Math.atan2(c, b)),
      sat2: () => a * Math.sin(Math.atan2(c, b)),
    };
    v[g.attr.name] = formula[op]?.() ?? 0;
  }
  return value;
}
