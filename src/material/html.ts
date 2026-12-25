import type { Browser, Page } from "playwright-core";
import { asShare, chartName, formatNumber, formatOf, isHidden, parseChart, type ChartSpec } from "../chart/spec.ts";
import { DIAGRAM_NAMES, parseDiagram, type DiagramSpec } from "../diagram/spec.ts";
import { Unreadable, type Box, type Leaf, type Picture, type Reader } from "./types.ts";

/** letters of one file, and pictures: more than this no model reads with care */
export const ROOM = 200_000;
export const PICTURES = 150;
/** Pages that are photographed: as many as a deck may have slides. */
export const LEAVES = 60;
/** Chrome hangs up on whoever hands it more than 100 MB in one go, and bytes grow by a third on their way. */
export const PIECE = 16 << 20;

export const readHtml: Reader = async (bytes, browser, signal) => {
  const html = decodeHtml(bytes);
  const seen = await readPage(browser, html, signal);
  if (!seen.text.trim())
    throw new Unreadable(seen.barred ? "이 페이지는 인터넷에서 내용을 불러와 보여 줍니다. 파일 안에는 글이 없습니다. 브라우저에서 그 페이지를 열고 PDF로 저장해 올려 주세요." : "이 HTML 파일에는 읽을 글이 없습니다.");
  const { text, missed } = bounded(seen.text);
  return { size: seen.slides ? `${seen.slides}장` : `글자 ${seen.text.length.toLocaleString()}자`, text, pictures: seen.pictures, scans: [], missed: [...seen.missed, ...missed] };
};

// ---- what the readers share ------------------------------------------------------------------------------------

type Served = { type: string; body: string | Buffer } | null;

/** A page that reaches nothing: every address is answered by `serve` or not at all. `signal` shuts it at once. */
export async function closedRoom(browser: Browser, serve: (path: string) => Served, { scripts = true, signal, scale = 1 }: { scripts?: boolean; signal?: AbortSignal; scale?: number } = {}) {
  const home = "https://hanjang.invalid/";
  const context = await browser.newContext({ javaScriptEnabled: scripts, acceptDownloads: false, serviceWorkers: "block", viewport: { width: 1280, height: 900 }, deviceScaleFactor: scale, reducedMotion: "reduce", locale: "ko-KR" });
  const barred: string[] = [];
  // One answer at a time: many heavy ones at once take ten times as long.
  let sent: Promise<void> = Promise.resolve();
  await context.addInitScript(() => {
    const none = () => null;
    Object.assign(window, { open: none, print: none, alert: none, confirm: () => false, prompt: none });
    for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "WebTransport"]) Reflect.deleteProperty(window, name);
  });
  await context.routeWebSocket(/./, (socket) => void socket.close());
  await context.route(() => true, async (route) => {
    const url = new URL(route.request().url());
    const answer = url.href.startsWith(home) ? serve(url.pathname) : null;
    if (answer) {
      const send = () => route.fulfill({ contentType: answer.type, body: answer.body });
      return (sent = sent.then(send, send));
    }
    barred.push(url.href);
    // "aborted" leaves the page where it is; any other failure would put an error page in its place.
    return route.abort("aborted");
  });
  const page = await context.newPage();
  context.on("page", (other) => void other.close().catch(() => {}));
  page.on("dialog", (d) => void d.dismiss().catch(() => {}));
  const shut = () => within(5000, context.close()).catch(() => {});
  signal?.addEventListener("abort", shut);
  const close = () => (signal?.removeEventListener("abort", shut), shut());
  if (signal?.aborted) await close();
  signal?.throwIfAborted();
  return { page, home, barred, close };
}

export function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let late: Timer;
  work.catch(() => {}); // when it fails after we stopped waiting
  return Promise.race([work, new Promise<never>((_, fail) => (late = setTimeout(() => fail(new Error("늦음")), ms)))]).finally(() => clearTimeout(late));
}

/** What a company's lock on a document looks like from outside. */
export function underLock(bytes: Buffer): string | null {
  return /DRMONE|Fasoo|SCDSA|NASCA DRM|MarkAny|DOCUMENT SAFER/i.test(bytes.toString("latin1", 0, 400)) ? "회사의 문서 보안이 걸린 파일이라 읽지 못합니다. 보안을 푼 뒤 다시 저장해 올려 주세요." : null;
}

/** 1, 2, 3, 5 -> "1~3·5쪽" */
export function sayPlaces(list: number[], unit: string): string {
  const runs: [number, number][] = [];
  for (const n of list) {
    const last = runs.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? a : `${a}~${b}`)).join("·") + unit;
}

/** `kept`: how many parts are in. `cut`: which of them lost their end, and how many rows of a table went with it. */
export type Short = { text: string; kept: number; cut: { at: number; rows: number }[] };

/**
 * As much as there is room for, and a line wherever something is left out. An endless part, such as a table of
 * thousands of rows, is cut at the end of a line to leave room for what follows. Where the room ends, the text ends.
 */
export function shorten(parts: string[], room: number, note: (kept: number) => string): Short {
  const whole = parts.join("\n\n");
  if (whole.length <= room) return { text: whole, kept: parts.length, cut: [] };
  const cut: Short["cut"] = [];
  const out: string[] = [];
  const reserve = Math.max(0, note(parts.length).length + 2);
  const budget = Math.max(0, room - reserve);
  let left = budget;
  let rest = parts.reduce((n, p) => n + p.length + 2, 0);
  for (const part of parts) {
    rest -= part.length + 2;
    const sep = out.length ? 2 : 0;
    const availRoom = left - sep;
    if (availRoom <= 0) break;
    const endless = part.length > room / 10 && part.length > availRoom - rest;
    const avail = Math.min(availRoom, Math.max(availRoom - rest, Math.floor(availRoom / 2)));
    const short = endless && avail > 100 ? cropped(part, avail) : null;
    if (short && short.text.length <= availRoom) {
      cut.push({ at: out.length, rows: short.rows });
      out.push(short.text);
      left -= sep + short.text.length;
      continue;
    }
    if (part.length > availRoom) break;
    out.push(part);
    left -= sep + part.length;
  }
  if (!out.length && parts.length) out.push(parts[0].slice(0, room).replace(/[\ud800-\udbff]$/, ""));
  const kept = out.length;
  return { text: [...out, ...(kept < parts.length || (!cut.length && out[kept - 1] !== parts[kept - 1]) ? [note(kept)] : [])].join("\n\n"), kept, cut };
}

/** The beginning of one part up to the end of a line, so that no number is torn and a table keeps its head. */
function cropped(part: string, room: number): { text: string; rows: number } | null {
  const blocks = part.split("\n\n");
  if (blocks.length > 1) {
    const { text, cut } = shorten(blocks, room, () => "(여기서 끊었습니다. 뒤쪽은 글이 길어 넣지 않았습니다.)");
    return { text, rows: cut.reduce((n, c) => n + c.rows, 0) };
  }
  const space = room - 80; // for the line that says what is gone
  const end = part.includes("\n") ? part.lastIndexOf("\n", space) : part.lastIndexOf(" ", space);
  if (space < 0 || end < 1) return null;
  const rows = part.startsWith("| ") ? part.slice(end + 1).split("\n").length : 0;
  const gone = rows ? `(긴 표라 여기까지만 넣었습니다. 뒤쪽 ${rows.toLocaleString()}줄은 빠졌습니다.)` : `(글이 길어 뒤쪽 ${(part.length - end).toLocaleString()}자는 넣지 않았습니다.)`;
  return { text: `${part.slice(0, end)}\n\n${gone}`, rows };
}

/** What was cut, for the person. `where` says where the part stands: "3쪽의". */
export const sayCut = ({ cut }: Short, where: (at: number) => string): string[] =>
  cut.map(({ at, rows }) => `${where(at)} ${rows ? `긴 표에서 뒤쪽 ${rows.toLocaleString()}줄` : "긴 글에서 뒷부분"}이 빠졌습니다. 모두 쓰려면 나누어 저장해 올려 주세요.`.trim());

/** `lost`: how many could not be taken out, or not in time. `over`: there were more than anybody needs. */
export type Taken = { pictures: Picture[]; lost: number; over: boolean };
export const sayPictures = ({ lost, over }: Omit<Taken, "pictures">): string[] => [
  ...(over ? [`그림이 많아 앞의 ${PICTURES}개만 가져왔습니다.`] : []),
  ...(lost ? [`그림 ${lost}개는 꺼내지 못했습니다.`] : []),
];

