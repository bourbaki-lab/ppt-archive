import { readChart } from "../read/chart.ts";
import type { Package } from "../read/package.ts";
import { all, get, num, on, parseXml, type El, type Maybe } from "../read/xml.ts";
import { Album, altText, attr, BLANK, clean, crossed, DETAILS, guarded, lifted, openOffice, pacer, PAGE, PLAIN, places, settled, tableText, textOf, toTable, unpaged, wear, weigh, type Cell, type Look, type Pace, type Table } from "./table.ts";
import { ROOM } from "./html.ts";
import type { Reader } from "./types.ts";

// ---- number formats --------------------------------------------------------------------------

/** How a number is shown. Dates come as days since 1970, times as parts of a day, all else as it is stored. */
export type Shape = { as: "number" | "percent" | "code" | "date" | "time"; look: Look; text(n: number): string };

const WON = '_-"₩"* #,##0_-;-"₩"* #,##0_-;_-"₩"* "-"_-;_-@_-';
/** Formats a file only names by number. The dates among them follow the language of the computer: Korean here. */
const BUILTIN: Record<number, string> = {
  1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 5: '"₩"#,##0', 6: '"₩"#,##0', 7: '"₩"#,##0.00', 8: '"₩"#,##0.00', 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??",
  14: "yyyy-mm-dd", 15: "dd-mmm-yy", 16: "dd-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "yyyy-mm-dd h:mm",
  27: 'yyyy"년" mm"월" dd"일"', 28: "mm-dd", 29: "mm-dd", 30: "mm-dd-yy", 31: 'yyyy"년" mm"월" dd"일"', 32: 'h"시" mm"분"', 33: 'h"시" mm"분" ss"초"', 34: "yyyy-mm-dd", 35: "yyyy-mm-dd", 36: 'yyyy"년" mm"월" dd"일"',
  37: "#,##0", 38: "#,##0", 39: "#,##0.00", 40: "#,##0.00", 41: "#,##0", 42: WON, 43: "#,##0.00", 44: WON.replaceAll("##0", "##0.00"), 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 48: "##0.0E+0", 49: "@",
  50: 'yyyy"년" mm"월" dd"일"', 51: "mm-dd", 52: "yyyy-mm-dd", 53: "yyyy-mm-dd", 54: "mm-dd", 55: "yyyy-mm-dd", 56: "yyyy-mm-dd", 57: 'yyyy"년" mm"월" dd"일"', 58: "mm-dd",
};

type Token = { k: "word" | "digit" | "dot" | "comma" | "share" | "power" | "general" | "text" | "half" | "date" | "minute" | "past"; s: string; /** typed without quotes */ bare?: boolean };
type Section = { tokens: Token[]; when?: (n: number) => boolean };

function sectionsOf(code: string): Section[] {
  const out: Section[] = [{ tokens: [] }];
  const put = (k: Token["k"], s: string, bare = false) => void out.at(-1)!.tokens.push({ k, s, bare });
  const pattern = /"([^"]*)"|\\([\s\S])|[_*][\s\S]|\[([^\]]*)\]|(;)|(General|G\/표준)|(AM\/PM|A\/P|오전\/오후)|(E[+-])|(y+|m+|d+|h+|s+|a{3,}|e+)|([0#?])|(\.)|(,)|(%)|(@)|([\s\S])/gi;
  for (const [, quoted, escaped, bracket, end, general, half, power, date, digit, dot, comma, share, text, other] of code.matchAll(pattern)) {
    if (quoted !== undefined || escaped) put("word", quoted ?? escaped);
    else if (bracket !== undefined) {
      const rule = bracket.match(/^([<>]=?|=|<>)(-?[\d.]+)$/);
      if (/^[hms]+$/i.test(bracket)) put("past", bracket.toLowerCase());
      else if (rule) out.at(-1)!.when = (n) => ({ "<": n < +rule[2], ">": n > +rule[2], "<=": n <= +rule[2], ">=": n >= +rule[2], "=": n === +rule[2], "<>": n !== +rule[2] })[rule[1]]!;
      else if (bracket[0] === "$") put("word", bracket.slice(1).replace(/-.*$/, ""));
    } else if (end) out.push({ tokens: [] });
    else if (general) put("general", "");
    else if (half) put("half", half);
    else if (power) put("power", "");
    else if (date) put("date", date.toLowerCase());
    else if (digit) put("digit", digit);
    else if (dot) put("dot", ".");
    else if (comma) put("comma", ",");
    else if (share) put("share", "%");
    else if (text) put("text", "@");
    else if (other) put("word", other, true);
  }
  // m is a month, except after an hour or before a second.
  for (const { tokens } of out) {
    const clock = tokens.filter((t) => t.k === "date" || t.k === "past");
    clock.forEach((t, i) => t.k === "date" && /^m{1,2}$/.test(t.s) && (clock[i - 1]?.s[0] === "h" || clock[i + 1]?.s[0] === "s") && (t.k = "minute"));
  }
  return out;
}

const DAYS = "일월화수목금토";
const LATIN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function dateText(tokens: Token[], days: number, korean: boolean): string {
  const second = Math.round(days * 86400);
  const d = new Date(second * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const padded = (n: number, s: string) => (s.length > 1 ? two(n) : String(n));
  const noon = tokens.some((t) => t.k === "half");
  const [y, m, day, week, h] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay(), d.getUTCHours()];
  const one = ({ k, s }: Token): string => {
    if (k === "past") return String(Math.floor(second / { h: 3600, m: 60, s: 1 }[s[0] as "h" | "m" | "s"]));
    if (k === "half") return korean || s === "오전/오후" ? (h < 12 ? "오전" : "오후") : h < 12 ? "AM" : "PM";
    if (k === "minute") return padded(d.getUTCMinutes(), s);
    if (k !== "date") return k === "word" || k === "comma" ? s : "";
    if (s[0] === "y" || s[0] === "e") return s === "yy" || s === "y" ? two(y % 100) : String(y);
    if (s[0] === "m") return s.length < 3 ? padded(m + 1, s) : s.length === 3 ? MONTHS[m].slice(0, 3) : MONTHS[m];
    if (s[0] === "a" || (s.length > 2 && korean)) return DAYS[week] + (s.length > 3 ? "요일" : "");
    if (s[0] === "d") return s.length < 3 ? padded(day, s) : s.length === 3 ? LATIN_DAYS[week].slice(0, 3) : LATIN_DAYS[week];
    return s[0] === "h" ? padded(noon ? h % 12 || 12 : h, s) : padded(d.getUTCSeconds(), s);
  };
  return tokens.map(one).join("").trim();
}

