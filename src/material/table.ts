import { createHash } from "node:crypto";
import { posix } from "node:path";
import { crc32 } from "node:zlib";
import { Package } from "../read/package.ts";
import type { Maybe } from "../read/xml.ts";
import { Unreadable, type Picture } from "./types.ts";

/** What Word and Excel files share: how they are opened, their pictures, and tables told in words a model can use. */

// ---- opening ---------------------------------------------------------------------------------

const APPS = {
  word: { name: "워드", ext: ".docx", old: ".doc", root: "document", folder: "word/" },
  excel: { name: "엑셀", ext: ".xlsx", old: ".xls", root: "workbook", folder: "xl/" },
};
export type App = keyof typeof APPS;

/** Beyond this an attached file is a mistake or a trap. */
const UNPACKED = 500 * 2 ** 20;

const damaged = (app: App) => `파일이 손상되었거나 끝까지 저장되지 않았습니다. ${APPS[app].name}에서 열리는지 보고, ${APPS[app].ext}로 다시 저장한 뒤 올려 주세요.`;

/** Whatever goes wrong inside a reader reaches the person as a sentence. Who stops the reading gets the reason back. */
export async function guarded<T>(app: App, work: () => T | Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await work();
  } catch (e) {
    signal?.throwIfAborted();
    throw e instanceof Unreadable ? e : new Unreadable(damaged(app), { cause: e });
  }
}

/** A long reading lets the rest of the program go on now and then: `if (pace.due()) await pace.rest();`. The signal ends it there. */
export function pacer(signal?: AbortSignal) {
  let last = performance.now();
  return {
    due: () => performance.now() - last > 25,
    async rest() {
      await new Promise((go) => setImmediate(go));
      signal?.throwIfAborted();
      last = performance.now();
    },
  };
}
export type Pace = ReturnType<typeof pacer>;

/** The parts of a .docx or .xlsx and the path of its main part. */
export function openOffice(bytes: Buffer, app: App): { pkg: Package; main: string } {
  const { name, ext, root } = APPS[app];
  const stranger = strangerIn(bytes, app);
  if (stranger) throw new Unreadable(stranger);
  const listed = directory(bytes);
  if (!listed) throw new Unreadable(damaged(app));
  if (listed.locked) throw new Unreadable(`암호가 걸린 파일입니다. 암호를 없애고 ${ext}로 저장한 뒤 올려 주세요.`);
  if (listed.entries.reduce((sum, e) => sum + e.size, 0) > UNPACKED) throw new Unreadable("압축을 풀면 500MB가 넘는 파일이라 열지 않았습니다. 필요한 부분만 새 파일로 저장해 올려 주세요.");

  const pkg = new Package(listed.bytes);
  // A flipped bit can turn one number into another and still unpack, so the words and numbers are checked.
  for (const e of listed.entries) {
    const part = /\.(xml|rels)$/i.test(e.name) ? pkg.bytes(e.name) : undefined;
    if (part && (part.length !== e.size || crc32(part) >>> 0 !== e.crc)) throw new Unreadable(damaged(app));
  }

  const main = pkg.linkOf("", "officeDocument") ?? pkg.names().find((n) => n.endsWith(`/${root}.xml`));
  if (main?.endsWith(".bin")) throw new Unreadable(`이진 형식의 엑셀 파일(.xlsb)입니다. 엑셀에서 열어 ${ext}로 다시 저장한 뒤 올려 주세요.`);
  if (main && pkg.bytes(main) && pkg.xml(main)?.name === root) return { pkg, main };
  const kind = pkg.bytes("mimetype")?.toString() ?? "";
  if (/hwp/i.test(kind)) throw new Unreadable(HWP);
  const other = Object.values(APPS).find((a) => a.root !== root && main?.startsWith(a.folder));
  if (other) throw new Unreadable(`이름은 ${ext}이지만 속은 ${other.name} 파일입니다. 이름 끝을 ${other.ext}로 바꿔 다시 올려 주세요.`);
  throw new Unreadable(`${name} 파일이 아닙니다. ${name}에서 ${ext}로 저장한 파일을 올려 주세요.`);
}

const HWP = "한글 문서입니다. 한글에서 PDF나 워드 문서(.docx)로 저장한 뒤 올려 주세요.";

/** Files that are not a zip at all, told apart by how they begin. */
function strangerIn(b: Buffer, app: App): string | null {
  const { name, ext, old } = APPS[app];
  if (!b.length) return "빈 파일입니다. 파일을 다시 내려받거나 저장한 뒤 올려 주세요.";
  const again = `${name}에서 열어 ${ext}로 다시 저장한 뒤 올려 주세요.`;
  if (b.length > 8 && b.readUInt32BE(0) === 0xd0cf11e0) {
    if (b.includes("HWP Document File")) return HWP;
    if (b.includes(Buffer.from("EncryptedPackage", "utf16le"))) return `암호가 걸린 ${name} 파일입니다. ${name}에서 열어 암호를 없애고 ${ext}로 저장한 뒤 올려 주세요.`;
    return `옛 형식(${old})이거나 암호가 걸린 파일입니다. ${name}에서 열어 암호 없이 ${ext}로 저장한 뒤 올려 주세요.`;
  }
  if (b.toString("latin1", 0, 2) === "PK") return null;
  const head = b.toString("utf8", 0, 400).replace(/^\uFEFF/, "").trimStart();
  if (/^<(!doctype|html|head|meta|table|style|\?xml)/i.test(head)) return `이름만 ${name}이고 속은 웹 문서인 파일입니다. ${again}`;
  if (head.startsWith("{\\rtf")) return `서식 있는 텍스트(RTF) 파일입니다. ${again}`;
  return `${name} 파일이 아닙니다. ${name}에서 ${ext}로 저장한 파일을 올려 주세요.`;
}

/** An attribute whatever its prefix: programs differ in what they call the same namespace. */
export function attr(el: Maybe, name: string): string | undefined {
  if (!el) return undefined;
  const own = el.attr["w:" + name] ?? el.attr["r:" + name] ?? el.attr[name];
  return own ?? Object.entries(el.attr).find(([k]) => k.endsWith(":" + name))?.[1];
}

type Entry = { name: string; crc: number; size: number };

/**
 * What the zip says about itself, before anything is unpacked. Some Java programs that make the .xlsx files
 * people download write 64-bit sizes for small files too; src/zip.ts reads only 32-bit ones, so the numbers
 * are copied to where it looks.
 */
