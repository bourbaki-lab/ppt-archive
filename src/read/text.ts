import { match, officeRow, pageRow, RAISED, STACK, standOf, WIDE, type Stands, type Voice } from "../habits.ts";
import { css, type RGBA } from "./color.ts";
import { all, escapeHtml, get, num, on, rel, share, type El, type Maybe } from "./xml.ts";

export type TextWorld = {
  /** `k` turns points into this deck's pixels */
  scale: number;
  color(el: Maybe): RGBA | null;
  /** first solid or gradient colour of a fill */
  fillColor(holder: Maybe): RGBA | null;
  face(typeface: string | undefined, script: "latin" | "ea"): string;
  stands(voice: Voice): Stands;
  link(id: string): string | null;
  /** an outer shadow as CSS, or "" */
  shadow(effects: Maybe): string;
};
export type TextSource = {
  body: El;
  /** placeholder text bodies this one inherits from, nearest first */
  parents: Maybe[];
  /** list styles from the master, nearest first */
  styles: Maybe[];
  title: boolean;
  baseColor: string;
  bold?: boolean;
  inset?: { l: number; t: number; r: number; b: number };
};

/** PowerPoint names a weight as part of the font ("Avenir Next Heavy"); a browser wants family and weight apart. */
const CUTS: [RegExp, number][] = [[/ (Thin|Hairline)$/i, 100], [/ (Ultra|Extra) ?Light$/i, 200], [/ (Semi ?)?Light$/i, 300], [/ Regular$/i, 400], [/ Medium$/i, 500], [/ (Semi|Demi) ?Bold$/i, 600], [/ (Extra|Ultra) ?Bold$/i, 800], [/ (Heavy|Black)$/i, 900], [/ Bold$/i, 700]];
type Face = { families: string[]; weight: number | null; condensed: boolean };
function faceOf(name: string): Face {
  const [re, weight] = CUTS.find(([re]) => re.test(name)) ?? [null, null];
  const base = re ? name.replace(re, "") : name;
  const wide = base.replace(/ Condensed$/i, "");
  return { families: [...new Set([name, base, wide])], weight, condensed: wide !== base };
}
/** PowerPoint's 100% is this multiple of the size, whatever the font. */
const SINGLE = 1.2;
/** The nearest font on the other system. */
const SUBSTITUTE: [RegExp, string][] = [[/맑은 고딕|Malgun Gothic/, "'Malgun Gothic','Apple SD Gothic Neo'"], [/바탕|Batang|명조/, "'Batang','AppleMyungjo'"], [/궁서|Gungsuh/, "'Gungsuh','GungSeo'"], [/Calibri/, "'Calibri','Carlito'"], [/Consolas/, "'Consolas','Menlo'"]];
const SYMBOLS: Record<string, string> = { "§": "▪", "Ø": "➢", "ü": "✓", v: "❖", q: "❑", n: "■", l: "●", u: "◆", "à": "→", "·": "•", o: "o" };

export const plainText = (body: Maybe) => all(body, "p").map((p) => p.kids.filter((k) => /^(r|fld|br)$/.test(k.name)).map((r) => (r.name === "br" ? "\n" : (get(r, "t")?.text ?? ""))).join("")).join("\n");