function plainNumber(n: number): string {
  const v = clean(n);
  if (/e/.test(String(v))) return String(v);
  return places(v) > 8 ? String(+v.toPrecision(10)) : String(v);
}

const ARROWS = /[△▲▽▼]/g;
/** "# ?/?" shows 2.5 as 2 1/2. Here it is told as it is, so the digits of the fraction make way for the number itself. */
function whole(tokens: Token[]): Token[] {
  const digit = (t: Token | undefined) => !!t && (t.k === "digit" || (!!t.bare && /\d/.test(t.s)));
  const over = tokens.findIndex((t, i) => t.bare && t.s === "/" && digit(tokens.slice(0, i).findLast((b) => b.s.trim())) && digit(tokens.slice(i + 1).find((b) => b.s.trim())));
  if (over < 0) return tokens;
  let end = over + 1;
  while (end < tokens.length && (digit(tokens[end]) || !tokens[end].s.trim())) end++;
  return [...tokens.slice(0, tokens.findIndex(digit)), { k: "general", s: "" }, ...tokens.slice(end)];
}

/** One section of a number format: what stands around the digits and how many there are. */
function digitsOf({ tokens: written, when }: Section) {
  const tokens = whole(written);
  const at = tokens.flatMap((t, i) => (t.k === "digit" || t.k === "general" ? [i] : []));
  const words = (from: number, to: number) => tokens.slice(from, to).map((t) => (t.k === "word" || t.k === "share" ? t.s : "")).join("");
  if (!at.length) return { when, words: words(0, tokens.length).trim(), look: PLAIN, least: 0, general: false, mask: false, zeros: 0, tokens };
  const [first, last] = [at[0], at.at(-1)!];
  const dot = tokens.findIndex((t) => t.k === "dot");
  const after = dot < 0 ? [] : tokens.slice(dot).filter((t) => t.k === "digit");
  const front = tokens.slice(first, dot < 0 ? last + 1 : dot);
  const intLast = dot < 0 ? last : first + front.findLastIndex((t) => t.k === "digit" || t.k === "general");
  const shares = tokens.filter((t) => t.k === "share").length;
  const thousands = tokens.filter((t, i) => t.k === "comma" && ((dot >= 0 && i > intLast && i < dot) || i > last)).length;
  const look: Look = { pre: words(0, first).trimStart(), post: words(last + 1, tokens.length).trimEnd(), scale: 100 ** shares / 1000 ** thousands, digits: after.length, comma: tokens.slice(first, Math.max(first, intLast)).some((t) => t.k === "comma") };
  return {
    when,
    words: null,
    look,
    least: after.filter((t) => t.s !== "#").length,
    general: tokens.some((t) => t.k === "general" || t.k === "power"),
    mask: front.some((t) => t.k === "word" && t.s.trim()),
    zeros: front.filter((t) => t.s === "0").length,
    tokens,
  };
}

/** 000-0000-0000: digits filled in from the right. */
function masked(tokens: Token[], n: number): string {
  let rest = String(Math.abs(Math.round(n)));
  const first = tokens.findIndex((t) => t.k === "digit");
  let out = "";
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i];
    if (t.k === "word") out = t.s + out;
    else if (t.k === "digit") {
      const take = i === first ? rest : rest.slice(-1);
      out = (take || (t.s === "0" ? "0" : "")) + out;
      rest = rest.slice(0, rest.length - take.length);
    }
  }
  return (n < 0 ? "-" : "") + out.trim();
}

