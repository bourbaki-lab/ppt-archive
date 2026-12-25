import { biggest, clearOf, match, officeRow, pageRow, STACK } from "../habits.ts";
import type { Box, Cell, Edge, ImageNode, Node, Paragraph, Seg, ShapeNode, Spoken, TableNode, TextNode, Tie } from "../types.ts";
import { withRoom } from "./chart.ts";
import { angle, runProps, type Theme } from "./paint.ts";
import { emu, esc, within } from "./xml.ts";

/** Things a node needs from the slide around it: ids, stored pictures, charts. */
export type Host = {
  theme: Theme;
  nextId(): number;
  /** Store a picture, return its relationship id. */
  picture(key: string): string | null;
  chart(node: Extract<Node, { k: "chart" }>): string;
  link(url: string): string;
  /** True once per slide, for the first heading: it becomes the slide's title. */
  takeTitle(): boolean;
};

/** The ids of the boxes that lines are tied to. */
type Ties = Map<string, { id: number; geom: ShapeNode["geom"] }>;
export function drawNode(n: Node, host: Host, ties: Ties = new Map(), assigned?: Map<Node, number>): string {
  switch (n.k) {
    case "shape":
      return n.wire ? connector(n, host, ties) : shape(n, host, assigned?.get(n));
    case "text":
      return textBox(n, host);
    case "table":
      return table(n, host);
    case "image":
      return picture(n, host.picture(n.src), n.crop, n.r, n.alpha, host);
    case "raster":
      return picture(n, host.picture(n.id), { l: 0, t: 0, r: 0, b: 0 }, 0, 1, host);
    case "chart": {
      const big = withRoom(n);
      return frame(big, `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${host.chart(big)}"/></a:graphicData>`, host);
    }
    case "group": {
      const leaves = (list: Node[]): Exclude<Node, { k: "group" }>[] => list.flatMap((k) => (k.k === "group" ? leaves(k.kids) : [k]));
      const allLeaves = leaves(n.kids);
      if (!allLeaves.length) return "";
      const x = Math.min(...allLeaves.map((k) => k.x));
      const y = Math.min(...allLeaves.map((k) => k.y));
      // Lines lie below their boxes and come first, so each direct box gets a unique id now.
      const own: Ties = new Map();
      const ids = new Map<Node, number>();
      for (const k of n.kids) {
        if (k.k === "shape" && !k.wire && k.key) {
          const nid = host.nextId();
          ids.set(k, nid);
          if (!own.has(k.key)) own.set(k.key, { id: nid, geom: k.geom });
        }
      }
      const size = `x="${emu(x)}" y="${emu(y)}"`;
      const ext = `cx="${Math.max(0, emu(Math.max(...allLeaves.map((k) => k.x + k.w)) - x))}" cy="${Math.max(0, emu(Math.max(...allLeaves.map((k) => k.y + k.h)) - y))}"`;
      return (
        `<p:grpSp><p:nvGrpSpPr>${named(n, host)}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
        `<p:grpSpPr><a:xfrm><a:off ${size}/><a:ext ${ext}/><a:chOff ${size}/><a:chExt ${ext}/></a:xfrm></p:grpSpPr>${n.kids.map((k) => drawNode(k, host, own, ids)).join("")}</p:grpSp>`
      );
    }
  }
}

type Named = Spoken & { name: string };
/** PowerPoint's own mark for "decorative": screen readers and the accessibility check pass over it. */
const DECOR = '<a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>';
const named = ({ name, alt, decor }: Named, host: Host, id = host.nextId()) => `<p:cNvPr id="${id}" name="${esc(name || "개체")}"${alt ? ` descr="${esc(alt)}"` : ""}${decor ? `>${DECOR}</p:cNvPr>` : "/>"}`;
const xfrm = (b: Box, tag = "a:xfrm") =>
  `<${tag}${Math.abs(b.rot) > 0.01 ? ` rot="${angle(b.rot)}"` : ""}><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${Math.max(0, emu(b.w))}" cy="${Math.max(0, emu(b.h))}"/></${tag}>`;
const preset = (name: string, adjust?: number) =>
  `<a:prstGeom prst="${name}"><a:avLst>${adjust === undefined || !Number.isFinite(adjust) ? "" : `<a:gd name="adj" fmla="val ${Math.round(adjust * 1e5)}"/>`}</a:avLst></a:prstGeom>`;
const rounded = (r: number, b: Box) => {
  const side = Math.min(b.w, b.h);
  return preset("roundRect", side > 0 ? Math.min(0.5, Math.max(0, r / side)) : 0);
};
const frame = (b: Box & Named, data: string, host: Host) =>
  `<p:graphicFrame><p:nvGraphicFramePr>${named(b, host)}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xfrm({ ...b, rot: 0 }, "p:xfrm")}<a:graphic>${data}</a:graphic></p:graphicFrame>`;

function freeform(b: Box, pts: Seg[]): string {
  const at = (x: number, y: number) => `<a:pt x="${emu(x - b.x)}" y="${emu(y - b.y)}"/>`;
  const steps = pts.map((p) => {
    if (p[0] === "M") return `<a:moveTo>${at(p[1], p[2])}</a:moveTo>`;
    if (p[0] === "L") return `<a:lnTo>${at(p[1], p[2])}</a:lnTo>`;
    if (p[0] === "C") return `<a:cubicBezTo>${at(p[1], p[2])}${at(p[3], p[4])}${at(p[5], p[6])}</a:cubicBezTo>`;
    return "<a:close/>";
  });
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${Math.max(1, emu(b.w))}" h="${Math.max(1, emu(b.h))}">${steps.join("")}</a:path></a:pathLst></a:custGeom>`;
}

function shape(n: ShapeNode & Spoken, host: Host, id?: number): string {
  const { theme } = host;
  const side = Math.min(n.w, n.h);
  const geometry = n.geom === "path" ? freeform(n, n.pts ?? []) : n.geom === "roundRect" ? rounded(n.r ?? 0, n) : preset(n.geom, n.slant === undefined ? undefined : side > 0 ? Math.max(0, n.slant / side) : 0);
  const t = n.text;
  const set = t && settle(t.paras);
  const words = set
    ? `<p:txBody><a:bodyPr wrap="none" ${insets(lift(t.pad, set.low[t.anchor], t.anchor))} anchor="${t.anchor}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphs(set.paras, host)}</p:txBody>`
    : "";
  return `<p:sp><p:nvSpPr>${named(n, host, id)}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(n)}${geometry}${theme.fill(n.fill)}${theme.line(n.line)}${theme.shadow(n.shadow)}</p:spPr>${words}</p:sp>`;
}

/** Where a line meets a shape, as PowerPoint numbers the places. */
const SITES = { top: 0, left: 1, bottom: 2, right: 3 };
/** A line that stays tied to two boxes: move one in PowerPoint and the line follows. */
function connector(n: ShapeNode & Spoken, host: Host, ties: Ties): string {
  const { form, flat, from, to } = n.wire!;
  const pts = n.pts ?? [];
  if (pts.length < 2) return "";
  const ends = pts.map((p) => p.slice(-2) as [number, number]);
  const [[x1, y1], [x2, y2]] = [ends[0], ends.at(-1)!];
  // Such a shape is told lying on its side when it sets out up or down: "along" is the way it sets out.
  const [along, across] = flat ? [x2 - x1, y2 - y1] : [y2 - y1, x2 - x1];
  // Turns are told as shares of the size, so a detour between two ends at one height still needs a height.
  const least = (v: number) => (Math.abs(v) < 0.25 ? 0.25 : v);
  const [w, h] = [Math.abs(least(along)), Math.abs(form === "bentConnector5" ? least(across) : across)];
  const [back, over] = [least(along) < 0, least(across) < 0];
  const part = (at: number, k: 0 | 1) => (at - ends[0][k]) / least(k === (flat ? 0 : 1) ? along : across);
  const [a, c] = flat ? ([0, 1] as const) : ([1, 0] as const);
  const turns = form === "bentConnector5" && ends.length >= 4 ? [part(ends[1][a], a), part(ends[2][c], c), part(ends[3][a], a)] : form.endsWith("3") ? [ends.length > 2 ? part(ends[1][a], a) : 0.5] : [];
  const box: Box = { x: (x1 + x2) / 2 - w / 2, y: (y1 + y2) / 2 - h / 2, w, h, rot: 0 };
  let flip = "";
  if (form === "straightConnector1") {
    Object.assign(box, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) });
    flip = (x2 < x1 ? ' flipH="1"' : "") + (y2 < y1 ? ' flipV="1"' : "");
  } else if (flat) {
    if (back && over) box.rot = 180;
    else flip = (back ? ' flipH="1"' : "") + (over ? ' flipV="1"' : "");
  } else {
    if (back) [box.rot, flip] = over ? [90, ' flipH="1"'] : [270, ""];
    else [box.rot, flip] = over ? [90, ""] : [270, ' flipH="1"'];
  }
  const site = (tag: string, tie: Tie) => {
    const home = ties.get(tie.key);
    return home && home.geom !== "path" ? `<a:${tag} id="${home.id}" idx="${SITES[tie.side] * (home.geom === "ellipse" ? 2 : 1)}"/>` : "";
  };
  const guides = turns.map((v, i) => `<a:gd name="adj${i + 1}" fmla="val ${Math.round(v * 1e5)}"/>`).join("");
  return (
    `<p:cxnSp><p:nvCxnSpPr>${named(n, host)}<p:cNvCxnSpPr>${site("stCxn", from)}${site("endCxn", to)}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>` +
    `<p:spPr>${xfrm(box).replace("<a:xfrm", "<a:xfrm" + flip)}<a:prstGeom prst="${form}"><a:avLst>${guides}</a:avLst></a:prstGeom>${host.theme.line(n.line)}</p:spPr></p:cxnSp>`
  );
}

/** The paragraphs as PowerPoint has to be told, and how far below their place it would still put them. */
function settle(paras: Paragraph[]): { paras: Paragraph[]; low: { t: number; ctr: number; b: number } } {
  if (!paras.length || paras.some((p) => !p.seat || !p.lines.flat().length)) return { paras, low: { t: 0, ctr: 0, b: 0 } };
  const lineHeights = paras.map((p) => clearOf(p.lineHeight, biggest(p.lines).size));
  const page = paras.map((p) => pageRow(p.before, p.lineHeight, p.lines.length, p.seat!.level));
  const office = paras.map((p, i) => officeRow(p.before, lineHeights[i], p.lines.length, biggest(p.lines).size, p.seat!.foot, p.seat!.mid));
  const { gaps, low } = match(page, office);
  return { paras: paras.map((p, i) => ({ ...p, before: gaps[i], lineHeight: lineHeights[i] })), low };
}
type Pad = { l: number; t: number; r: number; b: number };
/** Room above and below that lifts the words by `up`. Taking room away comes first, so that nothing has to grow. */
function lift(pad: Pad, up: number, anchor: "t" | "ctr" | "b"): Pad {
  if (anchor === "t") return { ...pad, t: Math.max(0, pad.t - up) };
  if (anchor === "b") return { ...pad, b: Math.max(0, pad.b + up) };
  const [near, far] = up > 0 ? (["t", "b"] as const) : (["b", "t"] as const);
  const less = Math.min(pad[near], Math.abs(up) * 2);
  return { ...pad, [near]: pad[near] - less, [far]: pad[far] + Math.abs(up) * 2 - less };
}

const insets = (p: Pad) => `lIns="${emu(p.l)}" tIns="${emu(p.t)}" rIns="${emu(p.r)}" bIns="${emu(p.b)}"`;
const COUNTERS: [RegExp, string][] = [[/^lower-(alpha|latin)/, "alphaLcPeriod"], [/^upper-(alpha|latin)/, "alphaUcPeriod"], [/^lower-roman/, "romanLcPeriod"], [/^upper-roman/, "romanUcPeriod"]];

function paragraphs(paras: Paragraph[], host: Host, forced?: string): string {
  let first = 0; // the number this run of numbered items started from
  return paras
    .map((p, i) => {
      const { bullet: b } = p;
      const before = paras[i - 1]?.bullet;
      if (b?.number !== undefined && !(before?.number === b.number - 1 && before.mark === b.mark)) first = b.number;
      const mark = !b
        ? "<a:buNone/>"
        : `<a:buClr>${host.theme.color(b.color)}</a:buClr>` +
          (b.number === undefined ? `<a:buFont typeface="${esc(p.lines[0]?.[0]?.ea ?? "맑은 고딕")}"/><a:buChar char="${esc(b.mark)}"/>` : `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="${COUNTERS.find(([re]) => re.test(b.mark))?.[1] ?? "arabicPeriod"}"${first > 1 ? ` startAt="${within(1, 32767, first)}"` : ""}/>`);
      const shift = b ? -b.indent : (p.indent ?? 0);
      const shiftEmu = within(-51_206_400, 51_206_400, emu(shift));
      const margin = `${shiftEmu < 0 ? ` marL="${within(0, 51_206_400, -shiftEmu)}"` : ""}${shiftEmu ? ` indent="${shiftEmu}"` : ""}`;
      const runs = p.lines.map((line) => line.map((r) => `<a:r>${runProps(r, host.theme, "a:rPr", r.link && host.link(r.link))}<a:t>${esc(r.t)}</a:t></a:r>`).join(""));
      return `<a:p><a:pPr${margin} algn="${forced ?? p.align}"><a:lnSpc><a:spcPts val="${within(0, 158400, p.lineHeight * 75)}"/></a:lnSpc><a:spcBef><a:spcPts val="${within(0, 158400, p.before * 75)}"/></a:spcBef>${mark}</a:pPr>${runs.join("<a:br/>")}</a:p>`;
    })
    .join("");
}

function textBox(n: TextNode & Spoken, host: Host): string {
  if (!n.paras.length) return "";
  const title = n.heading && host.takeTitle();
  const { align } = n.paras[0];
  // Fonts differ a little between machines. Spare room goes to the side the text does not lean on.
  const turned = Math.abs(n.rot) > 0.01;
  const several = n.paras.length > 1 || n.paras[0].lines.length > 1;
  const box = { ...n };
  let forced: string | undefined;
  const set = settle(n.paras);
  const t = (n.rot * Math.PI) / 180;
  box.x += set.low.t * Math.sin(t);
  box.y -= set.low.t * Math.cos(t);
  if (n.vertical) {
    const spare = Math.max(6, n.h * 0.08);
    box.h += spare * 2;
    box.y -= align === "l" ? 0 : align === "r" ? spare * 2 : spare;
  } else if (!turned) {
    const spare = Math.max(6, n.w * 0.08);
    box.w += spare * 2;
    box.x -= align === "l" ? 0 : align === "r" ? spare * 2 : spare;
  } else if (!several) {
    // A turned box pivots on its centre, so it may only grow evenly.
    const spare = Math.max(6, n.w * 0.08);
    box.w += spare * 2;
    box.x -= spare;
    forced = "ctr";
  }
  const upright = n.vertical === "upright" && n.paras.some((p) => p.lines.flat().some((r) => /[A-Za-z0-9]/.test(r.t)));
  const paras = upright ? set.paras.map((p) => ({ ...p, lines: p.lines.map((l) => l.map((r) => ({ ...r, spacing: r.spacing - r.size * STACK }))) })) : set.paras;
  const direction = n.vertical ? ` vert="${upright ? "wordArtVertRtl" : "eaVert"}"` : "";
  return (
    `<p:sp><p:nvSpPr>${named({ ...n, name: title ? "제목" : n.name || "글" }, host)}<p:cNvSpPr txBox="1"/><p:nvPr>${title ? '<p:ph type="title"/>' : ""}</p:nvPr></p:nvSpPr>` +
    `<p:spPr>${xfrm(box)}${preset("rect")}<a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr${direction} wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphs(paras, host, forced)}</p:txBody></p:sp>`
  );
}

function picture(b: Box & Named, rel: string | null, crop: ImageNode["crop"], radius: number, alpha: number, host: Host): string {
  if (!rel || b.w <= 0 || b.h <= 0) return "";
  const cut = Object.entries(crop).filter(([, v]) => Number.isFinite(v) && v > 0.0005 && v < 1).map(([side, v]) => ` ${side}="${Math.round(v * 1e5)}"`).join("");
  const shapeOf = !radius ? preset("rect") : radius > Math.min(b.w, b.h) / 2 - 0.6 && Math.abs(b.w - b.h) < 1 ? preset("ellipse") : rounded(radius, b);
  return `<p:pic><p:nvPicPr>${named(b, host)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rel}"${alpha < 0.996 ? `><a:alphaModFix amt="${within(0, 100_000, alpha * 1e5)}"/></a:blip>` : "/>"}${cut ? `<a:srcRect${cut}/>` : ""}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(b)}${shapeOf}</p:spPr></p:pic>`;
}

function table(n: TableNode & Spoken, host: Host): string {
  if (!n.rowH.length || !n.colW.length) return "";
  const { theme } = host;
  const maxR = n.rowH.length;
  const maxC = n.colW.length;
  const grid: (Cell | null)[][] = n.rowH.map(() => n.colW.map(() => null));
  for (const c of n.cells) {
    if (c.row < 0 || c.col < 0 || c.row >= maxR || c.col >= maxC) continue;
    const endR = Math.min(maxR, c.row + Math.max(1, c.rows));
    const endC = Math.min(maxC, c.col + Math.max(1, c.cols));
    for (let r = c.row; r < endR; r++) for (let k = c.col; k < endC; k++) grid[r][k] = c;
  }
  const edge = (side: "L" | "R" | "T" | "B", e: Edge) =>
    theme.line(e ? { solid: e.c, w: e.w, dash: e.dash ? [e.w * 3, e.w * 2] : null } : null, `a:ln${side}`);
  // Neighbouring cells share one line. PowerPoint draws whichever came last, so both must say the same.
  const heavier = (a: Edge | undefined, b: Edge | undefined): Edge => (!b ? a ?? null : !a || b.w > a.w ? b : a);
  const rows = grid.map((row, r) => {
    const cells = row.map((c, k) => {
      if (!c) return "<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr/></a:p></a:txBody><a:tcPr/></a:tc>";
      const first = c.row === r && c.col === k;
      const cols = Math.min(c.cols, maxC - c.col);
      const rspan = Math.min(c.rows, maxR - c.row);
      const span = (cols > 1 && k === c.col ? ` gridSpan="${cols}"` : "") + (rspan > 1 && r === c.row ? ` rowSpan="${rspan}"` : "") + (k > c.col ? ' hMerge="1"' : "") + (r > c.row ? ' vMerge="1"' : "");
      const set = c.para && settle([c.para]);
      const text = !first
        ? '<a:p><a:endParaRPr lang="ko-KR" sz="100"/></a:p>'
        : set
          ? paragraphs(set.paras, host)
          : c.blank
            ? `<a:p><a:pPr algn="${c.blank.align}"/>${runProps(c.blank.run, theme, "a:endParaRPr")}</a:p>`
            : '<a:p><a:endParaRPr lang="ko-KR" sz="100"/></a:p>';
      const at = (rr: number, kk: number) => (grid[rr]?.[kk] === c ? undefined : grid[rr]?.[kk]);
      const { l, t, r: right, b } = set ? lift(c.pad, set.low[c.anchor], c.anchor) : c.pad;
      const pad = Object.entries({ marL: l, marR: right, marT: t, marB: b }).map(([a, v]) => ` ${a}="${Math.max(0, emu(v))}"`).join("");
      return (
        `<a:tc${span}><a:txBody><a:bodyPr/><a:lstStyle/>${text}</a:txBody><a:tcPr${pad} anchor="${c.anchor}">` +
        edge("L", k > c.col ? null : heavier(at(r, k - 1)?.borders.r, c.borders.l)) +
        edge("R", k + 1 < c.col + cols ? null : heavier(c.borders.r, at(r, k + 1)?.borders.l)) +
        edge("T", r > c.row ? null : heavier(at(r - 1, k)?.borders.b, c.borders.t)) +
        edge("B", r + 1 < c.row + rspan ? null : heavier(c.borders.b, at(r + 1, k)?.borders.t)) +
        `${theme.fill(c.fill)}</a:tcPr></a:tc>`
      );
    });
    return `<a:tr h="${emu(n.rowH[r])}">${cells.join("")}</a:tr>`;
  });
  const cols = n.colW.map((w) => `<a:gridCol w="${emu(w)}"/>`).join("");
  return frame({ ...n, name: n.name === "table" ? "표" : n.name }, `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${cols}</a:tblGrid>${rows.join("")}</a:tbl></a:graphicData>`, host);
}