/** A PowerPoint text body -> paragraphs of HTML. Empty string when there are no words. */
export function renderText(src: TextSource, world: TextWorld): string {
  const { body } = src;
  if (!all(body, "p").some((p) => p.kids.some((k) => k.name === "r" || k.name === "fld"))) return "";
  const k = world.scale;
  const px = (emu: string | undefined, fallback: number) => (num(emu, fallback) / 9525) * k;
  const frames = [get(body, "bodyPr"), ...src.parents.map((p) => get(p, "bodyPr"))];
  const frame = (name: string) => frames.find((f) => f?.attr[name] !== undefined)?.attr[name];
  const fit = get(get(body, "bodyPr"), "normAutofit");
  const shrink = share(fit?.attr.fontScale, 1);
  const tighten = share(fit?.attr.lnSpcReduction);
  const vert = frame("vert") ?? "horz";
  const counters: number[] = [];

  const paragraphs = all(body, "p").map((p) => {
    const own = get(p, "pPr");
    const depth = Math.min(8, Math.max(0, Math.trunc(num(own?.attr.lvl))));
    const levelName = `lvl${depth + 1}pPr`;
    const levels = [get(body, "lstStyle"), ...src.parents.map((q) => get(q, "lstStyle")), ...src.styles]
      .flatMap((s) => [get(s, levelName), get(s, "defPPr")])
      .filter((e): e is El => !!e);
    const chain = own ? [own, ...levels] : levels;
    const attr = (name: string) => chain.find((e) => e.attr[name] !== undefined)?.attr[name];
    const child = (...names: string[]) => chain.flatMap((e) => e.kids).find((c) => names.includes(c.name));

    const plain = world.face(undefined, "ea") || "맑은 고딕";
    let biggest: { size: number; wide: boolean; voice: Voice } = { size: 0, wide: true, voice: { family: fontStack([plain]), weight: 400, condensed: false, own: [plain], first: plain } };
    const runs = p.kids.map((r) => {
      if (r.name === "br") return "<br>";
      if (r.name !== "r" && r.name !== "fld") return "";
      const text = get(r, "t")?.text ?? "";
      const props = [get(r, "rPr"), ...chain.map((l) => get(l, "defRPr"))].filter((e): e is El => !!e);
      const ra = (name: string) => props.find((e) => e.attr[name] !== undefined)?.attr[name];
      const rc = (name: string) => props.map((e) => get(e, name)).find(Boolean);
      const faceOfScript = (name: string) => props.map((e) => get(e, name)?.attr.typeface).find((v) => v && v.length > 0);
      const faces = [world.face(faceOfScript("latin"), "latin"), world.face(faceOfScript("ea"), "ea")].filter(Boolean);
      // Hangul follows the East Asian font, so its weight counts when the words are Korean.
      const cuts = faces.map(faceOf);
      const wide = WIDE.test(text);
      const lead = cuts[wide ? cuts.length - 1 : 0];
      const family = fontStack(cuts.flatMap((f) => f.families));
      const bold = on(ra("b") ?? (src.bold ? "1" : "0"));
      const raised = share(ra("baseline")) * 100;
      const full = (num(ra("sz"), 1800) / 75) * shrink * k;
      const size = raised ? full * RAISED : full;
      const weight = bold ? Math.max(700, lead?.weight ?? 0) : (lead?.weight ?? 400);
      if (lead && (size > biggest.size || (size === biggest.size && wide && !biggest.wide))) biggest = { size, wide, voice: { family, weight, condensed: lead.condensed, own: lead.families, first: faces[0] } };
      const linked = rel(get(r, "rPr", "hlinkClick"), "id");
      const url = linked ? world.link(linked) : null;
      const fill = props.map((e) => world.fillColor(e)).find(Boolean);
      const color = url && !world.fillColor(get(r, "rPr")) ? css(world.color({ name: "schemeClr", attr: { val: "hlink" }, kids: [], text: "" })!) : get(r, "rPr", "noFill") ? "transparent" : fill ? css(fill) : src.baseColor;
      const marks = [/^(sng|dbl|heavy|dash|dot|wavy)/.test(ra("u") ?? "") || url ? "underline" : "", /Strike/.test(ra("strike") ?? "") && ra("strike") !== "noStrike" ? "line-through" : ""].filter(Boolean).join(" ");
      const spacing = (num(ra("spc")) / 75) * k + (/^wordArtVert/.test(vert) ? size * STACK : 0);
      const pen = get(r, "rPr", "ln");
      const ink = pen && world.fillColor(pen);
      const shade = world.shadow(get(r, "rPr", "effectLst"));
      const style = [
        `font-family:${family}`,
        `font-size:${round(size)}px`,
        `font-weight:${weight}`,
        lead?.condensed ? "font-stretch:condensed" : "",
        `color:${color}`,
        on(ra("i")) ? "font-style:italic" : "",
        spacing ? `letter-spacing:${round(spacing)}px` : "",
        marks ? `text-decoration:${marks}` : "",
        shade ? `text-shadow:${shade}` : "",
        ink ? `-webkit-text-stroke:${round((num(pen!.attr.w, 9525) / 9525) * k)}px ${css(ink)}` : "",
        ra("cap") === "all" ? "text-transform:uppercase" : ra("cap") === "small" ? "font-variant:small-caps" : "",
        raised ? `vertical-align:${round((full * raised) / 100)}px;line-height:0` : "",
        rc("highlight") ? `background:${css(world.color(rc("highlight")!.kids[0]) ?? { r: 255, g: 255, b: 0, a: 1 })}` : "",
      ].filter(Boolean).join(";");
      const words = escapeHtml(text)
        .replace(/ {2,}/g, (s) => "&nbsp;".repeat(s.length - 1) + " ")
        .replace(/^ | $/g, "&nbsp;")
        .replace(/\t/g, "&emsp;")
        .replace(/\r\n?|\n/g, "<br>");
      return url ? `<a href="${escapeHtml(url)}" style="${style}">${words}</a>` : `<span style="${style}">${words}</span>`;
    });
    const html = mergeRuns(runs.join(""));
    if (!biggest.size) {
      const end = [get(p, "endParaRPr"), ...chain.map((l) => get(l, "defRPr"))].find((e) => e?.attr.sz)?.attr.sz;
      biggest.size = (num(end, 1800) / 75) * shrink * k;
    }

    const spacing = (el: Maybe) => {
      const v = el?.kids[0];
      return !v ? 0 : v.name === "spcPts" ? (num(v.attr.val) / 75) * k : share(v.attr.val) * biggest.size * 1.2;
    };
    const ln = child("lnSpc")?.kids[0];
    // Exact spacing holds even when a larger font sits in the line, so only the paragraph itself may set the height.
    const exact = ln?.name === "spcPts";
    const times = ((ln && !exact ? share(ln.attr.val, 1) : 1) - tighten) * SINGLE;
    const deep = exact ? (num(ln.attr.val) / 75) * k : times * biggest.size;

    const mark = child("buNone", "buChar", "buAutoNum", "buBlip");
    let bullet = "";
    if (html && mark && mark.name !== "buNone") {
      if (mark.name === "buAutoNum") {
        counters.length = depth + 1;
        counters[depth] = (counters[depth] ?? Math.max(1, Math.min(32767, Math.trunc(num(mark.attr.startAt, 1)))) - 1) + 1;
        bullet = numbered(counters[depth], mark.attr.type);
      } else bullet = mark.name === "buBlip" ? "•" : /Wingdings|Symbol/i.test(child("buFont")?.attr.typeface ?? "") ? (SYMBOLS[mark.attr.char] ?? "•") : mark.attr.char;
    } else if (html) counters.length = Math.min(counters.length, depth);
    const left = px(attr("marL"), 0);
    const right = px(attr("marR"), 0);
    const indent = px(attr("indent"), 0);
    let lead = "";
    if (bullet) {
      const color = world.color(child("buClr")?.kids[0]);
      const rule = child("buSzPct", "buSzPts", "buSzTx");
      const size = rule?.name === "buSzPct" ? share(rule.attr.val, 1) * biggest.size : rule?.name === "buSzPts" ? (num(rule.attr.val) / 75) * k : biggest.size;
      const same = color ? css(color) : (html.match(/color:([^;"]+)/)?.[1] ?? src.baseColor);
      lead = `<span class="bu" style="min-width:${round(Math.max(0, -indent))}px;font-size:${round(size)}px;color:${same}">${escapeHtml(bullet)}${indent < 0 ? "" : "&nbsp;"}</span>`;
    }
    const rtl = on(attr("rtl"));
    const align = { l: rtl && attr("algn") === "l" ? "left" : "", ctr: "center", r: "right", just: "justify", dist: "justify" }[attr("algn") ?? "l"];
    const before = spacing(child("spcBef"));
    const after = spacing(child("spcAft"));
    const style = (above: number, below: number) => [
      `font-family:${biggest.voice.family}`,
      biggest.voice.weight === 400 ? "" : `font-weight:${biggest.voice.weight}`,
      biggest.voice.condensed ? "font-stretch:condensed" : "",
      `font-size:${round(biggest.size)}px`,
      `line-height:${exact ? `${round(deep)}px` : round(times, 3)}`,
      round(above) || round(below) || left || right ? `margin:${round(above)}px ${right ? `${round(right)}px` : "0"} ${round(below)}px ${round(left)}px` : "",
      indent && (bullet || indent > 0) ? `text-indent:${round(indent)}px` : "",
      rtl ? "direction:rtl" : "",
      align ? `text-align:${align}` : "",
    ].filter(Boolean).join(";");
    const script = biggest.wide ? "hangul" : "latin";
    const { page, office } = world.stands(biggest.voice);
    const stand = office ?? standOf(biggest.voice.own[0]);
    const rows = (gap: number) => [officeRow(gap, deep, 1, biggest.size, stand.foot, stand[script]), pageRow(gap, deep, 1, (page.middle - page[script]) * biggest.size)] as const;
    return { style, exact, before, after, rows, html: lead + (html || "&nbsp;") };
  });

  const inset = src.inset ?? { l: 0, t: 0, r: 0, b: 0 };
  const pad = [px(frame("tIns"), 45720) + inset.t, px(frame("rIns"), 91440) + inset.r, px(frame("bIns"), 45720) + inset.b, px(frame("lIns"), 91440) + inset.l].map(round);
  const anchor = frame("anchor") ?? "t";
  // PowerPoint leaves no space before the first paragraph and after the last one, and it puts letters at other
  // heights in their lines than a browser does. Margins make up for that.
  const rows = paragraphs.map((p, i) => p.rows(i ? p.before + paragraphs[i - 1].after : 0));
  const { gaps, low } = match(rows.map((r) => r[0]), rows.map((r) => r[1]), -Infinity);
  const lying = vert === "horz";
  const off = lying ? low[anchor === "ctr" || anchor === "b" ? anchor : "t"] : 0;
  const styled = paragraphs.map((p, i) => {
    const above = !i ? -off : lying ? gaps[i] - paragraphs[i - 1].after : p.before;
    return p.style(above, i < paragraphs.length - 1 ? p.after : off);
  });
  const columns = num(frame("numCol"), 1);
  const style = [
    pad.some(Boolean) ? `padding:${pad.map((v) => `${v}px`).join(" ")}` : "",
    anchor === "ctr" ? "justify-content:center" : anchor === "b" ? "justify-content:flex-end" : "",
    frame("wrap") === "none" ? "white-space:nowrap" : "",
    frame("wrap") === "none" && on(frame("anchorCtr")) ? "align-items:center" : "",
    vert === "eaVert" ? "writing-mode:vertical-rl" : vert === "wordArtVertRtl" ? "writing-mode:vertical-rl;text-orientation:upright" : vert === "wordArtVert" ? "writing-mode:vertical-lr;text-orientation:upright" : vert === "vert270" ? "writing-mode:vertical-rl;rotate:180deg" : vert !== "horz" ? "writing-mode:vertical-rl" : "",
  ].filter(Boolean).join(";");
  // A single-style title is a heading, so the outline of the deck survives.
  const tag = (i: number) => (src.title && i === 0 ? "h2" : "p");
  const inner = paragraphs.map((p, i) => `<${tag(i)}${p.exact ? " class=\"x\"" : ""} style="${styled[i]}">${p.html}</${tag(i)}>`).join("");
  return `<div class="t"${style ? ` style="${style}"` : ""}>${columns > 1 ? `<div style="columns:${columns};column-gap:${round(px(frame("spcCol"), 0))}px">${inner}</div>` : inner}</div>`;
}

export const round = (v: number, digits = 2) => +v.toFixed(digits);

/** Office splits a sentence into many runs of one style. Put them back together. */
function mergeRuns(html: string): string {
  const same = /<span style="([^"]*)">((?:(?!<\/?span)[\s\S])*)<\/span><span style="\1">/;
  for (let m = html.match(same); m; m = html.match(same)) html = html.replace(same, (_, style, text) => `<span style="${style}">${text}`);
  return html;
}

function fontStack(names: string[]): string {
  const out: string[] = [];
  for (const n of names) {
    const clean = n.replace(/['"<>;]/g, "");
    out.push(...(SUBSTITUTE.find(([re]) => re.test(clean))?.[1].split(",") ?? [`'${clean}'`]));
  }
  const serif = /Myungjo|Myeongjo|명조|Batang|바탕|Times|Georgia|Cambria|Garamond/i.test(names.join());
  return [...new Set([...out, "'Apple SD Gothic Neo'", "'Malgun Gothic'", serif ? "serif" : "sans-serif"])].join(",");
}

function numbered(n: number, type = "arabicPeriod"): string {
  const roman = (v: number) => ([[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as [number, string][]).reduce((s, [q, t]) => { while (v >= q) { s += t; v -= q; } return s; }, "");
  const letter = String.fromCharCode(96 + ((n - 1) % 26) + 1);
  const body = type.startsWith("alphaLc") ? letter : type.startsWith("alphaUc") ? letter.toUpperCase() : type.startsWith("romanLc") ? roman(n) : type.startsWith("romanUc") ? roman(n).toUpperCase() : type.startsWith("circleNum") && n <= 20 ? String.fromCodePoint(0x245f + n) : String(n);
  return type.endsWith("ParenBoth") ? `(${body})` : type.endsWith("ParenR") ? `${body})` : /Plain$|^circle/.test(type) ? body : `${body}.`;
}