function directory(b: Buffer): { entries: Entry[]; locked: boolean; bytes: Buffer } | null {
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) return null;
  let bytes = b;
  const fix = (write: (copy: Buffer) => void) => {
    if (bytes === b) bytes = Buffer.from(b);
    write(bytes);
  };
  let count = b.readUInt16LE(end + 10);
  let p = b.readUInt32LE(end + 16);
  if ((count === 0xffff || p === 0xffffffff) && end >= 20 && b.readUInt32LE(end - 20) === 0x07064b50) {
    const wide = Number(b.readBigUInt64LE(end - 12));
    if (wide + 56 > b.length) return null;
    count = Number(b.readBigUInt64LE(wide + 32));
    p = Number(b.readBigUInt64LE(wide + 48));
    if (count > 0xffff || p > b.length) return null;
    fix((c) => (c.writeUInt16LE(count, end + 10), c.writeUInt32LE(p, end + 16)));
  }
  const entries: Entry[] = [];
  let locked = false;
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) return null;
    const [nameLength, extra, comment] = [28, 30, 32].map((at) => b.readUInt16LE(p + at));
    const from = p + 46 + nameLength;
    // packed size, size, offset: in the extra field they stand as size, packed size, offset
    const real = new Map([24, 20, 42].map((at) => [at, b.readUInt32LE(p + at)]));
    if ([...real.values()].includes(0xffffffff))
      for (let q = from; q + 4 <= from + extra; q += 4 + b.readUInt16LE(q + 2)) {
        if (b.readUInt16LE(q) !== 1) continue;
        let at = q + 4;
        for (const [field, value] of real)
          if (value === 0xffffffff) {
            const long = Number(b.readBigUInt64LE(at));
            at += 8;
            real.set(field, long);
            if (long < 0xffffffff) fix((c) => c.writeUInt32LE(long, p + field));
          }
      }
    if (b.readUInt16LE(p + 8) & 1) locked = true;
    if (real.get(42)! + real.get(20)! > b.length) return null;
    entries.push({ name: b.toString("utf8", p + 46, from), crc: b.readUInt32LE(p + 16), size: real.get(24)! });
    p = from + extra + comment;
  }
  return { entries, locked, bytes };
}

// ---- pictures --------------------------------------------------------------------------------

/** Kind and size of a picture from its own bytes: names in Office files are not to be trusted. */
export function pixels(b: Buffer): { ext: Picture["ext"]; w: number; h: number } | null {
  if (b.length < 26) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return { ext: "png", w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.toString("latin1", 0, 4) === "GIF8") return { ext: "gif", w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.readUInt16BE(0) !== 0xffd8) return null;
  for (let p = 2; p + 9 < b.length; ) {
    if (b[p] !== 0xff) return null;
    const mark = b[p + 1];
    if (mark === 0xff) p++;
    else if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { ext: "jpeg", h: b.readUInt16BE(p + 5), w: b.readUInt16BE(p + 7) };
    else p += 2 + b.readUInt16BE(p + 2);
  }
  return null;
}

/** The pictures of one file: each once, without the tiny ones, and a count of those nobody can use. */
export class Album {
  readonly pictures: Picture[] = [];
  private readonly known = new Map<string, Picture | null>();
  private readonly lost = new Map<string, number>();

  /** The picture as it is kept, or null when it is left out. */
  add(path: string, bytes: Buffer | undefined, about: string): Picture | null {
    if (!bytes?.length) return null;
    const key = createHash("sha1").update(bytes).digest("hex");
    const known = this.known.get(key);
    if (known !== undefined) return known;
    const size = pixels(bytes);
    if (!size) {
      const kind = posix.extname(path).slice(1).toUpperCase() || "모르는 형식";
      this.lost.set(kind, (this.lost.get(kind) ?? 0) + 1);
    }
    const kept = size && size.w >= 64 && size.h >= 64 ? { name: posix.basename(path), bytes, ...size, about } : null;
    this.known.set(key, kept);
    if (kept) this.pictures.push(kept);
    return kept;
  }
  get missed(): string[] {
    const count = [...this.lost.values()].reduce((a, b) => a + b, 0);
    return count ? [`그림 ${count}개는 읽을 수 없는 형식(${[...this.lost.keys()].join(", ")})이라 뺐습니다. 필요하면 PNG로 바꿔 넣고 다시 저장해 주세요.`] : [];
  }
}

/** Alternative text a person would recognise: no file names, no notes Office adds by itself. */
export function altText(text = ""): string {
  const clean = text.replace(/(자동 생성된 설명|Description automatically generated|AI가? 생성한? ?콘텐츠는.*|AI-generated content may be incorrect\.?)/gi, "").replace(/\s+/g, " ").trim();
  return /[\\/][^\s\\/]+[\\/]|^\S+\.(png|jpe?g|gif|bmp|tiff?|emf|wmf|svg|webp)$/i.test(clean) ? "" : clean.replace(/[.,]$/, "");
}

// ---- words cut into runs ---------------------------------------------------------------------

/** Office cuts a line into many runs. What is crossed out, raised or lowered stands between marks until the line is whole. */
export const crossed = (s: string) => `\u0002${s}\u0003`;
export const lifted = (s: string, how: string | undefined) => (how === "superscript" ? `\u0004${s}\u0005` : how === "subscript" ? `\u0006${s}\u0007` : s);