/** A long text in room for a model. What had to go is told by the headings it stood under. */
export function bounded(whole: string): { text: string; missed: string[] } {
  const blocks = whole.split("\n\n");
  const note = "(여기서 끊었습니다. 뒤쪽은 글이 길어 넣지 않았습니다.)";
  const short = shorten(blocks, ROOM, () => note);
  // When even the first block has no break, shorten appends its notice beyond the text budget.
  if (short.text.length > ROOM) short.text = short.text.slice(0, ROOM - note.length - 2).replace(/[\ud800-\udbff]$/, "") + "\n\n" + note;
  const titles = blocks.map((b) => b.match(/^#{1,6} (.+)/)?.[1].slice(0, 40) ?? "");
  const missed = sayCut(short, (at) => {
    const over = titles.slice(0, at).findLast(Boolean);
    return over ? `'${over}' 아래의` : "";
  });
  const gone = titles.slice(short.kept).filter(Boolean);
  const names = gone.slice(0, 3).map((t) => `'${t}'`).join(", ") + (gone.length > 3 ? ` 외 ${gone.length - 3}곳` : "");
  if (short.kept < blocks.length || (!short.cut.length && short.text.length < whole.length)) missed.push(`글이 길어 앞에서부터 ${short.text.length.toLocaleString()}자까지만 읽었습니다.${names ? ` 빠진 부분은 ${names}입니다.` : ""} 뒤쪽이 필요하면 따로 저장해 올려 주세요.`);
  return { text: short.text, missed };
}

/** Rows of cells as a Markdown table. Empty rows and columns go. */
export function table(rows: string[][]): string {
  const clean = rows.map((r) => r.map((c) => c.replace(/\s*\n\s*/g, "<br>").replace(/[^\S\n]+/g, " ").replace(/\|/g, "\\|").trim())).filter((r) => r.some(Boolean));
  const wide = Math.max(0, ...clean.map((r) => r.length));
  const cols = Array.from({ length: wide }, (_, c) => c).filter((c) => clean.some((r) => r[c]));
  if (!cols.length) return "";
  const lines = clean.map((r) => cols.map((c) => r[c] ?? ""));
  if (cols.length === 1) return lines.map((r) => r[0].replace(/<br>/g, "\n")).join("\n\n");
  if (lines.length === 1) return lines[0].filter(Boolean).join(" | ").replace(/<br>/g, " ");
  return [lines[0], cols.map(() => "---"), ...lines.slice(1)].map((r) => `| ${r.join(" | ")} |`).join("\n");
}

/** Places of a grid that hold the same cell have the same number. */
export type Spread = { cell: number; text: string }[][];

/**
 * A table some of whose cells lie over several rows or columns. A name is said in each of them. A number or a long
 * remark is said once: nobody should add it up twice. What lies over the whole width is a line of its own.
 */
export function merged(grid: Spread): string {
  const rows = grid.filter((r) => r.length);
  const whole = (r: Spread[number]) => r.length > 1 && r.every((c) => c.cell === r[0].cell);
  const first = rows.findIndex((r) => !whole(r));
  if (first < 0) return [...new Set(rows.map((r) => r[0].text))].filter(Boolean).join("\n\n");
  const last = rows.findLastIndex((r) => !whole(r));
  const line = (list: Spread) => [...new Map(list.map((r) => [r[0].cell, r[0].text.replace(/<br>/g, "\n")])).values()];
  const seen = new Set<number>();
  const body = rows.slice(first, last + 1).map((row) => {
    const across = whole(row);
    return row.map(({ cell, text }) => {
      const again = seen.has(cell);
      seen.add(cell);
      if (!again || !text) return text;
      const isAmount = /\d/.test(text) && !/[^\d\s.,%()+−\-₩$€¥£원만억조천백십명건개회달러엔유로~]/.test(text);
      return across ? "" : text.length > 60 || isAmount ? "〃" : text;
    });
  });
  return [...line(rows.slice(0, first)), table(body), ...line(rows.slice(last + 1))].filter(Boolean).join("\n\n");
}

// ---- the file ---------------------------------------------------------------------------------------------------

/** Old Korean pages are in CP949, and some of them say so while they are not. */
export function decodeHtml(bytes: Buffer): string {
  const lock = underLock(bytes);
  if (lock) throw new Unreadable(lock);
  const magic = bytes.toString("latin1", 0, 8);
  if (magic.startsWith("PK\x03\x04") || magic.startsWith("\xd0\xcf\x11\xe0")) throw new Unreadable("이름은 HTML이지만 속은 워드, 엑셀, 파워포인트 파일입니다. 원래 프로그램에서 다시 저장해 올려 주세요.");
  if (magic.startsWith("%PDF")) throw new Unreadable("이름은 HTML이지만 속은 PDF입니다. 파일 이름의 끝을 .pdf로 바꿔 올려 주세요.");
  const text = decode(bytes);
  if (/^(from|mime-version|date|subject|snapshot-content-location|content-type):/im.test(text.slice(0, 300)) && /multipart\/related/i.test(text.slice(0, 3000)))
    throw new Unreadable("웹 페이지를 묶어 저장한 파일(MHTML)은 읽지 못합니다. 브라우저에서 파일을 열고 PDF로 저장해 올려 주세요.");
  if (text.includes("\0") || !/<(!doctype|html|head|body|meta|title|table|div|p|section|article|main|h[1-6]|ul|ol|dl|span|br|svg|center|font|pre)\b/i.test(text)) throw new Unreadable("HTML 파일이 아닙니다. 웹 페이지를 저장한 .html 파일인지 확인해 주세요.");
  return text;
}

function decode(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const named = bytes.toString("latin1", 0, 4096).match(/charset\s*=\s*["']?\s*([\w-]+)/i)?.[1].toLowerCase() ?? "";
    if (/^utf-?8$/.test(named)) return new TextDecoder("utf-8").decode(bytes); // a letter or two are broken
    try {
      return new TextDecoder(/949|5601|ksc|euc-?kr|uhc|^$/.test(named) ? "euc-kr" : named).decode(bytes);
    } catch {
      return new TextDecoder("euc-kr").decode(bytes);
    }
  }
}

/** A picture that is handed to the page on its own, when the page asks for it. */
export type Held = { type: string; body: Buffer };
/** Puts a picture aside and gives its address. One that comes again, like a logo, is kept once. */
export function hold(held: Held[]) {
  const known = new Map<Buffer, string>();
  return (type: string, body: Buffer) => known.get(body) ?? (known.set(body, `/held/${held.push({ type, body }) - 1}.${type.match(/^image\/(\w+)/)?.[1]}`), known.get(body)!);
}
/**
 * A page heavier than one piece is handed over without its photographs, which follow one by one. Its own rule about where
 * pictures may come from has to go then; nothing gets in or out of the room anyway.
 */
function lighten(html: string, held: Held[]): string {
  if (html.length < PIECE) return html;
  const put = hold(held);
  return html
    .replace(/data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/]{50000,}=*)(?=["')\s])/g, (_, type, data) => put(type, Buffer.from(data, "base64")))
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, "");
}

export type Seen = { slides: number; text: string; pictures: Picture[]; missed: string[]; /** something it wanted from the network */ barred: boolean; leaves?: Leaf[] };

/** Opens a page behind closed doors and reads what it shows. A page whose scripts run away is read without them. `held`: pictures it knows by their address. `show`: it is a deck, and every slide is photographed too. */
export async function readPage(browser: Browser, html: string, signal?: AbortSignal, held: Held[] = [], show = false): Promise<Seen> {
  const wild = /<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*>/gi;
  const body = lighten(html, held).replace(wild, "");
  // All its photographs are on their way before a page counts as loaded.
  const load = 6000 + 500 * held.length;
  for (const scripts of [true, false]) {
    let served = false;
    const room = await closedRoom(browser, (path) => {
      const photo = held[Number(path.match(/^\/held\/(\d+)\.\w+$/)?.[1] ?? -1)];
      if (photo) return photo;
      if (path !== "/" || served) return null; // a page that loads itself again stays as it is
      served = true;
      return { type: "text/html; charset=utf-8", body };
    }, { scripts, signal, scale: show ? 2 : 1 });
    try {
      // A page that tries to go elsewhere is never done loading, yet it can be read. One that answers nothing at all cannot.
      await within(load + 2000, room.page.goto(room.home, { waitUntil: "load", timeout: load })).catch((e) => {
        if (!scripts) throw e;
      });
      for (let deep = 0; deep < 4 && (await within(5000, room.page.evaluate(openFrames))); deep++) {
        await Bun.sleep(200);
        await within(2000, Promise.all(room.page.frames().map((f) => f.waitForLoadState()))).catch(() => {});
      }
      if (scripts) {
        const quiet = await within(5000, room.page.evaluate(settle));
        await within(5000, room.page.evaluate(lookThrough, quiet));
      }
      const walked = await within(30_000, room.page.evaluate(walk));
      if (new URL(room.page.url()).href.split("#")[0] !== room.home) throw new Error("다른 곳으로 감");
      const taken = await takePictures(room.page, walked.shots, held.map((p) => p.body), signal);
      const leaves = show && scripts && walked.slides >= 3 ? await takeSlides(room.page, Math.min(walked.slides, LEAVES), signal) : [];
      return { ...finish(walked, taken, room.barred, !scripts && /<script/i.test(html)), ...(leaves.length ? { leaves } : {}) };
    } catch (e) {
      signal?.throwIfAborted();
      if (!scripts) throw new Unreadable("HTML 파일을 여는 데 너무 오래 걸려 멈췄습니다. 브라우저에서 PDF로 저장해 올려 주세요.", { cause: e });
    } finally {
      await room.close();
    }
  }
  throw new Error("닿지 않는 곳");
}

/** The slides as they look. What will not be photographed is left out: the words are there already. */
async function takeSlides(page: Page, count: number, signal?: AbortSignal): Promise<Leaf[]> {
  const until = Date.now() + 120_000;
  const out: Leaf[] = [];
  try {
    const [width, height] = await page.evaluate(() => (document.querySelector<HTMLElement>(".deck")?.dataset.size ?? "1280x720").split("x").map(Number));
    await page.setViewportSize({ width, height });
    await page.addStyleTag({ content: ".hud{display:none!important}" });
    for (let no = 1; no <= count && Date.now() < until; no++) {
      await within(5000, page.evaluate((n) => void (location.hash = `#${n}`), no));
      await Bun.sleep(80);
      const fine = await page.screenshot({ type: "jpeg", quality: 92, timeout: 15_000 });
      out.push({ no, ext: "jpeg", fine, bytes: await page.screenshot({ type: "jpeg", quality: 82, scale: "css", timeout: 15_000 }) });
      signal?.throwIfAborted();
    }
  } catch (e) {
    signal?.throwIfAborted();
    console.error(e);
  }
  return out;
}

/** `muted`: its scripts had to be turned off. */
function finish(walked: Walked, taken: Taken, barred: string[], muted: boolean): Seen {
  const drawn = walked.drawn.map(wordsOf);
  const fill = (t: string) => t.replace(/\u0001(\d+)\u0001/g, (_, n) => drawn[+n] ?? "").replace(/[^\S\n]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const code = barred.filter((u) => /\.m?js(\?|$)/i.test(u)).length;
  const text = walked.parts.map(fill).filter(Boolean).join("\n\n");
  const missed = [
    ...(muted ? ["페이지 안의 프로그램이 멈추지 않아 끄고 읽었습니다. 프로그램이 채우는 글과 숫자는 빠졌을 수 있습니다. 브라우저에서 PDF로 저장해 올리면 보이는 대로 읽습니다."] : []),
    ...(code && text.length < 200 ? ["이 페이지는 인터넷에서 내용을 불러와 채웁니다. 파일 안에 있는 글만 읽었습니다. 빠진 내용이 있으면 브라우저에서 PDF로 저장해 올려 주세요."] : []),
    ...(walked.remote ? [`인터넷 주소에 있는 그림 ${walked.remote}개는 가져오지 않았습니다. 그림도 쓰려면 브라우저에서 PDF로 저장해 올려 주세요.`] : []),
    ...(walked.apart ? [`파일과 따로 저장된 그림 ${walked.apart}개는 가져오지 못했습니다. 그림도 쓰려면 브라우저에서 PDF로 저장해 올려 주세요.`] : []),
    ...(walked.blind ? [`그림으로 그려진 차트 ${walked.blind}개는 숫자를 읽지 못했습니다. 필요한 숫자는 글로 적어 주세요.`] : []),
    ...(walked.endless ? [`점이 아주 많은 차트 ${walked.endless}개는 앞의 1,000개까지만 옮겼습니다.`] : []),
    ...walked.running.map(({ under, text }) => `${under ? `'${under}' 아래의 ` : ""}'${text}'은 숫자가 아직 바뀌는 중에 읽었습니다. 끝 값과 다를 수 있으니 확인해 주세요.`),
    ...sayHidden(walked, text),
    ...(walked.frames ? [`다른 페이지를 끼워 넣은 자리 ${walked.frames}곳은 읽지 못했습니다. 그 내용도 쓰려면 브라우저에서 PDF로 저장해 올려 주세요.`] : []),
    ...sayPictures(taken),
    ...(walked.empty && code ? [`인터넷에서 불러와야 그려지는 차트나 그림 ${walked.empty}개는 읽지 못했습니다. 브라우저에서 PDF로 저장해 올리면 보입니다.`] : []),
  ];
  return { slides: walked.slides, text, pictures: taken.pictures, missed, barred: barred.length > 0 };
}

/** Numbers that the page keeps out of sight. A second version of what can be read, as for telephones, is not worth a word. */
function sayHidden({ hidden, rows, columns }: Walked, text: string): string[] {
  const unseen = hidden.filter((h) => h.figures.some((f) => !text.includes(f)));
  const places = [...new Set(unseen.map((h) => h.under).filter(Boolean))].slice(0, 3).map((u) => `'${u}'`).join(", ");
  const how = "필요하면 브라우저에서 모두 펼친 뒤 PDF로 저장해 올려 주세요.";
  return [
    ...(rows || columns ? [`표에서 숨긴 ${[rows && `줄 ${rows}개`, columns && `칸 ${columns}개`].filter(Boolean).join("와 ")}는 뺐습니다. ${how}`] : []),
    ...(unseen.length ? [`숫자가 든 숨은 글 ${unseen.length}곳${places ? `(${places} 아래)` : ""}은 뺐습니다. ${how}`] : []),
  ];
}

/** Half a minute for all of them together. */
async function takePictures(page: Page, shots: Walked["shots"], held: Buffer[], signal?: AbortSignal): Promise<Taken> {
  const until = Date.now() + 30_000;
  const pictures: Picture[] = [];
  let lost = 0;
  for (const [i, shot] of shots.entries()) {
    const left = Math.min(until - Date.now(), 15_000);
    const image = left > 0 ? await within(left, page.evaluate(develop, i)).catch(() => undefined) : undefined;
    signal?.throwIfAborted();
    if (image === undefined) lost++;
    const bytes = image && (image.held === undefined ? Buffer.from(image.data, "base64") : held[image.held]);
    if (!image || !bytes) continue;
    if (pictures.length >= PICTURES) return { pictures, lost, over: true };
    pictures.push({ name: `그림 ${pictures.length + 1}`, bytes, ext: image.ext, w: image.w, h: image.h, about: shot.about, ...(shot.on ? { on: shot.on } : {}) });
  }
  return { pictures, lost, over: false };
}

// ---- what draws itself, in words --------------------------------------------------------------------------------

type Drawn = { kind: "chart" | "diagram"; json: string; name: string } | { kind: "table"; grid: Spread } | { kind: "rows"; name: string; rows: string[][] };

function wordsOf(d: Drawn): string {
  if (d.kind === "table") return merged(d.grid);
  if (d.kind === "rows") return [`[차트${d.name ? `: ${d.name}` : ""}]`, table(d.rows)].join("\n\n");
  try {
    return d.kind === "chart" ? chartWords(parseChart(d.json), d.name) : diagramWords(parseDiagram(d.json), d.name);
  } catch {
    return `[그림${d.name ? `: ${d.name}` : ""}]\n${d.json}`; // written wrongly, but the numbers are there
  }
}

/** The number as the chart writes it, with the digits the format would round away. */
function exact(v: number | null, format: string): string {
  if (v === null || v === undefined) return "";
  const finer = format.split(";").map((part) => part.replace(/([#0][#0,]*)(\.[#0]+)?/, (_, whole: string, rest = ".") => `${whole}${rest}####`)).join(";");
  return formatNumber(v, /[#0]/.test(format) ? finer : "#,##0.######");
}

export function chartWords(spec: ChartSpec, name: string): string {
  const kind = chartName(spec);
  const head = `[차트: ${[name, kind].filter(Boolean).join(", ")}]`;
  const plain = asShare(spec) || spec.stacked === "percent" ? (spec.format ?? "General") : formatOf(spec);
  const say = (s: ChartSpec["series"][number], v: number | null) => exact(v, s.format ?? (plain === "General" ? "#,##0" : plain));
  const axes = [spec.xAxis?.title && `가로: ${spec.xAxis.title}`, spec.axis?.title && `세로: ${spec.axis.title}`].filter(Boolean).join(", ");
  const rows =
    spec.type === "scatter"
      ? [["이름", spec.xAxis?.title ?? "가로", spec.axis?.title ?? "세로"], ...spec.series.flatMap((s) => s.values.map((v, i) => [s.name, exact(s.x?.[i] ?? null, "#,##0"), say(s, v)]))]
      : floating(spec, say) ?? [["", ...spec.series.filter((s) => !isHidden(s)).map((s) => s.name)], ...(spec.categories ?? []).map((c, i) => [c, ...spec.series.filter((s) => !isHidden(s)).map((s) => say(s, s.values[i]))])];
  return [head, axes && spec.type !== "scatter" ? axes : "", table(rows)].filter(Boolean).join("\n\n");
}

/** Bars that hang in the air say where they begin and end: a plan of weeks, a range. */
function floating(spec: ChartSpec, say: (s: ChartSpec["series"][number], v: number | null) => string): string[][] | null {
  const [lift, ...rest] = spec.series;
  if (spec.type !== "bar" || !isHidden(lift) || rest.length !== 1) return null;
  return [["", "시작", "끝", rest[0].name], ...(spec.categories ?? []).map((c, i) => [c, exact(lift.values[i] ?? 0, "#,##0"), exact((lift.values[i] ?? 0) + (rest[0].values[i] ?? 0), "#,##0"), say(rest[0], rest[0].values[i])])];
}

type Branchy = { name: string; note?: string; kids?: (string | Branchy)[] };

export function diagramWords(spec: DiagramSpec, name: string): string {
  const one = (i: { name: string; note?: string }) => (i.note ? `${i.name}: ${i.note}` : i.name);
  const tree = (b: Branchy, deep = 0): string[] => [`${"  ".repeat(deep)}- ${one(b)}`, ...(b.kids ?? []).flatMap((k) => tree(typeof k === "string" ? { name: k } : k, deep + 1))];
  const say = (n: number, format?: string) => exact(n, format ?? "#,##0");
  const lines = (): string => {
    switch (spec.type) {
      case "org": case "mindmap": return tree(spec.root).join("\n");
      case "fishbone": return [`결과: ${one({ name: spec.effect, note: spec.note })}`, "", ...spec.causes.flatMap((c) => tree(c))].join("\n");
      case "steps": case "pyramid": return spec.items.map((i, n) => `${n + 1}. ${one(i)}`).join("\n");
      case "cycle": return [...(spec.center ? [`가운데: ${spec.center}`, ""] : []), ...spec.items.map((i, n) => `${n + 1}. ${one(i)}`), "(다시 1로 돌아간다)"].join("\n");
      case "timeline": return spec.items.map((i) => `- ${i.at}: ${one(i)}`).join("\n");
      case "flow": {
        const called = new Map(spec.nodes.flatMap((n) => [[n.name, n.name], ...(n.id ? [[n.id, n.name]] : [])] as [string, string][]));
        return [...spec.nodes.filter((n) => n.note).map((n) => `- ${one(n)}`), ...spec.links.map(([a, b, why]) => `- ${called.get(a) ?? a} → ${called.get(b) ?? b}${why ? ` (${why})` : ""}`)].join("\n");
      }
      case "venn": return [...spec.sets.map((s) => `- ${one(s)}`), ...(spec.overlaps ?? []).map((o) => `- 겹치는 곳(${o.of.join(", ")}): ${one(o)}`)].join("\n");
      case "matrix": {
        const [[left, right], [low, high]] = [spec.x, spec.y];
        const corner = [`${left}, ${high}`, `${right}, ${high}`, `${left}, ${low}`, `${right}, ${low}`];
        const fields = (spec.fields ?? []).flatMap((f, i) => (f ? [`- ${corner[i]}: ${typeof f === "string" ? f : one(f)}`] : []));
        return [...fields, ...(spec.points ?? []).map((p) => `- ${p.name}: ${left}~${right} ${p.x}, ${low}~${high} ${p.y}`)].join("\n");
      }
      case "treemap": return table([["", "값"], ...spec.items.map((i) => [i.name, say(i.value, spec.format)])]);
      case "sankey": return table([["여기서", "여기로", "양"], ...spec.flows.map(([a, b, n]) => [a, b, say(n, spec.format)])]);
      case "people": return [...(spec.unit ? [spec.unit] : []), ...spec.groups.map((g) => `- ${g.name}: ${say(g.n)}명`)].join("\n");
      case "korea": return table([["", spec.unit ?? "값"], ...Object.entries(spec.values).map(([k, v]) => [k, say(v, spec.format)])]);
      case "change": return table([["", ...spec.ends], ...spec.items.map((i) => [i.name, say(i.from, spec.format), say(i.to, spec.format)])]);
      case "bullet": return table([["", "지금", "목표"], ...spec.items.map((i) => [i.name, say(i.value, spec.format), say(i.goal, spec.format)])]);
      case "heat": return table([["", ...spec.cols], ...spec.rows.map((r) => [r.name, ...r.values.map((v) => (v === null ? "" : say(v, spec.format)))])]);
    }
  };
  return `[그림: ${[name, DIAGRAM_NAMES[spec.type]].filter(Boolean).join(", ")}]\n\n${lines()}`;
}

// ---- inside Chrome ----------------------------------------------------------------------------------------------

/** `parts`: the text, slide by slide in a deck. \u0001n\u0001 stands for the nth thing in `drawn`. */
type Shot = { about: string; on?: Picture["on"] };
type Walked = {
  slides: number;
  parts: string[];
  drawn: Drawn[];
  shots: Shot[];
  /** pictures at outside addresses, pictures saved beside the file, charts that are only a picture, charts left empty, frames left empty, charts with too many points */
  remote: number;
  apart: number;
  blind: number;
  empty: number;
  frames: number;
  endless: number;
  /** rows and columns of tables that are out of sight and hold numbers */
  rows: number;
  columns: number;
  /** other things out of sight that hold numbers */
  hidden: { under: string; figures: string[] }[];
  /** numbers that had not come to rest */
  running: { under: string; text: string }[];
};

/**
 * Runs in the page: opens the pages inside the page to reading. One that is written into its own address, or shut in a
 * sandbox, cannot be read as it is. True when some have to load again.
 */
function openFrames(): boolean {
  let again = false;
  const open = (doc: Document) => {
    for (const f of doc.querySelectorAll("iframe")) {
      const [, kind, body] = f.src.match(/^data:text\/html([^,]*),(.*)$/is) ?? [];
      const shut = f.hasAttribute("sandbox") && !f.sandbox.contains("allow-same-origin");
      if (body !== undefined || shut || f.loading === "lazy") {
        again = true;
        if (shut) f.sandbox.add("allow-same-origin");
        f.loading = "eager";
        if (f.srcdoc) f.srcdoc = String(f.srcdoc); // loads it again, now open
        if (body === undefined) continue;
        f.removeAttribute("src");
        try {
          const letters = unescape(body); // one for each byte
          f.srcdoc = new TextDecoder(kind.match(/charset=([\w-]+)/i)?.[1] ?? "utf-8").decode(Uint8Array.from(/;base64/i.test(kind) ? atob(letters) : letters, (c) => c.charCodeAt(0)));
        } catch {
          f.src = "about:blank#unread"; // written wrongly
        }
        continue;
      }
      if (f.contentDocument) open(f.contentDocument);
    }
  };
  open(document);
  return again;
}

/** Runs in the page: waits until scripts have stopped changing it, three seconds at most. False when they have not. */
function settle(): Promise<boolean> {
  return new Promise((done) => {
    const rest = () => done(true);
    let quiet = setTimeout(rest, 300);
    const eye = new MutationObserver(() => {
      clearTimeout(quiet);
      quiet = setTimeout(rest, 300);
    });
    eye.observe(document, { subtree: true, childList: true, characterData: true });
    setTimeout(() => (eye.disconnect(), done(false)), 3000);
  });
}

/**
 * Runs in the page: goes down to its end and back, for the numbers that begin to count when they come into sight, and
 * waits until they stand still, three seconds at most. Those that still run are kept for `walk`.
 */
async function lookThrough(quiet: boolean): Promise<void> {
  const tall = () => document.documentElement.scrollHeight - innerHeight;
  if (!document.scripts.length || (quiet && tall() < 50)) return;
  const [began, last] = [performance.now(), new Map<Element, number>()];
  const eye = new MutationObserver((list) => {
    for (const { target } of list) {
      const el = target.nodeType === 1 ? (target as Element) : target.parentElement;
      const text = el?.textContent ?? "";
      if (el && text.length < 40 && /\d/.test(text) && !/\d:\d\d/.test(text)) last.set(el, performance.now()); // a clock never stops
    }
  });
  eye.observe(document, { subtree: true, childList: true, characterData: true });
  const pause = (ms: number) => new Promise((go) => setTimeout(go, ms));
  const frame = () => Promise.race([new Promise((go) => requestAnimationFrame(go)), pause(60)]);
  const step = Math.max(innerHeight * 0.8, tall() / 50);
  // Pictures that wait to be seen are asked for now, in vain. They keep the size they had, which tells them from icons.
  for (const img of document.querySelectorAll<HTMLImageElement>("img[loading=lazy]")) {
    const { width, height } = img.getBoundingClientRect();
    if (!img.naturalWidth) Object.assign(img.style, { display: getComputedStyle(img).display.replace(/^inline$/, "inline-block"), width: `${width}px`, height: `${height}px` });
  }
  for (let y = step; y < tall() + step && performance.now() - began < 1500; y += step) {
    scrollTo({ top: y, behavior: "instant" });
    await frame();
  }
  await pause(quiet ? 120 : 300);
  scrollTo({ top: 0, behavior: "instant" });
  const moving = () => [...last].filter(([, at]) => performance.now() - at < 300).map(([el]) => el);
  while (moving().length && performance.now() - began < 3000) await pause(50);
  eye.disconnect();
  Object.assign(globalThis, { hanjangRunning: moving() });
}

declare const hanjangShots: Element[];
declare global {
  var hanjangRunning: Element[] | undefined;
}

/** Runs in the page: a picture as bytes. Kinds that PowerPoint does not know become PNG. */
async function develop(at: number): Promise<{ data: string; /** it never left our side */ held?: number; w: number; h: number; ext: "png" | "jpeg" | "gif" } | null> {
  const el = hanjangShots[at];
  const isCanvas = (e: Element): e is HTMLCanvasElement => e.localName === "canvas"; // what a frame holds is of another window's kind
  const isImage = (e: Element): e is HTMLImageElement => e.localName === "img";
  if (isCanvas(el)) return { data: el.toDataURL("image/png").split(",")[1], w: el.width, h: el.height, ext: "png" };
  const src = isImage(el) ? el.currentSrc || el.src : (el.getAttribute("href") ?? el.getAttribute("xlink:href") ?? "");
  const [, held, type] = src.match(/^(?:https:\/\/hanjang\.invalid)?\/held\/(\d+)\.(\w+)$/) ?? [];
  let image = el as HTMLImageElement;
  if (!held || !isImage(el) || !el.naturalWidth) {
    image = new Image();
    image.src = src;
    await image.decode().catch(() => undefined);
  }
  const [w, h] = [image.naturalWidth, image.naturalHeight];
  if (!w || !h) return null;
  const kind = type?.match(/^(png|jpe?g|gif)$/)?.[1];
  if (kind) return { data: "", held: +held, w, h, ext: kind === "png" ? "png" : kind === "gif" ? "gif" : "jpeg" };
  const known = src.match(/^data:image\/(png|jpe?g|gif);base64,(.*)$/s);
  if (known) return { data: decodeURIComponent(known[2]).replace(/\s/g, ""), w, h, ext: known[1] === "png" ? "png" : known[1] === "gif" ? "gif" : "jpeg" };
  // An SVG without a size of its own gets one that can be read.
  const k = /^data:image\/svg/.test(src) || type === "svg" ? Math.max(1, 1200 / w) : Math.min(1, 2400 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { data: canvas.toDataURL("image/png").split(",")[1], w: canvas.width, h: canvas.height, ext: "png" };
}

/** Runs in the page: everything it says, as Markdown. Nothing from outside this function can be used in here. */
function walk(): Walked {
  const drawn: Drawn[] = [];
  const shots: Shot[] = [];
  const taken: Element[] = [];
  Object.assign(globalThis, { hanjangShots: taken });
  const count = { remote: 0, apart: 0, blind: 0, empty: 0, frames: 0, endless: 0, rows: 0, columns: 0 };
  /** Out of sight, with the heading above; and numbers that would not stand still. */
  const [putAway, running] = [new Map<Element, string>(), new Map<Element, string>()];
  let place = "";
  let under = "";

  // A page inside the page is another window, with an Element of its own. So things are told apart by their names.
  const isElement = (n: Node): n is Element => n.nodeType === 1;
  const isText = (n: Node): n is Text => n.nodeType === 3;
  const isCanvas = (n: Element): n is HTMLCanvasElement => n.localName === "canvas";
  const isImage = (n: Element): n is HTMLImageElement => n.localName === "img";
  const isSlot = (n: Element): n is HTMLSlotElement => n.localName === "slot";

  const token = (d: Drawn) => `\u0001${drawn.push(d) - 1}\u0001`;
  /** \u0002 and \u0003 stand around words that are struck through. */
  const struckOut = (t: string) => t.replace(/\u0003([^\S\n]*)\u0002/g, "$1").replace(/\u0002(\s*)/g, "$1~~").replace(/(\s*)\u0003/g, "~~$1");
  const tidy = (t: string) => struckOut(t.normalize("NFC")).replace(/[\u200b\u200c\u2060\ufeff\u00ad]/g, "").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim();
  const flat = (t: string) => t.replace(/\s*\n\s*/g, " ");
  const letters = (t: string) => t.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const styleOf = (el: Element) => getComputedStyle(el);
  const kidsOf = (el: Element): Node[] => (isSlot(el) && el.assignedNodes().length ? el.assignedNodes() : [...(el.shadowRoot ?? el).childNodes]);
  const elements = (el: Element) => kidsOf(el).filter(isElement);
  const label = (el: Element) => tidy(el.getAttribute("aria-label") || (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => (id && el.ownerDocument.getElementById(id)?.textContent) || "").join(" ") || el.getAttribute("title") || "");

  // ---- what is not content ----
  const NEVER = /^(script|style|noscript|template|nav|button|datalist|object|embed|video|audio|head|link|meta|title|base|param|source|track)$/;
  const FENCE = /(^|[\s_-])(nav|navbar|gnb|lnb|snb|menu|breadcrumbs?|crumbs?|sidebar|side|aside|toc|pagination|paging|skip|share|sns|social|related|tags?|links?)([\s_-]|$)/i;
  const COOKIE = /cookie|consent|gdpr/i;
  const FOOT = /(^|\s)((site|page|global|main)[-_]?)?footer(\s|$)/i;
  /** What a company has to write under its pages: whose it is, its telephone, its address, its opening hours. */
  const OFFICIAL = /(©|ⓒ|\(c\)|copyright)[^\n.]{0,60}|\d{2,4}-\d{3,4}-\d{4}|\b1[568]\d{2}-\d{4}|\d{3}-\d{2}-\d{5}|\d{4}-[가-힣]+-\d+|\d{1,2}:\d{2}\s?[~-]\s?\d{1,2}:\d{2}|\bv\d+(\.\d+)+|\d{5}\)?(?=\s*[가-힣]+(시|도)\s)|[가-힣]+(시|군|구|읍|면|동)\s+[가-힣]+\d*(로|길)\s?\d[^\n]{0,30}/gi;
  const FIGURE = /\d[\d,]*\.\d|\d,\d{3}|\d+\s?(%|퍼센트|배|[조억만]|[천백]?\s?(원|명|건|개(?!월)|대|톤|달러)(?![가-힣]{2}))/g;
  let strict = true;
  const dense = (el: Element) => {
    const links = [...el.querySelectorAll("a")];
    const all = letters(el.textContent ?? "");
    return { links: links.length, share: all ? links.reduce((n, a) => n + letters(a.textContent ?? ""), 0) / all : 0, all };
  };
  /** A sentence with a number in it is told to somebody, wherever it stands. */
  const tells = (el: Element) => ((el as HTMLElement).innerText ?? el.textContent ?? "").split(/\n|(?<=[.?!])\s/).some((line) => {
    const own = line.replace(OFFICIAL, " ");
    return /\d/.test(own) && (own.match(/\p{L}+/gu)?.length ?? 0) > 1;
  });
  const figures = (el: Element) => el.textContent?.match(FIGURE)?.length ?? 0;
  const names = (el: Element) => `${el.id} ${el.getAttribute("class") ?? ""} ${el.getAttribute("role") ?? ""}`;
  const isFurniture = (el: Element): boolean => {
    const tag = el.localName;
    if (tag === "button") return !el.closest("h1,h2,h3,h4,h5,h6") && !figures(el) && !isTile(el); // a tile to press can hold a number
    if (NEVER.test(tag)) return true;
    if (slideMode && el.classList.contains("lost")) return true; // where src/read had to leave something out
    const role = el.getAttribute("role") ?? "";
    if (/^(navigation|menu|menubar|search|tablist|toolbar|tooltip)$/.test(role)) return true;
    if (tag === "dialog" && !el.hasAttribute("open")) return true;
    if (!strict) return false;
    const called = names(el);
    const asks = () => /fixed|sticky/.test(styleOf(el).position) || [...el.querySelectorAll("button,a,input")].some((b) => /^(모두 |전체 )?(동의|수락|허용|확인|거부|닫기|accept|agree|allow|reject|ok|got it)/i.test((b.textContent || b.getAttribute("value") || "").trim()));
    if ((COOKIE.test(called) && letters(el.textContent ?? "") < 1500 && asks()) || (/^(dialog|alertdialog)$/.test(role) && /쿠키|cookie/i.test(el.textContent ?? ""))) return !tells(el);
    const inside = el.closest("article,section,figure,blockquote,li,td,[class*=card]");
    if ((tag === "footer" || role === "contentinfo" || FOOT.test(called)) && (!inside || inside === el) && letters(el.textContent ?? "") < 1500) return !tells(el);
    if (tag === "form" && el.querySelector("input[type=search]")) return true;
    if (!/^(div|ul|ol|aside|table|td|section|header|p|dl)$/.test(tag)) return false;
    const d = tag === "aside" || FENCE.test(called) || !el.closest("main,article,[role=main]") ? dense(el) : null;
    if (!d || d.links < 3 || figures(el) > 1) return false;
    return d.share > (tag === "aside" || FENCE.test(called) ? 0.55 : 0.88) && d.all / d.links < 16;
  };

  const COMMAND = /(하기|보기|가기|받기|닫기|열기|접기|펼치기|올리기)$|(^|\s)(인쇄|출력|저장|공유|복사|다운로드|검색|조회|확인|취소|적용|초기화|로그인|로그아웃|가입|신청|문의|수정|편집|삭제|추가|등록|선택|전송|동의|거부|허용|이전|다음|처음|마지막|위로|메뉴|전체|목록|설정|정렬)$|^(menu|print|share|copy|download|save|close|open|search|ok|cancel|log ?in|log ?out|sign|submit|next|prev|previous|back|more|show|view|edit|delete|remove|add|all|reset|apply|settings|help|subscribe|follow|like|reply|send|start|stop|play|pause|accept|reject|allow|learn|read|get|try)\b/i;
  /** A person or a team one can press, not a command: made of several words of its own, or one of a row of names. */
  const isTile = (el: Element): boolean => {
    const plain = (b: Element) => {
      const text = tidy(b.textContent ?? "");
      return letters(text) > 1 && !/^#|\d/.test(text) && !COMMAND.test(text) && !/^(submit|reset)$/.test(b.getAttribute("type") ?? "") && !/tab|btn|chip|filter|page|toggle|tag/i.test(names(b));
    };
    if (!plain(el) || el.closest("form,nav,header,[role=tablist],[role=toolbar],[class*=tab]") || ["aria-expanded", "aria-haspopup", "aria-controls", "aria-pressed"].some((a) => el.hasAttribute(a))) return false;
    if (el.nextElementSibling && opener(el.nextElementSibling) === el) return false;
    const alike = [...(el.parentElement?.children ?? [])].filter((k) => k.localName === "button");
    return [...el.children].filter((k) => letters(k.textContent ?? "") > 1).length > 1 || (alike.length > 2 && alike.every(plain));
  };

  // ---- hidden things that are content all the same ----
  /** The button right before something that folds is its name. */
  const opener = (el: Element): Element | null => {
    const before = el.previousElementSibling;
    const only = before?.children.length === 1 ? before.children[0] : before;
    if (!before || only?.localName !== "button") return null;
    const folds = only.hasAttribute("aria-expanded") || /accordion|collaps|toggle|fold/i.test(names(only) + names(before)) || isPanel(el) || styleOf(el).display === "none" || el.getBoundingClientRect().height < 2;
    return folds && !only.hasAttribute("aria-haspopup") && !/menu|nav|search|filter/i.test(names(only) + names(el)) ? only : null;
  };
  const controls = (el: Element): Element | null => {
    if (el.id) {
      const id = CSS.escape(el.id);
      const by = el.ownerDocument.querySelector(`[aria-controls~="${id}"],[data-target="#${id}"],[data-bs-target="#${id}"],[data-tab="${id}"],[data-tab-target="#${id}"],a[href="#${id}"][role=tab],[role=tablist] a[href="#${id}"],[class*=tab] a[href="#${id}"],label[for="${id}"],[onclick*="'${id}'"]`);
      if (by && !el.contains(by)) return by;
    }
    const button = opener(el);
    if (button) return button;
    if (!isPanel(el) || !el.parentElement) return null;
    const twins = [...el.parentElement.children].filter(isPanel);
    const lists = [...el.ownerDocument.querySelectorAll("[role=tablist],[class*=tab]")].filter((l) => l.children.length === twins.length && !twins.includes(l) && !l.contains(el));
    return lists.length === 1 && twins.length > 1 ? lists[0].children[twins.indexOf(el)] : null;
  };
  const isPanel = (el: Element) => el.getAttribute("role") === "tabpanel" || /(^|[\s_-])(tab-?(pane|panel|content|body)|pane|panel)([\s_-]|$)/i.test(el.getAttribute("class") ?? "");
  const wouldOpen = (el: Element): boolean => {
    if (letters(el.textContent ?? "") < 8 || /^(dialog|alertdialog|menu)$/.test(el.getAttribute("role") ?? "") || /modal|popup|dropdown|tooltip|template|loading|error/i.test(names(el))) return false;
    if (isPanel(el) || controls(el)) return true;
    // One of several alike, of which another one shows: the tabs of a page that gives them no name.
    const own = [...el.classList].filter((c) => !/active|show|hid|current|on|open/i.test(c));
    return own.length > 0 && [...(el.parentElement?.children ?? [])].some((s) => s !== el && own.every((c) => s.classList.contains(c)) && styleOf(s).display !== "none" && letters(s.textContent ?? "") > 20);
  };
  let slideMode = false;
  const away = (el: Element) => {
    if (putAway.has(el) || (!NEVER.test(el.localName) && figures(el) && !/template|loading|error|tooltip|toast/i.test(names(el)))) putAway.set(el, under); // the last time is when its turn has come
    return true;
  };
  const isGone = (el: Element, style = styleOf(el)): boolean => {
    if (style.display === "none") return !wouldOpen(el) && away(el);
    if (style.display === "contents" || slideMode) return false;
    return style.visibility === "hidden" && ![...el.querySelectorAll("*")].slice(0, 40).some((k) => styleOf(k).visibility === "visible") && away(el);
  };

  // ---- words in a line ----
  /** What stands on the page before or after an element and is not in its text: from the style sheet, or the state it is in. */
  const written = (el: Element, which: "::before" | "::after"): string => {
    const style = getComputedStyle(el, which);
    const state = which === "::before" ? stateOf(el) : "";
    if (style.content === "none" || style.content === "normal" || style.display === "none" || style.visibility === "hidden") return state;
    const text = contentOf(style.content, (name) => tallies(el.ownerDocument).get(el)?.[which]?.[name] ?? []);
    if (/[\ue000-\uf8ff]|(\d\s*\n){5}/.test(text)) return state; // a picture from a font of pictures, or a reel of figures that rolls by
    // The number of a step, in a circle of its own, does not grow into the number that its words begin with.
    if (/[\p{L}\p{N}₩$€%()☐☑☒✓✔✗✘✅❌]/u.test(text)) return state + (which === "::before" ? text + (/\d[.)]?$/.test(text) ? " " : "") : (/^\d/.test(text) ? " " : "") + text);
    return state + (text.trim() ? signs(el, which, text, style) : "");
  };
  /**
   * A sign belongs to the number beside it: - − + ▲ ▼ ~. Without it the number says something else. A mark that is all
   * its cell holds belongs there too. Anywhere else it is a bullet or an ornament.
   */
  const signs = (el: Element, which: "::before" | "::after", text: string, style: CSSStyleDeclaration): string => {
    const said = (n: Node | null | undefined) => (n?.textContent ?? "").trim();
    const own = said(el);
    const starts = (t: string) => /^\(?[₩$€£¥]?[.]?\d/.test(t);
    const ends = (t: string) => /(\d|%p?)\)?$/.test(t);
    const cell = el.closest(CELL);
    const near = own ? (which === "::before" ? starts(own) : ends(own) && !cell?.matches("th,[role=columnheader]")) : starts(said(el.nextSibling)) || ends(said(el.previousSibling)); // an arrow behind a heading sorts
    if (!near) return cell && !said(cell) ? text : "";
    if (/^[\s•·∙‣⁃▪▫■□◆◇●○◎◦▶►▸★☆※*“”"']+$/.test(text)) return " "; // no sign, yet two numbers must not grow together
    if (el.localName === "li" && which === "::before" && /^\s*[>›»→]\s*$/.test(text)) return " ";
    if (!/^\s*[-–−+]\s*$/.test(text)) return text;
    // It opens and closes what is under the line.
    if (el.closest("summary,button,[aria-expanded],[data-toggle],[data-bs-toggle]") || /accordion|toggle|collaps|expand|fold/i.test(names(el))) return "";
    // A minus touches its number. A bullet, or a line between two things, stands apart from it.
    const box = styleOf(el);
    const gap = Math.max(...(which === "::before" ? [style.marginRight, style.paddingRight] : [style.marginLeft, style.paddingLeft]).map((v) => parseFloat(v) || 0), /flex|grid/.test(box.display) ? (/space-/.test(box.justifyContent) ? 9 : parseFloat(box.columnGap) || 0) : 0);
    const apart = (gap > 2 || /absolute|fixed/.test(style.position) || style.cssFloat !== "none" || /^\s|\s$/.test(text)) && !/down|minus|neg|loss|decrea|fall|drop/i.test(names(el));
    if (apart) return " ";
    if (which === "::after") return text;
    // A line before every item of a list is a bullet. Before a number that stands alone it is a minus.
    const alone = /^[₩$€£¥]?\s*[\d.,]+\s*\S{0,6}$/.test(own || said(el.nextSibling));
    const bullets = (el.localName === "li" || (!alone && (el.parentElement?.children.length ?? 0) > 1)) && isEverywhere(el, which);
    if (bullets) return "";
    return alone ? text : `${text.trimEnd()} `;
  };
  /** Whether all that stand beside an element have the same before or after them. */
  const isEverywhere = (el: Element, which: "::before" | "::after"): boolean => {
    const all = el.parentElement;
    if (!all) return false;
    const known = everywhere[which].get(all) ?? new Set([...all.children].map((k) => getComputedStyle(k, which).content)).size === 1;
    everywhere[which].set(all, known);
    return known;
  };
  const everywhere = { "::before": new Map<Element, boolean>(), "::after": new Map<Element, boolean>() };
  const CELL = "td,th,[role=cell],[role=gridcell],[role=columnheader],[role=rowheader]";

  /** The words of a `content` rule: strings, and counters worked out. */
  const contentOf = (rule: string, tally: (name: string) => number[]): string => {
    let out = "";
    for (const [whole, string, kind, args] of rule.matchAll(/"((?:\\.|[^"\\])*)"|(counters?)\(((?:"[^"]*"|[^)"])*)\)|[^\s"]+/gs)) {
      if (whole === "/") break; // what follows is for those who hear the page
      if (string !== undefined) out += string.replace(/\\(?:([0-9a-f]{1,6}) ?|(.))/gis, (_, hex, c) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : c));
      if (!kind) continue;
      const [name, between, look] = kind === "counter" ? [args.split(",")[0], "", args.split(",")[1]] : (args.match(/^([^,]+),\s*"([^"]*)"(?:,(.*))?$/)?.slice(1) ?? [args, "."]);
      const all = tally(name.trim());
      const shown = !all.length ? [0] : kind === "counter" ? all.slice(-1) : all; // one that nobody began stands at 0
      out += shown.map((n) => numeral(n, (look ?? "").trim())).join(between);
    }
    return out;
  };
  const numeral = (n: number, look: string): string => {
    const letter = (from: string) => String.fromCharCode(from.charCodeAt(0) + ((n - 1) % 26));
    if (n > 0 && /roman/.test(look)) {
      let [left, out] = [n, ""];
      for (const [v, s] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as [number, string][]) for (; left >= v; left -= v) out += s;
      return /upper/.test(look) ? out.toUpperCase() : out;
    }
    if (n > 0 && /alpha|latin/.test(look)) return letter(/upper/.test(look) ? "A" : "a");
    if (look === "hangul") return "가나다라마바사아자차카타파하"[n - 1] ?? String(n);
    if (look === "hangul-consonant") return "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ"[n - 1] ?? String(n);
    return /^(disc|circle|square|none)$/.test(look) ? "" : String(n).padStart(look === "decimal-leading-zero" ? 2 : 1, "0");
  };

  type Tally = { [which: string]: Record<string, number[]> };
  /** How far the counters of a page have come wherever its style sheet writes them. Chrome shows them but does not tell. */
  const tallies = (doc: Document): Map<Element, Tally> => {
    const known = counted.get(doc);
    if (known) return known;
    const found = new Map<Element, Tally>();
    counted.set(doc, found);
    const now = new Map<string, { home: Element | null; n: number }[]>(); // the innermost last
    const each = (rule: string, usual: number, how: (list: { home: Element | null; n: number }[], n: number) => void) => {
      for (const [, name, n] of rule.matchAll(/([^\s\d-]\S*)(?:\s+(-?\d+))?/g)) {
        if (name === "none") continue;
        if (!now.has(name)) now.set(name, []);
        how(now.get(name)!, +(n ?? usual));
      }
    };
    /** `home`: a counter lasts as long as the parent of whoever began it. */
    const turn = (style: CSSStyleDeclaration, home: Element | null) => {
      each(style.counterReset, 0, (list, n) => void (list.at(-1)?.home === home ? (list.at(-1)!.n = n) : list.push({ home, n })));
      each(style.counterIncrement, 1, (list, n) => void (list.length ? (list.at(-1)!.n += n) : list.push({ home, n })));
      each(style.counterSet, 0, (list, n) => void (list.length ? (list.at(-1)!.n = n) : list.push({ home, n })));
    };
    const visit = (el: Element) => {
      const style = styleOf(el);
      if (style.display === "none") return;
      turn(style, el.parentElement);
      const beside = (which: string) => {
        const own = getComputedStyle(el, which);
        if (own.content === "none" || own.content === "normal") return;
        turn(own, el);
        if (own.content.includes("counter")) found.set(el, { ...found.get(el), [which]: Object.fromEntries([...now].map(([name, list]) => [name, list.map((c) => c.n)])) });
      };
      beside("::before");
      for (const k of el.children) visit(k);
      beside("::after");
      for (const list of now.values()) while (list.length && list.at(-1)!.home === el) list.pop();
    };
    visit(doc.documentElement);
    return found;
  };
  const counted = new Map<Document, Map<Element, Tally>>();

  // ---- forms, bars and counting numbers ----
  /** A number set figure by figure, each in a narrow box of its own, as on a counter that rolls. */
  const spelt = (el: Element): string | null => {
    const kids = elements(el);
    if (kids.length < 2 || !kids.every((k) => /^\s*[\d.,]\s*$/.test(k.textContent ?? "")) || kidsOf(el).some((k) => isText(k) && k.data.trim())) return null;
    const boxes = kids.map((k) => k.getBoundingClientRect());
    const em = parseFloat(styleOf(el).fontSize) * (boxes[0].width / ((kids[0] as HTMLElement).offsetWidth || boxes[0].width || 1));
    const touch = boxes.every((b, i) => b.width > 0 && b.width < em * 0.9 && (!i || Math.abs(b.left - boxes[i - 1].right) < em * 0.25));
    return touch ? kids.map((k) => k.textContent!.trim()).join("") : null;
  };
  /** A bar drawn to 75 is the 75.3 beside it. */
  const hasNumber = (text: string, n: number) => (text.match(/\d[\d,]*(\.\d+)?/g) ?? []).some((t) => +t.replace(/,/g, "") === n || (t.includes(".") && Number.isInteger(n) && Math.abs(+t.replace(/,/g, "") - n) < 1));
  /** The number a bar is drawn to, unless the page writes it beside the bar. */
  const gauge = (el: Element, n: number, most: number): string => {
    const share = +((n / most) * 100).toFixed(1);
    let around: Element = el;
    while (around.parentElement && letters(around.parentElement.textContent ?? "") < 60) around = around.parentElement;
    const over = around.previousElementSibling?.textContent ?? ""; // what the line above it says
    const beside = (letters(over) < 60 ? `${over} ` : "") + (around.textContent ?? "").replace(el.textContent || "\0", " ");
    if (hasNumber(beside, n) || hasNumber(beside, share) || (!n && !letters(beside))) return ""; // an empty bar without a word shows how far one has read
    const own = tidy(el.textContent ?? "");
    if (/\d/.test(own)) return ` ${own} `;
    if (el.localName === "progress" || el.getAttribute("role") === "progressbar" || most === 1) return ` ${share}% `;
    return el.localName === "meter" && el.hasAttribute("max") ? ` ${n}/${most} ` : ` ${n} `;
  };
  /** Boxes that are ticked and bars that are drawn by a script. */
  const stateOf = (el: Element): string => {
    const role = el.getAttribute("role") ?? "";
    const on = el.getAttribute("aria-checked");
    if (/^(checkbox|radio|switch)$/.test(role) && on && el.localName !== "input") return on === "true" ? "☑ " : "☐ ";
    const n = el.getAttribute("aria-valuenow");
    if (!/^(progressbar|meter|slider)$/.test(role) || !n || /\d/.test(el.textContent ?? "")) return "";
    return el.hasAttribute("aria-valuetext") ? ` ${el.getAttribute("aria-valuetext")} ` : gauge(el, +n, +(el.getAttribute("aria-valuemax") ?? 100));
  };
  /** What somebody has filled in, ticked or chosen. */
  const entered = (el: Element): string => {
    const [field, kind, away] = [el as HTMLInputElement, el.getAttribute("type") ?? "", styleOf(el).display === "none"];
    if (el.localName === "select") return away ? "" : ` ${[...(el as HTMLSelectElement).selectedOptions].filter((o) => o.getAttribute("value") !== "" && !o.disabled).map((o) => tidy(o.text)).join(", ")} `;
    if (el.localName === "progress" || el.localName === "meter") return away || !el.hasAttribute("value") ? "" : gauge(el, +field.value, +field.max);
    if (kind === "range") return away || !el.hasAttribute("value") ? "" : gauge(el, +field.value, +(field.max || 100));
    if (/^(checkbox|radio)$/.test(kind)) {
      // One that is out of sight may be drawn by its label. Without words of its own, or by such a name, it opens a menu or a tab.
      const says = [...(field.labels ?? [])].some((l) => letters(l.textContent ?? "") && !isGone(l)) && !/tab|menu|nav|toggle|accordion|collaps|open|drawer/i.test(names(el) + field.name);
      return away && !says ? "" : field.checked ? " ☑ " : " ☐ ";
    }
    return /^(hidden|password|search|button|submit|image|file|color)$/.test(kind) ? "" : field.value;
  };
  /** A number that begins at 0 and counts up often says beside itself where it will end. */
  const goal = (text: Text): string => {
    const [el, said] = [text.parentElement, text.data.trim()];
    if (!el || el.childNodes.length > 1 || !/^[^\d]?[\d.,]+[^\d]{0,3}$/.test(said)) return text.data;
    const moving = !!globalThis.hanjangRunning?.includes(el);
    if (!moving && !/^[^\d]?0([.,]0+)?[^\d]{0,3}$/.test(said)) return text.data;
    const vague = /count|odometer|number/i.test(names(el)) ? /^data-(final|number|num|value|val|stop)$/ : /^$/; // these say other things as well
    const end = [...el.attributes].find((a) => (/^data-(to|to-value|target|count|counter|count-?to|count-?up|end|end-?val(ue)?)$/.test(a.name) || vague.test(a.name)) && /^-?\d[\d,]*(\.\d+)?$/.test(a.value.trim()))?.value.trim();
    if (end && !(said.includes("%") && Math.abs(+end) < 1)) return text.data.replace(/[\d.,]+/, said.includes(",") && !end.includes(",") ? (+end).toLocaleString("en-US", { maximumFractionDigits: 20 }) : end);
    if (moving) running.set(el, under);
    return text.data;
  };
  const BLOCK = /^(block|flex|grid|list-item|table|table-row|table-cell|table-caption|table-row-group|table-header-group|table-footer-group|flow-root)$/;
  const BLOCK_TAGS = /^(address|article|aside|blockquote|center|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|ol|p|pre|section|summary|table|ul|tr|td|th|caption)$/;
  /** Set aside to the right of the same line: a label and its number. */
  const isAside = (el: Element, style: CSSStyleDeclaration) => style.cssFloat !== "none" && /^(span|a|b|em|strong|small|i|time)$/.test(el.localName);
  const isBlock = (el: Element, style = styleOf(el)) => (style.display === "none" ? BLOCK_TAGS.test(el.localName) : BLOCK.test(style.display) && !isAside(el, style));
  /** A number in letters of the usual size that was moved up a little is only set straight. */
  const isNudged = (el: Element, style: CSSStyleDeclaration) => !/[\d*†‡]/.test(el.textContent ?? "") || !el.parentElement || parseFloat(style.fontSize) > sizeOf(el.parentElement) * 0.85;
  const raised = (el: Element, style: CSSStyleDeclaration) => el.localName === "sup" || (parseFloat(style.verticalAlign) > 0 && /px$/.test(style.verticalAlign) && !isNudged(el, style)) || style.verticalAlign === "super";

  /**
   * A power or the mark of a note: 6, -3, 1), 주2), p), *. Glued to the number before it, it would make another number.
   * Letters that are part of what they follow stay as they are: 1st, TM, and the h, m or x of a unit.
   */
  const isMark = (t: string) => t.length < 10 && /^([(+−–-]?(\p{L}{0,2}\d+|[abcefinpr]|\p{L}{1,2}(?=\)))[)*†‡,.·+−–-]*)+$|^[*†‡§]+$/u.test(t);
  const FIELD = /^(input|textarea|select|progress|meter)$/;

  /** All the words of an element, a new line where a new block begins. */
  const words = (node: Node, fresh = false): string => {
    if (isText(node)) {
      const said = goal(node).replace(/\s+/g, styleKeeps(node.parentElement) ? "$&" : " ");
      return said.trim() && struck(node.parentElement) ? `\u0002${said}\u0003` : said;
    }
    if (!isElement(node)) return "";
    const tag = node.localName;
    if (tag === "br") return "\n";
    if (tag === "img" || tag === "canvas" || tag === "image" || tag === "picture") return tag === "picture" ? [...node.querySelectorAll("img")].map((i) => words(i)).join("") : picture(node);
    if (tag === "svg") return svgWords(node as SVGSVGElement, true);
    if (tag === "math") return node.querySelector('annotation[encoding*="tex"]')?.textContent ?? node.textContent ?? "";
    if (FIELD.test(tag)) return entered(node);
    if (node.classList.contains("katex-html")) return "";
    const style = styleOf(node);
    if (!fresh && (isFurniture(node) || isGone(node, style))) return "";
    if (tag === "iframe") {
      const inner = frameBody(node as HTMLIFrameElement);
      return inner ? `\n${words(inner, true)}\n` : "";
    }
    const drawnHere = drawing(node);
    if (drawnHere) return `\n${drawnHere}\n`;
    const inner = written(node, "::before") + (spelt(node) ?? kidsOf(node).map((k) => words(k)).join(tag === "button" ? " " : "")) + written(node, "::after");
    if (raised(node, style) && isMark(inner.trim())) return `^${inner.trim()}`;
    if (isBlock(node, style) || (tag === "button" && !figures(node))) return `\n${inner}\n`;
    return (/inline-(block|flex|grid)/.test(style.display) || isAside(node, style)) && letters(inner) ? ` ${inner} ` : inner;
  };
  /** What is crossed out no longer holds: an old price, a sentence somebody took back. */
  const crossed = new WeakMap<Element, boolean>();
  const struck = (el: Element | null): boolean => {
    if (!el) return false;
    if (!crossed.has(el)) {
      const { textDecorationLine: line, display, position, cssFloat } = styleOf(el);
      const apart = /^inline-/.test(display) || /absolute|fixed/.test(position) || cssFloat !== "none"; // the line of its box does not reach it
      crossed.set(el, line.includes("line-through") || (!apart && struck(el.parentElement)));
    }
    return crossed.get(el)!;
  };
  const unread = new Set<Element>();
  /** The page inside a frame. One that shows nothing had its page somewhere else. */
  const frameBody = (el: HTMLIFrameElement): HTMLElement | null => {
    const inner = el.contentDocument?.body;
    const box = el.getBoundingClientRect();
    if (inner && (letters(inner.textContent ?? "") || inner.querySelector("img,svg,canvas,iframe"))) return inner;
    if (box.width > 60 && box.height > 40 && (el.src || el.srcdoc) && el.src !== "about:blank") unread.add(el);
    count.frames = unread.size;
    return null;
  };
  const styleKeeps = (el: Element | null) => !!el && /^(pre|pre-wrap|pre-line|break-spaces)$/.test(styleOf(el).whiteSpace);

  // ---- pictures and drawings ----
  const about = (alt: string) => [place || (under && `'${under}' 아래`) || "", alt].filter(Boolean).join(". ");
  const picture = (el: Element): string => {
    const box = el.getBoundingClientRect();
    if (isCanvas(el)) {
      if (box.width < 160 || box.height < 90) return "";
      const name = label(el) || tidy(el.textContent ?? "") || caption(el);
      const dots = (() => {
        try {
          return el.getContext("2d")?.getImageData(0, 0, el.width, el.height).data;
        } catch {
          return undefined;
        }
      })();
      const inked = dots ? dots.some((v, i) => i % 4 === 3 && v > 0) : false;
      if (inked) keep(el, name || "차트"), count.blind++;
      else count.empty++;
      return name ? ` [그림: ${name}] ` : "";
    }
    const src = isImage(el) ? el.currentSrc || el.getAttribute("src") || "" : (el.getAttribute("href") ?? "");
    const alt = tidy(el.getAttribute("alt") ?? el.getAttribute("aria-label") ?? "");
    const [w, h] = [isImage(el) && el.naturalWidth ? el.naturalWidth : box.width, isImage(el) && el.naturalHeight ? el.naturalHeight : box.height];
    const small = Math.max(w, h) < 96 || Math.min(w, h) < 40 || (box.width > 0 && Math.max(box.width, box.height) < 48);
    if (/^data:|^(https:\/\/hanjang\.invalid)?\/held\/\d+\.\w+$/i.test(src)) small || keep(el, alt || caption(el));
    else if (src && !(small && (el.getAttribute("width") || w > 0))) /^https?:\/\/(?!hanjang\.invalid)|^\/\//i.test(src) ? count.remote++ : count.apart++;
    return alt && !small ? ` [그림: ${alt}] ` : /[\p{L}\p{N}]/u.test(alt) && alt.length < 40 && !isLink(el) ? alt : "";
  };
  const isLink = (el: Element) => !!el.closest("a,button");
  const caption = (el: Element) => tidy(el.closest("figure")?.querySelector("figcaption")?.textContent ?? "");
  const sources = new Set<string>();
  const keep = (el: Element, alt: string) => {
    const src = isCanvas(el) ? "" : (el.getAttribute("src") ?? el.getAttribute("href") ?? "");
    if (src && sources.has(src)) return;
    sources.add(src);
    taken.push(el);
    const scene = el.closest(".deck > .scene");
    const [r, s] = [el.getBoundingClientRect(), scene?.getBoundingClientRect()];
    const part = (n: number) => Math.min(1, Math.max(0, n));
    const on = scene && s && s.width > 0 && r.width > 0 ? { page: [...document.querySelectorAll(".deck > .scene")].indexOf(scene) + 1, box: [part((r.left - s.left) / s.width), part((r.top - s.top) / s.height), part((r.right - s.left) / s.width), part((r.bottom - s.top) / s.height)] as Box } : undefined;
    shots.push({ about: about(alt), ...(on ? { on } : {}) });
  };

  /** Charts and diagrams that carry their own numbers. */
  const drawing = (el: Element): string => {
    if (el.hasAttribute("data-chart") || el.hasAttribute("data-diagram")) {
      const kind = el.hasAttribute("data-chart") ? "chart" : "diagram";
      return token({ kind, json: el.getAttribute(`data-${kind}`)!, name: label(el) });
    }
    const rows = libraryRows(el);
    return rows ? token(rows) : "";
  };

  /** Reports written by programs often bring their chart library along. It still knows the numbers. */
  const libraryRows = (el: any): Drawn | null => {
    const w = el.ownerDocument.defaultView as any;
    const fix = (v: unknown): string => (typeof v === "number" ? String(+v.toPrecision(12)) : v == null ? "" : String(v));
    const some = <T,>(points: T[]) => (points.length > 1000 ? (count.endless++, points.slice(0, 1000)) : points);
    const build = (name: string, cats: unknown[], series: { name: string; values: unknown[] }[]): Drawn | null =>
      series.some((s) => s.values?.length) ? { kind: "rows", name: tidy(name), rows: [["", ...series.map((s) => s.name)], ...some(Array.from({ length: Math.max(...series.map((s) => s.values?.length ?? 0)) }, (_, i) => i)).map((i) => [fix(cats[i] ?? i + 1), ...series.map((s) => fix(s.values[i]))])] } : null;
    try {
      if (el.classList.contains("js-plotly-plot")) {
        const traces: any[] = el._fullData ?? el.data ?? [];
        const title = el.layout?.title?.text ?? el.layout?.title ?? "";
        const parts = traces.map((t, i) => {
          const lying = t.orientation === "h";
          const cats = [...(t.labels ?? (lying ? t.y : t.x) ?? [])];
          return { cats, name: t.name ?? `계열 ${i + 1}`, values: [...(t.values ?? (lying ? t.x : t.y) ?? [])] };
        });
        const same = parts.every((p) => p.cats.join() === parts[0].cats.join());
        if (same) return build(typeof title === "string" ? title : "", parts[0]?.cats ?? [], parts);
        return { kind: "rows", name: typeof title === "string" ? title : "", rows: [["이름", "가로", "세로"], ...parts.flatMap((p) => some(p.values).map((v, i) => [p.name, fix(p.cats[i]), fix(v)]))] };
      }
      const chartJs = el.localName === "canvas" && w.Chart?.getChart?.(el);
      if (chartJs) return build([chartJs.options?.plugins?.title?.text ?? ""].flat().join(" "), chartJs.data.labels ?? [], chartJs.data.datasets.map((d: any, i: number) => ({ name: d.label ?? `계열 ${i + 1}`, values: d.data.map((v: any) => (v && typeof v === "object" ? (Array.isArray(v) ? v.join("~") : `${v.x}, ${v.y}`) : v)) })));
      const echart = el.hasAttribute?.("_echarts_instance_") && w.echarts?.getInstanceByDom?.(el)?.getOption?.();
      if (echart) {
        const axis = [...(echart.xAxis ?? []), ...(echart.yAxis ?? [])].find((a) => a.type === "category" && a.data);
        const cell = (v: any) => (v && typeof v === "object" && !Array.isArray(v) ? v.value : v);
        const named = echart.series.find((s: any) => s.type === "pie" || !axis)?.data?.map((d: any) => d?.name);
        return build(echart.title?.[0]?.text ?? "", (axis?.data ?? named ?? []).map(cell), echart.series.map((s: any, i: number) => ({ name: s.name || `계열 ${i + 1}`, values: (s.data ?? []).map(cell) })));
      }
      const high = w.Highcharts?.charts?.find((c: any) => c?.renderTo === el);
      if (high) return build(high.title?.textStr ?? "", high.xAxis?.[0]?.categories ?? high.series[0]?.data.map((p: any) => p.name ?? p.x) ?? [], high.series.map((s: any) => ({ name: s.name, values: s.data.map((p: any) => p.y) })));
    } catch {
      // Only the words on the picture are left, then.
    }
    return null;
  };

  /** The words on a drawing. Numbers over the names of an axis are put next to those names. */
  const svgWords = (svg: SVGSVGElement, inline = false): string => {
    const box = svg.getBoundingClientRect();
    [...svg.querySelectorAll("image")].forEach((i) => svg.closest(".bg") || picture(i));
    const all = [...svg.querySelectorAll("text,foreignObject")].filter((t) => !t.closest("defs,symbol") && styleOf(t).display !== "none" && !t.parentElement?.closest("text,foreignObject"));
    const bits = all.map((t) => ({ t: flat(tidy(t.localName === "text" ? (t.textContent ?? "") : words(t))), r: t.getBoundingClientRect() })).filter((b) => b.t);
    const title = label(svg) || tidy([...svg.children].find((c) => c.localName === "title")?.textContent ?? "") || tidy([...svg.children].find((c) => c.localName === "desc")?.textContent ?? "");
    if (!bits.length) {
      if (!title || svg.closest("[aria-hidden=true]")) return "";
      if (box.width > 60) return inline ? ` [그림: ${title}] ` : `[그림: ${title}]`;
      // An arrow or a tick whose name says what it means, in a cell or before a number.
      const next = (svg.nextSibling ?? svg.parentElement?.nextSibling)?.textContent?.trim() ?? "";
      return title.length < 40 && !isLink(svg) && (svg.closest(CELL) || /^[+−-]?[₩$€]?\d/.test(next)) ? ` ${title} ` : "";
    }
    const middle = (b: (typeof bits)[number]) => b.r.left + b.r.width / 2;
    const rows: (typeof bits)[] = [];
    for (const b of [...bits].sort((p, q) => p.r.top + p.r.height / 2 - q.r.top - q.r.height / 2)) {
      const last = rows.at(-1);
      if (last && Math.abs(last[0].r.top + last[0].r.height / 2 - b.r.top - b.r.height / 2) < Math.max(3, Math.min(b.r.height, last[0].r.height) * 0.4)) last.push(b);
      else rows.push([b]);
    }
    rows.forEach((r) => r.sort((p, q) => p.r.left - q.r.left));
    const isNumber = (t: string) => /^[₩$€+−-]?\s*[\d.,]+\s*(%|[가-힣]{1,3}|[a-zA-Z]{1,3})?$/.test(t);
    const axis = [...rows].reverse().find((r) => r.length > 2);
    const steps = axis ? axis.slice(1).map((b, i) => middle(b) - middle(axis[i])) : [];
    const even = steps.length > 0 && Math.max(...steps) - Math.min(...steps) < Math.max(4, steps[0] * 0.15);
    let lines = rows.map((r) => r.map((b) => b.t).join(" | "));
    if (axis && even) {
      const near = (b: (typeof bits)[number]) => axis.findIndex((a) => Math.abs(middle(a) - middle(b)) < steps[0] * 0.45);
      const over = bits.filter((b) => !axis.includes(b) && isNumber(b.t) && b.r.top < axis[0].r.top && near(b) >= 0);
      const found = axis.map((_, i) => over.filter((b) => near(b) === i).map((b) => b.t));
      if (found.every((f) => f.length === found[0].length && f.length > 0)) {
        const rest = rows.filter((r) => r !== axis).map((r) => r.filter((b) => !over.includes(b)).map((b) => b.t).join(" | ")).filter(Boolean);
        lines = [...rest, axis.map((a, i) => `${a.t}: ${found[i].join(", ")}`).join(" | ")];
      }
    }
    const text = lines.join("\n");
    if (inline && !text.includes("\n") && text.length < 40) return ` ${text} `;
    return `\n${title && !text.includes(title) ? `[그림: ${title}]\n` : ""}${text}\n`;
  };

  // ---- tables ----
  const isLayout = (t: HTMLTableElement): boolean => {
    if (/^(presentation|none)$/.test(t.getAttribute("role") ?? "")) return true;
    if (t.querySelector("table")) return true;
    if (t.querySelector("th,caption,thead")) return false;
    const cells = [...t.rows].flatMap((r) => [...r.cells]);
    if (cells.length < 2) return true;
    return cells.some((c) => c.querySelector("h1,h2,h3,ul,ol,figure") || (letters(c.textContent ?? "") > 300 && c.querySelectorAll("p,div,br").length > 3));
  };
  const tableToken = (t: HTMLTableElement): string => {
    const allRows = [...t.rows];
    const hiddenRows = allRows.filter((r) => styleOf(r).display === "none");
    const keepHidden = hiddenRows.length > 2;
    if (!keepHidden) count.rows += hiddenRows.filter((r) => /[1-9]/.test(r.textContent ?? "")).length;
    const full: { cell: number; text: string }[][] = allRows.map(() => []);
    let id = 0;
    const hiddenColumns = new Set<number>();
    allRows.forEach((row, r) => {
      let c = 0;
      const rowHidden = styleOf(row).display === "none";
      for (const cell of row.cells) {
        if (styleOf(cell).display === "none" && !rowHidden) {
          if (/[1-9]/.test(cell.textContent ?? "")) hiddenColumns.add(cell.cellIndex);
          continue;
        }
        while (full[r][c]) c++;
        const raw = tidy(words(cell, true));
        const one = { cell: id++, text: cell.localName === "th" ? flat(raw) : raw };
        const [down, along] = [Math.min(cell.rowSpan || allRows.length, allRows.length - r), Math.min(cell.colSpan, 60)];
        for (let y = 0; y < down; y++) for (let x = 0; x < along; x++) if (!full[r + y][c + x]) full[r + y][c + x] = one;
        c += along;
      }
    });
    const grid = allRows.flatMap((row, r) => (keepHidden || styleOf(row).display !== "none" ? [full[r]] : []));
    for (const row of grid) for (let c = 0; c < row.length; c++) row[c] ??= { cell: id++, text: "" };
    count.columns += hiddenColumns.size;
    return token({ kind: "table", grid });
  };

  // ---- tables made of boxes ----
  /** What stands in each place of a table: nothing, a box, or the same box in several places. */
  type Places = (Element | null)[][];
  const HEAVY = "h1,h2,h3,h4,h5,h6,ul,ol,dl,table,pre,iframe,canvas,[data-chart],[data-diagram]";
  const isHeavy = (el: Element) => el.matches(HEAVY) || !!el.querySelector(HEAVY) || [el, ...el.querySelectorAll("svg,img")].some((s) => /^(svg|img)$/.test(s.localName) && !(s.getBoundingClientRect().width <= 48)); // icons may stand in a cell
  /** The boxes inside a box. A wrapper that has no box of its own does not count. */
  const boxesIn = (el: Element): Element[] => elements(el).flatMap((k) => {
    const { display, position } = styleOf(k);
    return display === "contents" ? boxesIn(k) : display === "none" || (NEVER.test(k.localName) && isFurniture(k)) || /absolute|fixed/.test(position) ? [] : [k];
  });
  /** Words that were set down beside the boxes and take no place among them: the unit of a table in its corner. */
  const looseIn = (el: Element): Element[] => elements(el).filter((k) => /absolute|fixed/.test(styleOf(k).position) && letters(k.textContent ?? "") > 0 && !isFurniture(k) && !isGone(k));
  /** What stands loose in a box and in the boxes that only hold its rows. */
  const loose = (el: Element): string => [...looseIn(el).map((k) => flat(tidy(words(k)))), ...(rowOf(el) ? [] : boxesIn(el).map(loose))].filter(Boolean).join(" · ");
  const speaks = (el: Element) => kidsOf(el).some((k) => isText(k) && letters(k.data) > 0);
  const inTable = (el: Element) => el.getAttribute("role") === "row" || styleOf(el).display === "table-row";

  /** The cells of a row: boxes side by side in one line. Null when it is no row. */
  const rowOf = (el: Element): Element[] | null => {
    if (el.localName === "table" || el.closest("table,svg") || speaks(el) || looseIn(el).length) return null;
    const cells = boxesIn(el);
    if (inTable(el)) return cells;
    if (cells.length < 2 || spelt(el)) return null;
    const { display, flexDirection } = styleOf(el);
    const across = (/flex/.test(display) && !/column/.test(flexDirection)) || /grid/.test(display) || cells.every((k) => /^(inline-|table-cell)/.test(styleOf(k).display) || styleOf(k).cssFloat !== "none");
    const seen = across ? cells.map((k) => k.getBoundingClientRect()).filter((r) => r.height > 0) : [];
    return across && Math.max(...seen.map((r) => r.top)) < Math.min(...seen.map((r) => r.bottom), Infinity) ? cells : null;
  };
  /** The rows an element is or holds, when it holds nothing else. */
  const rowsIn = (el: Element): Element[] | null => {
    if (rowOf(el)) return [el];
    if (speaks(el) || el.localName === "table") return null;
    const out: Element[] = [];
    for (const k of boxesIn(el)) {
      const rows = rowsIn(k);
      if (!rows) return null;
      out.push(...rows);
    }
    return out.length ? out : null;
  };

  const told = (places: Places) => new Map(places.flat().filter((k) => k !== null).map((k) => [k, tidy(words(k))]));
  /** Something stands behind an empty place: were the blank left out, it would slide under another heading. */
  const isGapped = (places: Places, texts: Map<Element, string>): boolean => {
    const says = places.map((r) => r.map((k) => !!k && !!texts.get(k)));
    return says.some((r) => r.some((here, c) => !here && r.slice(c + 1).includes(true) && says.some((o) => o[c])));
  };
  /** A heading over several columns stands over each of them. A figure that lies over several, as in a plan of months, is one figure. */
  const tableOf = (places: Places, texts: Map<Element, string>): string => {
    const ids = new Map([...texts.keys()].map((k, i) => [k, i]));
    let id = ids.size;
    const grid = places.map((r, y) => r.map((k, x) => {
      const again = k && y > 0 && (r[x - 1] === k || places[y - 1][x] === k) && /\d/.test(texts.get(k)!);
      return k && !again ? { cell: ids.get(k)!, text: texts.get(k)! } : { cell: id++, text: again ? "〃" : "" };
    }));
    return token({ kind: "table", grid });
  };

  /** Tiles say more than one thing each. Those of one row are no headings for the next. */
  const isTiled = (texts: string[]) => texts.filter((t) => t.includes("\n")).length > texts.length / 2;
  /** A strip of figures above a table, each with its name, is not the head of it when the first row of the table is one. */
  const isStrip = (first: Element, next: Element) => {
    const [a, b] = [first, next].map((r) => rowOf(r)!.map((k) => k.textContent ?? "").filter((t) => letters(t)));
    return first.className !== next.className && a.every((t) => /\d/.test(t) && /\p{L}{2}/u.test(t)) && b.length > 1 && !b.some((t) => /\d/.test(t));
  };

  /** Rows of boxes as a table. A row with fewer cells finds its columns by where they stand. */
  const rowsTable = (rows: Element[]): string | null => {
    const cells = rows.map((r) => rowOf(r)!);
    const wide = cells.reduce((a, b) => (b.length > a.length ? b : a));
    const marked = rows.some((r) => r.getAttribute("role") === "row");
    if (rows.length < 2 || wide.length < 2 || (!marked && cells.flat().some(isHeavy))) return null;
    const columns = wide.map((k) => k.getBoundingClientRect());
    const places: Places = [];
    for (const row of cells) {
      const line: (Element | null)[] = row.length === wide.length ? row : wide.map(() => null);
      if (row.length < wide.length) for (const [i, k] of row.entries()) {
        const r = k.getBoundingClientRect();
        const over = r.width ? columns.flatMap((c, n) => (r.left < c.left + c.width / 2 && r.right > c.left + c.width / 2 ? [n] : [])) : marked ? [i] : [];
        if (!over.length || over.some((n) => line[n])) return null;
        for (const n of over) line[n] = k;
      }
      places.push(line);
    }
    const texts = told(places);
    if (!rows.every(inTable) && isTiled([...texts.values()])) return null;
    return rows.every(inTable) || (isGapped(places, texts) && [...texts.values()].every((t) => t.length < 200)) ? tableOf(places, texts) : null;
  };
  /** Which children of an element are a table together, under the first of them. Its head and its body may each have a box of their own. */
  const tablesIn = (el: Element): Map<Element, string> => {
    const known = tabled.get(el);
    if (known) return known;
    const out = new Map<Element, string>();
    tabled.set(el, out);
    let run: { kids: Element[]; rows: Element[]; wrapped: boolean } = { kids: [], rows: [], wrapped: false };
    const end = () => {
      const { kids, rows, wrapped } = run;
      run = { kids: [], rows: [], wrapped: false };
      const from = rows.length > 2 && rows[0] === kids[0] && rows[1] !== kids[1] && isStrip(rows[0], rows[1]) ? 1 : 0;
      const text = rows.length > 1 && !(wrapped && kids.length === 1) ? rowsTable(rows.slice(from)) : null;
      if (text) kids.slice(from).forEach((k, i) => out.set(k, [loose(k), i ? "" : text].filter(Boolean).join("\n\n")));
    };
    for (const k of kidsOf(el)) {
      if (!isElement(k)) {
        if (isText(k) && letters(k.data)) end();
        continue;
      }
      if (NEVER.test(k.localName) || styleOf(k).display === "none") continue;
      const rows = isFurniture(k) || isGone(k) ? null : rowsIn(k);
      if (!rows) end();
      else {
        if (rows.length > 1 && run.rows.length > 1) end(); // a second table, not the body of the first
        run = { kids: [...run.kids, k], rows: [...run.rows, ...rows], wrapped: run.wrapped || rows[0] !== k };
      }
    }
    end();
    return out;
  };
  const tabled = new Map<Element, Map<Element, string>>();

  /** Where the tracks of a grid begin and end. */
  const tracks = (sizes: string, gap: string, set: string, from: number, room: number, scale: number): [number, number][] => {
    const wide = sizes.split(" ").map(parseFloat);
    let [at, between] = [from, parseFloat(gap) || 0];
    const [n, free] = [wide.length, room - wide.reduce((a, b) => a + b, 0) - between * (wide.length - 1)];
    const [before, more] = free < 1 ? [0, 0] : /space-between/.test(set) ? [0, 1 / Math.max(1, n - 1)] : /space-around/.test(set) ? [1 / (2 * n), 1 / n] : /space-evenly/.test(set) ? [1 / (n + 1), 1 / (n + 1)] : /center/.test(set) ? [1 / 2, 0] : /end|right/.test(set) ? [1, 0] : [0, 0];
    at += free * before * scale;
    between += free * more;
    return wide.map((w) => {
      const begin = at;
      at += (w + between) * scale;
      return [begin, begin + w * scale];
    });
  };
  /** Which box stands where in a grid, whatever order it was filled in. Null when it is one row, one column or a heap. */
  const gridPlaces = (el: Element, style: CSSStyleDeclaration): Places | null => {
    const items = boxesIn(el).filter((k) => !isFurniture(k));
    const box = el.getBoundingClientRect();
    if (!box.width) {
      // Behind a closed tab nothing has a size, but the columns are counted in the rule.
      const all = style.gridTemplateColumns.replace(/repeat\((\d+), ([^()]*(?:\([^()]*\))?[^()]*)\)/g, (_, n, what) => Array(+n).fill(what).join(" "));
      const n = /repeat|none/.test(all) ? 1 : all.replace(/\([^()]*\)/g, "").trim().split(/\s+/).length;
      const set = items.some((k) => [styleOf(k)].some((s) => [s.gridColumnStart, s.gridColumnEnd, s.gridRowStart, s.gridRowEnd].some((v) => v !== "auto")));
      return n < 2 || items.length <= n || set || /column/.test(style.gridAutoFlow) ? null : Array.from({ length: Math.ceil(items.length / n) }, (_, r) => items.slice(r * n, r * n + n));
    }
    const px = (v: string) => parseFloat(v) || 0;
    const scale = box.width / ((el as HTMLElement).offsetWidth || box.width);
    const [left, top] = [box.left + (px(style.borderLeftWidth) + px(style.paddingLeft)) * scale, box.top + (px(style.borderTopWidth) + px(style.paddingTop)) * scale];
    const [across, down] = [px(style.paddingLeft) + px(style.paddingRight) + px(style.borderLeftWidth) + px(style.borderRightWidth), px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth)];
    const cols = tracks(style.gridTemplateColumns, style.columnGap, style.justifyContent, left, box.width / scale - across, scale);
    const rows = tracks(style.gridTemplateRows, style.rowGap, style.alignContent, top, box.height / scale - down, scale);
    if (cols.length < 2 || rows.length < 2 || [...cols, ...rows].flat().some(Number.isNaN)) return null;
    const over = (list: [number, number][], a: number, b: number) => {
      const under = list.flatMap(([p, q], i) => ((p + q) / 2 >= a && (p + q) / 2 <= b ? [i] : []));
      return under.length ? under : [list.findLastIndex(([p]) => p <= (a + b) / 2 + 1)];
    };
    const places: Places = rows.map(() => cols.map(() => null));
    for (const k of items) {
      const r = k.getBoundingClientRect();
      for (const y of over(rows, r.top, r.bottom)) for (const x of over(cols, r.left, r.right)) {
        if (y < 0 || x < 0 || places[y][x]) return null;
        places[y][x] = k;
      }
    }
    return places;
  };
  /** A grid row by row: as a table when places in it are empty, as lines when all are taken. */
  const gridText = (el: Element, style: CSSStyleDeclaration): string | null => {
    if (!/grid/.test(style.display)) return null;
    const places = gridPlaces(el, style);
    if (!places || places.flat().some((k) => k && isHeavy(k))) return null;
    const texts = told(places);
    const all = [...texts.values()];
    const beside = loose(el);
    const withLoose = (text: string) => (beside ? `${beside}\n\n${text}` : text);
    if (!isTiled(all) && isGapped(places, texts) && all.every((t) => t.length < 200)) return withLoose(tableOf(places, texts));
    if (el.querySelector("svg,img") || !all.every((t) => t.length < 70)) return null;
    // A box that stands in several rows is told in its first.
    return withLoose(places.map((r, y) => [...new Set(r)].map((k) => (k && !places[y - 1]?.includes(k) ? flat(texts.get(k)!) : "")).filter(Boolean).join(" | ")).filter(Boolean).join("\n"));
  };

  // ---- blocks ----
  const sizeOf = (el: Element) => parseFloat(styleOf(el).fontSize) || 16;
  const usual = (() => {
    const sizes = new Map<number, number>();
    const eye = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = 0; eye.nextNode() && n < 5000; n++) {
      const el = eye.currentNode.parentElement;
      const many = letters(eye.currentNode.nodeValue ?? "");
      if (el && many && !/^(script|style)$/.test(el.localName)) sizes.set(sizeOf(el), (sizes.get(sizeOf(el)) ?? 0) + many);
    }
    return [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 16;
  })();
  const heading = (text: string, level: number) => {
    under = flat(text).slice(0, 40);
    return `${"#".repeat(Math.min(6, level))} ${flat(text)}`;
  };
  /** A line of its own in large letters is a heading, whatever its tag. */
  const paragraph = (el: Element, text: string): string => {
    if (slideMode || text.length > 70 || text.includes("\n") || text.includes("\u0001") || !/\p{L}.*\p{L}/u.test(text)) return text;
    const inner = [...el.querySelectorAll("*")].filter((k) => letters(k.textContent ?? "") >= letters(text) * 0.9).at(-1) ?? el;
    const times = sizeOf(inner) / usual;
    return times >= 1.9 ? heading(text, 1) : times >= 1.35 ? heading(text, 2) : text;
  };

  const blocks = (el: Element, fresh = false): string[] => {
    const style = styleOf(el);
    if (!fresh && (isFurniture(el) || isGone(el, style))) return [];
    const tag = el.localName;
    const drawnHere = drawing(el);
    if (drawnHere) return [drawnHere, ...[...el.querySelectorAll("figcaption")].map((c) => tidy(words(c)))];
    if (/^h[1-6]$/.test(tag) || el.getAttribute("role") === "heading") {
      const text = tidy(words(el, true));
      return text ? [heading(text, +(el.getAttribute("aria-level") ?? tag[1]) || 2)] : [];
    }
    if (tag === "table") return isLayout(el as HTMLTableElement) ? inside(el) : [...[...el.children].filter((c) => c.localName === "caption").map((c) => `표: ${flat(tidy(words(c, true)))}`), tableToken(el as HTMLTableElement)];
    const boxed = tablesIn(el);
    if (tag === "ul" || tag === "ol" || tag === "menu") return elements(el).every((k) => boxed.has(k)) && boxed.size ? [...boxed.values()].filter(Boolean) : [listLines(el, 0).join("\n")].filter(Boolean);
    if (tag === "dl") return [definitions(el)].filter(Boolean);
    if (tag === "pre") return ["```\n" + (el.textContent ?? "").replace(/\s+$/, "") + "\n```"];
    if (tag === "blockquote") return inside(el).map((b) => b.replace(/^/gm, "> "));
    if (tag === "svg") return [svgWords(el as SVGSVGElement).trim()].filter(Boolean);
    if (tag === "iframe") {
      const inner = frameBody(el as HTMLIFrameElement);
      return inner ? inside(inner) : [];
    }
    if (/^(canvas|img|picture|br|hr)$/.test(tag) || FIELD.test(tag)) return [tidy(words(el))].filter(Boolean);
    if (tag === "summary") return [`**${flat(tidy(words(el, true)))}**`];
    if (tag === "figcaption") return [`그림 설명: ${flat(tidy(words(el, true)))}`];
    const tab = isPanel(el) || style.display === "none" || opener(el) ? controls(el) : null;
    const heard = tab && (figures(tab) > 0 || !!tab.closest("h1,h2,h3,h4,h5,h6")); // it is read where it stands
    const name = tab && !heard ? flat(tidy(tab.textContent ?? "")) : "";
    const row = boxed.size ? null : (spelt(el) ?? gridText(el, style) ?? sideBySide(el, style));
    const said = row ? [row] : inside(el);
    return name && said.length ? [`[탭: ${name}]`, ...said] : said;
  };

  /** Short things standing next to one another: the tiles of a dashboard, the cells of a table made of boxes. */
  const sideBySide = (el: Element, style: CSSStyleDeclaration): string | null => {
    const across = (/flex/.test(style.display) && !/column/.test(style.flexDirection)) || /grid/.test(style.display) || style.display === "table-row";
    if (!across) return null;
    const kids = elements(el).filter((k) => !isFurniture(k) && !isGone(k));
    if (kids.length < 2 || el.querySelector("h1,h2,h3,h4,h5,h6,ul,ol,dl,table,svg,canvas,img,iframe,pre,[data-chart],[data-diagram]")) return null;
    const texts = kids.map((k) => flat(tidy(words(k)))).filter(Boolean);
    return texts.length > 1 && texts.every((t) => t.length < 70) ? texts.join(" | ") : null;
  };

  const inside = (el: Element): string[] => {
    const kids = kidsOf(el);
    const boxes = placed(el);
    if (boxes) return boxes;
    const out: string[] = [];
    let line = written(el, "::before");
    const end = () => {
      const text = tidy(line);
      line = "";
      if (text) out.push(/[\p{L}\p{N}\u0001☐☑☒✓✔✗✘]/u.test(text) ? paragraph(el, bulleted(el, text)) : "");
    };
    const boxed = tablesIn(el);
    for (const kid of kids) {
      const table = isElement(kid) ? boxed.get(kid) : undefined;
      if (table !== undefined) {
        end();
        out.push(table);
      } else if (isElement(kid) && !/^(br|img|input|svg|math|sup|sub|a|span|b|strong|em|i)$/.test(kid.localName) ? !NEVER.test(kid.localName) && (isBlock(kid) || holdsBlocks(kid) || /^(iframe|canvas)$/.test(kid.localName)) : isElement(kid) && (isBlock(kid) || holdsBlocks(kid) || (kid.localName === "svg" && kid.getBoundingClientRect().width > 160))) {
        end();
        out.push(...blocks(kid as Element));
      } else line += words(kid);
    }
    line += written(el, "::after");
    end();
    return out.filter(Boolean);
  };
  const holdsBlocks = (el: Element) => !/^(svg|math|picture)$/.test(el.localName) && [...el.querySelectorAll("p,div,table,ul,ol,h1,h2,h3,h4,h5,h6,section,article,iframe,[data-chart],[data-diagram]")].some((k) => isBlock(k) || k.localName === "iframe");

  /** Bullets that were typed or drawn, as in slides that came from PowerPoint. */
  const bulleted = (el: Element, text: string): string => {
    const mark = elements(el)[0]?.classList.contains("bu");
    if (!mark) return text;
    const left = (e: Element) => Math.round(parseFloat(styleOf(e).marginLeft) || 0);
    const steps = [...new Set([...(el.parentElement?.children ?? [])].filter((s) => s.firstElementChild?.classList.contains("bu")).map(left))].sort((a, b) => a - b);
    const signed = text.match(/^(\(?[\dA-Za-z가-힣]{1,4}[.)]|[①-⑳])\s*/);
    return `${"  ".repeat(Math.max(0, steps.indexOf(left(el))))}${signed ? `${signed[1]} ${text.slice(signed[0].length)}` : `- ${text.replace(/^[^\p{L}\p{N}([{"'“‘「『+−-]\s*/u, "")}`}`;
  };

  const listLines = (list: Element, deep: number): string[] => {
    let n = +(list.getAttribute("start") ?? 1) || 1;
    return elements(list).flatMap((li): string[] => {
      if (li.localName === "ul" || li.localName === "ol") return listLines(li, deep + 1);
      if (isFurniture(li) || isGone(li)) return [];
      const nested = elements(li).filter((k) => /^(ul|ol)$/.test(k.localName) && !isGone(k) && !isFurniture(k));
      nested.forEach((k) => k.setAttribute("data-hanjang-later", ""));
      const own = kidsOf(li).filter((k) => !(isElement(k) && k.hasAttribute("data-hanjang-later")));
      const parts = own.some((k) => isElement(k) && (isBlock(k) || holdsBlocks(k))) ? own.flatMap((k) => (isElement(k) && (isBlock(k) || holdsBlocks(k)) ? blocks(k) : [tidy(words(k))])).filter(Boolean) : [tidy(written(li, "::before") + own.map((k) => words(k)).join("") + written(li, "::after"))].filter(Boolean);
      const counted = styleOf(li).listStyleType === "none" && /[\p{L}\d]/u.test(written(li, "::before")); // it brings its own number
      const mark = list.localName === "ol" && !counted ? `${+(li.getAttribute("value") ?? 0) || n}.` : "-";
      n = (+(li.getAttribute("value") ?? 0) || n) + 1;
      const pad = "  ".repeat(deep);
      return [...(parts.length ? [`${pad}${mark} ${parts.map((p) => p.replace(/\n/g, `\n${pad}  `)).join(`\n${pad}  `)}`] : []), ...nested.flatMap((k) => listLines(k, parts.length ? deep + 1 : deep))];
    });
  };
  const definitions = (dl: Element): string => {
    const out: string[] = [];
    // Its groups may hold more than dt and dd: a line below the figure, a badge.
    const parts = (el: Element): Element[] => elements(el).flatMap((k) => (/^(?:dt|dd)$/.test(k.localName) || !k.querySelector("dt,dd") ? [k] : parts(k)));
    for (const k of parts(dl)) {
      if (isGone(k) || /^(?:script|style|template)$/.test(k.localName)) continue;
      const text = flat(tidy(words(k, true)));
      if (!text) continue;
      if (k.localName === "dt") out.push(`- ${text}:`);
      else if (out.length) out[out.length - 1] += `${out.at(-1)!.endsWith(":") ? " " : "; "}${text}`;
      else out.push(`- ${text}`);
    }
    return out.map((l) => l.replace(/:$/, "")).join("\n");
  };

  // ---- things laid out by hand ----
  /** Boxes set down one by one, in the order an eye takes them: across the widest gap first. Null when the page flows. */
  const placed = (el: Element): string[] | null => {
    const kids = elements(el).filter((k) => !isFurniture(k) && !isGone(k) && !k.matches(".notes,.hud,.bg,defs") && (letters(k.textContent ?? "") || k.querySelector("img,image,canvas,[data-chart],[data-diagram]") || k.matches("img,canvas,[data-chart],[data-diagram]")));
    if (kids.length < 2 || kids.filter((k) => styleOf(k).position === "absolute").length < kids.length * 0.6) return null;
    if (kidsOf(el).some((k) => isText(k) && letters(k.data))) return null;
    type Placed = { k: Element; x0: number; x1: number; y0: number; y1: number };
    const boxes = kids.map((k): Placed => {
      const range = k.ownerDocument.createRange();
      range.selectNodeContents(k);
      const own = k.querySelector("img,svg,canvas,table") || k.matches("img,canvas,[data-chart]") ? k.getBoundingClientRect() : range.getBoundingClientRect();
      const r = own.width ? own : k.getBoundingClientRect();
      return { k, x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
    });
    const gap = (list: Placed[], from: "x0" | "y0", to: "x1" | "y1") => {
      const line = [...list].sort((a, b) => a[from] - b[from]);
      let [reach, best] = [line[0][to], { size: 0, at: 0 }];
      for (const b of line.slice(1)) {
        if (b[from] - reach > best.size) best = { size: b[from] - reach, at: (b[from] + reach) / 2 };
        reach = Math.max(reach, b[to]);
      }
      return best;
    };
    const short = (list: Placed[]) => list.length === 1 && !list[0].k.querySelector("table,svg text,[data-chart],h1,h2") && letters(list[0].k.textContent ?? "") < 40;
    /** A table laid out box by box, with places left empty. An eye sees its rows and columns all the same. */
    const lattice = (list: Placed[]): string[] | null => {
      if (list.length < 6) return null;
      const rows: Placed[][] = [];
      for (const b of [...list].sort((p, q) => p.y0 + p.y1 - q.y0 - q.y1)) {
        const [last, middle] = [rows.at(-1)?.[0], (b.y0 + b.y1) / 2];
        if (last && middle < last.y1 && middle > last.y0) rows.at(-1)!.push(b);
        else rows.push([b]);
      }
      const from = rows.findIndex((r) => r.length > 1);
      const to = rows.findIndex((r, i) => i > from && r.length < 2);
      const body = from < 0 ? [] : rows.slice(from, to < 0 ? undefined : to);
      if (body.length < 3 || body.flat().some((b) => isHeavy(b.k) || letters(b.k.textContent ?? "") > 40)) return null;
      const columns: { x0: number; x1: number }[] = [];
      for (const b of [...body.flat()].sort((p, q) => p.x0 - q.x0)) {
        const last = columns.at(-1);
        if (last && b.x0 < last.x1 - 1) last.x1 = Math.max(last.x1, b.x1);
        else columns.push({ x0: b.x0, x1: b.x1 });
      }
      const places: Places = body.map((r) => columns.map((c) => r.find((b) => b.x0 >= c.x0 && b.x1 <= c.x1)?.k ?? null));
      const held = places.flat().filter((k) => k !== null);
      if (columns.length < 3 || held.length < body.flat().length) return null; // two in one place
      const inner = places.slice(1).flatMap((r) => r.slice(1)).filter((k) => k !== null);
      if (inner.filter((k) => /\d|^\s*[○●◎OXVx✓✔√△▲▽▼–-]\s*$/.test(k.textContent ?? "")).length < inner.length / 2) return null; // a drawing, not figures
      const texts = told(places);
      if (!isGapped(places, texts)) return null;
      return [...order(rows.slice(0, from).flat()), tableOf(places, texts), ...order(rows.slice(from + body.length).flat())];
    };
    const order = (list: Placed[]): string[] => {
      if (list.length < 2) return list.flatMap((b) => blocks(b.k));
      const table = lattice(list);
      if (table) return table;
      const [down, across] = [gap(list, "y0", "y1"), gap(list, "x0", "x1")];
      if (across.size > 0 && across.size >= down.size) {
        const [left, right] = [list.filter((b) => b.x1 <= across.at), list.filter((b) => b.x1 > across.at)];
        const [a, b] = [order(left), order(right)];
        return a.length === 1 && b.length === 1 && short(left) && (short(right) || / \| /.test(b[0])) && !/[\n#]/.test(a[0] + b[0]) ? [`${a[0]} | ${b[0]}`] : [...a, ...b];
      }
      if (down.size > 0) return [...order(list.filter((b) => b.y1 <= down.at)), ...order(list.filter((b) => b.y1 > down.at))];
      return [...list].sort((a, b) => (Math.abs(a.y0 - b.y0) > 8 ? a.y0 - b.y0 : a.x0 - b.x0)).flatMap((b) => blocks(b.k));
    };
    return order(boxes);
  };

  // ---- a deck shows one slide at a time ----
  const slidesOf = (): Element[] => {
    const own = [...document.querySelectorAll(".deck > .scene")];
    if (own.length) return own;
    const reveal = [...document.querySelectorAll(".reveal .slides > section")].flatMap((s) => (s.querySelector(":scope > section") ? [...s.querySelectorAll(":scope > section")] : [s]));
    if (reveal.length) return reveal;
    const marp = [...document.querySelectorAll(".marpit section")];
    if (marp.length) return marp;
    const whole = letters(document.body.textContent ?? "");
    for (const kind of ["section.slide", "div.slide", ".step", "[data-slide]", "[class~=page]"]) {
      const list = [...document.querySelectorAll(kind)].filter((s) => !s.parentElement?.closest(kind));
      const alike = list.length > 2 && list.every((s) => s.parentElement === list[0].parentElement);
      if (alike && kind !== "[class~=page]" && letters(list.map((s) => s.textContent).join("")) > whole * 0.7) return list;
    }
    return [];
  };

  const unsure = () => ({
    hidden: [...putAway].map(([el, under]) => ({ under, figures: [...(el.textContent ?? "").matchAll(FIGURE)].map(([f]) => f).filter((f) => /[1-9]/.test(f)) })),
    running: [...running].map(([el, under]) => ({ under, text: tidy(el.textContent ?? "") })),
  });
  const slides = slidesOf();
  if (slides.length) {
    slideMode = true;
    const parts = slides.map((s, i) => {
      place = `${i + 1}장`;
      const notes = [...s.querySelectorAll("aside.notes,.speaker-notes,.notes")];
      const said = notes.map((n) => flat(tidy(words(n, true)))).filter(Boolean);
      notes.forEach((n) => n.remove());
      const body = inside(s).filter((b, n, all) => !(n >= all.length - 2 && new RegExp(`^${i + 1}( ?/ ?${slides.length})?$`).test(b)));
      const title = tidy(s.getAttribute("aria-label") ?? "").replace(/^\d+장( · )?/, "").replace(/^제목 없음$/, "");
      const has = (t: string) => body.join(" ").replace(/\s+/g, "").includes(t.replace(/\s+/g, ""));
      const headed = body.some((b) => b.startsWith("#"));
      return [`[${i + 1}장]${s.hasAttribute("data-hidden") ? " (숨긴 장)" : ""}`, ...(title && !headed && !has(title) ? [`## ${title}`] : []), ...body, ...said.map((n) => `발표자 노트: ${n}`)].join("\n\n");
    });
    return { slides: slides.length, parts, drawn, shots, ...count, ...unsure() };
  }
  const read = () => {
    drawn.length = shots.length = taken.length = 0;
    sources.clear();
    unread.clear();
    tabled.clear();
    putAway.clear();
    running.clear();
    Object.assign(count, { remote: 0, apart: 0, blind: 0, empty: 0, frames: 0, endless: 0, rows: 0, columns: 0 });
    under = "";
    return inside(document.body);
  };
  let parts = read();
  const said = letters(parts.join("").replace(/\u0001\d+\u0001/g, "")) + drawn.length * 50;
  if (said < 200) {
    // Perhaps what looked like furniture is all there is.
    strict = false;
    const more = read();
    parts = letters(more.join("")) > said * 2 ? more : ((strict = true), read());
  }
  const title = tidy(document.title);
  if (title && parts.length && !parts.slice(0, 6).join(" ").includes(title) && !parts.some((p) => p.startsWith("# "))) parts.unshift(`# ${title}`);
  return { slides: 0, parts, drawn, shots, ...count, ...unsure() };
}
