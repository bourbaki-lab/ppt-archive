import type { Paragraph, ShapeNode, TextNode } from "../types.ts";

/** PowerPoint keeps words this far away from the edges of a shape by itself. */
function insetOf(b: ShapeNode): { l: number; t: number; r: number; b: number } {
  const even = (x: number, y: number) => ({ l: x, t: y, r: x, b: y });
  const share = 1 - Math.SQRT1_2;
  const slant = b.slant ?? 0;
  switch (b.geom) {
    case "ellipse": return even((b.w / 2) * share, (b.h / 2) * share);
    case "roundRect": return even((b.r ?? 0) * share, (b.r ?? 0) * share);
    case "diamond": return even(b.w / 4, b.h / 4);
    case "chevron": return even(slant, 0);
    case "homePlate": return { l: 0, t: 0, r: slant / 2, b: 0 };
    case "trapezoid": return { l: (slant * 2) / 3, t: (b.h * slant * 2) / 3 / b.w, r: (slant * 2) / 3, b: 0 };
    default: return even(0, 0);
  }
}

/**
 * A box with nothing but words inside becomes one object, the way people draw it in PowerPoint. Returns false, and
 * leaves the box alone, when PowerPoint would put the words somewhere else. `middle`: only words in the middle.
 */
export function join(box: ShapeNode, inner: TextNode[], middle = false): boolean {
  if ((box.geom === "path" && !box.key) || box.text || !inner.length || inner.length > 6) return false;
  if (inner.some((n) => n.k !== "text" || n.heading || n.vertical || Math.abs(n.rot - box.rot) > 0.01)) return false;
  if (Math.abs(box.rot) > 0.01 && inner.length > 1) return false;
  const slack = 2;
  const centre = (n: { x: number; w: number }) => n.x + n.w / 2;
  const paras: Paragraph[] = [];
  let aligned: string | null = null;
  let edge = 0;
  for (const [i, n] of inner.entries()) {
    if (n.x < box.x - slack || n.x + n.w > box.x + box.w + slack || n.y < box.y - slack || n.y + n.h > box.y + box.h + slack) return false;
    const above = inner[i - 1];
    if (above && n.y - above.y - above.h < -1) return false;
    for (const [j, p] of n.paras.entries()) {
      // A single line that sits in the middle of its box was centred by the layout, whatever text-align says.
      const central = p.align === "ctr" || (p.align === "l" && p.lines.length === 1 && n.paras.length === 1 && !p.bullet && Math.abs(centre(n) - centre(box)) < 1.5 && n.x - box.x > 3);
      const align = central ? "ctr" : p.align;
      const at = align === "ctr" ? centre(n) : align === "r" ? n.x + n.w : n.x;
      if (aligned !== null && (align !== aligned || Math.abs(at - edge) > 1.5)) return false;
      [aligned, edge] = [align, at];
      paras.push({ ...p, align, before: j ? p.before : above ? Math.max(0, n.y - above.y - above.h) : 0 });
    }
  }
  const own = insetOf(box);
  const last = inner.at(-1)!;
  const [top, bottom] = [inner[0].y - box.y - own.t, box.y + box.h - last.y - last.h - own.b];
  const pad = { l: 0, t: 0, r: 0, b: 0 };
  const off = aligned === "ctr" ? 2 * edge - (2 * box.x + box.w + own.l - own.r) : 0;
  if (aligned === "l") pad.l = edge - box.x - own.l;
  else if (aligned === "r") pad.r = box.x + box.w - edge - own.r;
  else if (Math.abs(off) > 3) pad[off > 0 ? "l" : "r"] = Math.abs(off);
  const anchor = Math.abs(top + own.t - bottom - own.b) < 3 ? "ctr" : "t";
  if (anchor === "t") pad.t = top;
  else if (Math.abs(top - bottom) > 0.5) pad[top > bottom ? "t" : "b"] = Math.abs(top - bottom);
  if (Object.values(pad).some((v) => v < -1) || (middle && (aligned !== "ctr" || anchor !== "ctr" || Math.abs(off) > 3))) return false;
  for (const side of ["l", "t", "r", "b"] as const) pad[side] = Math.max(0, pad[side]);
  box.text = { paras, pad, anchor };
  box.name = inner[0].name || box.name;
  return true;
}