/** Turns the marks into text: ~~12,000~~, 10^6, 51,077^1). Without them a raised 1 would become a digit of the number before it. */
export function settled(s: string): string {
  if (!/[\u0002-\u0007]/.test(s)) return s;
  return s
    .replace(/\u0003(\s*)\u0002/g, "$1").replace(/\u0002(\s*)/g, "$1~~").replace(/(\s*)\u0003/g, "~~$1")
    .replace(/\u0005(\s*)\u0004|\u0007(\s*)\u0006/g, "$1$2")
    // A small 1 over a small 2 is a half: 2 1/2.
    .replace(/(\d?)\u0004(\d+)(?:[/⁄]\u0005|\u0005[/⁄])\u0006(\d+)\u0007/g, (_, before: string, a: string, b: string) => `${before && before + " "}${a}/${b}`)
    .replace(/(.?)\u0004(\s*)([^\u0005]*?)(\s*)\u0005(?=(\d?))/gsu, (_, before: string, gap: string, up: string, end: string, next: string) => {
      // 1st and Brand™ read well as they are, and so does [각주 1].
      const apart = /[^\s([{<“‘]/.test(before) && /^[\p{L}\p{N}*†‡§(+−–-]/u.test(up) && !/^[a-z]{2,}\.?$/i.test(up);
      return before + (apart ? "^" : gap) + up + (end || (next && /\d$/.test(up) ? " " : ""));
    })
    .replace(/(\d?)\u0006([^\u0007]*)\u0007(?=(\d?))/g, (_, before: string, down: string, next: string) => before + (before && /^\d/.test(down) ? "_" : "") + down + (next && /\d$/.test(down) ? " " : ""));
}

/** Where a header or footer prints the number of the page, or how many there are. */
export const PAGE = "\u0001";
/** "대외비 - 3 / 12쪽 -" is "대외비": a file has no pages to number until it is printed. */
export function unpaged(s: string): string {
  if (!s.includes(PAGE)) return s;
  const kw = "(?:pages?|pg|p|of|총|전체|중|제|의)(?![\\p{L}\\p{N}])\\.?";
  const unit = "(?:쪽|페이지|면)";
  const word = `(?<![\\p{L}\\p{N}])(?:${kw}|${unit}(?![\\p{L}\\p{N}])\\.?)`;
  const near = `(?:[\\s|·~–—―/-]+|${unit}|(?<![\\p{L}\\p{N}])${kw})*`;
  return s.replace(/(\s)\s+/g, "$1").replace(new RegExp(`(?:${word}|[\\s|·~–—―([<-]+)*${PAGE}(?:${near}${PAGE})*(?:\\s*(?:pages?|쪽|페이지|면)(?![\\p{L}\\p{N}]))?[\\s|·~–—―)\\]>.-]*`, "giu"), " ").replace(/ {2,}/g, " ").replace(/^[\s,]+|[\s,]+$|^[^\p{L}\p{N}]+$/gu, "");
}

// ---- cells -----------------------------------------------------------------------------------

/** What stands around a number: 1234 as "₩1,234", 0.12 as "12%". */
export type Look = { pre: string; post: string; scale: number; digits: number; comma: boolean };
export const PLAIN: Look = { pre: "", post: "", scale: 1, digits: 0, comma: false };

export type Cell = {
  as: "blank" | "text" | "number" | "percent" | "code" | "date" | "time" | "bool" | "error";
  text?: string;
  /** a number, or for dates the days since 1970 */
  n?: number;
  /** how the number is written when `text` is not given */
  shape?: { look: Look; text(n: number): string };
  /** a cell hidden under a merged one */
  under?: { cell: Cell; down: boolean; right: boolean };
  /** columns a merged cell covers */
  wide?: number;
  /** an amount of a file in which every cell is text, so that nothing is odd about it */
  plain?: true;
};
export const BLANK: Cell = { as: "blank", text: "" };
export const textOf = (c: Cell): string => c.text ?? c.shape!.text(c.n!);

/** 0.1 + 0.2 is 0.3 to everyone but a computer. */
export const clean = (v: number) => (Number.isInteger(v) ? v : +v.toPrecision(14));
export function places(v: number): number {
  const [head, power] = String(Math.abs(clean(v))).split("e");
  return Math.max(0, (head.split(".")[1]?.length ?? 0) - (power ? +power : 0));
}

/** Rounds the number people see: 1.005 is 1.01, although the computer keeps a little less than 1.005. */
function rounded(v: number, digits: number): number {
  const abs = Math.abs(v);
  const s = String(clean(abs));
  if (s.includes("e")) return abs;
  const scaled = +`${s}e${digits}`;
  if (!Number.isFinite(scaled) || Math.abs(scaled) >= 1e20) return abs;
  const out = +(Math.round(scaled) + `e-${digits}`);
  return Number.isFinite(out) ? out : abs;
}
/** The number in its look, with this many decimals. */
export function wear(v: number, look: Look, digits: number, comma = look.comma): string {
  const [whole, rest] = rounded(v, Math.min(digits, 20)).toFixed(Math.min(digits, 20)).split(".");
  const zero = !/[1-9]/.test(whole + (rest ?? ""));
  return (v < 0 && !zero ? "-" : "") + look.pre + (comma ? whole.replace(/\B(?=(\d{3})+$)/g, ",") : whole) + (rest ? "." + rest : "") + look.post;
}

const DAY = 864e5;
export const dayOf = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / DAY;
const realDay = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y < 2200 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() / DAY : null;
};
/** 2026-03-05, 2026.3.5., 2026년 3월 5일, 20260305, 2026년 3월 */
function dayIn(t: string): number | null {
  const m = t.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})(?:\s*[-./월]\s*(\d{1,2})\s*[.일]?)?\s*월?(?:\s*\(.\))?(?:[\sT]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/) ?? t.match(/^(\d{4})(\d{2})(\d{2})$/);
  return m && realDay(+m[1], +m[2], +(m[3] ?? 1));
}

/** Counting words that name a place in a row instead of an amount: 3월, 2분기, 1위 */
const ORDINAL = /^(년|월|일|분기|반기|위|층|번|호|차|회차|주차|주|학년|반|등|등급|기|조|항|급|관|동|시|분|초|세대)$/;

const SQUARE = "(?:mm|cm|m|km)(?:\\^?[23]|[²³])";
const AREA = new RegExp(SQUARE + "$");
const NUMBER = new RegExp(`^([-−–－+△]?)\\s*([₩$€¥£]?)\\s*([-−–－]?)(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?\\s*(%|[가-힣]{1,4}|${SQUARE}|[a-zA-Z]{1,3}|㎡|㎞|㎏)?(-?)$`);
/** The mark of a note behind a number: 51,077^1), 312*, 12.5%^2. A bare raised digit could be a power, except behind a comma, a % or a Korean unit. */
const NOTE = /(?<=[\d)%가-힣a-z-])(?:\^(?:주?\s?[\p{L}\d,]{1,4}\)|\([\p{L}\d]{1,3}\))|\^?[*†‡§]{1,3}|[¹²³⁰-⁹]+⁾)$|(?<=,\d{3}|,\d{3}\.\d+|[%가-힣])\^\d{1,2}$/u;
/** The same without the mark of a note. */
const unnoted = (t: string) => (t.includes("^") || ")*†‡§⁾".includes(t.at(-1)!) ? t.replace(NOTE, "") : t);

/** Reads a cell that is only text, as in Word: is it an amount, a day, or words? */
export function cellOf(text: string): Cell {
  const t = text.trim();
  if (!t || /^[-–—]$/.test(t)) return { as: "blank", text: t };
  if (!/\d/.test(t)) return { as: "text", text: t };
  const day = dayIn(t);
  if (day !== null) return { as: "date", text: t, n: day };
  const m = t.includes("\n") ? null : unnoted(t).replace(/％$/, "%").match(NUMBER); // two lines are not one number
  if (!m || (m[6] && ORDINAL.test(m[6]))) return { as: "text", text: t };
  if (/^0\d/.test(m[4])) return { as: "code", text: t };
  const size = +(m[4].replace(/,/g, "") + (m[5] ?? ""));
  // Some programs write the minus behind: 1,234-. Behind money it closes the amount: ₩50,000-, 15,000원-.
  const sign = /[^+]/.test(m[1] + m[3] + (m[2] || m[6] ? "" : m[7])) ? -1 : 1;
  const percent = m[6] === "%" || m[6] === "퍼센트";
  const look: Look = { pre: m[2], post: m[6] ?? "", scale: percent ? 100 : 1, digits: (m[5]?.length ?? 1) - 1, comma: m[4].includes(",") };
  return { as: percent ? "percent" : "number", text: t, n: clean((sign * size) / look.scale), shape: { look, text: () => t } };
}

/** A cell of Word. An area and a number with a note may be the heading of a column: 59m², 20대*. They stay words, and are still added up where they are the data. */
export function cellIn(text: string): Cell {
  const c = cellOf(text);
  const t = text.trim();
  return amount(c) && (AREA.test(t) || unnoted(t) !== t || /-$/.test(t)) ? { as: "text", text: t, plain: true } : c;
}

