import { drawChart } from "../chart/svg.ts";
import { guessStands, THIN, TIPS, type Stands, type Voice } from "../habits.ts";
import { deckHtml } from "../shell.ts";
import { readChart, seatOf, type ReadChart } from "./chart.ts";
import { css, fromHex, readColor, toHex, type RGBA } from "./color.ts";
import { customOutline, presetOutline } from "./geometry.ts";
import { Package, type Links } from "./package.ts";
import { plainText, renderText, round, type TextWorld } from "./text.ts";
import { all, escapeHtml, get, num, off, on, rel, share, type El, type Maybe } from "./xml.ts";

export type Converted = {
  html: string;
  slides: number;
  /** what could not be carried over, with how often */
  missing: Map<string, number>;
  size: { w: number; h: number };
  /** the fonts whose height in a line decides where words go */
  voices: Map<string, Voice>;
};

const FILLS = ["noFill", "solidFill", "gradFill", "blipFill", "pattFill", "grpFill"];
const fillIn = (el: Maybe) => el?.kids.find((k) => FILLS.includes(k.name));
const PICTURES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", bmp: "image/bmp" };

/** Where a shape tree sits: maps EMU to deck pixels, and mirrors inside flipped groups. */
type Space = { ox: number; oy: number; sx: number; sy: number; w: number; h: number; flipX: boolean; flipY: boolean };
type Level = "slide" | "layout" | "master";
type Paint = { css: string; svg: string; defs: string; first: RGBA | null } | null;

/** .pptx bytes -> one self-contained HTML deck. Words stay words, shapes become SVG or boxes, charts keep their numbers. */
/**
 * `stands`: measured by a browser for the voices of an earlier go. Without them a table of common fonts has to do.
 * `aside`: takes a picture and gives its address, for whoever does not want them all inside the deck.
 */