const shapes = new Map<string, Shape>();
export function shapeOf(code: string): Shape {
  let shape = shapes.get(code);
  if (!shape) shapes.set(code, (shape = makeShape(code)));
  return shape;
}
function makeShape(code: string): Shape {
  if (/\[\$-(x-sys|f8)/i.test(code)) code = '[$-412]yyyy"년" m"월" d"일" dddd';
  else if (/\[\$-f4/i.test(code)) code = "오전/오후 h:mm:ss";
  const sections = sectionsOf(code);
  const head = sections[0].tokens;
  if (head.some((t) => t.k === "date" || t.k === "past")) {
    const korean = /-(1000|0)?412\]|[가-힣]/.test(code);
    const day = head.some((t) => t.k === "date" && !/^[hs]/.test(t.s));
    return { as: day ? "date" : "time", look: PLAIN, text: (n) => dateText(head, n, korean) };
  }
  const parts = sections.filter((s) => !s.tokens.some((t) => t.k === "text")).slice(0, 3).map(digitsOf);
  if (!parts.length) return { as: "number", look: PLAIN, text: plainNumber };
  const ruled = parts.some((p) => p.when);
  const signed = parts.length > 1 && !ruled;
  // With a form of its own for minus, an arrow only repeats the sign. A model may read ▲ either way, so the sign says it.
  const look = signed ? { ...parts[0].look, pre: parts[0].look.pre.replace(ARROWS, ""), post: parts[0].look.post.replace(ARROWS, "") } : parts[0].look;
  const text = (n: number): string => {
    const p = ruled ? parts.find((q) => (q.when ? q.when(n) : true)) : signed && n < 0 ? parts[1] : n === 0 && parts[2] ? parts[2] : parts[0];
    if (!p) return plainNumber(n);
    if (p.words !== null) return /[^\s\-–—]/.test(p.words) ? p.words : plainNumber(n);
    if (p.mask) return masked(p.tokens, n);
    if (p.zeros > 1 && !p.look.comma && !p.look.digits) return (n < 0 ? "-" : "") + p.look.pre + plainNumber(Math.abs(n)).padStart(p.zeros, "0") + p.look.post;
    const side = (s: string) => (n < 0 && (signed || ruled) ? s.replace(/[-−()△▲▽▼]/g, "") : signed ? s.replace(ARROWS, "") : s);
    const [pre, post] = [side(p.look.pre), side(p.look.post)];
    const v = clean(n * p.look.scale);
    const have = places(v);
    // A number someone typed is told in full; a thousands-scaled or endless one as Excel shows it.
    const digits = p.look.scale < 1 ? p.look.digits : have <= p.look.digits + 4 ? Math.max(p.least, have) : p.look.digits;
    const lost = v !== 0 && Math.abs(v) < 0.5 * 10 ** -digits;
    if (p.general || lost) return (n < 0 ? "-" : "") + pre + plainNumber(Math.abs(v)) + post;
    return wear(v, { ...p.look, pre, post }, digits);
  };
  const { zeros, mask } = parts[0];
  const percent = /%/.test(look.pre + look.post);
  return { as: percent ? "percent" : mask || (zeros > 1 && !look.comma && !look.digits) ? "code" : "number", look, text };
}

// ---- charts, also for Word -------------------------------------------------------------------

export type ChartTold = { title: string; kind: string; series: string[]; table: Table | null };
const KIND: Record<string, string> = { bar: "세로 막대", bar3D: "세로 막대", line: "선", line3D: "선", area: "영역", area3D: "영역", pie: "원", pie3D: "원", ofPie: "원", doughnut: "도넛", scatter: "분산형", radar: "방사형", bubble: "거품", stock: "주식", surface: "표면", surface3D: "표면" };
const NEW_KIND: Record<string, string> = { waterfall: "폭포", treemap: "트리맵", sunburst: "선버스트", funnel: "깔때기", clusteredColumn: "히스토그램", paretoLine: "파레토", boxWhisker: "상자 수염", regionMap: "지도" };

const inside = (el: Maybe, name: string): El[] => el?.kids.flatMap((k) => (k.name === name ? [k] : inside(k, name))) ?? [];
const pieces = (el: El): string => {
  if (el.name === "t" || el.name === "v") return el.text;
  const said = el.kids.map(pieces).join("");
  const rise = el.name === "r" ? num(get(el, "rPr")?.attr.baseline) : 0;
  return rise && said.trim() ? lifted(said, rise > 0 ? "superscript" : "subscript") : said;
};
/** The words of a shape, a chart or a diagram. */
export const wordsIn = (el: Maybe): string => (el ? settled(pieces(el)) : "");
const told = (head: string[], rows: Cell[][]): Table | null => (rows.length ? { head, names: head.map((_, i) => `${i + 1}번째 열`), body: rows } : null);
const word = (text: string): Cell => ({ as: text ? "text" : "blank", text });

/** The numbers inside a chart, as a table. Takes the older c:chartSpace and the newer cx:chartSpace. */
export function chartOf(space: El): ChartTold {
  if (get(space, "chartData")) return newChartOf(space);
  const area = get(space, "chart", "plotArea");
  const groups = (area?.kids ?? []).filter((k) => k.name.endsWith("Chart"));
  const kinds = groups.map((g) => (get(g, "barDir")?.attr.val === "bar" ? "가로 막대" : (KIND[g.name.replace(/Chart$/, "")] ?? "")));
  const kind = [...new Set(kinds.filter(Boolean))].join("·") + " 차트";
  const read = readChart(space, 1, () => null, () => "#000000");
  const amount = (v: number | null, code: string): Cell => {
    const shape = shapeOf(code);
    if (v === null) return BLANK;
    if (shape.as !== "date" && shape.as !== "time") return { as: shape.as, n: v, shape };
    const epoch = get(space, "date1904");
    const old = epoch && on(epoch.attr.val ?? "1");
    // The date renderer cannot distinguish fractional seconds or Excel's fictitious leap day.
    // Preserve the source number when rendering would erase those distinctions or overflow.
    const invalidDate = shape.as === "date" && !old && v >= 60 && v < 61;
    if (invalidDate || v < 0 || v >= (old ? 2957004 : 2958466) || /s\.[0#?]/i.test(code))
      return { as: "number", n: v, shape: { look: PLAIN, text: String } };
    if (shape.as === "time") return { as: "time", n: v, shape };
    return { as: "date", n: old ? v - 24107 : v >= 61 ? v - 25569 : v - 25568, shape };
  };
  const cached = (s: Maybe, ...path: string[]) => get(s, ...path, "numRef", "numCache") ?? get(s, ...path, "numLit");
  const code = (s: Maybe, ...path: string[]) => get(cached(s, ...path), "formatCode")?.text || "General";

  const sers = groups.flatMap((g) => all(g, "ser"));
  const order = sers.map((s, i) => num(get(s, "order")?.attr.val, num(get(s, "idx")?.attr.val, i)));
  const sorted = sers.map((s, i) => ({ s, at: order[i] })).sort((a, b) => a.at - b.at).map((o) => o.s);
  const names = read.rows.series.map((s) => s.name);
  if (sorted.some((s) => get(s, "yVal"))) {
    // Points: every one has a place of its own on both axes.
    const axes = all(area, "valAx").map((a) => wordsIn(get(a, "title")));
    const sized = sorted.some((s) => get(s, "bubbleSize"));
    const values = (s: El, name: string) => {
      const cache = cached(s, name);
      const at = new Map(all(cache, "pt").map((p) => [num(p.attr.idx), +(get(p, "v")?.text.trim() || NaN)]));
      return (i: number) => amount(Number.isFinite(at.get(i)) ? at.get(i)! : null, code(s, name));
    };
    const rows = sorted.flatMap((s, i) => {
      const [x, y, size] = ["xVal", "yVal", "bubbleSize"].map((n) => values(s, n));
      return read.rows.series[i].values.map((_, n) => [word(names[i]), x(n), y(n), ...(sized ? [size(n)] : [])]);
    });
    return { title: read.title, kind, series: names, table: told(["계열", axes[0] || "가로 값", axes[1] || "세로 값", ...(sized ? ["크기"] : [])], rows) };
  }
  const first = sorted.map((s) => get(s, "cat")).find(Boolean);
  const levels = all(get(first, "multiLvlStrRef", "multiLvlStrCache"), "lvl");
  // Names in two storeys: the upper one is written once and holds until the next.
  const upper = levels.slice(1).reverse().map((l) => {
    const at = new Map(all(l, "pt").map((p) => [num(p.attr.idx), get(p, "v")?.text ?? ""]));
    let now = "";
    return read.rows.categories.map((_, i) => (now = at.get(i) ?? now));
  });
  const rows = read.rows.categories.map((c, i) => [word([...upper.map((u) => u[i]), c].filter(Boolean).join(" ")), ...read.rows.series.map((s, k) => amount(s.values[i] ?? null, code(sorted[k], "val")))]);
  return { title: read.title, kind, series: names, table: told(["항목", ...names], rows) };
}

function newChartOf(space: El): ChartTold {
  const chart = get(space, "chart");
  const series = inside(chart, "series");
  const kind = `${NEW_KIND[series[0]?.attr.layoutId] ?? ""} 차트`.trim();
  const names = series.map((s, i) => wordsIn(get(s, "tx", "txData")) || `계열 ${i + 1}`);
  const data = new Map(all(get(space, "chartData"), "data").map((d) => [d.attr.id, d]));
  const tables = series.map((s) => {
    const d = data.get(get(s, "dataId")?.attr.val ?? "") ?? [...data.values()][0];
    const points = (l: Maybe) => new Map(all(l, "pt").map((p) => [num(p.attr.idx), p.text]));
    const labels = all(d, "strDim").flatMap((dim) => all(dim, "lvl").map(points)).reverse();
    const lvl = get(d, "numDim", "lvl");
    const values = points(lvl);
    const shape = shapeOf(lvl?.attr.formatCode || "General");
    const length = Math.max(num(lvl?.attr.ptCount), values.size);
    return Array.from({ length }, (_, i): Cell[] => {
      const raw = values.get(i);
      const n = raw !== undefined && raw !== "" ? +raw : NaN;
      const cell: Cell = !Number.isFinite(n)
        ? raw ? word(raw) : BLANK
        : shape.as === "date"
          ? { as: "date", n: n > 60 ? n - 25569 : n - 25568, shape }
          : { as: shape.as, n, shape };
      return [word(labels.map((l) => l.get(i)).filter(Boolean).join(" ")), cell];
    });
  });
  const rows = tables.length > 1 ? tables.flatMap((t, i) => t.map((r) => [word(names[i]), ...r])) : (tables[0] ?? []);
  return { title: wordsIn(get(chart, "title")), kind, series: names, table: told(tables.length > 1 ? ["계열", "항목", "값"] : ["항목", names[0] ?? "값"], rows) };
}

// ---- cells of a sheet ------------------------------------------------------------------------

/** Excel writes control characters as _x000D_. */
const unescaped = (s: string) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/\r\n?/g, "\n");
/** A switch in a style: <strike/> alone means on. */
const flagged = (el: Maybe) => !!el && el.attr.val !== "0" && el.attr.val !== "false";
const runsOf = (el: El): string => {
  if (el.name === "rPh") return "";
  if (el.name === "t") return el.text;
  const said = el.kids.map(runsOf).join("");
  const look = el.name === "r" ? get(el, "rPr") : undefined;
  if (!look || !said.trim()) return said;
  const placed = lifted(said, get(look, "vertAlign")?.attr.val);
  return flagged(get(look, "strike")) ? crossed(placed) : placed;
};
/** Words of a string that may be in several styles, without the small reading aids over Chinese characters. */
const plain = (el: El) => settled(runsOf(el));
const source = (pkg: Package, path: string | undefined) => {
  const raw = path ? pkg.bytes(path) : undefined;
  return raw ? (raw[0] === 0xff && raw[1] === 0xfe ? raw.toString("utf16le") : raw.toString("utf8")) : "";
};
const column = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const letters = (n: number): string => (n > 26 ? letters(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(65 + ((n - 1) % 26));

/** More filled cells than this are not kept: the rest of such a sheet is left out, and said so. */
const CELLS = 3_000_000;

type Book = { strings: string[]; shapes: Shape[]; frames: ((s: string) => string)[]; /** styles that cross the cell out */ crossed: Set<number>; old: boolean };
type Sheet = {
  /** rows as Excel shows them, without the hidden ones; an empty row stands for any gap */
  lines: Cell[][];
  names: string[];
  hidden: { rows: number; cols: number };
  unsaved: number;
  cutAt: number;
  rest: El;
};

async function readSheet(xml: string, book: Book, pace: Pace): Promise<Sheet> {
  // Rows are read one by one: as a tree a big sheet would take gigabytes.
  const data = /<(?:\w+:)?sheetData\b[^>]*>[\s\S]*<\/(?:\w+:)?sheetData>/;
  const body = xml.match(data)?.[0] ?? "";
  const rest = parseXml(xml.replace(data, ""));
  const cols = get(rest, "cols");
  const away = new Set<number>();
  for (const c of all(cols, "col")) if (on(c.attr.hidden) || num(c.attr.width, -1) === 0) for (let i = num(c.attr.min); i <= Math.min(num(c.attr.max), 16384); i++) away.add(i);

  const rows = new Map<number, Cell[]>();
  const gone = new Set<number>();
  let unsaved = 0;
  let count = 0;
  let cutAt = 0;
  let r = 0;
  for (const [, attrs, inner] of body.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    if (pace.due()) await pace.rest();
    r = +(attrs.match(/\br\s*=\s*["'](\d+)/)?.[1] ?? r + 1);
    if (/\bhidden\s*=\s*["'](1|true)["']/.test(attrs) || /\bht\s*=\s*["']0+(?:\.0+)?["']/.test(attrs)) gone.add(r);
    if (!inner) continue;
    if (count > CELLS) {
      cutAt = r;
      break;
    }
    const cells: Cell[] = [];
    let c = 0;
    for (const [, a, value] of inner.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = a.match(/\br\s*=\s*["']([A-Z]+)/)?.[1];
      c = ref ? column(ref) : c + 1;
      const read = value ? readCell(a, value, book) : null;
      if (read === "unsaved") unsaved++;
      // What somebody crossed out is no longer a number to add up.
      const crossed = book.crossed.size && book.crossed.has(+(a.match(/\bs\s*=\s*["'](\d+)/)?.[1] ?? 0));
      const cell: typeof read = read && read !== "unsaved" && crossed ? { as: "text", text: `~~${textOf(read)}~~` } : read;
      if (cell) (cells[c] = cell === "unsaved" ? { as: "error", text: "(계산 값 없음)" } : cell), count++;
    }
    if (cells.length) rows.set(r, cells);
  }

  const lastRow = Math.max(0, ...[rows.size ? [...rows.keys()].reduce((a, b) => Math.max(a, b)) : 0]);
  let lastCol = 0;
  for (const cells of rows.values()) lastCol = Math.max(lastCol, cells.length - 1);
  for (const m of all(get(rest, "mergeCells"), "mergeCell")) {
    const ref = m.attr.ref?.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!ref) continue;
    const [left, top] = [column(ref[1]), +ref[2]];
    const cell = rows.get(top)?.[left];
    if (!cell) continue;
    const across = range(left, Math.min(column(ref[3]), lastCol)).filter((i) => !away.has(i));
    const down = range(top, Math.min(+ref[4], lastRow)).filter((i) => !gone.has(i));
    // The words of a merged cell stay in sight when its first row or column is hidden.
    down.forEach((y, dy) =>
      across.forEach((x, dx) => {
        const line = rows.get(y) ?? rows.set(y, []).get(y)!;
        line[x] = dy || dx ? { ...BLANK, under: { cell, down: dy > 0, right: dx > 0 } } : { ...cell, wide: across.length };
      }),
    );
  }

  const filled = new Set<number>();
  let hiddenRows = 0;
  const seen = range(1, lastCol).filter((i) => !away.has(i));
  const lines: Cell[][] = [];
  let before = 0;
  for (const y of [...rows.keys()].sort((a, b) => a - b)) {
    const cells = rows.get(y)!;
    if (gone.has(y)) {
      if (cells.some((c) => c && !c.under)) hiddenRows++;
      continue;
    }
    for (const x of away) if (cells[x] && !cells[x].under) filled.add(x);
    for (let i = before + 1; i < y; i++) if (!gone.has(i)) {
      if (lines.length) lines.push([]);
      break;
    }
    before = y;
    lines.push(seen.map((x) => cells[x] ?? BLANK));
  }
  return { lines, names: seen.map((i) => `${letters(i)}열`), hidden: { rows: hiddenRows, cols: filled.size }, unsaved, cutAt, rest };
}
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

const VALUE = /<(?:\w+:)?v(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?v>)/;
function readCell(attrs: string, inner: string, book: Book): Cell | "unsaved" | null {
  const type = attrs.match(/\bt\s*=\s*["'](\w+)/)?.[1] ?? "n";
  const style = +(attrs.match(/\bs\s*=\s*["'](\d+)/)?.[1] ?? 0);
  const vm = inner.match(VALUE);
  const raw = vm ? (vm[1] ?? "").trim() : undefined;
  const words = (s: string): Cell | null => (s.trim() ? { as: "text", text: (book.frames[style] ?? String)(s.trim()) } : null);
  if (type === "inlineStr") return words(unescaped(plain(parseXml(`<x>${inner}</x>`))));
  if (raw === undefined || (raw === "" && type !== "str")) return /<(?:\w+:)?f[\s>/]/.test(inner) ? "unsaved" : null;
  if (type === "s") return words(book.strings[+raw] ?? "");
  if (type === "str") return words(unescaped(parseXml(`<x>${raw}</x>`).text));
  if (type === "b") return { as: "bool", text: raw === "1" || raw === "true" ? "TRUE" : "FALSE" };
  if (type === "e") return { as: "error", text: raw };
  if (type === "d") {
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (iso) {
      const [, y, mo, d, hh, mm, ss] = iso;
      const hasTime = hh !== undefined && (+hh > 0 || +mm > 0 || +(ss ?? 0) > 0);
      const t = Date.UTC(+y, +mo - 1, +d, +(hh ?? 0), +(mm ?? 0), +(ss ?? 0));
      const date = new Date(t);
      if (date.getUTCFullYear() !== +y || date.getUTCMonth() + 1 !== +mo || date.getUTCDate() !== +d) return words(raw);
      return { as: "date", n: t / 864e5, shape: shapeOf(hasTime ? (+(ss ?? 0) ? "yyyy-mm-dd h:mm:ss" : "yyyy-mm-dd h:mm") : "yyyy-mm-dd") };
    }
    const t = Date.parse(raw);
    return Number.isFinite(t) ? { as: "date", n: t / 864e5, shape: shapeOf(raw.includes("T") ? "yyyy-mm-dd h:mm" : "yyyy-mm-dd") } : words(raw);
  }
  const n = +raw;
  if (!Number.isFinite(n)) return words(raw);
  const shape = book.shapes[style] ?? shapeOf("General");
  if (shape.as !== "date") return { as: shape.as, n, shape };
  if (n < 0 || n >= 2958466) return { as: "number", n, shape: shapeOf("General") };
  if (n < 1 && !book.old) return n ? { as: "time", n, shape: shapeOf("h:mm") } : null; // a date worked out from an empty cell
  // Excel believes that 1900 had a 29th of February.
  return { as: "date", n: book.old ? n - 24107 : n > 60 ? n - 25569 : n - 25568, shape };
}

// ---- tables on a sheet -----------------------------------------------------------------------

type Area = { top: number; bottom: number; left: number; right: number };
const amount = (c: Cell | undefined) => c?.as === "number" || c?.as === "percent";

/** Separate tables on one sheet have empty rows or columns between them. An empty line inside one table does not part it. */
function areasOf(lines: Cell[][]): Area[] {
  const used = (y: number, x: number) => {
    const c = lines[y][x];
    return !!c && (c.as !== "blank" || !!c.under);
  };
  const runs = (from: number, to: number, full: (i: number) => boolean) => {
    const out: [number, number][] = [];
    for (let i = from; i <= to; i++)
      if (full(i)) {
        if (out.at(-1)?.[1] === i - 1) out.at(-1)![1] = i;
        else out.push([i, i]);
      }
    return out;
  };
  const columnsIn = (a: Area) => {
    const full = new Set<number>();
    for (let y = a.top; y <= a.bottom; y++) for (let x = a.left; x <= a.right; x++) if (used(y, x)) full.add(x);
    return runs(a.left, a.right, (x) => full.has(x));
  };
  /** The lower part goes on with the numbers of the upper one instead of beginning with a header. */
  const goesOn = (a: Area, b: Area) => {
    if (a.right === a.left || b.left < a.left || b.right > a.right || a.bottom === a.top) return false;
    const first = lines[b.top].slice(b.left, b.right + 1);
    const years = first.filter(amount).every((c) => Number.isInteger(c.n) && c.n! >= 1900 && c.n! <= 2100);
    return !years && range(b.left, b.right).some((x) => amount(lines[b.top][x]) && amount(lines[a.bottom][x]));
  };
  /** A narrow empty column for looks: what follows has no names of its own. */
  const sameTable = (a: Area, left: number, x: [number, number]) => {
    // Beginning with the same name as the one to the left, it is a list of its own.
    if (range(a.top, Math.min(a.top + 1, a.bottom)).some((y) => lines[y][left]?.as === "text" && textOf(lines[y][left]) === textOf(lines[y][x[0]] ?? BLANK))) return false;
    const cells = range(a.top + 1, a.bottom).map((y) => lines[y][x[0]]).filter((c) => c && c.as !== "blank");
    const rows = range(a.top, a.bottom).filter((y) => range(x[0], x[1]).some((i) => used(y, i)));
    return cells.length > 0 && rows.length > (a.bottom - a.top + 1) / 2 && (x[0] === x[1] || cells.filter(amount).length > cells.length / 2);
  };
  const split = (a: Area): Area[] => {
    const rows = runs(a.top, a.bottom, (y) => range(a.left, a.right).some((x) => used(y, x)));
    if (rows.length !== 1 || rows[0][0] !== a.top || rows[0][1] !== a.bottom) {
      const out: Area[] = [];
      for (const [top, bottom] of rows) {
        const parts = split({ ...a, top, bottom });
        const last = out.at(-1);
        if (last && parts.length === 1 && goesOn(last, parts[0])) last.bottom = bottom;
        else out.push(...parts);
      }
      return out;
    }
    const cols = columnsIn(a).reduce<[number, number][]>((list, c) => {
      const last = list.at(-1);
      if (last && last[1] > last[0] && sameTable(a, last[0], c)) last[1] = c[1];
      else list.push([...c]);
      return list;
    }, []);
    if (cols.length === 1) return [{ ...a, left: cols[0][0], right: cols[0][1] }];
    return cols.flatMap(([left, right]) => split({ ...a, left, right }));
  };
  const width = lines.reduce((w, l) => Math.max(w, l.length), 0);
  return lines.length && width ? split({ top: 0, bottom: lines.length - 1, left: 0, right: width - 1 }) : [];
}

// ---- the workbook ----------------------------------------------------------------------------

/** `whole`: nothing of it was left out */
type Piece = { sheet: number; before: string; table: Table | null; after: string; detail: number; text: string; whole: boolean; /** columns that were not added up, where rows were left out */ unsure: string[] };

function write(p: Piece) {
  const { text, whole, unsure = [] } = p.table ? tableText(p.table, p.detail) : { text: "", whole: true };
  p.text = [p.before, text, p.after].filter(Boolean).join("\n\n");
  [p.whole, p.unsure] = [whole, unsure];
}
/** "매출, 비용 외 3개" */
const listed = (names: string[]) => names.slice(0, 3).join(", ") + (names.length > 3 ? ` 외 ${names.length - 3}개` : "");

export const readXlsx: Reader = (bytes, _browser, signal) =>
  guarded("excel", async () => {
    const pace = pacer(signal);
    const { pkg, main } = openOffice(bytes, "excel");
    const workbook = pkg.xml(main)!;
    const links = pkg.links(main);
    const book = await bookOf(pkg, main, pace);
    const missed: string[] = [];
    const album = new Album();
    const sheets = all(get(workbook, "sheets"), "sheet").map((s) => ({ name: s.attr.name ?? "", link: links.get(attr(s, "id") ?? ""), hidden: /hidden/i.test(s.attr.state ?? "") }));
    const shown = sheets.filter((s) => !s.hidden);
    const hidden = sheets.filter((s) => s.hidden).map((s) => s.name);
    if (hidden.length) missed.push(`숨긴 시트 ${hidden.length}개(${listed(hidden)})는 뺐습니다. 필요하면 엑셀에서 숨기기를 풀고 저장해 다시 올려 주세요.`);

    const pieces: Piece[] = [];
    const heads: string[] = [];
    const tails: string[] = [];
    let unsaved = 0;
    let notes = 0;
    /** headers and footers already told: most workbooks say the same on every sheet */
    const said = new Set<string>();
    for (const [at, s] of shown.entries()) {
      heads[at] = `[시트: ${s.name}]`;
      tails[at] = "";
      if (!s.link || s.link.external) continue;
      const isChart = s.link.type === "chartsheet";
      const sheet = isChart ? null : await readSheet(source(pkg, s.link.path), book, pace);
      const [top, bottom] = ["Header", "Footer"].map((kind) => everyPage(get(sheet?.rest, "headerFooter"), kind, s.name, said));
      if (top) heads[at] += `\n\n[머리글]\n${top}`;
      if (sheet) {
        const { rows, cols } = sheet.hidden;
        const out = [rows ? `행 ${rows.toLocaleString("en-US")}개` : "", cols ? `열 ${cols}개` : ""].filter(Boolean).join("와 ");
        if (out) {
          heads[at] += `\n\n(이 시트에서 숨긴 ${out}는 옮기지 않았습니다.)`;
          missed.push(`'${s.name}' 시트에서 숨긴 ${out}는 뺐습니다. 필요하면 숨기기나 필터를 풀고 저장해 다시 올려 주세요.`);
        }
        if (sheet.cutAt) {
          heads[at] += `\n\n(시트가 너무 커서 ${sheet.cutAt.toLocaleString("en-US")}행부터는 읽지 않았습니다. 아래 셈에도 들어 있지 않습니다.)`;
          missed.push(`'${s.name}' 시트는 너무 커서 ${sheet.cutAt.toLocaleString("en-US")}행부터는 읽지 못했습니다. 필요한 부분만 새 파일로 저장해 올려 주세요.`);
        }
        unsaved += sheet.unsaved;
        for (const a of areasOf(sheet.lines)) {
          const cells = sheet.lines.slice(a.top, a.bottom + 1).map((l) => range(a.left, a.right).map((x) => l[x] ?? BLANK));
          const { before, table, after } = toTable(cells, sheet.names.slice(a.left, a.right + 1));
          const piece: Piece = { sheet: at, before: before.join("\n"), table, after: after.join("\n"), detail: 0, text: "", whole: true, unsure: [] };
          if (pace.due()) await pace.rest();
          if (table && table.body.length > 5000) await weigh(table, pace);
          write(piece);
          pieces.push(piece);
        }
      }
      const linked = [...pkg.links(s.link.path).values()];
      notes += linked.filter((l) => l.type === "comments").reduce((n, l) => n + inside(pkg.xml(l.path), "comment").length, 0);
      const files = linked.filter((l) => l.type === "oleObject" || l.type === "package").length;
      if (files) missed.push(`'${s.name}' 시트에 끼워 넣은 다른 파일 ${files}개는 읽지 못했습니다. 그 파일을 따로 저장해 함께 올려 주세요.`);
      // A box tied to a cell writes TRUE or FALSE there. The others keep to themselves what was chosen.
      const boxes = linked.filter((l) => l.type === "ctrlProp").map((l) => pkg.xml(l.path)?.attr ?? {}).filter((a) => /^(CheckBox|Radio|Drop|List|Spin|Scroll)$/.test(a.objectType) && !a.fmlaLink).length;
      if (boxes) missed.push(`'${s.name}' 시트에 얹은 확인란이나 목록 ${boxes}개는 무엇이 골라졌는지 읽지 못했습니다.`);
      const drawing = pkg.linkOf(s.link.path, "drawing");
      const over = drawing ? drawn(pkg, drawing, s.name, album) : { out: [], diagrams: 0 };
      if (over.diagrams) missed.push(`'${s.name}' 시트의 도해(SmartArt) ${over.diagrams}개는 읽지 못했습니다. 필요하면 그림으로 저장해 함께 올려 주세요.`);
      tails[at] = [...over.out, bottom && `[바닥글]\n${bottom}`].filter(Boolean).join("\n\n");
    }
    if (unsaved) missed.push(`수식 ${unsaved.toLocaleString("en-US")}칸에 계산한 값이 들어 있지 않습니다. 엑셀에서 파일을 열어 한 번 저장한 뒤 다시 올려 주세요.`);
    if (notes) missed.push(`셀에 단 메모 ${notes}개는 뺐습니다.`);
    missed.push(...album.missed);

    const { text, shortened } = fit(pieces, heads, tails);
    if (shortened.length) missed.push(`내용이 많아 ${listed(shortened.map((i) => `'${shown[i].name}'`))} 시트는 줄여서 옮겼습니다. 긴 표는 앞뒤 몇 줄과 모든 줄을 셈한 값만 들어 있습니다. 가운데 줄이 필요하면 그 부분만 따로 저장해 올려 주세요.`);
    for (const p of pieces.filter((q) => q.unsure.length)) missed.push(`'${shown[p.sheet].name}' 시트에 있는 긴 표의 ${p.unsure.slice(0, 5).map((c) => `'${c}'`).join(", ")} 열은 읽지 못한 숫자나 뜻이 갈리는 표시(괄호, ▲, ▼), 서로 다른 단위가 있어 합계를 내지 않았습니다. 합계가 필요하면 표에 합계 줄을 넣어 다시 올려 주세요.`);
    return { size: `시트 ${shown.length}개`, text: pieces.length || tails.some(Boolean) ? text : "", pictures: album.pictures, scans: [], missed };
  }, signal);

/** What Excel prints on every page, such as "&L문서번호 가-12&R&P/&N", without page numbers and the name of the sheet. */
function everyPage(el: Maybe, kind: string, sheet: string, said: Set<string>): string {
  const forms = ["odd", ...(on(el?.attr.differentFirst) ? ["first"] : []), ...(on(el?.attr.differentOddEven) ? ["even"] : [])];
  const code = forms.map((f) => get(el, f + kind)?.text ?? "").join("\n");
  const text = code.replace(/&(?:(&)|([LCR])|([PN])(?:[+-]\d+)?|(A)|"[^"]*"|\d{1,3}|K(?:[0-9A-F]{6}|\d\d[+-]\d{3})|[\s\S])/gi, (_, and, side, page, name) => (and ? "&" : side ? "\n" : page ? PAGE : name ? sheet : ""));
  return text.split(/[\r\n]+/).map(unpaged).map((l) => l.trim()).filter((l) => /[\p{L}\p{N}]/u.test(l) && l !== sheet && !said.has(l) && said.add(l)).join("\n");
}

async function bookOf(pkg: Package, main: string, pace: Pace): Promise<Book> {
  const strings: string[] = [];
  for (const [si] of source(pkg, pkg.linkOf(main, "sharedStrings")).matchAll(/<(?:\w+:)?si\s*\/>|<(?:\w+:)?si\b[^>]*>[\s\S]*?<\/(?:\w+:)?si>/g)) {
    strings.push(unescaped(plain(parseXml(si))));
    if (pace.due()) await pace.rest();
  }
  const path = pkg.linkOf(main, "styles");
  const styles = path ? pkg.xml(path) : undefined;
  const custom = new Map(all(get(styles, "numFmts"), "numFmt").map((f) => [num(f.attr.numFmtId), f.attr.formatCode ?? "General"]));
  const forms = all(get(styles, "cellXfs"), "xf");
  const fonts = all(get(styles, "fonts"), "font").map((f) => flagged(get(f, "strike")));
  const codes = forms.map((x) => custom.get(num(x.attr.numFmtId)) ?? BUILTIN[num(x.attr.numFmtId)] ?? "General");
  /** @"님" and the like: words the format adds to words */
  const frame = (code: string) => {
    const tokens = sectionsOf(code).find((s) => s.tokens.some((t) => t.k === "text"))?.tokens ?? [];
    return tokens.some((t) => t.k === "word" && t.s.trim()) ? (s: string) => tokens.map((t) => (t.k === "text" ? s : t.k === "word" ? t.s : "")).join("").trim() : (s: string) => s;
  };
  return { strings, shapes: codes.map(shapeOf), frames: codes.map(frame), crossed: new Set(forms.flatMap((x, i) => (fonts[num(x.attr.fontId)] ? [i] : []))), old: on(get(pkg.xml(main), "workbookPr")?.attr.date1904) };
}

/** Charts, text boxes and pictures that lie over the cells. */
function drawn(pkg: Package, path: string, sheet: string, album: Album): { out: string[]; diagrams: number } {
  const links = pkg.links(path);
  const out: string[] = [];
  let diagrams = 0;
  const walk = (el: El): void => {
    if (el.name === "AlternateContent") {
      const pick = get(el, "Choice") ?? get(el, "Fallback");
      pick?.kids.forEach(walk);
    } else if (el.name === "chart" && attr(el, "id")) {
      const space = pkg.xml(links.get(attr(el, "id")!)?.path ?? "");
      if (!space) return;
      const { title, kind, series } = chartOf(space);
      out.push(`[차트: ${title.replace(/\s+/g, " ").trim() || "제목 없음"}, ${kind}${series.length ? `, 계열 ${listed(series)}` : ""}]`);
    } else if (el.name === "relIds") diagrams++;
    else if (el.name === "txBody") {
      const words = all(el, "p").map((p) => wordsIn(p).trim()).filter(Boolean).join("\n");
      if (words) out.push(`[글상자]\n${words}`);
    } else if (el.name === "pic") {
      const link = links.get(attr(inside(el, "blip")[0], "embed") ?? "");
      const about = altText(get(el, "nvPicPr", "cNvPr")?.attr.descr);
      if (link && album.add(link.path, pkg.bytes(link.path), [`'${sheet}' 시트`, about].filter(Boolean).join(". "))) out.push(`[그림${about ? `: ${about}` : ""}]`);
    } else el.kids.forEach(walk);
  };
  const root = pkg.xml(path);
  if (root) walk(root);
  return { out, diagrams };
}

/** Shortens the longest tables step by step until the whole workbook fits. */
function fit(pieces: Piece[], heads: string[], tails: string[]): { text: string; shortened: number[] } {
  const shortened = new Set(pieces.filter((p) => !p.whole).map((p) => p.sheet));
  const whole = () => heads.map((h, i) => [h, ...pieces.filter((p) => p.sheet === i).map((p) => p.text), tails[i]].filter(Boolean).join("\n\n")).join("\n\n");
  let total = whole().length;
  const change = (p: Piece, work: () => void) => {
    const was = p.text.length;
    work();
    total += p.text.length - was;
    if (!p.whole) shortened.add(p.sheet);
  };
  while (total > ROOM) {
    const p = pieces.filter((q) => q.table && q.detail < DETAILS - 1).sort((a, b) => b.text.length - a.text.length)[0];
    if (!p) break;
    change(p, () => (p.detail++, write(p)));
  }
  // Still too long: words outside tables, or very many small tables. What does not fit is named, not dropped in silence.
  for (const p of [...pieces].sort((a, b) => b.text.length - a.text.length)) {
    if (total <= ROOM) break;
    if (p.text.length > 2000) change(p, () => (p.whole = false, p.text = p.text.slice(0, 1500).replace(/\n[^\n]*$/, "") + `\n\n(글자 ${p.text.length.toLocaleString("en-US")}자 가운데 앞부분만 옮겼습니다.)`));
  }
  if (total > ROOM) {
    let room = ROOM - heads.join("").length - heads.length * 60;
    const left = new Set<number>();
    for (const p of pieces) {
      room -= p.text.length + 2;
      if (room < 0) change(p, () => (p.whole = false, p.text = "")), left.add(p.sheet);
    }
    for (const i of left) heads[i] += "\n\n(내용이 많아 이 시트의 일부나 전부를 옮기지 못했습니다.)";
  }
  return { text: whole().trim(), shortened: [...shortened].sort((a, b) => a - b) };
}