/** Marks people type for a minus. All but △ have a second use: ▲ also says "up", brackets hold a part of the number above, and a dash closes an amount. */
type Mark = "()" | "-" | "▲" | "▼" | "▽" | "△";
/** A number behind such a mark, read as a minus. Only the whole column can tell whether it is one. */
function markedOf(c: Cell): { mark: Mark; cell: Cell } | null {
  if (amount(c)) return c.text?.trim()[0] === "△" ? { mark: "△", cell: c } : c.n! < 0 && /\d\s*-$/.test(c.text?.trim() ?? "") ? { mark: "-", cell: c } : null;
  if (c.as !== "text" || !/[(▲▼▽]/.test(c.text!)) return null;
  const t = c.text!.trim();
  const [, pre, inner, post] = unnoted(t).match(/^([₩$€¥£]?)\s*\(\s*([^()]*)\)\s*([^()]*)$/) ?? [];
  const mark = inner !== undefined ? "()" : /^[▲▼▽]/.test(t) ? (t[0] as Mark) : null;
  if (!mark) return null;
  const cell = cellOf(mark === "()" ? pre + inner + post : t.slice(1));
  return amount(cell) && cell.n! >= 0 && !/^[-−–－+△]/.test(cell.text!) ? { mark, cell: { ...cell, text: t, n: cell.n && -cell.n } } : null;
}

// ---- Markdown --------------------------------------------------------------------------------

const inCell = (s: string) => s.trim().replace(/\s*\n\s*/g, " / ").replace(/\s+/g, " ").replace(/\|/g, "\\|");

/** The first row is the header. Line breaks inside a cell become " / ". */
export function markdownTable(rows: string[][]): string {
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!width) return "";
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => inCell(r[i] ?? "")).join(" | ")} |`;
  return [line(rows[0]), `|${" --- |".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
}

// ---- from a grid of cells to a table ---------------------------------------------------------

export type Table = { head: string[]; /** what to call a column without a name */ names: string[]; body: Cell[][] };

const own = (row: Cell[]) => row.filter((c) => c.as !== "blank");
const amount = (c: Cell) => c.as === "number" || c.as === "percent";
/** An amount kept as text: 5,000원, (1,200), ▲3.5%. Bare digits may be the name of a room or an order. */
const typedAmount = (c: Cell) => c.as === "text" && /,\d{3}|%|[₩$€¥£▲▼▽]|\d원/.test(textOf(c)) && (amount(cellOf(textOf(c))) || !!markedOf(c));
const yearly = (v: number | undefined) => v !== undefined && Number.isInteger(v) && v >= 1900 && v <= 2100;

/** Years and 1, 2, 3 … name columns; other numbers are the data itself. */
function canName(row: Cell[]): boolean {
  const found = row.filter(amount).map((c) => c.n!);
  return found.every(yearly) || (found.length > 2 && found.every((v, i) => !i || v === found[i - 1] + 1));
}