export function pptxToDeck(bytes: Buffer, title: string, stands = new Map<string, Stands>(), aside?: (type: string, data: Buffer) => string): Converted {
  const pkg = new Package(bytes);
  const main = pkg.linkOf("", "officeDocument") ?? pkg.names().find((n) => /(^|\/)presentation\.xml$/.test(n));
  const pres = main ? pkg.xml(main) : undefined;
  if (!main || !pres) throw new Error("파워포인트 파일이 아닙니다(presentation.xml이 없습니다).");
  const size = get(pres, "sldSz")?.attr ?? {};
  const W0 = num(size.cx, 12192000) / 9525;
  const H0 = num(size.cy, 6858000) / 9525;
  const k = 720 / Math.min(W0, H0);
  const page = { w: Math.round(W0 * k), h: Math.round(H0 * k) };
  const missing = new Map<string, number>();
  const miss = (what: string) => void missing.set(what, (missing.get(what) ?? 0) + 1);
  const links = pkg.links(main);
  const voices = new Map<string, Voice>();
  let uid = 0;

  const slides = all(get(pres, "sldIdLst"), "sldId")
    .map((s) => links.get(rel(s, "id") ?? "")?.path)
    .filter((p): p is string => !!p && !!pkg.xml(p));
  const sections = slides.map((path, i) => slide(path, i + 1));
  const { rules, html } = shareStyles(sections.join("\n"));
  const css0 = `.o,.b,.o>svg,.bg{position:absolute}.o>svg{left:0;top:0;overflow:visible}.b{inset:0}.bg{inset:0;width:100%;height:100%}
.t{position:absolute;inset:0;display:flex;flex-direction:column}.bu{display:inline-block;text-indent:0;white-space:pre}.x *{line-height:0}
.clip{position:absolute;inset:0;overflow:hidden}.clip img{position:absolute;max-width:none}
.o table{border-collapse:collapse;table-layout:fixed;width:100%}.o td{padding:0;vertical-align:top;height:inherit}.o td .t{position:static;height:100%}
.o a{color:inherit}.chart{position:absolute;margin:0}.chart-name{position:absolute;left:0;right:0;top:0;text-align:center}
.lost{position:absolute;inset:0;display:grid;place-items:center;border:2px dashed #9a9a9a;color:#777;font:16px sans-serif}
.nums{width:100%;font-size:17px;line-height:1.5}.nums th,.nums td{border-bottom:1px solid rgba(128,128,128,.4);padding:3px 8px;text-align:right}.nums th:first-child{text-align:left}`;
  return { html: deckHtml({ title: escapeHtml(title), size: page, css: css0 + "\n" + rules, body: html }), slides: slides.length, missing, size: page, voices };

  function slide(path: string, no: number): string {
    const S = pkg.xml(path)!;
    const layoutPath = pkg.linkOf(path, "slideLayout");
    const layout = layoutPath ? pkg.xml(layoutPath) : undefined;
    const masterPath = layoutPath && pkg.linkOf(layoutPath, "slideMaster");
    const master = masterPath ? pkg.xml(masterPath) : undefined;
    const themePath = (masterPath && pkg.linkOf(masterPath, "theme")) || pkg.linkOf(main!, "theme");
    const theme = get(themePath ? pkg.xml(themePath) : undefined, "themeElements");
    const map = { ...get(master, "clrMap")?.attr, ...get(layout, "clrMapOvr", "overrideClrMapping")?.attr, ...get(S, "clrMapOvr", "overrideClrMapping")?.attr };
    const formats = get(theme, "fmtScheme");
    const fontScheme = get(theme, "fontScheme");

    // ---- colours, fills, fonts --------------------------------------------------------------
    const scheme = (name: string): string => {
      const c = get(theme, "clrScheme", map[name] ?? name)?.kids[0] ?? get(theme, "clrScheme", name)?.kids[0];
      if (c) {
        const parsed = readColor(c, () => "000000");
        if (parsed) return toHex(parsed);
      }
      return { bg1: "FFFFFF", lt1: "FFFFFF" }[name] ?? "000000";
    };
    const color = (el: Maybe, holder?: RGBA) => readColor(el, scheme, holder);
    const face = (typeface: string | undefined, script: "latin" | "ea"): string => {
      if (!typeface) return script === "ea" ? hangul("mn") : "";
      const m = typeface.match(/^\+(mj|mn)-(lt|ea|cs)$/);
      if (!m) return typeface;
      const font = get(fontScheme, m[1] === "mj" ? "majorFont" : "minorFont");
      return get(font, m[2] === "lt" ? "latin" : "ea")?.attr.typeface || (m[2] === "ea" ? hangul(m[1]) : "");
    };
    const hangul = (kind: string) => all(get(fontScheme, kind === "mj" ? "majorFont" : "minorFont"), "font").find((f) => f.attr.script === "Hang")?.attr.typeface ?? "";

    const pictureUri = (id: string | undefined, from: Links): string | null => {
      const link = id ? from.get(id) : undefined;
      const data = link && !link.external ? pkg.bytes(link.path) : undefined;
      const kind = link?.path.split(".").pop()!.toLowerCase() ?? "";
      if (!data) return miss(link?.external ? "파일 밖에 있는 그림" : "빠진 그림"), null;
      if (!PICTURES[kind]) return miss(`${kind.toUpperCase()} 그림`), null;
      return aside ? aside(PICTURES[kind], data) : `data:${PICTURES[kind]};base64,${data.toString("base64")}`;
    };
    /** Recolouring stored next to a picture: opacity, grey, duotone. */
    const pictureEffects = (blip: Maybe, holder?: RGBA): string => {
      const css: string[] = [];
      const fade = get(blip, "alphaModFix");
      if (fade) css.push(`opacity:${share(fade.attr.amt, 1)}`);
      const two = get(blip, "duotone")?.kids.map((c) => color(c, holder)).filter((c): c is RGBA => !!c);
      if (two?.length === 2) {
        const [a, b] = two;
        const row = (p: number, q: number) => [0.2126, 0.7152, 0.0722].map((l) => round((l * (q - p)) / 255, 4)).join(" ") + ` 0 ${round(p / 255, 4)}`;
        const id = `duo${++uid}`;
        extraDefs.push(`<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix values="${row(a.r, b.r)} ${row(a.g, b.g)} ${row(a.b, b.b)} 0 0 0 1 0"/></filter>`);
        css.push(`filter:url(#${id})`);
      } else if (get(blip, "grayscl")) css.push("filter:grayscale(1)");
      const lum = get(blip, "lum");
      if (lum && !two?.length) css.push(`filter:brightness(${1 + share(lum.attr.bright)}) contrast(${1 + share(lum.attr.contrast)})`);
      return css.join(";");
    };
    const extraDefs: string[] = [];

    const paint = (fill: Maybe, from: Links, holder?: RGBA, box?: { w: number; h: number }): Paint => {
      if (!fill || fill.name === "noFill" || fill.name === "grpFill") return null;
      if (fill.name === "solidFill") {
        const c = color(fill.kids[0], holder);
        return c && { css: css(c), svg: css(c), defs: "", first: c };
      }
      const id = `f${++uid}`;
      if (fill.name === "gradFill") {
        const stops = all(get(fill, "gsLst"), "gs").map((g) => ({ at: share(g.attr.pos), c: color(g.kids[0], holder) ?? fromHex("FFFFFF") })).sort((a, b) => a.at - b.at);
        if (!stops.length) return null;
        const list = stops.map((s) => `${css(s.c)} ${round(s.at * 100)}%`).join(",");
        const marks = stops.map((s) => `<stop offset="${round(s.at * 100)}%" stop-color="#${toHex(s.c)}"${s.c.a < 0.999 ? ` stop-opacity="${round(s.c.a, 3)}"` : ""}/>`).join("");
        const middle = stops[Math.floor(stops.length / 2)].c;
        if (get(fill, "path")) {
          const to = get(fill, "path", "fillToRect")?.attr ?? {};
          const cx = (share(to.l, 0) + 1 - share(to.r, 0)) / 2;
          const cy = (share(to.t, 0) + 1 - share(to.b, 0)) / 2;
          const { w, h } = box ?? { w: 1, h: 1 };
          const at = `${round(cx * 100)}% ${round(cy * 100)}%`;
          // PowerPoint's "circle" is a true circle that ends at the farthest corner; its other shapes follow the box.
          const round0 = get(fill, "path")!.attr.path === "circle";
          const reach = round0 ? Math.hypot(Math.max(cx, 1 - cx) * w, Math.max(cy, 1 - cy) * h) : Math.max(cx, 1 - cx, cy, 1 - cy);
          const units = round0 ? ` gradientUnits="userSpaceOnUse" cx="${round(cx * w)}" cy="${round(cy * h)}" r="${round(reach)}"` : ` cx="${round(cx, 3)}" cy="${round(cy, 3)}" r="${round(reach, 3)}"`;
          return { css: `radial-gradient(${round0 ? "circle farthest-corner" : "ellipse farthest-side"} at ${at},${list})`, svg: `url(#${id})`, defs: `<radialGradient id="${id}"${units}>${marks}</radialGradient>`, first: middle };
        }
        const deg = num(get(fill, "lin")?.attr.ang) / 60000;
        const { w, h } = box ?? { w: 1, h: 1 };
        // Same geometry as a CSS gradient: the line is long enough to reach the corners.
        const t = (deg * Math.PI) / 180;
        const half = (Math.abs(w * Math.cos(t)) + Math.abs(h * Math.sin(t))) / 2;
        const [dx, dy] = [Math.cos(t) * half, Math.sin(t) * half];
        return {
          css: `linear-gradient(${round(deg + 90)}deg,${list})`,
          svg: `url(#${id})`,
          defs: `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${round(w / 2 - dx)}" y1="${round(h / 2 - dy)}" x2="${round(w / 2 + dx)}" y2="${round(h / 2 + dy)}">${marks}</linearGradient>`,
          first: middle,
        };
      }
      if (fill.name === "blipFill") {
        const blip = get(fill, "blip");
        const uri = pictureUri(rel(blip, "embed") ?? rel(blip, "link"), from);
        if (!uri) return null;
        const look = pictureEffects(blip, holder);
        const crop = get(fill, "srcRect")?.attr ?? {};
        const [l, t, r, b] = ["l", "t", "r", "b"].map((s) => share(crop[s]));
        const [dx, dy] = [Math.max(0.01, 1 - l - r), Math.max(0.01, 1 - t - b)];
        const pos = `x="${round(-l / dx, 4)}" y="${round(-t / dy, 4)}" width="${round(1 / dx, 4)}" height="${round(1 / dy, 4)}"`;
        if (get(fill, "tile")) return { css: `url(${uri})`, svg: `url(#${id})`, defs: `<pattern id="${id}" width="96" height="96" patternUnits="userSpaceOnUse"><image href="${uri}" width="96" height="96" preserveAspectRatio="none"${look ? ` style="${look}"` : ""}/></pattern>`, first: null };
        return { css: "", svg: `url(#${id})`, defs: `<pattern id="${id}" width="1" height="1" patternContentUnits="objectBoundingBox"><image href="${uri}" ${pos} preserveAspectRatio="none"${look ? ` style="${look}"` : ""}/></pattern>`, first: null };
      }
      const [fg, bg] = [color(get(fill, "fgClr")?.kids[0], holder) ?? fromHex("000000"), color(get(fill, "bgClr")?.kids[0], holder) ?? fromHex("FFFFFF")];
      const lined = /Diag|Vert|Horz|Grid|Cross|Trellis/.test(fill.attr.prst ?? "");
      const heavy = /^(dk|wd)/.test(fill.attr.prst ?? "") ? 3 : 1.2;
      const turn = /Up/.test(fill.attr.prst ?? "") ? -45 : /Dn|Down/.test(fill.attr.prst ?? "") ? 45 : /Vert/.test(fill.attr.prst ?? "") ? 0 : 90;
      const mark = lined ? `<rect width="${heavy}" height="8" fill="${css(fg)}"/>${/Grid|Cross|Trellis/.test(fill.attr.prst) ? `<rect width="8" height="${heavy}" fill="${css(fg)}"/>` : ""}` : `<circle cx="4" cy="4" r="${Math.sqrt((num((fill.attr.prst ?? "").replace(/\D/g, ""), 20) / 100) * 20)}" fill="${css(fg)}"/>`;
      return { css: "", svg: `url(#${id})`, defs: `<pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(${turn})"><rect width="8" height="8" fill="${css(bg)}"/>${mark}</pattern>`, first: fg };
    };

    // ---- what a placeholder inherits -----------------------------------------------------------
    const holderOf = (e: Maybe): Maybe => get(e?.kids.find((c) => /^nv/.test(c.name)), "nvPr", "ph");
    const kindOf = (ph: Maybe) => ({ ctrTitle: "title", subTitle: "body", obj: "body" })[ph?.attr.type ?? "obj"] ?? ph?.attr.type ?? "body";
    const twin = (tree: Maybe, ph: El, byIdx = true): Maybe => {
      const list = (tree?.kids ?? []).filter((s) => /^(sp|pic)$/.test(s.name) && holderOf(s));
      return (
        (byIdx ? list.find((s) => ph.attr.idx !== undefined && holderOf(s)!.attr.idx === ph.attr.idx) : undefined) ??
        list.find((s) => holderOf(s)!.attr.type === ph.attr.type && ph.attr.type !== undefined) ??
        list.find((s) => kindOf(holderOf(s)) === kindOf(ph))
      );
    };
    const layoutTree = get(layout, "cSld", "spTree");
    const masterTree = get(master, "cSld", "spTree");
    const textStyles = get(master, "txStyles");
    const world = (from: Links): TextWorld => ({
      stands(voice) {
        const key = JSON.stringify(voice);
        voices.set(key, voice);
        return stands.get(key) ?? guessStands(voice);
      },
      scale: k,
      color: (el) => color(el),
      fillColor: (h) => {
        const f = fillIn(h);
        return f?.name === "gradFill" ? color(get(f, "gsLst")?.kids[0]?.kids[0]) : f?.name === "solidFill" ? color(f.kids[0]) : null;
      },
      face,
      shadow: (effects) => shadowOf(effects),
      link: (id) => {
        const l = from.get(id);
        return l?.external && /^(https?|mailto|tel):/.test(l.path) ? l.path : null;
      },
    });

    // ---- drawing -----------------------------------------------------------------------------
    let objects = 0;
    const place = (xfrm: El, s: Space) => {
      const off = get(xfrm, "off")?.attr ?? {};
      const ext = get(xfrm, "ext")!.attr;
      const w = (num(ext.cx) * s.sx) / 9525;
      const h = (num(ext.cy) * s.sy) / 9525;
      let x = ((num(off.x) - s.ox) * s.sx) / 9525;
      let y = ((num(off.y) - s.oy) * s.sy) / 9525;
      if (s.flipX) x = s.w - x - w;
      if (s.flipY) y = s.h - y - h;
      const flip = { x: on(xfrm.attr.flipH) !== s.flipX, y: on(xfrm.attr.flipV) !== s.flipY };
      return { x, y, w, h, rot: (num(xfrm.attr.rot) / 60000) * (s.flipX !== s.flipY ? -1 : 1), flip };
    };
    type Place = ReturnType<typeof place>;
    /** What PowerPoint tells a screen reader about an object. Words speak for themselves. */
    const spoken = (e: El): { decor: boolean; alt: string } => {
      const about = get(e.kids.find((c) => /^nv/.test(c.name)), "cNvPr");
      return { decor: [...descend(about, "decorative")].some((d) => on(d.attr.val)), alt: about?.attr.descr ?? "" };
    };
    const role = ({ decor, alt }: ReturnType<typeof spoken>) => (decor ? ' aria-hidden="true"' : alt ? ` role="img" aria-label="${escapeHtml(alt)}"` : "");
    const wrap = (p: Place, inner: string, kind: string, name = "", says = "") =>
      `<div class="o"${says} style="left:${round(p.x)}px;top:${round(p.y)}px;width:${round(p.w)}px;height:${round(p.h)}px${p.rot ? `;transform:rotate(${round(p.rot)}deg)` : ""}" data-edit-id="s${no}-${++objects}" data-edit-kind="${kind}"${name ? ` data-edit-label="${escapeHtml(name)}"` : ""}>${inner}</div>`;

    const draw = (tree: Maybe, from: Links, s: Space, level: Level): string => (tree?.kids ?? []).map((e) => one(e, from, s, level)).join("\n");
    const one = (e: El, from: Links, s: Space, level: Level): string => {
      if (e.name === "AlternateContent") {
        const known = all(e, "Choice").find((c) => /^(a14|p14|wps|wpg|asvg|cx1|c14|a16)$/.test(c.attr.Requires ?? "") && !hasEquation(c));
        return draw(known && !/^cx/.test(known.attr.Requires) ? known : (get(e, "Fallback") ?? known), from, s, level);
      }
      const nv = e.kids.find((c) => /^nv/.test(c.name));
      if (on(get(nv, "cNvPr")?.attr.hidden)) return "";
      if (e.name === "grpSp") return group(e, from, s, level);
      if (!/^(sp|pic|cxnSp|graphicFrame)$/.test(e.name)) return "";
      const ph = holderOf(e);
      if (ph && level !== "slide") return ""; // empty frames of a layout are hints for the editor, not content
      const L = ph ? twin(layoutTree, ph, true) : undefined;
      const M = ph ? twin(masterTree, holderOf(L) ?? ph, false) : undefined;
      const xfrm = [get(e, "spPr", "xfrm"), get(e, "xfrm"), get(L, "spPr", "xfrm"), get(M, "spPr", "xfrm")].find((x) => get(x, "ext"));
      if (!xfrm) return "";
      const p = place(xfrm, s);
      // A title kept off the slide is there to name it, not to be seen. It becomes the label below.
      if (ph && kindOf(ph) === "title" && (p.y + p.h < 0.5 || p.y > page.h - 0.5 || p.x + p.w < 0.5 || p.x > page.w - 0.5)) return "";
      const name = get(nv, "cNvPr")?.attr.name ?? "";
      if (e.name === "graphicFrame") return frame(e, from, p, name);
      if (e.name === "pic") return photo(e, nv, from, p, name);
      return shape(e, from, p, ph, L, M, name);
    };

    const group = (e: El, from: Links, s: Space, level: Level): string => {
      const xfrm = get(e, "grpSpPr", "xfrm");
      const inner = get(xfrm, "chExt")?.attr;
      if (!xfrm || !inner || !get(xfrm, "ext")) return draw(e, from, s, level);
      const p = place(xfrm, s);
      const start = get(xfrm, "chOff")?.attr ?? {};
      const child: Space = {
        ox: num(start.x),
        oy: num(start.y),
        sx: num(inner.cx) ? (p.w * 9525) / num(inner.cx) : s.sx,
        sy: num(inner.cy) ? (p.h * 9525) / num(inner.cy) : s.sy,
        w: p.w,
        h: p.h,
        flipX: p.flip.x,
        flipY: p.flip.y,
      };
      return wrap(p, draw(e, from, child, level), "figure", get(e, "nvGrpSpPr", "cNvPr")?.attr.name, role(spoken(e)));
    };

    const outlineOf = (geom: Maybe, p: Place) => {
      if (!geom) return { d: `M0 0H${round(p.w)}V${round(p.h)}H0Z` };
      if (geom.name === "custGeom") return customOutline(geom, p.w, p.h);
      const known = presetOutline(geom, p.w, p.h);
      if (!known) miss(`기본 도형 ${geom.attr.prst}`);
      return known ?? { d: `M0 0H${round(p.w)}V${round(p.h)}H0Z` };
    };

    const shape = (e: El, from: Links, p: Place, ph: Maybe, L: Maybe, M: Maybe, name: string): string => {
      const props = [get(e, "spPr"), get(L, "spPr"), get(M, "spPr")];
      const geom = props.map((q) => q?.kids.find((c) => /^(cust|prst)Geom$/.test(c.name))).find(Boolean);
      const style = get(e, "style");
      const styled = (which: string, list: string) => {
        const ref = get(style, which);
        const i = num(ref?.attr.idx);
        const from = i >= 1001 ? get(formats, "bgFillStyleLst")?.kids[i - 1001] : i ? get(formats, list)?.kids[i - 1] : undefined;
        return { from, holder: color(ref?.kids[0]) ?? undefined };
      };
      const area = styled("fillRef", "fillStyleLst");
      const pen = styled("lnRef", "lnStyleLst");
      const outline = outlineOf(geom, p);
      const own = props.map(fillIn).find(Boolean);
      const fill = e.name === "cxnSp" || outline.open ? null : paint(own ?? area.from, own ? from : themeLinks, area.holder, p);
      const ln = props.map((q) => get(q, "ln")).find(Boolean);
      const stroke = paint(fillIn(ln) ?? fillIn(pen.from), from, pen.holder, p);
      const width = (num(ln?.attr.w ?? pen.from?.attr.w, 9525) / 9525) * k;
      const shadow = shadowOf(props.map((q) => get(q, "effectLst")).find(Boolean) ?? (style ? get(styled("effectRef", "effectStyleLst").from, "effectLst") : undefined), styled("effectRef", "effectStyleLst").holder);
      const body = get(e, "txBody");
      const kind = ph ? kindOf(ph) : "other";
      const words = body
        ? renderText(
            {
              body,
              parents: [get(L, "txBody"), get(M, "txBody")],
              styles: [get(textStyles, kind === "title" ? "titleStyle" : kind === "body" ? "bodyStyle" : "otherStyle"), get(pres, "defaultTextStyle")],
              title: kind === "title",
              baseColor: css(color(get(style, "fontRef")?.kids[0]) ?? fromHex(scheme("tx1"))),
              inset: outline.inset,
            },
            world(from),
          )
        : "";
      const drawn = fill || stroke ? drawOutline(geom, outline, p, fill, stroke, width, ln, shadow) : "";
      if (!drawn && !words) return "";
      const upsideDown = p.flip.y && words ? words.replace('class="t"', 'class="t" data-turned').replace(/(data-turned style=")/, "$1rotate:180deg;") : words;
      const says = spoken(e);
      return wrap(p, drawn + upsideDown, kind === "title" ? "heading" : words ? "text" : "figure", name, role(words ? { ...says, alt: "" } : says));
    };

    const shadowOf = (effects: Maybe, holder?: RGBA): string => {
      const s = get(effects, "outerShdw");
      const c = s && color(s.kids[0], holder);
      if (!s || !c) return "";
      const dist = (num(s.attr.dist) / 9525) * k;
      const dir = (num(s.attr.dir) / 60000) * (Math.PI / 180);
      return `${round(dist * Math.cos(dir))}px ${round(dist * Math.sin(dir))}px ${round((num(s.attr.blurRad) / 9525) * k)}px ${css(c)}`;
    };

    const drawOutline = (geom: Maybe, outline: { d: string; open?: boolean }, p: Place, fill: Paint, stroke: Paint, width: number, ln: Maybe, shadow: string): string => {
      const preset = geom?.attr.prst ?? "";
      const dash = get(ln, "custDash") ? all(get(ln, "custDash"), "ds").flatMap((d) => [share(d.attr.d) * width, share(d.attr.sp) * width]) : (DASHES[get(ln, "prstDash")?.attr.val ?? "solid"] ?? []).map((v) => v * width);
      const mirrored = p.flip.x || p.flip.y ? ` style="transform:scale(${p.flip.x ? -1 : 1},${p.flip.y ? -1 : 1})"` : "";
      // Plain boxes become plain CSS boxes, which are easier to edit by hand.
      if (/^(rect|roundRect|ellipse)$/.test(preset) && (!fill || fill.css) && (!stroke || (stroke.css && !stroke.defs && !dash.length)) && !mirrored) {
        const radius = preset === "ellipse" ? "50%" : preset === "roundRect" ? `${round(Math.min(0.5, num(all(get(geom, "avLst"), "gd")[0]?.attr.fmla?.trim().split(/\s+/)[1], 16667) / 1e5) * Math.min(p.w, p.h) + (stroke ? width / 2 : 0))}px` : "";
        return `<div class="b" style="${[fill ? `background:${fill.css}` : "", stroke ? `border:${round(width)}px solid ${stroke.css};inset:${round(-width / 2)}px` : "", radius ? `border-radius:${radius}` : "", shadow ? `box-shadow:${shadow}` : ""].filter(Boolean).join(";")}"></div>`;
      }
      const markers = (["headEnd", "tailEnd"] as const).map((n) => {
        const { type = "none", w = "med" } = get(ln, n)?.attr ?? {};
        if (!stroke || type === "none") return "";
        const size = round(((TIPS[w as keyof typeof TIPS] ?? 3) * Math.max(width, THIN * k)) / (width || 1));
        const dot = type === "oval";
        return `<marker id="m${++uid}" viewBox="0 0 10 10" refX="${dot ? 5 : 9}" refY="5" markerWidth="${size}" markerHeight="${size}" orient="auto-start-reverse">${dot ? '<circle cx="5" cy="5" r="5"' : '<path d="M0 0L10 5L0 10Z"'} fill="${stroke.css}"/></marker>`;
      });
      const ends = markers.map((m) => m.match(/id="(\w+)"/)?.[1]);
      const defs = [fill?.defs, stroke?.defs, ...markers].filter(Boolean).join("");
      const line = stroke
        ? ` stroke="${stroke.svg}" stroke-width="${round(width)}"` +
          (dash.length ? ` stroke-dasharray="${dash.map((v) => round(v)).join(" ")}"` : "") +
          (ln?.attr.cap === "rnd" ? ' stroke-linecap="round"' : ln?.attr.cap === "sq" ? ' stroke-linecap="square"' : "") +
          (get(ln, "round") ? ' stroke-linejoin="round"' : "") +
          (ends[0] ? ` marker-start="url(#${ends[0]})"` : "") +
          (ends[1] ? ` marker-end="url(#${ends[1]})"` : "")
        : "";
      const look = [mirrored && mirrored.slice(8, -1), shadow && `filter:drop-shadow(${shadow})`].filter(Boolean).join(";");
      return `<svg width="${round(Math.max(1, p.w))}" height="${round(Math.max(1, p.h))}" aria-hidden="true"${look ? ` style="${look}"` : ""}>${defs ? `<defs>${defs}</defs>` : ""}<path d="${outline.d}" fill="${fill?.svg ?? "none"}" fill-rule="evenodd"${line}/></svg>`;
    };

    const photo = (e: El, nv: Maybe, from: Links, p: Place, name: string): string => {
      const fill = get(e, "blipFill");
      const blip = get(fill, "blip");
      const uri = pictureUri(rel(blip, "embed") ?? rel(blip, "link"), from);
      if (!uri) return wrap(p, '<div class="lost">그림</div>', "figure", name);
      if (get(nv, "nvPr")?.kids.some((q) => /^(video|audio|wav)/.test(q.name))) miss("영상·소리(첫 화면만)");
      const crop = get(fill, "srcRect")?.attr ?? {};
      const [l, t, r, b] = ["l", "t", "r", "b"].map((s) => share(crop[s]));
      const w = p.w / Math.max(0.01, 1 - l - r);
      const h = p.h / Math.max(0.01, 1 - t - b);
      const geom = get(e, "spPr")?.kids.find((c) => /^(cust|prst)Geom$/.test(c.name));
      const plain = !geom || geom.attr.prst === "rect";
      const radius = geom?.attr.prst === "roundRect" ? `${round(num(all(get(geom, "avLst"), "gd")[0]?.attr.fmla?.trim().split(/\s+/)[1], 16667) / 1e5 * Math.min(p.w, p.h))}px` : geom?.attr.prst === "ellipse" ? "50%" : "";
      const look = [radius ? `border-radius:${radius}` : !plain ? `clip-path:path('${outlineOf(geom, p).d}')` : "", p.flip.x || p.flip.y ? `transform:scale(${p.flip.x ? -1 : 1},${p.flip.y ? -1 : 1})` : ""].filter(Boolean).join(";");
      const ln = get(e, "spPr", "ln");
      const pen = paint(fillIn(ln), from);
      const width = (num(ln?.attr.w, 9525) / 9525) * k;
      const edge = pen ? `<div class="b" style="border:${round(width)}px solid ${pen.css};inset:${round(-width / 2)}px${radius ? `;border-radius:${radius}` : ""}"></div>` : "";
      const effects = pictureEffects(blip);
      const { decor, alt } = spoken(e);
      return wrap(p, `<div class="clip"${look ? ` style="${look}"` : ""}><img alt="${decor ? "" : escapeHtml(alt)}" src="${uri}" style="left:${round(-l * w)}px;top:${round(-t * h)}px;width:${round(w)}px;height:${round(h)}px${effects ? ";" + effects : ""}"></div>${edge}`, "figure", name);
    };

    const frame = (e: El, from: Links, p: Place, name: string): string => {
      const data = get(e, "graphic", "graphicData");
      const table = get(data, "tbl");
      const says = spoken(e);
      if (table) return wrap(p, tableHtml(table, from, says.alt), "table", name);
      const uri = data?.attr.uri ?? "";
      const chartPath = from.get(rel(get(data, "chart"), "id") ?? "")?.path;
      if (/\/chart$/.test(uri) && chartPath && pkg.xml(chartPath)) return wrap(p, chartHtml(pkg.xml(chartPath)!, chartPath, p, says.alt), "figure", name, says.decor ? role(says) : "");
      if (/diagram/.test(uri)) {
        const drawn = [...from.values()].filter((l) => l.type === "diagramDrawing").map((l) => l.path);
        const mine: string | undefined = drawn.find((q) => q.replace(/\D/g, "") === (from.get(rel(get(data, "relIds"), "dm") ?? "")?.path ?? "").replace(/\D/g, "")) ?? drawn[0];
        const tree = mine ? get(pkg.xml(mine), "spTree") : undefined;
        if (tree) return wrap(p, draw(tree, pkg.links(mine!), { ox: 0, oy: 0, sx: k, sy: k, w: p.w, h: p.h, flipX: false, flipY: false }, "slide"), "figure", name, role(says));
      }
      const what = /chartex/.test(uri) ? "새 형식 차트(폭포·트리맵 등)" : /diagram/.test(uri) ? "스마트아트" : /ole/.test(uri) ? "끼워 넣은 개체" : "그 밖의 개체";
      const still = get(data, "oleObj", "pic") ?? get(data?.kids.find((q) => q.name === "AlternateContent"), "Fallback", "oleObj", "pic");
      if (still) return photo(still, still.kids.find((c) => /^nv/.test(c.name)), from, p, name);
      miss(what);
      return wrap(p, `<div class="lost">${what}</div>`, "figure", name, role(says));
    };

    const chartHtml = (space: El, path: string, p: Place, alt: string): string => {
      const from = pkg.links(path);
      const chart: ReadChart = readChart(space, k, (h) => { const f = paint(fillIn(h), from); return f?.first ? "#" + toHex(f.first) : null; }, (i) => "#" + scheme(`accent${(i % 6) + 1}`));
      const fontSize = round(chart.size);
      const look = [...descend(get(space, "txPr"), "defRPr")][0];
      const ink = css(world(from).fillColor(look) ?? color({ name: "schemeClr", attr: { val: "tx1" }, kids: [], text: "" })!);
      const family = `'${(face(get(look, "latin")?.attr.typeface ?? "+mn-lt", "latin") || "Malgun Gothic").replace(/'/g, "")}','Apple SD Gothic Neo','Malgun Gothic',sans-serif`;
      const head = chart.title ? round(fontSize * 2) : 0;
      const title = chart.title ? `<div class="chart-name" style="font:600 ${round(fontSize * 1.25)}px ${family};color:${ink}">${escapeHtml(chart.title)}</div>` : "";
      if (!chart.spec) {
        miss(`${chart.why}(숫자 표로 대신)`);
        const { categories, series } = chart.rows;
        const rows = Array.from({ length: Math.max(0, ...series.map((s) => s.values.length)) }, (_, i) => `<tr><th>${escapeHtml(categories[i] ?? String(i + 1))}</th>${series.map((s) => `<td>${s.values[i] ?? ""}</td>`).join("")}</tr>`);
        return `${title}<table class="nums" style="margin-top:${head}px;color:${ink}"><tr><th></th>${series.map((s) => `<th>${escapeHtml(s.name)}</th>`).join("")}</tr>${rows.join("")}</table>`;
      }
      // Whole pixels, as a browser counts them: a drawing is known by the size it was made for.
      const seat = seatOf(space, chart.spec, p, fontSize) ?? { x: 0, y: head, w: p.w, h: p.h - head };
      const at = { ...seat, w: Math.round(seat.w), h: Math.round(seat.h) };
      const svg = drawChart(chart.spec, at.w, at.h, { font: "inherit", size: fontSize, ink: "currentColor" });
      const label = alt || chart.title || chart.spec.series.map((s) => s.name).join(", ");
      return `${title}<figure class="chart" style="left:${round(at.x)}px;top:${round(at.y)}px;width:${round(at.w)}px;height:${round(at.h)}px;font-family:${family};font-size:${fontSize}px;color:${ink}" aria-label="${escapeHtml(label)}" data-chart='${JSON.stringify(chart.spec).replace(/&/g, "&amp;").replace(/'/g, "&#39;")}'>${svg}</figure>`;
    };

    const tableHtml = (t: El, from: Links, alt: string): string => {
      const flags = get(t, "tblPr")?.attr ?? {};
      const styleId = get(t, "tblPr", "tableStyleId")?.text;
      const styles = pkg.linkOf(main!, "tableStyles");
      const style = styleId && styles ? all(pkg.xml(styles), "tblStyle").find((s) => s.attr.styleId === styleId) : undefined;
      if (styleId && !style && styleId !== "{2D5ABB26-0587-4C30-8999-92F81FD0307C}" && styleId !== "{5940675A-B579-460E-94D1-54222C63F5DA}") miss("파일에 없는 표 스타일");
      const cols = all(get(t, "tblGrid"), "gridCol").map((c) => (num(c.attr.w) / 9525) * k);
      const rows = all(t, "tr");
      const parts = (r: number, c: number): El[] => {
        const names = ["wholeTbl"];
        const body = r - (on(flags.firstRow) ? 1 : 0);
        if (on(flags.bandRow) && body >= 0) names.push(body % 2 ? "band2H" : "band1H");
        const colBody = c - (on(flags.firstCol) ? 1 : 0);
        if (on(flags.bandCol) && colBody >= 0) names.push(colBody % 2 ? "band2V" : "band1V");
        if (on(flags.lastCol) && c === cols.length - 1) names.push("lastCol");
        if (on(flags.firstCol) && c === 0) names.push("firstCol");
        if (on(flags.lastRow) && r === rows.length - 1) names.push("lastRow");
        if (on(flags.firstRow) && r === 0) names.push("firstRow");
        return names.map((n) => get(style, n)).filter((e): e is El => !!e);
      };
      const lineCss = (ln: Maybe): string | null => {
        const pen = fillIn(ln);
        if (!ln || !pen) return null;
        const c = paint(pen, from);
        return c ? `${round((num(ln.attr.w, 12700) / 9525) * k)}px ${get(ln, "prstDash") && get(ln, "prstDash")!.attr.val !== "solid" ? "dashed" : "solid"} ${c.css}` : "0";
      };
      const html = rows.map((row, r) => {
        const cells = all(row, "tc").map((c, i) => {
          if (on(c.attr.hMerge) || on(c.attr.vMerge)) return "";
          const pr = get(c, "tcPr");
          const st = parts(r, i);
          const fill = fillIn(pr)
            ? paint(fillIn(pr), from)
            : [...st]
                .reverse()
                .map((q) => {
                  const f = fillIn(get(q, "tcStyle", "fill"));
                  if (f) return paint(f, from);
                  const ref = get(q, "tcStyle", "fillRef");
                  if (!ref) return undefined;
                  const idx = num(ref.attr.idx);
                  const styled = idx >= 1001 ? get(formats, "bgFillStyleLst")?.kids[idx - 1001] : idx ? get(formats, "fillStyleLst")?.kids[idx - 1] : undefined;
                  return styled ? paint(styled, themeLinks, color(ref.kids[0]) ?? undefined) : undefined;
                })
                .find((f) => f !== undefined);
          const span = { x: num(c.attr.gridSpan, 1), y: num(c.attr.rowSpan, 1) };
          const border = (side: "L" | "T" | "R" | "B") => {
            // A merged cell has one HTML box, but DrawingML stores its far borders on continuation cells.
            const far = side === "R" && span.x > 1 ? all(row, "tc")[i + span.x - 1]
              : side === "B" && span.y > 1 ? all(rows[r + span.y - 1], "tc")[i] : undefined;
            if (far && on(side === "R" ? far.attr.hMerge : far.attr.vMerge)) {
              const edge = lineCss(get(far, "tcPr", `ln${side}`));
              if (edge !== null) return edge;
            }
            const own = lineCss(get(pr, `ln${side}`));
            if (own !== null) return own;
            const outer = { L: i === 0, R: i + span.x === cols.length, T: r === 0, B: r + span.y === rows.length }[side];
            for (const q of [...st].reverse()) {
              const whole = q.name === "wholeTbl";
              const name = { L: "left", T: "top", R: "right", B: "bottom" }[side];
              const inner = /[LR]/.test(side) ? "insideV" : "insideH";
              const ln = get(q, "tcStyle", "tcBdr", whole && !outer ? inner : name);
              const found = lineCss(get(ln, "ln"));
              if (found !== null) return found;
              const lref = get(ln, "lnRef");
              if (lref) {
                const idx = num(lref.attr.idx);
                const styled = idx ? get(formats, "lnStyleLst")?.kids[idx - 1] : undefined;
                const holder = color(lref.kids[0]) ?? undefined;
                const pen = fillIn(styled);
                if (styled && pen) {
                  const col = paint(pen, themeLinks, holder);
                  if (col) return `${round((num(styled.attr.w, 12700) / 9525) * k)}px solid ${col.css}`;
                }
              }
            }
            return "0";
          };
          const words = [...st].reverse().map((q) => get(q, "tcTxStyle")).filter(Boolean);
          const tint = words.map((q) => q!.kids.find((n) => /Clr$/.test(n.name))).find(Boolean);
          const boldFlag = words.map((q) => q!.attr.b).find((b) => b === "on" || b === "off");
          const body = get(c, "txBody");
          const margins: El = { name: "bodyPr", attr: { lIns: pr?.attr.marL ?? "91440", rIns: pr?.attr.marR ?? "91440", tIns: pr?.attr.marT ?? "45720", bIns: pr?.attr.marB ?? "45720", anchor: pr?.attr.anchor ?? "t", ...(pr?.attr.vert ? { vert: pr.attr.vert } : {}) }, kids: [], text: "" };
          const text = body ? renderText({ body: { ...body, kids: [margins, ...body.kids.filter((q) => q.name !== "bodyPr")] }, parents: [], styles: [get(pres, "defaultTextStyle")], title: false, baseColor: css(color(tint) ?? fromHex(scheme("tx1"))), bold: boldFlag === "on" }, world(from)) : "";
          const look = [fill?.css ? `background:${fill.css}` : "", ...(["L", "T", "R", "B"] as const).map((d) => { const b = border(d); return b === "0" ? "" : `border-${{ L: "left", T: "top", R: "right", B: "bottom" }[d]}:${b}`; })].filter(Boolean).join(";");
          return `<td${span.x > 1 ? ` colspan="${span.x}"` : ""}${span.y > 1 ? ` rowspan="${span.y}"` : ""}${look ? ` style="${look}"` : ""}>${text}</td>`;
        });
        return `<tr style="height:${round((num(row.attr.h) / 9525) * k)}px">${cells.join("")}</tr>`;
      });
      return `<table${alt ? ` aria-label="${escapeHtml(alt)}"` : ""}><colgroup>${cols.map((w) => `<col style="width:${round(w)}px">`).join("")}</colgroup>${html.join("")}</table>`;
    };

    // ---- the slide -----------------------------------------------------------------------------
    const themeLinks: Links = themePath ? pkg.links(themePath) : new Map();
    const parts: [Maybe, Links][] = [[S, pkg.links(path)], [layout, layoutPath ? pkg.links(layoutPath) : new Map()], [master, masterPath ? pkg.links(masterPath) : new Map()]];
    let ground = "#FFFFFF";
    let backdrop = "";
    for (const [part, from] of parts) {
      const bg = get(part, "cSld", "bg");
      if (!bg) continue;
      const own = get(bg, "bgPr");
      const ref = get(bg, "bgRef");
      const i = num(ref?.attr.idx, 1001);
      const styled = i >= 1001 ? get(formats, "bgFillStyleLst")?.kids[i - 1001] : get(formats, "fillStyleLst")?.kids[i - 1];
      const fill = paint(own ? fillIn(own) : styled, own ? from : themeLinks, color(ref?.kids[0]) ?? undefined, page);
      if (fill?.css && !fill.css.startsWith("url")) ground = fill.css;
      else if (fill) backdrop = `<svg class="bg" viewBox="0 0 ${page.w} ${page.h}" preserveAspectRatio="none" aria-hidden="true"><defs>${fill.defs}</defs><rect width="${page.w}" height="${page.h}" fill="${fill.svg}"/></svg>`;
      break;
    }
    const whole: Space = { ox: 0, oy: 0, sx: k, sy: k, w: page.w, h: page.h, flipX: false, flipY: false };
    const showLayout = !off(S.attr.showMasterSp);
    const showMaster = showLayout && !off(layout?.attr.showMasterSp);
    const tree = get(S, "cSld", "spTree");
    const content =
      (showMaster ? draw(masterTree, parts[2][1], whole, "master") + "\n" : "") +
      (showLayout ? draw(layoutTree, parts[1][1], whole, "layout") + "\n" : "") +
      draw(tree, parts[0][1], whole, "slide");
    const beside = (name: string) => get(S, name) ?? all(S, "AlternateContent").map((a) => get(a, "Choice", name)).find(Boolean);
    if (["anim", "animEffect", "set"].some((name) => !descend(beside("timing"), name).next().done)) miss("움직임 효과");
    if (beside("transition")) miss("화면 전환");
    if ([...parts[0][1].values()].some((l) => l.type === "comments")) miss("검토 메모");
    const heading = (tree?.kids ?? []).find((s) => kindOf(holderOf(s)) === "title" && holderOf(s));
    const label = (plainText(get(heading, "txBody")) || get(S, "cSld")?.attr.name || "").replace(/\s+/g, " ").replace(/^\d+장 · /, "").trim();
    const notesPath = pkg.linkOf(path, "notesSlide");
    const noteBody = (get(notesPath ? pkg.xml(notesPath) : undefined, "cSld", "spTree")?.kids ?? []).find((s) => holderOf(s)?.attr.type === "body");
    const notes = plainText(get(noteBody, "txBody")).trim();
    const defs = extraDefs.length ? `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${extraDefs.join("")}</defs></svg>` : "";
    return (
      `<section class="scene"${off(S.attr.show) ? " data-hidden" : ""} aria-label="${no}장 · ${escapeHtml(label || "제목 없음")}" style="background:${ground}" data-edit-id="s${no}" data-edit-kind="section">\n${defs}${backdrop}${content}\n` +
      (notes ? `<aside class="notes">${notes.split("\n").map((l) => `<p>${escapeHtml(l)}</p>`).join("")}</aside>\n` : "") +
      "</section>"
    );
  }
}

const DASHES: Record<string, number[]> = { dash: [4, 3], sysDash: [3, 1], dot: [1, 3], sysDot: [1, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1] };

function* descend(el: Maybe, name: string): Generator<El> {
  for (const k of el?.kids ?? []) {
    if (k.name === name) yield k;
    yield* descend(k, name);
  }
}
const hasEquation = (el: El) => [...descend(el, "oMath")].length > 0;

/** Styles used more than once move into classes, so the file is smaller and one edit changes them all. */
function shareStyles(html: string): { html: string; rules: string } {
  const count = new Map<string, number>();
  const target = /<(p|span|h2|td)( class="(?:bu|x)")? style="([^"]*)"/g;
  for (const m of html.matchAll(target)) count.set(m[3], (count.get(m[3]) ?? 0) + 1);
  const names = new Map([...count].filter(([, n]) => n > 1).map(([style], i) => [style, `s${i + 1}`]));
  return {
    html: html.replace(target, (whole, tag, own, style) => (names.has(style) ? `<${tag} class="${own ? own.slice(8, -1) + " " : ""}${names.get(style)}"` : whole)),
    rules: [...names].map(([style, name]) => `.${name}{${style}}`).join("\n"),
  };
}