/** Takes titles and notes off a block of cells, and turns headers of several rows and merged cells into one plain table. */
export function toTable(cells: Cell[][], names: string[]): { before: string[]; table: Table | null; after: string[] } {
  let rows = cells.filter((r) => own(r).length);
  const keep = names.map((_, i) => i).filter((i) => rows.some((r) => r[i].as !== "blank"));
  rows = rows.map((r) => keep.map((i) => r[i]));
  const width = keep.length;
  const before: string[] = [];
  const after: string[] = [];
  if (width < 2) return { before: rows.map((r) => textOf(r[0])), table: null, after };

  const lone = (r: Cell[] | undefined) => (r && own(r).length === 1 && own(r)[0].as === "text" ? own(r)[0] : null);
  for (let c = lone(rows[0]); c && rows.length > 1; c = lone(rows[0])) {
    // One cell merged over a few columns, but not from the first, is the upper row of a header.
    if ((c.wide ?? 1) > 1 && rows[0].indexOf(c) > 0 && !/단위|^[(※*]/.test(textOf(c))) break;
    before.push(textOf(c));
    rows.shift();
  }
  if (width > 2)
    for (let c = lone(rows.at(-1)); c && rows.length > 2 && (/^([※*주]|\(주|자료|출처|참고)/.test(textOf(c)) || textOf(c).length > 25); c = lone(rows.at(-1))) {
      after.unshift(textOf(c));
      rows.pop();
    }
  if (rows.length < 2) return { before: [...before, ...rows.map((r) => own(r).map(textOf).join(" | "))], table: null, after };

  const depth = headRows(rows);
  const label = (c: Cell) => textOf(c.under ? c.under.cell : c);
  const tiers = rows.slice(0, depth).map((r) => r.map(label));
  // A label typed once over several columns without merging them.
  tiers.slice(0, -1).forEach((t, y) => t.forEach((s, i) => !s && i > 1 && !rows[y][i].under && (t[i] = t[i - 1])));
  const head = keep.map((_, i) => tiers.map((t) => t[i]).filter((s, y, all) => s && all.indexOf(s) === y).join(" "));
  const body = rows.slice(depth).map((r) =>
    r.map((c) => {
      // Words of a merged cell hold for every row under it. An amount does not: repeated, it would be counted twice.
      const over = c.under?.down && !c.under.right ? c.under.cell : undefined;
      if (!over || over.as === "blank") return c;
      return amount(over) || typedAmount(over) ? ({ as: "blank", text: "〃" } satisfies Cell) : over;
    }),
  );
  return { before, table: { head, names: keep.map((i) => names[i]), body }, after };
}

/** How many rows at the top are the header: 0 when the data starts at once. */
function headRows(rows: Cell[][]): number {
  if (!canName(rows[0])) return 0;
  const numbers = (r: Cell[]) => !r.filter(amount).every((c) => yearly(c.n));
  let depth = 1;
  while (depth < 4 && depth < rows.length - 1 && !numbers(rows[depth])) {
    const above = rows[depth - 1];
    const under = above.some((c, i) => ((c.wide ?? 1) > 1 || (c.under?.right && !c.under.down)) && rows[depth][i].as !== "blank");
    const loose = depth === 1 && above.some((c, i) => i > 1 && c.as === "blank" && !c.under && rows[1][i].as === "text") && rows[1].every((c) => c.as === "text" || c.as === "blank") && rows[2].some(amount);
    if (!under && !loose) break;
    depth++;
  }
  return depth;
}

// ---- a table in words ------------------------------------------------------------------------

/** Rows beyond this are more than anybody adds up by reading: they are also split into groups. */
const LONG = 60;
/** How much of a table is written out. Each step says less. */
const DETAIL = [
  { rows: 300, first: 10, last: 5, cols: 100, cell: Infinity, groups: 8, measures: 6, cross: true },
  { rows: 40, first: 6, last: 3, cols: 30, cell: 200, groups: 3, measures: 4, cross: true },
  { rows: 15, first: 3, last: 2, cols: 16, cell: 80, groups: 1, measures: 3, cross: false },
  { rows: 5, first: 1, last: 0, cols: 10, cell: 40, groups: 0, measures: 3, cross: false },
];
export const DETAILS = DETAIL.length;

const count = (n: number) => n.toLocaleString("en-US");

/**
 * The table as Markdown. A long one is told by its first and last rows and by sums worked out from every row,
 * because a model that reads thousands of rows cannot add them up and must not guess. `whole`: every cell is there.
 * `unsure`: columns of numbers that were not added up, because some of them could not be read for certain.
 */
export function tableText(table: Table, detail = 0): { text: string; whole: boolean; unsure?: string[] } {
  const limit = DETAIL[detail];
  const { names, body } = table;
  const shown = Math.min(names.length, limit.cols);
  let whole = shown === names.length;
  const short = (s: string) => {
    if (s.length <= limit.cell) return s;
    whole = false;
    return s.slice(0, limit.cell) + "…";
  };
  const line = (r: Cell[]) => r.slice(0, shown).map((c) => short(textOf(c)));
  const top = table.head.slice(0, shown).map((h, i) => short(h) || (body.length > limit.rows ? names[i] : ""));
  const out: string[] = [];
  if (shown < names.length) out.push(`열 ${names.length}개 가운데 앞 ${shown}개만 옮겼습니다.`);
  // Digesting a table costs more than writing a short one out.
  const sheet = body.length > 12 ? new Digest(table, limit.measures) : null;
  const room = detail || sheet?.measures.length ? limit.rows : 1000; // a list of words cannot be added up, so more of it is shown
  if (body.length <= room) out.push(markdownTable([top, ...body.map(line)]));
  else {
    whole = false;
    const gap = Array.from({ length: shown }, (_, i) => (i ? "" : `(가운데 ${count(body.length - limit.first - limit.last)}줄 줄임)`));
    out.push(`모두 ${count(body.length)}줄인 긴 표입니다. 여기에는 앞 ${limit.first}줄${limit.last ? `과 뒤 ${limit.last}줄` : ""}만 옮겼습니다.`);
    out.push(markdownTable([top, ...body.slice(0, limit.first).map(line), gap, ...(limit.last ? body.slice(-limit.last).map(line) : [])]));
  }
  if (sheet) out.push(...(body.length > Math.min(LONG, limit.rows) ? sheet.long(limit.groups, limit.cross, body.length <= room) : sheet.brief()));
  const unsure = whole ? [] : (sheet?.unsure ?? []);
  return { text: out.filter(Boolean).join("\n\n"), whole, ...(unsure.length ? { unsure } : {}) };
}

// ---- sums from every row ---------------------------------------------------------------------

/** Numbers that only name something. */
const NAMES = /(^|[\s(_])(no\.?|id|code|sku)\)?$|번호|코드|순번|연번|순위|우편|전화|연락처|학번|사번|위도|경도|바코드|계좌/i;
/** Whole numbers that put rows in an order or a class. */
const CLASSES = /연도|년도|^년$|^월$|분기|요일|주차|차수|회차|학년|등급|^반$|층$|^일$|year|month|quarter|week|grade|level/i;
/** Amounts whose sum means nothing: prices of one thing, rates, scores, levels at a moment. */
const LEVELS = /단가|가격|정가|평균|비율|비중|[율률](\s*\(.*\))?$|%|퍼센트|점수|평점|총점|만족도|나이|연령|온도|기온|습도|농도|속도|지수|환율|금리|시세|주가|잔액|잔고|재고|누적|누계|인당|건당|개당|체중|몸무게|신장|\b(price|rate|ratio|percent|pct|share|avg|average|mean|score|age|temp|temperature|index|balance)\b/i;
const MONEY = /매출|금액|판매액|총액|수익|amount|sales|revenue/i;
const TOTAL = /^(총|누)?\s*(합\s*계|소\s*계|총\s*계|누\s*계|총\s*합\s*계|계|평\s*균)$|\s(합계|소계|총계|요약|평균)$|^(grand\s+|sub\s*-?)?totals?$|\stotal$|^(sum|average|avg)$/i;
/** 1월, 2월 … 3분기, 월요일: rows in this order, not by size */
const WEEK = "월화수목금토일";
const inOrder = (s: string): number | null => {
  const m = s.match(/^(\d+)\s*(년|월|일|분기|주차|주|학년|시|차|회차|층|대|세)?$/);
  if (m) return +m[1];
  const d = s.match(/^([월화수목금토일])(요일)?$/);
  return d ? WEEK.indexOf(d[1]) : null;
};

/** Adds without losing the small end (Neumaier). */
class Tally {
  n = 0;
  private sum = 0;
  private lost = 0;
  add(v: number) {
    const t = this.sum + v;
    this.lost += Math.abs(this.sum) >= Math.abs(v) ? this.sum - t + v : v - t + this.sum;
    this.sum = t;
    this.n++;
  }
  get total() {
    return this.sum + this.lost;
  }
}

type Column = {
  i: number;
  name: string;
  /** sum: can be added up. mean: only an average makes sense. group: a few names. names: many names. day: dates. unsure: numbers, but not all of them are certain. */
  use: "sum" | "mean" | "group" | "names" | "day" | "none" | "unsure";
  /** the number or day in each row, or null */
  values: (number | null)[];
  look: Look;
  /** decimals of the most exact number in it */
  digits: number;
  /** rows whose cell is filled with something else than a number though the column holds numbers */
  odd: number[];
  /** those among them that hold a number nobody could read, such as "약 30만원": without them a sum would be wrong */
  unread: number[];
  /** what stands before or around the minus numbers, when it was typed by hand */
  marks: Mark[];
  /** numbers that were stored as text */
  typed: number;
  /** the units that keep it from being added up */
  units: string[];
};

/** What each table holds is worked out once, however often it is written shorter. */
const columns = new WeakMap<Table, Column[]>();
function columnsOf(table: Table): Column[] {
  const known = columns.get(table) ?? [];
  columns.set(table, known);
  for (let i = known.length; i < table.head.length; i++) known.push(columnAt(table, i));
  return known;
}
const columnAt = (table: Table, i: number) => columnOf(inCell(table.head[i]) || table.names[i], i, table.body.map((r) => r[i]));
/** Works out the columns of a very long table ahead of `tableText`, and gives way between them. */
export async function weigh(table: Table, pace: Pace): Promise<void> {
  const known: Column[] = [];
  for (let i = 0; i < table.head.length; i++) {
    known.push(columnAt(table, i));
    if (pace.due()) await pace.rest();
  }
  columns.set(table, known);
}

type Group = { title: string; keys: (string | null)[]; order: string[]; timely: boolean };

class Digest {
  private readonly body: Cell[][];
  private readonly columns: Column[];
  private readonly totals: number[];
  private readonly rows: number[];
  readonly measures: Column[];

  constructor(table: Table, limit: number) {
    this.body = table.body;
    this.columns = columnsOf(table);
    this.totals = this.findTotals();
    const out = new Set(this.totals);
    this.rows = table.body.map((_, i) => i).filter((i) => !out.has(i));
    for (const c of this.columns) {
      [c.odd, c.unread] = [c.odd, c.unread].map((rows) => rows.filter((r) => !out.has(r)));
      if ((c.use === "sum" || c.use === "mean") && c.unread.length) c.use = "unsure";
      else if (c.use === "names" && this.isGroup(c)) c.use = "group";
    }
    this.measures = [...this.columns.filter((c) => c.use === "sum"), ...this.columns.filter((c) => c.use === "mean")].slice(0, limit).sort((a, b) => a.i - b.i);
  }

  get unsure() {
    return this.columns.filter((c) => c.use === "unsure").map((c) => c.name);
  }

  private text(row: number, c: Column) {
    const cell = this.body[row][c.i];
    return cell.as === "blank" ? "" : inCell(textOf(cell)); // "-" is nobody's name
  }
  private isGroup(c: Column) {
    const seen = new Set<string>();
    let filled = 0;
    for (const r of this.rows) {
      const t = this.text(r, c);
      if (!t) continue;
      filled++;
      seen.add(t);
      if (seen.size > 24) return false;
    }
    return seen.size > 1 && seen.size <= filled / 2;
  }

  /** Rows that already add others up. Counting them too would double everything. */
  private findTotals(): number[] {
    const words = this.columns.filter((c) => c.use === "names" || c.use === "day" || c.use === "group" || c.use === "none");
    const named = this.body.flatMap((r, i) => (words.some((c) => r[c.i].as === "text" && TOTAL.test(textOf(r[c.i]).trim())) ? [i] : []));
    if (named.length && named.length < this.body.length / 2) return named;
    // A total nobody named: the last or the first row equals the sum of the rest.
    const sums = this.columns.filter((c) => c.use === "sum" && !c.unread.length);
    for (const at of [this.body.length - 1, 0]) {
      const equal = sums.filter((c) => c.values[at]).map((c) => {
        const rest = new Tally();
        c.values.forEach((v, i) => i !== at && v !== null && rest.add(v));
        return rest.n > 2 && Math.abs(rest.total - c.values[at]!) <= Math.abs(rest.total) * 1e-9;
      });
      if (equal.length && equal.every(Boolean)) return [at];
    }
    return [];
  }

  private say(c: Column, v: number, mean = false): string {
    const real = mean ? v : +v.toFixed(Math.min(c.digits, 12));
    const scaled = clean(real * c.look.scale);
    // The average of a column of won needs no hundredths of a won.
    const few = Math.abs(scaled) >= 1000 && !c.digits ? 0 : Math.abs(scaled) >= 1 || !scaled ? 2 : 3 - Math.floor(Math.log10(Math.abs(scaled)));
    const digits = places(scaled);
    return wear(scaled, c.look, mean || digits > 6 ? Math.min(digits, few) : digits, true).replace(/(\.\d*?)0+(?=\D*$)/, "$1").replace(/\.(?=\D*$)/, "");
  }

  /** Who a row is: its day and names. */
  private who(row: number): string {
    const known = this.columns.filter((c) => c.use === "day" || c.use === "group" || c.use === "names").map((c) => this.text(row, c)).filter(Boolean);
    return known.slice(0, 3).map((s) => (s.length > 30 ? s.slice(0, 30) + "…" : s)).join(", ");
  }

  private stats(): string {
    const edge = (c: Column, pick: (a: number, b: number) => boolean) => {
      let best = -1;
      let same = 0;
      for (const r of this.rows) {
        const v = c.values[r];
        if (v === null) continue;
        if (best < 0 || pick(v, c.values[best]!)) [best, same] = [r, 1];
        else if (v === c.values[best]) same++;
      }
      if (best < 0) return "";
      const who = same > 1 ? `모두 ${count(same)}줄` : this.who(best);
      // Of an endless decimal, what the table shows.
      const seen = places(c.values[best]! * c.look.scale) > 6 ? this.text(best, c) : this.say(c, c.values[best]!);
      return seen + (who ? ` (${who})` : "");
    };
    return markdownTable([
      ["열", "값이 든 줄", "합계", "평균", "가장 작은 값", "가장 큰 값"],
      ...this.measures.map((c) => {
        const t = this.tally(c, this.rows);
        return [c.name, count(t.n), c.use === "sum" ? this.say(c, t.total) : "내지 않음", t.n ? this.say(c, t.total / t.n, true) : "", edge(c, (a, b) => a < b), edge(c, (a, b) => a > b)];
      }),
    ]);
  }
  private tally(c: Column, rows: number[]): Tally {
    const t = new Tally();
    for (const r of rows) if (c.values[r] !== null) t.add(c.values[r]!);
    return t;
  }

  private example(c: Column, rows: number[]): string {
    return rows.length ? `('${this.text(rows[0], c).slice(0, 30)}'${rows.length > 1 ? " 등" : ""})` : "";
  }
  private notes(): string[] {
    const list = (cs: Column[]) => cs.map((c) => `'${c.name}'`).join(", ");
    const means = this.measures.filter((c) => c.use === "mean");
    const odd = this.measures.filter((c) => c.odd.length);
    const typed = this.measures.filter((c) => c.typed);
    const marked = this.measures.filter((c) => c.marks.length);
    const unsure = this.columns.filter((c) => c.use === "unsure");
    const signs = (c: Column) => c.marks.map((m) => (m === "()" ? "괄호" : m)).join(", ");
    const left = this.columns.filter((c) => (c.use === "sum" || c.use === "mean") && !this.measures.includes(c));
    return [
      means.length ? `${list(means)} 열은 더해도 뜻이 없어 합계를 내지 않았습니다.` : "",
      typed.length ? `${list(typed)} 열에는 글자로 저장된 숫자가 있어 숫자로 읽고 셈했습니다.` : "",
      ...marked.map((c) => `'${c.name}' 열에서 ${c.marks[0] === "()" ? "괄호로 묶은" : `${c.marks[0]}를 붙인`} 숫자는 빼는 값(-)으로 읽고 셈했습니다.`),
      odd.length ? `숫자가 아니거나 줄을 그어 지운 칸은 셈에서 뺐습니다: ${odd.map((c) => `'${c.name}' ${count(c.odd.length)}칸${this.example(c, c.odd.filter((r) => /\d/.test(this.text(r, c))))}`).join(", ")}.` : "",
      ...unsure.map((c) => `'${c.name}' 열은 ${c.unread.length ? `숫자로 읽지 못한 칸이 ${count(c.unread.length)}개${this.example(c, c.unread)} 있어` : c.units.length ? `단위가 서로 달라(${c.units.slice(0, 4).map((u) => u || "단위 없음").join(", ")})` : `숫자에 붙은 표시(${signs(c)})가 빼는 값이라는 뜻인지 알 수 없어`} 합계를 내지 않았습니다.`),
      left.length ? `셈하지 않은 숫자 열: ${list(left.slice(0, 20))}.` : "",
    ].filter(Boolean);
  }

  /** "모두" only when every filled cell was counted. */
  private counted(after: string): string {
    return this.measures.some((c) => c.odd.length) ? `${count(this.rows.length)}줄에서 숫자로 적힌 칸만 셈한 ${after}` : `${count(this.rows.length)}줄을 모두 셈한 ${after}`;
  }

  /** For a table that is written out in full: only what a model would get wrong by adding. */
  brief(): string[] {
    if (this.totals.length) return [];
    if (!this.measures.some((c) => c.use === "sum")) return this.unsure.length ? this.notes() : [];
    return [`위 표의 ${this.counted("값입니다")}. 평균은 반올림했습니다.`, this.stats(), ...this.notes()];
  }

  long(limit: number, cross: boolean, shown: boolean): string[] {
    const out = [`아래 값은 ${shown ? "위 표의" : "옮기지 않은 줄까지"} ${this.counted("것입니다")}. 평균과 비중은 반올림했습니다.`];
    if (this.totals.length) {
      const shown = this.totals.slice(0, 5).map((r) => own(this.body[r]).map((c) => inCell(textOf(c))).join(" | "));
      out.push(`표 안에 이미 있는 합계 줄 ${count(this.totals.length)}개는 두 번 세지 않으려고 셈에서 뺐습니다.\n${shown.map((s) => "- " + s).join("\n")}`);
    }
    if (this.measures.length) out.push(this.stats());
    out.push(...this.notes());
    const told = out.length;
    if (!limit) return this.measures.length ? out : this.notes();
    const days = this.columns.find((c) => c.use === "day");
    const groups = this.columns.filter((c) => c.use === "group").map((c) => this.byName(c)).slice(0, limit);
    const times = days ? this.byTime(days) : [];
    for (const g of [...times, ...groups]) out.push(this.split(g));
    if (cross) out.push(this.cross(times.at(-1) ?? groups.find((g) => g.timely), groups));
    for (const c of this.columns) if (c.use === "names") out.push(this.best(c));
    return this.measures.length || out.filter(Boolean).length > told ? out : this.notes();
  }

  private byName(c: Column): Group {
    const keys = this.body.map((_, r) => this.text(r, c) || "(빈칸)");
    const seen = [...new Set(this.rows.map((r) => keys[r]))];
    const timely = seen.every((s) => inOrder(s) !== null || s === "(빈칸)");
    const main = this.main;
    const size = new Map(seen.map((s) => [s, new Tally()]));
    for (const r of this.rows) size.get(keys[r])!.add(main?.use === "sum" ? (main.values[r] ?? 0) : 1);
    const order = seen.sort((a, b) => (timely ? (inOrder(a) ?? Infinity) - (inOrder(b) ?? Infinity) : size.get(b)!.total - size.get(a)!.total));
    return { title: c.name, keys, order, timely };
  }
  /** By year when there are several, then by month; a single month goes by day. */
  private byTime(c: Column): Group[] {
    const parts = c.values.map((v) => (v === null ? null : new Date(Math.floor(v) * DAY)));
    const by = (title: string, key: (d: Date) => string, sort: (d: Date) => number): Group => {
      const at = new Map<string, number>();
      const keys = parts.map((d) => {
        const k = d ? key(d) : "(날짜 없음)";
        at.set(k, d ? sort(d) : Infinity);
        return k;
      });
      const used = new Set(this.rows.map((r) => keys[r]));
      return { title, keys, order: [...used].sort((a, b) => at.get(a)! - at.get(b)!), timely: true };
    };
    const y = (d: Date) => d.getUTCFullYear();
    const m = (d: Date) => d.getUTCMonth() + 1;
    const years = by("연도", (d) => `${y(d)}년`, y);
    const months = by("월", (d) => `${y(d)}년 ${m(d)}월`, (d) => y(d) * 12 + m(d));
    const days = by("날짜", (d) => `${y(d)}년 ${m(d)}월 ${d.getUTCDate()}일`, (d) => d.getTime());
    if (months.order.length < 2) return days.order.length > 1 ? [days] : [];
    return [...(years.order.length > 1 ? [years] : []), ...(months.order.length <= 60 ? [months] : [])];
  }

  /** The number people ask about first. */
  private get main(): Column | undefined {
    const sums = this.measures.filter((c) => c.use === "sum");
    return sums.findLast((c) => MONEY.test(c.name)) ?? sums.at(-1) ?? this.measures[0];
  }

  private split(g: Group): string {
    const sets = new Map<string, number[]>(g.order.map((k) => [k, []]));
    for (const r of this.rows) sets.get(g.keys[r]!)?.push(r);
    const whole = this.measures.map((c) => (c.use === "sum" && this.rows.every((r) => (c.values[r] ?? 0) >= 0) ? this.tally(c, this.rows).total : 0));
    const share = (part: number, all: number) => (all > 0 ? ` (${((part / all) * 100).toFixed(1)}%)` : "");
    const head = this.measures.flatMap((c, i) => (c.use === "sum" ? [`${c.name} 합계${whole[i] ? "(비중)" : ""}`, `${c.name} 평균`] : [`${c.name} 평균`]));
    const rows = [...sets].map(([key, rs]) => [
      key,
      count(rs.length) + (this.measures.length ? "" : share(rs.length, this.rows.length)),
      ...this.measures.flatMap((c, i) => {
        const t = this.tally(c, rs);
        const mean = t.n ? this.say(c, t.total / t.n, true) : "";
        return c.use === "sum" ? [this.say(c, t.total) + share(t.total, whole[i]), mean] : [mean];
      }),
    ]);
    return `${g.title}별 값${g.timely ? "" : "(큰 것부터)"}\n\n${markdownTable([[g.title, "줄 수", ...head], ...rows])}`;
  }

  /** Two ways of splitting at once, for the main number: usually months by branch or product. */
  private cross(time: Group | undefined, groups: Group[]): string {
    const main = this.main;
    const names = groups.filter((g) => g !== time && g.order.length <= 12).sort((a, b) => a.order.length - b.order.length);
    const down = time && time.order.length <= 36 ? time : names[1];
    const across = names[0];
    if (!main || !down || !across || down === across) return "";
    const cells = new Map<string, Tally>();
    for (const r of this.rows) {
      const v = main.values[r];
      if (v === null) continue;
      const key = `${down.keys[r]}\n${across.keys[r]}`;
      (cells.get(key) ?? cells.set(key, new Tally()).get(key)!).add(v);
    }
    const at = (a: string, b: string) => {
      const t = cells.get(`${a}\n${b}`);
      return t ? this.say(main, main.use === "sum" ? t.total : t.total / t.n, main.use !== "sum") : "";
    };
    const what = main.use === "sum" ? "합계" : "평균";
    return `${down.title}·${across.title}별 ${main.name} ${what}\n\n${markdownTable([[down.title, ...across.order], ...down.order.map((a) => [a, ...across.order.map((b) => at(a, b))])])}`;
  }

  /** Many names that come back, such as products: the ten largest. */
  private best(c: Column): string {
    const main = this.main;
    if (main?.use !== "sum") return "";
    const sets = new Map<string, Tally>();
    for (const r of this.rows) {
      const key = this.text(r, c);
      if (key) (sets.get(key) ?? sets.set(key, new Tally()).get(key)!).add(main.values[r] ?? 0);
    }
    if (sets.size <= 10 || sets.size > this.rows.length / 2) return "";
    const top = [...sets].sort((a, b) => b[1].total - a[1].total).slice(0, 10);
    return `${c.name}: 모두 ${count(sets.size)}가지입니다. ${main.name} 합계가 큰 열 가지는 아래와 같습니다.\n\n${markdownTable([[c.name, "줄 수", `${main.name} 합계`], ...top.map(([k, t]) => [k, count(t.n), this.say(main, t.total)])])}`;
  }
}

/** What a column holds and what may be done with it. */
function columnOf(name: string, i: number, cells: Cell[]): Column {
  // What is crossed out no longer counts: of "~~12,000~~ 9,900" the second number holds.
  const standing = (t: string): Cell => (t.includes("~~") ? cellOf(t.replace(/~{3,}/g, "~~").replace(/~~(?:(?!~~).)*?~~/g, " ").trim() || "~~") : cellOf(t));
  const read = cells.map((c) => (c.as === "text" ? standing(textOf(c)) : c));
  const filled = read.filter((c) => c.as !== "blank").length;
  const column = (use: Column["use"], kind: (c: Cell) => boolean = () => false, extra: Partial<Column> = {}): Column => {
    const values = read.map((c) => (kind(c) ? c.n! : null));
    return { i, name, use, values, look: PLAIN, digits: 0, odd: [], unread: [], marks: [], typed: 0, units: [], ...extra };
  };
  if (!filled) return column("none");
  if (cells.every((c) => c.as === "bool" || c.as === "blank")) return column("names");
  if (read.filter((c) => c.as === "date").length >= filled * 0.8) return column("day", (c) => c.as === "date");

  const signs = read.map(markedOf);
  const marks = [...new Set(signs.flatMap((s) => (s ? [s.mark] : [])))];
  const open = marks.length > 0 && !isMinus(name, marks, read, signs.map((s) => s?.cell));
  if (!open) signs.forEach((s, k) => s && (read[k] = s.cell));
  const found = read.filter(amount);
  if (found.length + (open ? signs.filter((s, k) => s && !amount(read[k])).length : 0) < filled * 0.7 || (!found.length && marks[0] === "()")) return column("names");
  // "2008.01-" is the day somebody came.
  const since = marks[0] === "-" && !signs.some((s) => s?.cell.shape!.look.comma);
  if (open) return column(NAMES.test(name) || since ? "names" : "unsure", undefined, { marks });

  const values = found.map((c) => c.n!);
  const whole = values.every(Number.isInteger);
  const kinds = new Set(values);
  const looks = found.map((c) => c.shape?.look ?? PLAIN);
  const plain = looks.every((l) => !l.comma && !l.pre && !l.post);
  if (whole && plain && values.every((v) => v > 1.9e7 && v < 2.2e7 && dayIn(String(v)) !== null)) {
    const days = read.map((c) => (amount(c) ? dayIn(String(c.n)) : null));
    return { ...column("day"), values: days };
  }
  // Flats of 59m² and of 84m² are two kinds. So are birthdays with their ends crossed out no amounts: 8801**.
  const kind = cells.some((c) => c.as === "text" && AREA.test(textOf(c).trim())) && kinds.size <= 24 && kinds.size <= found.length / 2;
  if (NAMES.test(name) || kind || cells.every((c) => c.as === "blank" || /\d\*+$/.test(textOf(c).trim()))) return column("names");
  if (whole && plain && kinds.size <= 40 && (CLASSES.test(name) || values.every((v) => v >= 1990 && v <= 2040))) return column("names");
  const counted = whole && values.length > 9 && values.every((v, k) => !k || v === values[k - 1] + 1);
  const numbered = whole && plain && kinds.size === values.length && Math.min(...lengths(values)) >= 6 && new Set(lengths(values)).size === 1 && values.filter((v) => v % 10 === 0).length < values.length / 2;
  if (counted || numbered) return column("names");

  // "5만원" and "5,000원" do not add up, nor do "5만원" and "5,000". A number of Excel is what it is, except distinct currencies or %.
  const told = read.filter((c) => amount(c) && c.n);
  const unitKey = (c: Cell) => {
    if (c.as === "percent") return "%";
    if (c.text !== undefined) return unitOf(c.shape!.look);
    const u = unitOf(c.shape?.look ?? PLAIN);
    return /^(?:원|₩|\$|€|¥|£|%|USD|KRW|EUR|JPY|GBP)$/.test(u) ? u : "";
  };
  const units = [...new Set(told.map(unitKey))];
  if (units.filter(Boolean).length > 1 || (units.length > 1 && units.some((u) => /^[십백천만억조%]/.test(u)))) return column("unsure", undefined, { units });

  const digits = Math.max(...firsts(values.map(places)));
  const look = most(looks);
  const percent = found.filter((c) => c.as === "percent").length > found.length / 2;
  const odd = read.flatMap((c, k) => (amount(c) || c.as === "blank" ? [] : [k]));
  const typed = cells.filter((c, k) => c.as === "text" && !c.plain && amount(read[k]) && !signs[k]).length;
  // An error such as #N/A holds no number. A formula nobody worked out does, and so does "약 30만원", but not "취소(3/18)".
  const unread = odd.filter((k) => (read[k].as === "error" ? !textOf(read[k]).startsWith("#") : SUM.test(textOf(read[k]))));
  return column(percent || LEVELS.test(name) ? "mean" : "sum", amount, { look, digits, odd, unread, typed, marks: marks.filter((m) => m !== "△") });
}
/** ₩5,000 and 5,000원 are the same. */
const unitOf = (look: Look) => look.post || (look.pre === "₩" ? "원" : look.pre);
/** An amount among other words */
const SUM = /\d,\d{3}|\d\^[-−]?\d|[₩$€¥£]\s*\d|\d\s*(?:원|[조억만천](?![가-힣])|[조억만천]\s?원|%|퍼센트|달러)/;
/** Columns that go below zero */
const CHANGE = /손익|이익|손실|이득|적자|흑자|수익|증감|증가|감소|차액|차이|대비|변동|등락|과부족|profit|loss|gain|change|diff|variance|\bnet\b/i;
/**
 * Whether marked numbers are minus numbers. The mark alone does not say so: (200,000) may be a part of the pay above it,
 * and ▲110 a rise. The name of the column says it, or a total in the table that is right only with them as minus.
 */
function isMinus(name: string, marks: Mark[], read: Cell[], marked: (Cell | undefined)[]): boolean {
  if (marks.length > 1) return false; // ▲ up and ▼ down
  if (marks[0] === "△") return true;
  const plain = read.filter((c, k) => amount(c) && !marked[k]);
  const all = new Tally();
  read.forEach((c, k) => (marked[k] || amount(c)) && all.add((marked[k] ?? c).n!));
  const isTotal = (k: number) => k >= 0 && amount(read[k]) && !marked[k] && !!read[k].n && Math.abs(all.total - 2 * read[k].n!) <= Math.abs(read[k].n!) * 1e-9;
  if (plain.length > 2 && (isTotal(read.findLastIndex((c) => c.as !== "blank")) || isTotal(0))) return true;
  const few = marked.filter(Boolean).length < plain.length;
  if (marks[0] === "-") return few;
  // Where a rise is written bare and no fall is written with "-", the arrow is the minus.
  return CHANGE.test(name) && (marks[0] === "()" ? few : plain.some((c) => c.n) && !plain.some((c) => c.n! < 0));
}
const lengths = (values: number[]) => firsts([...new Set(values.map((v) => String(Math.abs(v)).length))]);
/** Different values only: spreading a hundred thousand of them into Math.max would overflow. */
const firsts = (values: number[]) => [...new Set(values)];
/** The look most cells have. */
function most(looks: Look[]): Look {
  const seen = new Map<string, { look: Look; n: number }>();
  for (const look of looks) {
    const key = look.pre + "\n" + look.post + "\n" + look.scale;
    const known = seen.get(key);
    if (known) known.n++;
    else seen.set(key, { look, n: 1 });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n)[0]?.look ?? PLAIN;
}
