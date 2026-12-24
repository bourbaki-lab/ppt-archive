import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "playwright-core";
import { closedRoom, LEAVES, merged, PICTURES, PIECE, ROOM, sayCut, sayPictures, sayPlaces, shorten, table, underLock, within, type Taken } from "./html.ts";
import { isShow, Unreadable, type Leaf, type Picture, type Read, type Reader, type Scan } from "./types.ts";

/**
 * pdf.js runs inside Chrome: a worker of its own keeps a heavy file from stopping this program, Chrome's walls keep a
 * bad one in, and pages that are photographs can be photographed there. What comes back is every letter with its place.
 * Putting letters together into words, lines, columns and tables is done here.
 */
const HOME = dirname(Bun.resolveSync("pdfjs-dist/package.json", import.meta.dir));
const PARTS = /^\/(legacy\/build|cmaps|standard_fonts|wasm|iccs)\/[\w.-]+$/;

const SCANS = 40;
/** Long enough for a thick report on a slow computer. `pictures`: for all of them together. */
const PATIENCE = { open: 60_000, page: 30_000, all: 240_000, pictures: 90_000, leaves: 120_000 };

export const readPdf: Reader = async (bytes, browser, signal) => {
  if (!bytes.subarray(0, 2048).includes("%PDF-")) throw new Unreadable(underLock(bytes) ?? "PDF 파일이 아닙니다. 파일을 다시 받거나, 원래 프로그램에서 PDF로 다시 저장해 올려 주세요.");
  const room = await closedRoom(browser, (path) => {
    if (path === "/") return { type: "text/html", body: "<!DOCTYPE html><title>pdf</title>" };
    const [, from, to] = path.match(/^\/file\.pdf\/(\d+)-(\d+)$/) ?? [];
    if (to) return { type: "application/octet-stream", body: bytes.subarray(+from, Math.min(+to, +from + PIECE)) };
    if (!PARTS.test(path)) return null;
    try {
      const type = path.endsWith("js") ? "text/javascript" : path.endsWith("wasm") ? "application/wasm" : "application/octet-stream";
      return { type, body: readFileSync(join(HOME, path)) };
    } catch {
      return null;
    }
  }, { signal });
  try {
    await room.page.goto(room.home);
    return await readAll(room.page, bytes.length, signal);
  } finally {
    await room.close();
  }
};

async function readAll(page: Page, size: number, signal?: AbortSignal): Promise<Read> {
  const count = await open(page, size);
  const started = Date.now();
  const sheets: Sheet[] = [];
  const failed: number[] = [];
  let letters = 0;
  while (sheets.length < count && letters < ROOM && Date.now() - started < PATIENCE.all) {
    const no = sheets.length + 1;
    const sheet = await within(PATIENCE.page, page.evaluate(glean, no)).then((json) => JSON.parse(json) as Sheet, () => null);
    signal?.throwIfAborted();
    if (!sheet) failed.push(no);
    sheets.push(sheet ?? { w: 1, h: 1, runs: [], lines: [], shots: [], paths: 0, veiled: 0, notes: [] });
    letters += sheet ? sheet.runs.reduce((n, r) => n + r.t.length, 0) : 0;
  }
  const missed: string[] = [];
  if (failed.length) missed.push(`${sayPlaces(failed, "쪽")}은 읽다가 멈춰서 건너뛰었습니다.`);

  const kinds = sheets.map(kindOf);
  const pages = layOut(sheets.map((s, i) => (kinds[i] === "garbled" ? { ...s, runs: [] } : s)));
  // Before any page is photographed: that lets go of the pictures the page holds.
  const { pictures, ...rest } = await takePictures(page, sheets, pages, signal);
  missed.push(...sayPictures(rest));

  const scans: Scan[] = [];
  const photographed = kinds.flatMap((k, i) => (k === "text" ? [] : [i + 1]));
  const unread: number[] = [];
  for (const no of photographed) {
    const shot = scans.length < SCANS && Date.now() - started < PATIENCE.all ? await within(PATIENCE.page, page.evaluate(photograph, [no, null] as Aim)).catch(() => null) : null;
    signal?.throwIfAborted();
    // A page of real words over a picture is only worth a photograph when the picture looks like paper.
    if (shot && kinds[no - 1] === "perhaps" && shot.paper < 0.5) continue;
    if (shot?.blank) continue;
    if (shot) scans.push({ at: `${no}쪽`, bytes: Buffer.from(shot.data, "base64"), ext: "jpeg" });
    else if (kinds[no - 1] !== "perhaps") unread.push(no);
  }
  if (unread.length) missed.push(`글이 사진으로 들어 있는 쪽이 많아 ${sayPlaces(unread, "쪽")}은 읽지 못했습니다. 필요한 쪽만 따로 저장해 올려 주세요.`);
  const heard = sheets.flatMap((s, i) => (s.heard && !scans.some((c) => c.at === `${i + 1}쪽`) ? [i + 1] : []));
  const loose = pages.flatMap((p, i) => (p.loose ? [i + 1] : []));
  if (loose.length) missed.push(`${sayPlaces(loose, "쪽")}의 그래프는 숫자와 이름이 떨어져 있어 따로따로 읽었습니다. 어느 숫자가 어느 이름의 것인지 원본에서 확인해 주세요.`);
  if (heard.length) missed.push(`${sayPlaces(heard, "쪽")}은 스캔한 쪽이라 스캔할 때 기계가 알아본 글자를 읽었습니다. 틀린 글자나 숫자가 있을 수 있습니다.`);
  const veiled = sheets.flatMap((s, i) => (s.veiled ? [i + 1] : []));
  if (veiled.length) missed.push(`${sayPlaces(veiled, "쪽")}에는 색을 덮어 가린 글이 있습니다. 가려진 글은 넣지 않았습니다.`);
  const noted = sheets.map((s) => {
    const said = s.runs.map((r) => r.t.join("")).join("").replace(/\s/g, "");
    return s.notes.filter((n) => !said.includes(n.replace(/\s/g, ""))).length; // some programs note down the words that were marked
  });
  const notes = noted.reduce((a, b) => a + b, 0);
  if (notes) missed.push(`${sayPlaces(noted.flatMap((n, i) => (n ? [i + 1] : [])), "쪽")}에 붙은 메모 ${notes}개는 넣지 않았습니다. 필요한 내용은 글로 적어 주세요.`);

  const note = (n: number) => `(여기서 끊었습니다. ${n + 1}쪽부터는 글이 길어 넣지 않았습니다.)`;
  const short = shorten(pages.map((p, i) => `[${i + 1}쪽]\n${p.text}`.trim()), ROOM, note);
  const { kept } = short;
  const text = kept === pages.length && kept < count ? `${short.text}\n\n${note(kept)}` : short.text;
  missed.push(...sayCut(short, (i) => `${i + 1}쪽의`));
  if (kept < count) missed.push(`글이 길어 ${kept}쪽까지만 읽었습니다. 뒤쪽 ${count - kept}쪽은 빠졌습니다. 필요한 부분만 따로 저장해 올리면 모두 읽습니다.`);
  const leaves = count >= 3 && isShow(text.replace(/\s/g, "").length, count) ? await takeLeaves(page, Math.min(count, LEAVES), signal) : [];
  return { size: `${count}쪽`, text: pages.some((p) => p.text) ? text : "", pictures, scans, ...(leaves.length ? { leaves } : {}), missed };
}

/** The pages as they look, for whoever has to make the same presentation again. One that will not be drawn is left out. */
async function takeLeaves(page: Page, count: number, signal?: AbortSignal): Promise<Leaf[]> {
  const until = Date.now() + PATIENCE.leaves;
  const out: Leaf[] = [];
  for (let no = 1; no <= count && Date.now() < until; no++) {
    const leaf = await within(PATIENCE.page, page.evaluate(press, no)).catch(() => null);
    signal?.throwIfAborted();
    if (leaf) out.push({ no, ext: "jpeg", bytes: Buffer.from(leaf.small, "base64"), fine: Buffer.from(leaf.large, "base64") });
  }
  return out;
}

async function open(page: Page, size: number): Promise<number> {
  const opened = await within(PATIENCE.open, page.evaluate(openFile, ["/legacy/build/", size, PIECE] as [string, number, number])).catch(() => ({ pages: 0, why: "slow" }));
  if (opened.why === "PasswordException") throw new Unreadable("암호가 걸린 PDF입니다. PDF를 열어 암호 없이 다시 저장한 뒤 올려 주세요.");
  if (opened.why === "slow") throw new Unreadable("PDF를 여는 데 너무 오래 걸려 멈췄습니다. 필요한 쪽만 따로 저장해 올려 주세요.");
  if (!opened.pages) throw new Unreadable("PDF 파일이 망가져 열지 못했습니다. 파일을 다시 받거나, PDF로 다시 저장해 올려 주세요.");
  return opened.pages;
}

// ---- inside Chrome ---------------------------------------------------------------------------------------------

/** Letters shown in one go. `d` and `w`: how far along each begins and how wide it is. `a`: direction in degrees, clockwise. */
type Run = { t: string[]; d: number[]; w: number[]; x: number; y: number; a: number; s: number; b?: 1; hidden?: 1 };
type Shot = { id: string; x0: number; y0: number; x1: number; y1: number; w: number; h: number; up: boolean; /** something was painted over it later */ under?: boolean };
type Sheet = {
  w: number;
  h: number;
  runs: Run[];
  lines: number[][];
  shots: Shot[];
  paths: number;
  /** letters that a box hides, which are not among the runs */
  veiled: number;
  /** what readers wrote on the page */
  notes: string[];
  /** its words were guessed by a scanner */
  heard?: boolean;
};

declare const kept: { js: any; doc: any };

/** Runs in the page. Only those parts of the file are fetched that are looked at, so a heavy one opens as fast as a light one. */
async function openFile([build, size, piece]: [string, number, number]): Promise<{ pages: number; why: string }> {
  const js = await import(`${build}pdf.min.mjs`);
  js.GlobalWorkerOptions.workerSrc = `${build}pdf.worker.min.mjs`;
  const range = new js.PDFDataRangeTransport(size, null);
  range.requestDataRange = async (from: number, to: number) => {
    const part = new Uint8Array(to - from);
    for (let at = from; at < to; at += piece) part.set(new Uint8Array(await (await fetch(`/file.pdf/${at}-${Math.min(to, at + piece)}`)).arrayBuffer()), at - from);
    range.onDataRange(from, part);
  };
  try {
    const doc = await js.getDocument({
      range, rangeChunkSize: 1 << 20, disableAutoFetch: true, cMapUrl: "/cmaps/", standardFontDataUrl: "/standard_fonts/", wasmUrl: "/wasm/", iccUrl: "/iccs/",
      useWorkerFetch: false, disableStream: true, enableXfa: false, verbosity: 0,
    }).promise;
    Object.assign(globalThis, { kept: { js, doc } });
    return { pages: doc.numPages, why: "" };
  } catch (e) {
    return { pages: 0, why: (e as Error).name };
  }
}

/** Runs in the page. Follows the drawing of one page and notes every letter that can be seen, every straight line and every picture. */
async function glean(no: number): Promise<string> {
  const O = kept.js.OPS;
  const page = await kept.doc.getPage(no);
  const view = page.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await page.getOperatorList();
  const layers = await kept.doc.getOptionalContentConfig();
  type M = number[];
  const mul = (m: M, n: ArrayLike<number>): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const at = (m: M, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const cut = (v: number) => Math.round(v * 100) / 100;
  const ALL = [-Infinity, -Infinity, Infinity, Infinity];
  /** `clip`: the box in which paint shows. The flags tell why paint does not hide what is under it. */
  type State = { m: M; tm: ArrayLike<number>; x: number; y: number; lx: number; ly: number; font: any; size: number; turn: number; cs: number; ws: number; hs: number; lead: number; rise: number; mode: number; clip: number[]; pen: number; thinFill: boolean; thinLine: boolean; mixed: boolean; masked: boolean; pattern: boolean; odd: boolean };
  const fresh = (m: M): State => ({ m, tm: [1, 0, 0, 1, 0, 0], x: 0, y: 0, lx: 0, ly: 0, font: null, size: 0, turn: 1, cs: 0, ws: 0, hs: 1, lead: 0, rise: 0, mode: 0, clip: ALL, pen: 1, thinFill: false, thinLine: false, mixed: false, masked: false, pattern: false, odd: false });
  let s = fresh(view.transform);
  const stack: State[] = [];
  const shown: boolean[] = [];
  const runs: Run[] = [];
  const lines: number[][] = [];
  const shots: Shot[] = [];
  let paths = 0;
  let veiled = 0;
  let clipping = false;

  const font = (name: string, size: number) => {
    s.font = page.commonObjs.get(name);
    s.turn = size < 0 ? -1 : 1;
    s.size = Math.abs(size);
  };
  const move = (x: number, y: number) => {
    s.x = s.lx += x;
    s.y = s.ly += y;
  };
  const say = (glyphs: any[]) => {
    const f = s.font;
    if (!f || !s.size) return;
    const fm = f.fontMatrix ?? [0.001, 0, 0, 0.001];
    const T = mul(s.m, s.tm);
    const way = f.vertical ? [-T[2], -T[3]] : [T[0] * s.hs * s.turn, T[1] * s.hs * s.turn];
    const long = Math.hypot(way[0], way[1]);
    // A drawn font may count in any unit. Only when its letters come out absurdly large or small is its own box the better measure.
    const box = f.isType3Font && f.bbox?.[3] > f.bbox?.[1] ? (f.bbox[3] - f.bbox[1]) * Math.abs(fm[3]) : 1;
    const tall = box > 0.4 && box < 2.5 ? 1 : box;
    const [x, y] = at(T, s.x, s.y + s.rise);
    // Old Mac fonts keep their letters in a corner that picture fonts use too.
    const signs = /symbol|ding|wing|sorts/i.test(f.name ?? "");
    const own = (code: number) => code >= 0xf020 && code <= 0xf0ff && (!signs || (/symbol/i.test(f.name) && code >= 0xf030 && code <= 0xf039));
    const mac = new TextDecoder("macintosh");
    const run: Run = { t: [], d: [], w: [], x: cut(x), y: cut(y), a: Math.round((Math.atan2(way[1], way[0]) * 180) / Math.PI), s: cut(s.size * tall * Math.hypot(T[2], T[3])) };
    if (f.bold || f.black || /bold|black|heavy|demi|[-,]B$|W[6-9]\b/i.test(f.name ?? "")) run.b = 1;
    if ((s.mode & 3) === 3) run.hidden = 1;
    let d = 0;
    for (const g of glyphs) {
      if (typeof g === "number") {
        d += ((f.vertical ? 1 : -1) * g * s.size) / 1000;
        continue;
      }
      const w = (f.vertical ? -(g.vmetric?.[0] ?? -1000) : g.width) * s.size * fm[0];
      if (g.unicode) {
        const code = g.unicode.charCodeAt(0);
        run.t.push(own(code) ? mac.decode(new Uint8Array([code - 0xf000])) : g.unicode);
        run.d.push(cut(d * long));
        run.w.push(cut(w * long));
      }
      d += w + ((g.isSpace ? s.ws : 0) + s.cs) * s.turn * (f.vertical ? -1 : 1);
    }
    if (f.vertical) s.y -= d;
    else s.x += d * s.hs * s.turn;
    const [endX, endY] = long ? [x + (way[0] / long) * d * long, y + (way[1] / long) * d * long] : [x, y];
    if (run.t.length && shown.every(Boolean) && run.s > 1.5 && Math.max(x, endX) > -5 && Math.max(y, endY) > -5 && Math.min(x, endX) < view.width + 5 && Math.min(y, endY) < view.height + 5) runs.push(run);
  };
  const boxOf = (m: M, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>): number[] => {
    const c = [at(m, x0, y0), at(m, x1, y0), at(m, x0, y1), at(m, x1, y1)];
    const [xs, ys] = [c.map((p) => p[0]), c.map((p) => p[1])];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const shared = (a: number[], b: number[]) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  /** A box of paint hides the letters drawn before it. Somebody blacked them out: they are not for anybody to read. */
  const cover = (box: number[]) => {
    const [x0, y0, x1, y1] = shared(box, s.clip);
    if (x1 - x0 < 2 || y1 - y0 < 2) return;
    for (const r of runs) {
      const [cos, sin] = [Math.cos((r.a * Math.PI) / 180), Math.sin((r.a * Math.PI) / 180)];
      const far = (r.d.at(-1) ?? 0) + (r.w.at(-1) ?? 0);
      const [ex, ey] = [r.x + cos * far, r.y + sin * far];
      if (Math.max(r.x, ex) + r.s < x0 || Math.min(r.x, ex) - r.s > x1 || Math.max(r.y, ey) + r.s < y0 || Math.min(r.y, ey) - r.s > y1) continue;
      // Near its foot and near its head: a line through a letter does not hide it.
      const hidden = r.t.map((_, i) => [0.1, 0.6].every((up) => {
        const [px, py] = [r.x + cos * (r.d[i] + r.w[i] / 2) + sin * up * r.s, r.y + sin * (r.d[i] + r.w[i] / 2) - cos * up * r.s];
        return px > x0 && px < x1 && py > y0 && py < y1;
      }));
      if (!hidden.some(Boolean)) continue;
      if (!r.hidden) veiled += r.t.filter((t, i) => hidden[i] && /[\p{L}\p{N}]/u.test(t)).length;
      for (const key of ["t", "d", "w"] as const) Object.assign(r, { [key]: (r[key] as unknown[]).filter((_, i) => !hidden[i]) });
    }
    for (const p of shots) if (Math.min(x1, p.x1) - Math.max(x0, p.x0) > 2 && Math.min(y1, p.y1) - Math.max(y0, p.y0) > 2) p.under = true;
  };
  /** A thin dotted or dashed line comes as a row of tiny boxes. */
  let dots: { box: number[]; n: number } | null = null;
  const endDots = () => {
    if (!dots) return;
    const [x0, y0, x1, y1] = dots.box;
    if (dots.n > 4 && Math.max(x1 - x0, y1 - y0) > 12 && lines.length <= 6000) lines.push((x1 - x0 > y1 - y0 ? [x0, (y0 + y1) / 2, x1, (y0 + y1) / 2] : [(x0 + x1) / 2, y0, (x0 + x1) / 2, y1]).map(cut));
    dots = null;
  };
  const dot = (box: number[]) => {
    const both = dots && [Math.min(dots.box[0], box[0]), Math.min(dots.box[1], box[1]), Math.max(dots.box[2], box[2]), Math.max(dots.box[3], box[3])];
    const apart = dots ? Math.max(box[0] - dots.box[2], dots.box[0] - box[2], box[1] - dots.box[3], dots.box[1] - box[3]) : 9;
    const thick = both ? Math.min(both[2] - both[0], both[3] - both[1]) : 9;
    if (dots && both && apart < 4 && thick < Math.min(box[2] - box[0], box[3] - box[1]) + 0.3) dots = { box: both, n: dots.n + 1 };
    else endDots(), (dots = { box, n: 1 });
  };
  /** Straight lines, and boxes so thin that they are drawn as lines. A solid box hides what is under it. */
  const trace = (op: number, path: ArrayLike<number>) => {
    const unpainted = op === O.endPath; // it only says where later paint may show
    if (!unpainted) paths++;
    const clips = clipping;
    clipping = false;
    if (typeof path?.length !== "number") return;
    const stroked = !unpainted && op !== O.fill && op !== O.eoFill;
    const filled = !unpainted && op !== O.stroke && op !== O.closeStroke;
    const pen = stroked ? s.pen * Math.sqrt(Math.abs(s.m[0] * s.m[3] - s.m[1] * s.m[2])) : 0;
    const strokes: number[][] = [];
    const shapes: { box: number[]; solid: boolean }[] = [];
    let first = [0, 0];
    let last = [0, 0];
    let points: number[][] = [];
    let bent = false;
    const rule = (a: number[], b: number[]) => {
      const flat = Math.abs(a[1] - b[1]) < 0.6;
      if (unpainted || (!flat && Math.abs(a[0] - b[0]) >= 0.6)) return;
      const box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      if (lines.length <= 6000) lines.push(box.map(cut));
      if (pen > 4) strokes.push(flat ? [box[0], box[1] - pen / 2, box[2], box[3] + pen / 2] : [box[0] - pen / 2, box[1], box[2] + pen / 2, box[3]]);
    };
    const shut = () => {
      if (points.length > 1) {
        const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const [w, h] = [box[2] - box[0], box[3] - box[1]];
        if (!stroked && !bent && Math.min(w, h) < 2.6 && Math.max(w, h) > 4) w > h ? rule([box[0], (box[1] + box[3]) / 2], [box[2], (box[1] + box[3]) / 2]) : rule([(box[0] + box[2]) / 2, box[1]], [(box[0] + box[2]) / 2, box[3]]);
        if (!unpainted && !stroked && !bent && Math.max(w, h) <= 4) dot(box);
        const area = Math.abs(points.reduce((sum, p, i) => sum + p[0] * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * p[1], 0)) / 2;
        shapes.push({ box, solid: area > w * h * 0.9 });
      }
      points = [];
      bent = false;
    };
    for (let i = 0; i < path.length; ) {
      const kind = path[i++];
      if (kind === 0 || kind === 1) {
        const p = at(s.m, path[i++], path[i++]);
        if (kind === 0) shut(), (first = p);
        else if (stroked) rule(last, p);
        points.push((last = p));
      } else if (kind === 4) {
        if (stroked) rule(last, first);
        last = first;
      } else {
        i += kind === 2 ? 6 : 4;
        points.push((last = at(s.m, path[i - 2], path[i - 1])));
        bent = true;
      }
    }
    shut();
    const holds = (a: number[], b: number[]) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];
    // Two boxes, one in the other, are a frame.
    if (filled && !s.thinFill && !s.mixed && !s.masked && !s.pattern && !s.odd) for (const a of shapes) if (a.solid && !shapes.some((b) => b !== a && (holds(a.box, b.box) || holds(b.box, a.box)))) cover(a.box);
    if (!s.thinLine && !s.mixed && !s.masked && !s.odd) strokes.forEach(cover);
    if (clips) {
      const [alone] = shapes;
      s.clip = shapes.length === 1 && alone.solid ? shared(s.clip, alone.box) : shapes.length ? s.clip : [0, 0, 0, 0];
      s.odd ||= shapes.length > 1 || (shapes.length === 1 && !alone.solid); // paint of a shape nobody knows hides nothing for sure
    }
  };
  const picture = (m: M, id: unknown, w = 0, h = 0) => {
    if (!shown.every(Boolean)) return;
    const c = [at(m, 0, 0), at(m, 1, 0), at(m, 0, 1), at(m, 1, 1)];
    const [xs, ys] = [c.map((p) => p[0]), c.map((p) => p[1])];
    shots.push({ id: typeof id === "string" ? id : "", x0: cut(Math.min(...xs)), y0: cut(Math.min(...ys)), x1: cut(Math.max(...xs)), y1: cut(Math.max(...ys)), w, h, up: Math.abs(m[1]) + Math.abs(m[2]) < 0.01 && m[0] > 0 && m[3] < 0 });
  };

  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i];
    switch (fnArray[i]) {
      case O.save: stack.push({ ...s }); break;
      case O.beginGroup:
        stack.push({ ...s });
        // What is painted in a group is laid over the page as a whole, in the way that was set before.
        Object.assign(s, { odd: s.odd || s.thinFill || s.mixed || s.masked || !!a[0]?.smask, thinFill: false, thinLine: false, mixed: false, masked: false });
        if (a[0]?.bbox) s.clip = shared(s.clip, boxOf(a[0].matrix ? mul(s.m, a[0].matrix) : s.m, a[0].bbox));
        break;
      case O.restore: case O.endGroup: case O.paintFormXObjectEnd: case O.endAnnotation: s = stack.pop() ?? s; break;
      case O.transform: s.m = mul(s.m, a); break;
      case O.paintFormXObjectBegin: stack.push({ ...s }); if (a[0]) s.m = mul(s.m, a[0]); if (a[1]) s.clip = shared(s.clip, boxOf(s.m, a[1])); break;
      case O.beginAnnotation: stack.push({ ...s }); s = fresh(mul(mul(view.transform, a[2]), a[3])); break;
      case O.beginMarkedContent: shown.push(true); break;
      case O.beginMarkedContentProps: shown.push(a[0] !== "OC" || !a[1] || layers.isVisible(a[1])); break;
      case O.endMarkedContent: shown.pop(); break;
      case O.setGState:
        for (const [key, v] of a[0])
          if (key === "Font") font(v[0], v[1]);
          else if (key === "LW") s.pen = v;
          else if (key === "ca") s.thinFill = v < 0.95;
          else if (key === "CA") s.thinLine = v < 0.95;
          else if (key === "BM") s.mixed = v !== "source-over";
          else if (key === "SMask") s.masked = !!v;
        break;
      case O.setLineWidth: s.pen = a[0]; break;
      case O.setFillRGBColor: s.pattern = false; break;
      case O.setFillTransparent: s.pattern = true; break;
      case O.setFillColorN: s.pattern = a[0] === "TilingPattern"; break;
      case O.clip: case O.eoClip: clipping = true; break;
      case O.beginText: s.tm = [1, 0, 0, 1, 0, 0]; s.x = s.y = s.lx = s.ly = 0; break;
      case O.setTextMatrix: s.tm = a[0]; s.x = s.y = s.lx = s.ly = 0; break;
      case O.setFont: font(a[0], a[1]); break;
      case O.setCharSpacing: s.cs = a[0]; break;
      case O.setWordSpacing: s.ws = a[0]; break;
      case O.setHScale: s.hs = a[0] / 100; break;
      case O.setLeading: s.lead = -a[0]; break;
      case O.setTextRise: s.rise = a[0]; break;
      case O.setTextRenderingMode: s.mode = a[0]; break;
      case O.moveText: move(a[0], a[1]); break;
      case O.setLeadingMoveText: s.lead = a[1]; move(a[0], a[1]); break;
      case O.nextLine: move(0, s.lead); break;
      case O.showText: say(a[0]); break;
      case O.constructPath: if (shown.every(Boolean)) trace(a[0], a[1]?.[0]); clipping = false; break;
      case O.paintImageXObject: picture(s.m, a[0], a[1], a[2]); break;
      case O.paintInlineImageXObject: case O.paintImageMaskXObject: case O.paintSolidColorImageMask: picture(s.m, null); break;
      case O.paintImageXObjectRepeat: for (let n = 0; n < a[3].length; n += 2) picture(mul(s.m, [a[1], 0, 0, a[2], a[3][n], a[3][n + 1]]), null); break;
      case O.paintInlineImageXObjectGroup: for (const one of a[1]) picture(mul(s.m, one.transform), null); break;
      case O.paintImageMaskXObjectGroup: for (const one of a[0]) picture(mul(s.m, one.transform), null); break;
      case O.paintImageMaskXObjectRepeat: for (let n = 0; n < a[5].length; n += 2) picture(mul(s.m, [a[1], a[2], a[3], a[4], a[5][n], a[5][n + 1]]), null); break;
    }
  }
  endDots();
  const REMARK = /^(Text|Highlight|Underline|StrikeOut|Squiggly|Caret|Ink|Square|Circle|Line|Polygon|PolyLine|FileAttachment)$/;
  const marks: any[] = await page.getAnnotations().catch(() => []);
  const notes = marks.filter((m) => REMARK.test(m.subtype)).map((m) => String(m.contentsObj?.str ?? "").trim()).filter(Boolean);
  return JSON.stringify({ w: view.width, h: view.height, runs: runs.filter((r) => r.t.length), lines, shots, paths, veiled, notes });
}

type Aim = [number, { x0: number; y0: number; x1: number; y1: number } | null];

/** Runs in the page: how a page looks, or a part of it. `paper`: how much of it is nearly white. */
async function photograph([no, part]: Aim): Promise<{ data: string; w: number; h: number; ext: "jpeg"; paper: number; blank: boolean }> {
  const page = await kept.doc.getPage(no);
  const size = page.getViewport({ scale: 1 });
  const { x0, y0, x1, y1 } = part ?? { x0: 0, y0: 0, x1: size.width, y1: size.height };
  const scale = Math.min(1600 / Math.max(x1 - x0, y1 - y0), part ? 3 : Infinity);
  const viewport = page.getViewport({ scale, offsetX: -x0 * scale, offsetY: -y0 * scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((x1 - x0) * scale);
  canvas.height = Math.round((y1 - y0) * scale);
  await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport, background: "#fff" }).promise;
  const small = document.createElement("canvas");
  small.width = small.height = 200;
  const pen = small.getContext("2d")!;
  pen.drawImage(canvas, 0, 0, 200, 200);
  const dots = pen.getImageData(0, 0, 200, 200).data;
  let [white, ink] = [0, 0];
  for (let i = 0; i < dots.length; i += 4) {
    const light = Math.min(dots[i], dots[i + 1], dots[i + 2]);
    if (light > 215) white++;
    if (light < 245) ink++;
  }
  if (!part) page.cleanup();
  return { data: canvas.toDataURL("image/jpeg", 0.85).split(",")[1], w: canvas.width, h: canvas.height, ext: "jpeg", paper: white / 40_000, blank: ink < 40 };
}

/** Runs in the page: a whole page in two sizes. */
async function press(no: number): Promise<{ small: string; large: string }> {
  const page = await kept.doc.getPage(no);
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 2600 / Math.max(size.width, size.height) });
  const large = document.createElement("canvas");
  [large.width, large.height] = [Math.round(viewport.width), Math.round(viewport.height)];
  await page.render({ canvas: large, canvasContext: large.getContext("2d"), viewport, background: "#fff" }).promise;
  page.cleanup();
  const small = document.createElement("canvas");
  [small.width, small.height] = [Math.round(large.width / 2), Math.round(large.height / 2)];
  const pen = small.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(large, 0, 0, small.width, small.height);
  const data = (c: HTMLCanvasElement, quality: number) => c.toDataURL("image/jpeg", quality).split(",")[1];
  return { small: data(small, 0.82), large: data(large, 0.94) };
}

/** Runs in the page: one picture as it is stored, no longer than 1600 pixels. */
async function develop([no, id]: [number, string]): Promise<{ data: string; w: number; h: number; ext: "png" | "jpeg" } | null> {
  const page = await kept.doc.getPage(no);
  const image = await new Promise<{ width: number; height: number; bitmap?: ImageBitmap } | null>((done) => (id.startsWith("g_") ? page.commonObjs : page.objs).get(id, done));
  if (!image?.bitmap) return null;
  const k = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * k);
  canvas.height = Math.round(image.height * k);
  const pen = canvas.getContext("2d")!;
  pen.drawImage(image.bitmap, 0, 0, canvas.width, canvas.height);
  const dots = pen.getImageData(0, 0, canvas.width, canvas.height).data;
  const seen = new Set<number>();
  let clear = false;
  for (let i = 0; i < dots.length; i += 4 * 97) {
    seen.add((dots[i] >> 3) | ((dots[i + 1] >> 3) << 5) | ((dots[i + 2] >> 3) << 10));
    clear ||= dots[i + 3] < 250;
  }
  if (seen.size < 6) return null; // a plain patch or a shadow
  // A drawing keeps its edges as PNG; a photograph would only get big.
  const ext = clear || seen.size < 200 ? "png" : "jpeg";
  return { data: canvas.toDataURL(`image/${ext}`, 0.88).split(",")[1], w: canvas.width, h: canvas.height, ext };
}

// ---- what a page is -------------------------------------------------------------------------------------------

const LETTER = /[\p{L}\p{N}]/gu;
const lettersIn = (t: string) => t.match(LETTER)?.length ?? 0;
const SCRIPTS = ["Hangul", "Han", "Latin", "Cyrillic", "Greek", "Arabic", "Hebrew", "Thai", "Devanagari", "Armenian", "Georgian", "Ethiopic", "Canadian_Aboriginal", "Yi", "Cherokee", "Khmer", "Myanmar", "Tibetan", "Mongolian", "Tamil", "Bengali", "Hiragana", "Sinhala", "Lao"].map((n) => new RegExp(`\\p{Script=${n}}`, "u"));

/** Without a table from glyphs to letters, a file gives numbers of its own instead: private signs, or a jumble of the world's scripts. */
function isGarbled(text: string): boolean {
  // One control character may be how a font calls its space.
  const controls = [...Map.groupBy(text.match(/[\u0001-\u0008\u000e-\u001f]/g) ?? [], (c) => c)].sort((a, b) => b[1].length - a[1].length);
  const all = [...text.replace(/\s/g, "").replaceAll(controls[0]?.[0] ?? " ", "")];
  if (all.length < 20) return false;
  const broken = all.filter((c) => /[\uE000-\uF8FF\uFFFD\u0000-\u001F\u0080-\u009F]|\p{Cn}|[\u{F0000}-\u{10FFFF}]/u.test(c)).length;
  if (broken / all.length > 0.3) return true;
  const used = SCRIPTS.map((re) => all.filter((c) => re.test(c)).length);
  const main = Math.max(used[0], used[1], used[2]);
  const others = used.reduce((a, b) => a + b, 0) - main;
  return used.filter((n) => n > all.length * 0.01).length >= 5 && others > all.length * 0.35;
}

/** scan: only a picture. garbled: letters nobody can read. perhaps: a few words on top of a picture. */
function kindOf(s: Sheet): "text" | "scan" | "garbled" | "perhaps" {
  const seen = s.runs.filter((r) => !r.hidden);
  const covered = Math.min(1, s.shots.reduce((sum, p) => sum + Math.max(0, Math.min(s.w, p.x1) - Math.max(0, p.x0)) * Math.max(0, Math.min(s.h, p.y1) - Math.max(0, p.y0)), 0) / (s.w * s.h));
  const count = (runs: Run[]) => lettersIn(runs.map((r) => r.t.join("")).join(""));
  const [visible, all] = [count(seen), count(s.runs)];
  if (covered > 0.6 && all - visible > visible) s.heard = true;
  else s.runs = seen;
  if (isGarbled(s.runs.map((r) => r.t.join("")).join(""))) return "garbled";
  const letters = count(s.runs);
  if (letters < 40 && (covered > 0.3 || s.paths > 250)) return "scan";
  return letters < 200 && covered > 0.7 && !s.heard ? "perhaps" : "text";
}

// ---- letters into words ----------------------------------------------------------------------------------------

/** Letters that touch. `before`, `after`: the file itself puts a space there. `gaps`: between its letters, in em. */
type Bit = { t: string; x0: number; x1: number; v: number; s: number; b: boolean; before: boolean; after: boolean; /** how wide that space is by nature, in em */ space?: number; gaps: number[]; mark?: "up" | "down" };
type Word = { t: string; x0: number; x1: number; v: number; s: number; b: boolean; /** a space follows, even at the end of a line */ open: boolean; space?: number };
type Box = { x0: number; y0: number; x1: number; y1: number };

const HANGUL = /[가-힣]/;
const WIDE = /[가-힣\u3040-\u30ff\u4e00-\u9fff]/;
/** Marks from picture fonts, which the file only knows by numbers of its own. */
const SIGNS: Record<string, string> = { "\uf0fc": "✓", "\uf0fe": "☑", "\uf0a8": "□", "\uf06f": "□", "\uf0e0": "→", "\uf0e8": "→", "\uf0de": "⇒", "\uf0f0": "→", "\uf0b4": "×", "\uf0b1": "±", "\uf0b3": "≥", "\uf0a3": "≤", "\uf0b0": "°", "\uf06d": "μ" };

const cleanLetters = (t: string) =>
  t.normalize("NFC").replace(/[\ufb00-\ufb06\u2f00-\u2fdf\u2e80-\u2eff]/g, (c) => c.normalize("NFKC")).replace(/[\u200b-\u200f\u2060\ufeff\u0000-\u0008\u000e-\u001f]/g, "").replace(/[\uf000-\uf0ff]/g, (c) => SIGNS[c] ?? "•").replace(/\u2011/g, "-");

/** The letters of one direction, seen as if they ran from left to right. */
function bitsOf(runs: Run[], angle: number): { bits: Bit[]; spaced: boolean } {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const bits: Bit[] = [];
  let [spaces, letters] = [0, 0];
  let last = null as Bit | null;
  for (const r of runs) {
    const u = r.x * cos + r.y * sin;
    const v = -r.x * sin + r.y * cos;
    let pause: boolean = !!last?.after && Math.abs(last.v - v) < r.s * 0.3;
    for (let i = 0; i < r.t.length; i++) {
      // Chrome's own PDFs call the space of some fonts by a control character.
      if (/^[\s\u00a0\u3000\u0000-\u001f]*$/.test(r.t[i])) {
        spaces++;
        pause = true;
        if (last && Math.abs(last.v - v) < r.s * 0.3) Object.assign(last, { after: true, space: r.w[i] / r.s });
        continue;
      }
      letters++;
      const [x0, x1] = [u + r.d[i], u + r.d[i] + r.w[i]];
      const gap: number = last ? (x0 - last.x1) / r.s : 0;
      const same = last && !pause && Math.abs(last.v - v) < r.s * 0.05 && Math.abs(last.s - r.s) < r.s * 0.05 && last.b === !!r.b && gap < 0.08 && gap > -0.6;
      if (same) {
        last!.t += r.t[i];
        last!.gaps.push(gap);
        last!.x1 = Math.max(last!.x1, x1);
      } else bits.push((last = { t: r.t[i], x0, x1, v, s: r.s, b: !!r.b, before: pause, after: false, gaps: [] }));
      pause = false;
    }
  }
  // Some files draw a letter two or three times, a hair apart, to make it bold. The two 1 of "11" are further apart
  // than that, but in a narrow font not by much: less than half a letter is a hair.
  const drawn = new Map<string, Bit>();
  const once = bits.filter((b) => {
    const [step, hair] = [b.s * 0.2, Math.min(b.s * 0.2, Math.max(b.s * 0.05, (b.x1 - b.x0) / 2))];
    const [x, y] = [Math.round(b.x0 / step), Math.round(b.v / step)];
    const twin = [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => {
      const other = drawn.get(`${b.t}|${x + dx}|${y + dy}`);
      return other && Math.abs(other.x0 - b.x0) < hair && Math.abs(other.v - b.v) < step;
    }));
    drawn.set(`${b.t}|${x}|${y}`, b);
    return !twin;
  });
  for (const b of once) b.t = cleanLetters(b.t);
  return { bits: once.filter((b) => b.t), spaced: spaces > letters * 0.03 };
}

/** What stands on one line of writing. Small raised letters belong to the line they hang on. */
function rowsOf<T extends { x0: number; x1: number; v: number; s: number; t: string; mark?: "up" | "down" }>(bits: T[]): T[][] {
  const rows: { v: number; s: number; all: T[] }[] = [];
  for (const b of [...bits].sort((p, q) => p.v - q.v)) {
    const row = rows.at(-1);
    if (row && b.v - row.v < 0.22 * Math.min(b.s, row.s)) {
      row.v = (row.v * row.all.length + b.v) / (row.all.length + 1);
      row.s = Math.max(row.s, b.s);
      row.all.push(b);
    } else rows.push({ v: b.v, s: b.s, all: [b] });
  }
  for (const [i, row] of rows.entries())
    for (const b of [...row.all]) {
      if (b.t.length > 8) continue;
      for (const other of rows.slice(Math.max(0, i - 3), i + 4)) {
        const rise = (other.v - b.v) / other.s;
        if (other === row || rise > 0.7 || rise < -0.35 || Math.abs(rise) < 0.08) continue;
        const near = other.all.find((q) => q.s * 0.85 > b.s && (Math.abs(b.x0 - q.x1) < q.s * 0.3 || Math.abs(q.x0 - b.x1) < q.s * 0.15));
        if (!near) continue;
        row.all.splice(row.all.indexOf(b), 1);
        b.mark = rise > 0 ? "up" : "down";
        other.all.push(b);
        break;
      }
    }
  return rows.filter((r) => r.all.length).map((r) => r.all.sort((p, q) => p.x0 - q.x0));
}

const middle = (list: number[]) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : 0);

/** The words of one line. A space in the file counts; where a file has none, the gaps between letters tell. */
function wordsOf(row: Bit[], spaced: boolean, walls: Rule[] = []): Word[] {
  const gapAfter = row.map((b, i) => (row[i + 1] ? (row[i + 1].x0 - b.x1) / Math.max(b.s, row[i + 1].s) : 0));
  const pairs = gapAfter.slice(0, -1);
  const single = (b?: Bit) => !!b && b.t.length === 1 && HANGUL.test(b.t);
  const lone = row.map((b, i) => single(b) && single(row[i + 1]));
  const spelt = pairs.filter((_, i) => lone[i]);
  // "보 도 자 료": letters set apart one by one to fill a line. Only the wider gaps among them part words.
  const strewn = spelt.length >= 5 && spelt.length >= pairs.length * 0.6;
  const stretched = (strewn || (spelt.length >= 2 && spelt.length === pairs.length && middle(spelt) > 0.45)) && Math.max(...spelt) - Math.min(...spelt) < 0.22;
  const usual = middle([...row.flatMap((b) => b.gaps), ...pairs.filter((g) => g < 0.6)]);
  const parted = (i: number) => {
    const [a, b, g] = [row[i], row[i + 1], gapAfter[i]];
    if (b.mark) return false;
    if (g > 0.15 && walls.some((l) => l.at > a.x1 && l.at < b.x0 && l.a < b.v - b.s * 0.3 && l.b > b.v - b.s * 0.3)) return true; // two cells
    if (stretched && lone[i]) return false;
    if (strewn && lone[i]) return g > middle(spelt) + 0.18;
    if (a.after || b.before) return !spaced || g > Math.min(0, usual) + 0.04; // some old programs take a space back
    // Word sets Korean a little apart from numbers and Latin letters without meaning a space.
    const loose = spaced && (WIDE.test(a.t.at(-1)!) || WIDE.test(b.t[0]));
    return g > (loose ? Math.max(0.3, usual + 0.25) : Math.max(spaced ? 0.17 : 0.12, usual + 0.13));
  };
  const words: Word[] = [];
  let go = true;
  row.forEach((b, i) => {
    const power = b.mark === "up" && /^[\d(*†‡+−-][\d)*†‡,.+−-]*$/.test(b.t) && /[\p{L}\p{N})\]%”"'.]$/u.test(words.at(-1)?.t ?? "");
    const word = words.at(-1);
    if (go || !word) words.push({ t: b.t, x0: b.x0, x1: b.x1, v: b.v, s: b.s, b: b.b, open: b.after, space: b.space });
    else {
      word.t += (power ? "^" : "") + b.t;
      word.x1 = Math.max(word.x1, b.x1);
      if (!b.mark && b.s > word.s) Object.assign(word, { s: b.s, v: b.v });
      Object.assign(word, { open: b.after, space: b.space });
    }
    go = i < row.length - 1 && parted(i);
  });
  for (const w of words) w.t = w.t.normalize("NFC").replace(/\u00ad(?=.)|^\u00ad$/g, "-");
  return words;
}

// ---- a page into blocks ----------------------------------------------------------------------------------------

type Frame = { words: Word[]; lines: number[][]; angle: number };
type Laid = { text: string; /** lines with their places, to find what stands under a picture */ rows: (Box & { t: string })[]; /** it has a chart whose numbers may belong to any of its names */ loose?: boolean };

/** What the whole file has in common. */
type Whole = {
  body: number;
  heads: number[];
  boldBody: boolean;
  /** ends of lines keep their spaces */
  open: boolean;
  /** lines end in the middle of words */
  split: boolean;
  known: Set<string>;
  /** Korean lines that go on: the room left at the end and the space between words, in em */
  ends: { room: number; space: number }[];
};

function layOut(sheets: Sheet[]): Laid[] {
  const pages = sheets.map(framesOf);
  dropRunning(pages, sheets);
  const whole = lookOver(pages);
  mendAcross(pages);
  for (const frames of pages) turnUpright(frames, whole);
  for (const frames of pages) for (const f of frames) blocksOf(f, whole);
  whole.split = endsAnywhere(whole.ends);
  return pages.map((frames) => {
    const parts = frames.map((f) => blocksOf(f, whole));
    return {
      text: parts.flatMap((p) => p.blocks).join("\n\n").replace(/\n{3,}/g, "\n\n"),
      rows: frames[0]?.angle === 0 ? parts[0].rows : [],
      loose: parts.some((p) => p.loose),
    };
  });
}

/** Headings turned a quarter belong into the cell that they stand in, for whoever reads the table in its own direction. */
function turnUpright(frames: Frame[], whole: Whole) {
  const [main, ...others] = frames;
  if (!main || !others.length) return;
  const drawn = drawnGrids(straight(main.lines)).map((g) => withNames(g, main.words)).filter((g) => isTable(cellsIn(g.xs, g.ys, g.hs, g.vs, wordsIn(g.box, main.words))));
  const [cos0, sin0] = [Math.cos((main.angle * Math.PI) / 180), Math.sin((main.angle * Math.PI) / 180)];
  for (const f of others) {
    if ((f.angle - main.angle + 360) % 180 !== 90) continue;
    const [cos, sin] = [Math.cos((f.angle * Math.PI) / 180), Math.sin((f.angle * Math.PI) / 180)];
    const seen = (u: number, v: number) => [u * cos - v * sin, u * sin + v * cos];
    const boxes = new Map(f.words.map((w) => {
      const c = [seen(w.x0, w.v - w.s * 0.8), seen(w.x1, w.v + w.s * 0.2)].map(([x, y]) => [x * cos0 + y * sin0, -x * sin0 + y * cos0]);
      return [w, { x0: Math.min(c[0][0], c[1][0]), x1: Math.max(c[0][0], c[1][0]), y0: Math.min(c[0][1], c[1][1]), y1: Math.max(c[0][1], c[1][1]) }];
    }));
    for (const g of drawn) {
      const inside = f.words.filter((w) => { const b = boxes.get(w)!; return b.x0 > g.box.x0 - 2 && b.x1 < g.box.x1 + 2 && b.y0 > g.box.y0 - 2 && b.y1 < g.box.y1 + 2; });
      const taken = new Set(cellsIn(g.xs, g.ys, g.hs, g.vs, wordsIn(g.box, main.words)).held.keys());
      const { held } = cellsIn(g.xs, g.ys, g.hs, g.vs, inside.map((w) => { const b = boxes.get(w)!; return { ...w, x0: b.x0, x1: b.x1, v: (b.y0 + b.y1) / 2 + w.s * 0.3, from: w }; }));
      for (const [cell, list] of held) {
        if (taken.has(cell)) continue;
        const words = list.map((w) => (w as Word & { from: Word }).from);
        const [x0, x1] = [Math.min(...list.map((w) => w.x0)), Math.max(...list.map((w) => w.x1))];
        main.words.push({ ...list[0], t: cellText(words, { x0: Math.min(...words.map((w) => w.x0)), x1: Math.max(...words.map((w) => w.x1)) }, whole), x0, x1 });
        f.words = f.words.filter((w) => !words.includes(w));
      }
    }
  }
  frames.splice(1, others.length, ...others.filter((f) => f.words.length));
}

/** Names written downwards, side by side: letter stands under letter from one line to the next, with wide gaps between. The gaps, as lines. */
function abreast(row: Bit[], rows: Bit[][]): Rule[] {
  const lone = (b: Bit) => b.t.length === 1 && HANGUL.test(b.t);
  const gaps = row.slice(1).flatMap((b, i) => (lone(b) && lone(row[i]) && b.x0 - row[i].x1 > b.s ? [[row[i], b]] : []));
  if (gaps.length < 3) return [];
  const near = rows.filter((o) => o !== row && Math.abs(o[0].v - row[0].v) < row[0].s * 1.6);
  const both = gaps.filter((pair) => near.some((o) => pair.every((b) => o.some((n) => lone(n) && Math.abs(n.x0 - b.x0) < b.s * 0.1))));
  return both.length < 3 ? [] : both.map(([a, b]) => ({ at: (a.x1 + b.x0) / 2, a: b.v - b.s, b: b.v }));
}

/** One frame for every direction the words run in, the fullest first. */
function framesOf(sheet: Sheet): Frame[] {
  const angles = Map.groupBy(sheet.runs, (r) => (r.a + 360) % 360);
  return [...angles]
    .map(([angle, runs]) => {
      const { bits, spaced } = bitsOf(runs, angle);
      const lines = angle % 180 === 0 ? (angle ? sheet.lines.map(([a, b, c, d]) => [-c, -d, -a, -b]) : sheet.lines) : angle === 90 ? sheet.lines.map(([a, b, c, d]) => [b, -c, d, -a]) : angle === 270 ? sheet.lines.map(([a, b, c, d]) => [-d, a, -b, c]) : [];
      const { down } = straight(lines);
      const rows = rowsOf(bits);
      const walls = [...down, ...rows.flatMap((row) => abreast(row, rows))];
      return { angle, words: rows.flatMap((row) => wordsOf(row, spaced, walls)), lines };
    })
    .filter((f) => f.words.length)
    .sort((a, b) => b.words.length - a.words.length);
}

/** What says nothing but a page number: "3", "- 3 -", "3 / 12", "3쪽", "Page 3 of 12". */
const PAGE_NO = /^[-–—\s]*(page|p\.|쪽)?\s*(\d{1,4})\s*(쪽|페이지)?(?:\s*(\/|of)\s*\d+\s*(?:쪽|페이지)?)?\s*([-–—]?)$/i;

type Spot = { page: number; /** the first or the second line from the edge */ nth: number; side: "위" | "아래"; words: Word[]; text: string; key: string; pieces: Piece[] };
/** Words of a line that stand apart from the rest of it. `no`: the page number they are, if they can be one. */
type Piece = { words: Word[]; no: number | null };

/**
 * A line in pieces. A number is a page number only if it stands by itself, apart from all words: "매장 3", "사번 20411" and
 * "2026. 11. 3" tell what the page is about. Alone it must be near the count of the pages, or have at least three pages
 * at whose foot it counts on; and it must not be a year.
 */
function piecesOf(words: Word[], page: number, side: Spot["side"]): Piece[] {
  const parts = cellsOf(rowFrom(words)).flatMap((cell) => {
    const out: Word[][] = [[]];
    for (let i = 0; i < cell.length; ) {
      // "Page 3 of 12" says what it is, whatever stands beside it.
      const named = [4, 3, 2, 1].find((n) => /^(?:(?:page|p\.)\s*\d+(?:\s*(?:of|\/)\s*\d+)?|\d+\s*(?:쪽|페이지))$/i.test(textOf(cell.slice(i, i + n))));
      if (named || /^[|·•ㆍ]$/.test(cell[i].t)) out.push(cell.slice(i, i + (named ?? 1)), []);
      else out.at(-1)!.push(cell[i]);
      i += named ?? 1;
    }
    return out.filter((p) => p.length);
  });
  return parts.map((words) => {
    const [, word, n, unit, of, dash] = words.map((w) => w.t).join(" ").match(PAGE_NO) ?? [];
    const near = Math.abs(+n - page - 1) <= 20 || (side === "아래" && +n < 1000);
    return { words, no: n && (word || unit || of || dash || (near && !/^(?:19|20)\d\d$/.test(n))) ? +n : null };
  });
}

/** Two lines that say the same, but for the number of their pages. */
const sameLine = (a: Spot, b: Spot) => a.pieces.length === b.pieces.length && a.pieces.every((p, i) => {
  const q = b.pieces[i];
  return p.no !== null && q.no !== null ? p.no - a.page === q.no - b.page : textOf(p.words) === textOf(q.words);
});
const textOf = (words: Word[]) => words.map((w) => w.t).join(" ");

/** The same line at the same height on neighbouring pages. A sentence that a long text happens to say again is somewhere else, or far away. */
function chains(spots: Spot[]): Spot[][] {
  const out: Spot[][] = [];
  for (const s of spots) {
    const chain = out.find((c) => Math.abs(c.at(-1)!.words[0].v - s.words[0].v) < 1.5 && s.page - c.at(-1)!.page <= 2 && sameLine(c[0], s));
    if (chain) chain.push(s);
    else out.push([s]);
  }
  return out;
}

/** Lines that come back page after page at the top or the bottom are said once, page numbers not at all. */
function dropRunning(pages: Frame[][], sheets: Sheet[]) {
  const spots: Spot[] = [];
  const usual = usualSize(pages.flatMap((frames) => frames.flatMap((f) => f.words)));
  pages.forEach((frames, page) => {
    const main = frames[0];
    if (!main) return;
    const tall = main.angle % 180 ? sheets[page].w : sheets[page].h;
    const shift = main.angle === 90 ? -sheets[page].w : main.angle === 180 ? -sheets[page].h : 0;
    const rows = rowsOf(main.words);
    const place = (row: Word[]) => (row[0].v - shift) / tall;
    // What stands in a table is no running line: its head says on every page what the columns are. Nor is the title of a slide.
    const cells = (row: Word[]) => cellsOf(rowFrom(row)).length;
    const inTable = (i: number, line: Word[][]) => {
      const [row, own, next] = [line[i], cells(line[i]), line[i + 1]];
      if (own < 2) return !!next && cells(next) > 2 && Math.abs(next[0].v - row[0].v) < row[0].s * 1.2; // a cell of several lines
      return line.slice(i + 1, i + 6).some((r) => Math.abs(r[0].v - row[0].v) < row[0].s * (own > 2 ? 8 : 3) && cells(r) > 1 && Math.abs(cells(r) - own) < (own > 2 ? 2 : 1));
    };
    for (const [side, line] of [["위", rows], ["아래", rows.toReversed()]] as const)
      for (const [i, words] of line.slice(0, 2).entries()) {
        if ((side === "위" ? place(words) > 0.13 : place(words) < 0.87) || inTable(i, line)) break;
        if (rowFrom(words).s > usual * 1.15) continue;
        const text = textOf(words);
        spots.push({ page, nth: i, side, words, text, key: `${side} ${text.replace(/\d+/g, "#")}`, pieces: piecesOf(words, page, side) });
      }
  });
  // Words turned the other way that come back on many pages are stamps, not content.
  const aside = Map.groupBy(pages.flatMap((frames, page) => frames.slice(1).map((f) => ({ page, f, key: f.words.map((w) => w.t).join(" ") }))), (o) => o.key);
  for (const same of aside.values()) if (same.length >= 3) for (const { page, f } of same.slice(1)) pages[page].splice(pages[page].indexOf(f), 1);

  const gone = new Set<Word>();
  const running = new Set<Spot>();
  // Lines that are a page number and nothing else.
  const plain = spots.filter((s) => s.pieces.length === 1 && s.pieces[0].no !== null);
  const offset = (s: Spot) => s.pieces[0].no! - s.page;
  for (const s of plain) {
    const alike = plain.filter((p) => offset(p) === offset(s));
    const counts = alike.length >= (Math.abs(offset(s)) > 21 ? 3 : 2) || /^[-–—]\s*\d+\s*[-–—]$/.test(s.text);
    if (counts) running.add(s), s.words.forEach((w) => gone.add(w));
  }
  const repeated = [...Map.groupBy(spots, (s) => s.key).values()].flatMap(chains).filter((c) => c.length > 1 && c.length >= Math.min(3, pages.length));
  for (const c of repeated) for (const s of c) running.add(s);
  // Where every page begins with a line of its own, what follows is no running line either, though all pages say it.
  const outer = new Map(spots.filter((s) => !s.nth).map((s) => [`${s.side}${s.page}`, s]));
  const outside = (s: Spot) => outer.get(`${s.side}${s.page}`) ?? s;
  for (const chain of Map.groupBy(repeated.filter((c) => c.some((s) => running.has(outside(s)))), (c) => c[0].key).values()) {
    const said = new Set<string>();
    for (const same of chain) {
      for (const p of same[0].pieces) if (p.no !== null) p.words.forEach((w) => gone.add(w)); // no part of what the line says
      // Left and right pages have the same line at two places.
      const text = textOf(same[0].words.filter((w) => !gone.has(w)));
      same.slice(said.has(text) ? 0 : 1).forEach((s) => s.words.forEach((w) => gone.add(w)));
      said.add(text);
    }
  }
  for (const frames of pages) for (const f of frames) f.words = f.words.filter((w) => !gone.has(w));
}

const half = (s: number) => Math.round(s * 2) / 2;
/** The size that most letters have. */
function usualSize(words: Word[]): number {
  const sizes = new Map<number, number>();
  for (const w of words) sizes.set(half(w.s), (sizes.get(half(w.s)) ?? 0) + w.t.length);
  return [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}

function lookOver(pages: Frame[][]): Whole {
  const words = pages.flatMap((frames) => frames.flatMap((f) => f.words));
  const count = (list: Word[]) => list.reduce((n, w) => n + w.t.length, 0);
  const [bold, all, body] = [count(words.filter((w) => w.b)), count(words), usualSize(words)];
  let [open, ends] = [0, 0];
  const known = new Set<string>();
  for (const frames of pages)
    for (const row of frames.flatMap((f) => rowsOf(f.words).flatMap((r) => cellsOf(rowFrom(r))))) {
      // What stands at either end may be half a word.
      for (const w of row.length > 2 ? row.slice(1, -1) : row.length === 1 ? row : []) known.add(bare(w.t));
      const end = row.at(-1)!;
      if (row.length < 4 || !HANGUL.test(end.t.at(-1)!)) continue;
      ends++;
      if (end.open) open++;
    }
  return { body, heads: [...new Set(words.map((w) => half(w.s)))].filter((s) => s > body * 1.15).sort((a, b) => b - a), boldBody: bold > all * 0.4, open: open > ends * 0.15, split: false, known, ends: [] };
}

/** Korean may be broken at any letter or only between words. Between words, either the lines differ in length or the spaces in width. */
function endsAnywhere(ends: Whole["ends"]): boolean {
  if (ends.length < 3) return false;
  const spaces = ends.map((e) => e.space).sort((a, b) => a - b);
  return ends.filter((e) => e.room > 1.15).length < ends.length * 0.15 && spaces[Math.floor(ends.length * 0.9)] - spaces[Math.floor(ends.length * 0.1)] < 0.13;
}
const bare = (t: string) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

type Row = { words: Word[]; x0: number; x1: number; v: number; s: number };
type Item = Box & { word?: Word; grid?: Grid };

const rowFrom = (words: Word[]): Row => {
  const s = Math.max(...words.map((w) => w.s));
  return { words, x0: words[0].x0, x1: Math.max(...words.map((w) => w.x1)), v: words.find((w) => w.s === s)!.v, s };
};

function blocksOf(frame: Frame, whole: Whole): { blocks: string[]; rows: Laid["rows"]; loose: boolean } {
  const rules = straight(frame.lines);
  const grids = gridsOf(rules, frame.words, whole);
  const inside = new Set(grids.flatMap((g) => g.words));
  const { charts, loose } = chartsIn(frame.words.filter((w) => !inside.has(w)));
  const chartOf = new Map(charts.flatMap((c) => c.words.map((w) => [w, c])));
  const told = new Set<Grid>();
  const items: Item[] = [
    ...grids.map((grid) => ({ ...grid.box, grid })),
    ...frame.words.filter((w) => !inside.has(w)).map((word) => ({ x0: word.x0, x1: word.x1, y0: word.v - word.s * 0.8, y1: word.v + word.s * 0.2, word })),
  ];
  const rows: Laid["rows"] = [];
  const blocks = parts(items, rules.across).flatMap((part) => {
    const words = part.flatMap((i) => i.word ?? []);
    const lines = rowsOf(words.filter((w) => !chartOf.has(w))).map(rowFrom);
    rows.push(...lines.map((r) => ({ x0: r.x0, x1: r.x1, y0: r.v - r.s, y1: r.v, t: r.words.map((w) => w.t).join(" ") })));
    // A chart is told once, where the first of its words stands.
    const drawn = [...new Set(words.flatMap((w) => chartOf.get(w) ?? []))].filter((c) => !told.has(c));
    drawn.forEach((c) => told.add(c));
    const tables = [...part.flatMap((i) => i.grid ?? []), ...drawn].sort((a, b) => a.box.y0 - b.box.y0);
    const out: string[] = [];
    let from = 0;
    for (const g of [...tables, null]) {
      const until = g ? lines.findIndex((r, i) => i >= from && r.v > g.box.y0 + 2) : lines.length;
      const to = until < 0 ? lines.length : until;
      out.push(...flow(lines.slice(from, to), rules.across, whole));
      if (g) out.push(g.text);
      from = to;
    }
    return out;
  });
  return { blocks, rows, loose };
}

/** Cuts a region into what is read one after the other: above, left column, right column, below. */
function parts(items: Item[], rules: Rule[], depth = 0): Item[][] {
  const cut = depth < 6 ? columnCut(items, rules) : null;
  if (!cut) return items.length ? [items] : [];
  const mid = (i: Item) => (i.y0 + i.y1) / 2;
  const zone = items.filter((i) => mid(i) > cut.y0 && mid(i) < cut.y1);
  return [items.filter((i) => mid(i) <= cut.y0), zone.filter((i) => i.x1 <= cut.x + 0.5), zone.filter((i) => i.x1 > cut.x + 0.5), items.filter((i) => mid(i) >= cut.y1)].flatMap((p) => parts(p, rules, depth + 1));
}

function columnCut(items: Item[], rules: Rule[]): { x: number; y0: number; y1: number } | null {
  const words = items.filter((i) => i.word);
  if (words.length < 12) return null;
  const em = middle(words.map((i) => i.word!.s));
  let best: { x: number; y0: number; y1: number; score: number } | null = null;
  const tried = new Set<number>();
  for (const { x1: x } of words) {
    if (tried.has(Math.round(x / 2))) continue;
    tried.add(Math.round(x / 2));
    const across = items.filter((i) => i.x0 < x + 0.4 && i.x1 > x + 0.6).sort((a, b) => a.y0 - b.y0);
    let from = -Infinity;
    let above: Item | undefined;
    for (const c of [...across, { y0: Infinity, y1: Infinity } as Item]) {
      const to = c.y0;
      if (to - from > em * 4) {
        from = above ? runsOut(items, above, x, from) : from;
        const zone = items.filter((i) => (i.y0 + i.y1) / 2 > from && (i.y0 + i.y1) / 2 < to);
        let [left, right] = [zone.filter((i) => i.x1 <= x + 0.5), zone.filter((i) => i.x1 > x + 0.5)];
        // Columns begin where there are two of them. What stands alone above is read before.
        let top = from;
        for (let more = true; more && left.length && right.length; ) {
          const both = Math.max(topOf(left), topOf(right)) - em * 1.6;
          const lower = (i: Item) => (i.y0 + i.y1) / 2 > both;
          more = both > top && !(left.every(lower) && right.every(lower));
          top = Math.max(top, both);
          [left, right] = [left.filter(lower), right.filter(lower)];
        }
        const score = left.length && right.length ? asColumns(left, right, rules, em) : 0;
        if (score > (best?.score ?? 0)) best = { x, y0: top, y1: to, score };
      }
      if (c.y1 >= from) [from, above] = [c.y1, c];
    }
  }
  return best;
}

/** The last line of a paragraph over the whole width may be so short that it looks like the start of a column. */
function runsOut(items: Item[], above: Item, x: number, from: number): number {
  const level = (i: Item, j: Item) => Math.abs(i.y1 - j.y1) < (j.y1 - j.y0) * 0.3;
  const row = items.filter((i) => level(i, above));
  const next = items.filter((i) => i.y0 > above.y0 + 1 && i.y0 - above.y1 < (above.y1 - above.y0) * 0.95 && !level(i, above));
  const same = next.length && next.every((i) => i.x1 <= x + 0.5 && i.word && above.word && Math.abs(i.word.s - above.word.s) < above.word.s * 0.05 && level(i, next[0]));
  if (!same || Math.abs(Math.min(...next.map((i) => i.x0)) - Math.min(...row.map((i) => i.x0))) > above.word!.s * 0.5) return from;
  return Math.max(from, ...next.map((i) => i.y1));
}

const topOf = (items: Item[]) => Math.min(...items.map((i) => i.y0));

/** How tall two neighbouring columns of prose run side by side. 0: they are none, but maybe the cells of a table. */
function asColumns(left: Item[], right: Item[], rules: Rule[], em: number): number {
  const edge = [Math.max(...left.map((i) => i.x1)), Math.min(...right.map((i) => i.x0))];
  if (edge[1] - edge[0] < em * 0.85) return 0;
  const sides = [left, right].map((side) => {
    const rows = rowsOf(side.flatMap((i) => i.word ?? [])).map(rowFrom);
    const [x0, x1] = [Math.min(...side.map((i) => i.x0)), Math.max(...side.map((i) => i.x1))];
    const words = side.flatMap((i) => i.word?.t ?? []);
    return { rows, wide: x1 - x0, y0: Math.min(...side.map((i) => i.y0)), y1: Math.max(...side.map((i) => i.y1)), full: middle(rows.map((r) => (r.x1 - r.x0) / (x1 - x0))), digits: words.filter((w) => /^[\d.,%()~+−-]+$/.test(w)).length / Math.max(1, words.length) };
  });
  const [a, b] = sides;
  if (sides.some((s) => (s.rows.length < 3 && s.y1 - s.y0 < em * 6) || s.wide < em * 7 || s.digits > 0.5)) return 0;
  const [y0, y1] = [Math.max(a.y0, b.y0), Math.min(a.y1, b.y1)];
  if (y1 - y0 < Math.min(a.y1 - a.y0, b.y1 - b.y0) * 0.5) return 0;
  if (rules.filter((r) => r.a < edge[0] - 3 && r.b > edge[1] + 3 && r.at > y0 + em * 0.5 && r.at < y1 - em * 0.5).length > 1) return 0;
  // Rows that stand level, far apart and half empty are a list of pairs. So are rows of several cells, whose last one,
  // a remark, may run over more lines than the rest.
  const [few, more] = [a, b].sort((p, q) => p.rows.length - q.rows.length);
  const share = (test: (r: Row) => boolean) => few.rows.filter(test).length / Math.max(1, few.rows.length);
  const level = share((r) => more.rows.some((q) => Math.abs(q.v - r.v) < em * 0.15));
  // Two lines of a remark may stand above and below the middle of their row.
  const astride = share((r) => more.rows.some((q, i) => i > 0 && Math.abs((q.v + more.rows[i - 1].v) / 2 - r.v) < em * 0.15));
  const pitch = middle(few.rows.slice(1).map((r, i) => (r.v - few.rows[i].v) / em));
  if (level > 0.8 && (pitch > 1.95 || a.full < 0.6 || b.full < 0.6)) return 0;
  if (level + astride > 0.6 && sides.some((s) => s.rows.filter((r) => cellsOf(r).length > 1).length > s.rows.length * 0.6)) return 0;
  return y1 - y0;
}

// ---- tables ----------------------------------------------------------------------------------------------------

/** A straight line: `at` this height (or place across), running from `a` to `b`. */
type Rule = { at: number; a: number; b: number };
type Rules = { across: Rule[]; down: Rule[] };
type Grid = { box: Box; words: Word[]; text: string };

/** Pieces that continue one another become one line: borders come cell by cell, dotted ones dot by dot. */
function straight(lines: number[][]): Rules {
  const join = (list: Rule[]) => {
    const out: Rule[] = [];
    for (const group of clusters(list, (r) => r.at, 1.2)) {
      const at = middle(group.map((r) => r.at));
      let last: Rule | null = null;
      for (const r of group.sort((p, q) => p.a - q.a)) {
        if (last && r.a - last.b < 3.5) last.b = Math.max(last.b, r.b);
        else out.push((last = { at, a: r.a, b: r.b }));
      }
    }
    return out.filter((r) => r.b - r.a > 5);
  };
  const across = lines.filter(([x0, y0, x1, y1]) => y1 - y0 < 0.7 && x1 >= x0).map(([x0, y0, x1, y1]) => ({ at: (y0 + y1) / 2, a: x0, b: x1 }));
  const down = lines.filter(([x0, y0, x1, y1]) => x1 - x0 < 0.7 && y1 > y0).map(([x0, y0, x1, y1]) => ({ at: (x0 + x1) / 2, a: y0, b: y1 }));
  return { across: join(across), down: join(down) };
}

function clusters<T>(list: T[], of: (t: T) => number, reach: number): T[][] {
  const out: T[][] = [];
  for (const one of [...list].sort((a, b) => of(a) - of(b))) {
    const last = out.at(-1);
    if (last && of(one) - of(last.at(-1)!) <= reach) last.push(one);
    else out.push([one]);
  }
  return out;
}

/** Lines both ways that touch one another. */
type Drawn = { box: Box; xs: number[]; ys: number[]; hs: Rule[]; vs: Rule[] };
function drawnGrids({ across, down }: Rules): Drawn[] {
  if (!down.length || across.length < 2) return [];
  const owner = [...across, ...down].map((_, i) => i);
  const root = (i: number): number => (owner[i] === i ? i : (owner[i] = root(owner[i])));
  across.forEach((h, i) => down.forEach((v, j) => {
    if (v.at > h.a - 3 && v.at < h.b + 3 && h.at > v.a - 3 && h.at < v.b + 3) owner[root(i)] = root(across.length + j);
  }));
  const found: Drawn[] = [];
  for (const [, ids] of Map.groupBy(owner.map((_, i) => i), root)) {
    const hs = ids.filter((i) => i < across.length).map((i) => across[i]);
    const vs = ids.filter((i) => i >= across.length).map((i) => down[i - across.length]);
    if (hs.length < 2 || !vs.length) continue;
    // Korean reports like to leave the left and right sides of a table open.
    const xs = clusters([...vs.map((v) => v.at), Math.min(...hs.map((h) => h.a)), Math.max(...hs.map((h) => h.b))], (x) => x, 3).map(middle);
    const ys = clusters([...hs.map((h) => h.at), Math.min(...vs.map((v) => v.a)), Math.max(...vs.map((v) => v.b))], (y) => y, 3).map(middle);
    const [cols, rows] = [xs.length - 1, ys.length - 1];
    if (cols < 2 || rows < 1 || cols * rows > 5000) continue;
    found.push({ box: { x0: xs[0], x1: xs[cols], y0: ys[0], y1: ys[rows] }, xs, ys, hs, vs });
  }
  return found;
}

/**
 * Lines may be drawn around the numbers only. The names over the columns and beside the rows stand outside of them, and
 * the table reaches to where they are.
 */
function withNames(g: Drawn, words: Word[]): Drawn {
  const { box, xs, ys } = g;
  const [cols, rows] = [xs.length - 1, ys.length - 1];
  const first = words.filter((w) => mid(w) > box.x0 && mid(w) < box.x1 && w.v > ys[0] && w.v < ys[1]);
  if (cols < 3 || first.length < cols * 0.6 || !first.every((w) => VALUE.test(w.t))) return g;
  const columnOf = (w: Word) => xs.findIndex((x, i) => w.x0 > x - 1 && w.x1 < xs[i + 1] + 1);
  let [heads, top] = [[] as Word[], box.y0];
  const maybe: Word[] = []; // over a few columns only: a head when others stand higher
  let reached = top;
  for (const r of rowsOf(words.filter((w) => w.v < box.y0 + 1 && mid(w) > box.x0 && mid(w) < box.x1)).map(rowFrom).reverse()) {
    const own = new Set(r.words.map(columnOf));
    if (own.has(-1) || reached - r.v > r.s * 2.5) break;
    maybe.push(...r.words);
    reached = Math.min(...r.words.map((w) => w.v - w.s));
    if (own.size > cols * 0.6 || r.words.every((w) => HANGUL.test(w.t) && w.t.length === 1)) [heads, top] = [[...maybe], reached];
  }
  if (new Set(heads.map(columnOf)).size < cols * 0.7) return g;
  const beside = words.filter((w) => w.x1 < box.x0 + 1 && w.x0 > box.x0 - w.s * 15 && w.v > ys[0] && w.v < ys[rows]);
  const names = ys.slice(1).map((y, i) => beside.filter((w) => w.v > ys[i] && w.v < y));
  const named = names.filter((n) => n.length).length >= rows * 0.7 && names.every((n) => n.length < 5 && rowsOf(n).length < 2);
  const left = named ? Math.min(...beside.map((w) => w.x0)) - 1 : box.x0;
  return {
    box: { ...box, x0: left, y0: top },
    xs: named ? [left, ...xs] : xs,
    ys: [top, ...ys],
    hs: [...g.hs, { at: top, a: left, b: box.x1 }, ...(named ? ys.map((at) => ({ at, a: left, b: box.x0 })) : [])],
    vs: [...g.vs, ...xs.map((at) => ({ at, a: top, b: box.y0 })), ...(named ? [{ at: left, a: top, b: box.y1 }] : [])],
  };
}

/** Tables drawn with lines both ways. Cells that share no line are one cell. */
function gridsOf(rules: Rules, words: Word[], whole: Whole): Grid[] {
  const found: Grid[] = [];
  for (const { box, xs, ys, hs, vs } of drawnGrids(rules).map((g) => withNames(g, words))) {
    const mine = wordsIn(box, words);
    const meant = undrawn(xs, ys, hs, vs, mine);
    const text = gridText(xs, [...new Set([...ys, ...meant.map((r) => r.at)])].sort((a, b) => a - b), [...hs, ...meant], vs, mine, whole);
    if (text) found.push({ box, words: mine, text });
  }
  // A frame drawn around another table would tell everything twice.
  return found.filter((g) => !found.some((o) => o !== g && o.words.length < g.words.length && o.words.length > 3 && o.words.every((w) => g.words.includes(w)) && g.words.length > o.words.length * 3));
}
const mid = (w: Word) => (w.x0 + w.x1) / 2;
const wordsIn = (box: Box, words: Word[]) => words.filter((w) => mid(w) > box.x0 && mid(w) < box.x1 && w.v - w.s * 0.3 > box.y0 && w.v - w.s * 0.3 < box.y1);
/** A drawing of a few boxes is no table. */
const isTable = ({ held, count }: ReturnType<typeof cellsIn>) => held.size >= 2 && held.size >= count * 0.25;

/** Which places of a grid are one cell, and the words in each cell. */
function cellsIn(xs: number[], ys: number[], hs: Rule[], vs: Rule[], words: Word[]) {
  const [cols, rows] = [xs.length - 1, ys.length - 1];
  // A line parts two cells when it runs along most of their common side.
  const holds = (list: Rule[], at: number, from: number, to: number) => {
    const near = list.filter((r) => Math.abs(r.at - at) < 3.2 && r.a < to && r.b > from);
    return near.length > 0 && Math.min(to, Math.max(...near.map((r) => r.b))) - Math.max(from, Math.min(...near.map((r) => r.a))) > (to - from) * 0.6;
  };
  const owner = Array.from({ length: cols * rows }, (_, i) => i);
  const root = (i: number): number => (owner[i] === i ? i : (owner[i] = root(owner[i])));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c < cols - 1 && !holds(vs, xs[c + 1], ys[r], ys[r + 1])) owner[root(i + 1)] = root(i);
      if (r < rows - 1 && !holds(hs, ys[r + 1], xs[c], xs[c + 1])) owner[root(i + cols)] = root(i);
    }
  const place = (list: number[], v: number) => Math.max(0, Math.min(list.length - 2, list.findLastIndex((e) => e <= v)));
  const held = Map.groupBy(words, (w) => root(place(ys, w.v - w.s * 0.3) * cols + place(xs, mid(w))));
  const spans = Map.groupBy(owner.map((_, i) => i), root);
  const span = (cell: number) => {
    const own = spans.get(cell)!;
    const [c, r] = [own.map((i) => i % cols), own.map((i) => Math.floor(i / cols))];
    return { x0: xs[Math.min(...c)], x1: xs[Math.max(...c) + 1], top: Math.min(...r), foot: Math.max(...r) };
  };
  return { cols, rows, root, held, count: spans.size, span };
}

/**
 * Statements are drawn with lines between their columns and none between their rows. Such a strip is parted where the
 * writing is: lines at one height are a row. It takes three rows with a name at the left, and two of them with a number,
 * or else the strip is one row whose cells have several lines: a number with its share below, a list with its points.
 */
function undrawn(xs: number[], ys: number[], hs: Rule[], vs: Rule[], words: Word[]): Rule[] {
  const { held, span, rows } = cellsIn(xs, ys, hs, vs, words);
  type Cell = ReturnType<typeof span> & { rows: Row[] };
  const strips = Map.groupBy([...held].map(([cell, list]): Cell => ({ ...span(cell), rows: rowsOf(list).map(rowFrom) })).filter((c) => c.top === c.foot), (c) => c.top);
  return [...strips].flatMap(([strip, all]) => {
    const [y0, y1] = [ys[strip], ys[strip + 1]];
    const cells = all.filter((c) => !isUpright(c.rows, c.x1 - c.x0)).sort((a, b) => a.x0 - b.x0);
    // One line in the middle of the strip, level with none of the others, stands for all of them.
    const level = (r: Row) => cells.some((c) => c.rows.some((q) => q !== r && Math.abs(q.v - r.v) < 2));
    const own = cells.filter((c) => c.rows.length > 1 || level(c.rows[0]) || Math.abs(c.rows[0].v - c.rows[0].s * 0.35 - (y0 + y1) / 2) > c.rows[0].s * 0.4);
    const lines = clusters(own.flatMap((c) => c.rows.map((row, i) => ({ c, row, above: c.rows[i - 1] as Row | undefined }))), (l) => l.row.v, 2.5);
    const figure = (r: Row) => r.words.every((w) => VALUE.test(w.t));
    // One name over several lines is one row, however many numbers stand under one another beside it.
    const name = own[0]?.rows ?? [];
    if (name.length > 1 && name.slice(1).every((r, i) => !figure(r) && !hasRoom(name[i], r, own[0].x1 - own[0].x0) && !BULLET.test(r.words[0].t))) return [];
    // A line goes with the one above when a cell runs on in it. Two numbers in one column are two rows.
    const runsOn = (l: (typeof lines)[number]) => {
      const pairs = l.flatMap(({ c, row, above }) => (above ? [{ c, row, above }] : []));
      const cut = pairs.find((p) => isCut(p.above, p.row.words[0], isFull(p.above, p.row, p.c)));
      const both = pairs.some((p) => figure(p.row) && figure(p.above)) || (l.some((p) => figure(p.row)) && pairs.some((p) => lines.some((o) => o.some((q) => q.row === p.above) && o.some((q) => figure(q.row)))));
      return cut ?? (both ? undefined : pairs.find((p) => !hasRoom(p.above, p.row, p.c.x1 - p.c.x0) && !BULLET.test(p.row.words[0].t)));
    };
    const whole = new Map(lines.map((l) => [rowFrom(l.flatMap((p) => p.row.words)), l]));
    const pieces = nameLines([...whole.keys()], (r) => whole.get(r)!.every((p) => p.c === own[0]));
    const groups: (typeof lines)[number][] = [];
    for (const [row, l] of whole) {
      if (pieces.has(row)) continue;
      const above = runsOn(l)?.above;
      const from = above ? groups.findIndex((g) => g.some((p) => p.row === above)) : -1;
      groups.push([...(from < 0 ? [] : groups.splice(from).flat()), ...l]);
    }
    for (const [piece, row] of pieces) groups.find((g) => g.includes(whole.get(row)![0]))!.push(...whole.get(piece)!);
    const named = groups.filter((g) => g.some((p) => p.c === own[0] && !figure(p.row)));
    const counted = named.filter((g) => g.some((p) => figure(p.row))).length;
    // Without numbers it takes a table that has nothing but this strip and its heads, no cell that runs on, and more air between the lines than a cell has.
    const listed = rows <= 3 && middle(lines.slice(1).map((l, i) => (l[0].row.v - lines[i][0].row.v) / l[0].row.s)) > 1.9 && y1 - y0 > (ys[rows] - ys[0]) * 0.5 && lines.length === groups.length && named.filter((g) => g.length > 1).length > groups.length * 0.7;
    if (named.length < Math.max(3, groups.length * 0.7) || (counted < 2 && !listed)) return [];
    return groups.slice(1).flatMap((g, i) => {
      const at = (Math.max(...groups[i].map((p) => p.row.v + p.row.s * 0.2)) + Math.min(...g.map((p) => p.row.v - p.row.s * 0.8))) / 2;
      return own.map((c) => ({ at, a: c.x0, b: c.x1 }));
    });
  });
}
/** A number, or what stands for one, as cells hold it. */
const VALUE = /^(?:[(₩$€¥△▲▽▼+−–-]*\d[\d.,]*(?:%p?|[-)원명건곳개배])*|[-–−])$/;

function gridText(xs: number[], ys: number[], hs: Rule[], vs: Rule[], words: Word[], whole: Whole): string | null {
  const cells = cellsIn(xs, ys, hs, vs, words);
  if (!isTable(cells)) return null;
  const { cols, rows, root, held, span } = cells;
  const said = new Map<number, string>();
  for (const [cell, list] of held) said.set(cell, cellText(list, span(cell), whole));
  const grid = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => ({ cell: root(r * cols + c), text: said.get(root(r * cols + c)) ?? "" })));
  // A short line somewhere in a table parts no row.
  return merged(grid.filter((row, r) => !r || row.some((x, c) => x.cell !== grid[r - 1][c].cell)));
}

/** Written downwards, letter under letter, in a cell with no room for another beside it. */
const isUpright = (rows: Row[], width: number) =>
  rows.length > 1 && rows.every((r) => r.words.length === 1 && r.words[0].t.length <= 2 && HANGUL.test(r.words[0].t)) && (rows.every((r) => r.words[0].t.length === 1) || !hasRoom(rows[0], rows[1], width));

/** The next word would have had room on the line above: that line ended on purpose. */
const hasRoom = (above: Row, row: Row, across: number) => across - (above.x1 - above.x0) - above.s * 0.9 > width(row.words[0]) + above.s * 0.3;

/** Whether not one more digit had room in a line of a cell. What two numbers set under one another look like, nobody can tell apart from it. */
const isFull = (above: Row, row: Row, cell: { x0: number; x1: number }) => /\d-\d+-\d{1,3}$|[\d,]-\d+$|\d,\d{3},$/.test(above.words.at(-1)!.t) && cell.x1 - above.x1 - Math.min(above.x0 - cell.x0, cell.x1 - above.x1, above.s * 1.2) < above.s * digitOf(row.words[0]);

/** A number as it stands on a bar: "62", "4.1점", "1.2억", but not "3월" or "2분기". */
const ON_BAR = /^[^\p{L}\d]*\d[\d.,]*(?:%p?|(?!년|월|일$|분기|주$|차$|호$|Q)\p{L}{1,3})?$/u;

/**
 * Charts whose bars or points carry their numbers. The names stand on one line, and over the middle of each name stands
 * its number, one higher than the other. Where that does not hold for all of them, nobody can tell from the letters
 * which number belongs to which name (`loose`).
 */
function chartsIn(words: Word[]): { charts: Grid[]; loose: boolean } {
  const charts: Grid[] = [];
  const taken = new Set<Word>();
  let loose = false;
  const rows = rowsOf(words).map(rowFrom);
  for (const [i, row] of rows.entries())
    for (const names of namesIn(row)) {
      const over = (w: Word) => names.findIndex((n) => Math.abs(mid(w) - mid(n)) < w.s * 0.5);
      const [x0, x1] = [names[0].x0 - row.s, names.at(-1)!.x1 + row.s];
      // Upwards, as long as there is nothing but numbers.
      const numbers: Word[] = [];
      let [level, named, filled] = [0, 0, 0];
      for (const r of rows.slice(0, i).reverse()) {
        const own = r.words.filter((w) => w.x1 > x0 && w.x0 < x1);
        if (!own.every((w, k) => ON_BAR.test(w.t) && !taken.has(w) && (!k || w.x0 - own[k - 1].x1 > w.s * 0.5))) break;
        numbers.push(...own);
        if (!own.length) continue;
        level++;
        if (r.words.some((w) => w.x1 <= x0 && /\p{L}/u.test(w.t))) named++;
        if (own.length >= names.length * 0.6) filled++;
      }
      // Rows with a name at the left, or a number in most columns, are the table above, and these the heads of the next.
      if (named === level || filled > 1) continue;
      for (const w of scaleIn(numbers)) numbers.splice(numbers.indexOf(w), 1);
      const heights = clusters(numbers, (w) => w.v, 1.5).length;
      const pairs = names.map((_, n) => numbers.filter((w) => over(w) === n));
      if (heights > 1 && pairs.every((p) => p.length === 1) && numbers.length <= names.length * 1.2) {
        const all = [...pairs.flat(), ...row.words.filter((w) => w.x0 > x0 && w.x1 < x1)];
        all.forEach((w) => taken.add(w));
        const box = { x0: Math.min(...all.map((w) => w.x0)), x1: Math.max(...all.map((w) => w.x1)), y0: Math.min(...all.map((w) => w.v - w.s * 0.8)), y1: row.v + row.s * 0.2 };
        charts.push({ box, words: all, text: table([names.map((n) => n.t), pairs.map(([w]) => w.t)]) });
      } else if (heights > 2 && numbers.length >= names.length) loose = true;
    }
  return { charts, loose };
}

/** The numbers beside a chart that tell its scale: one under the other, all at the same distance. */
function scaleIn(numbers: Word[]): Word[] {
  return [(w: Word) => w.x0, (w: Word) => w.x1].flatMap((edge) => clusters(numbers, edge, 1.5)).filter((list) => {
    const steps = list.map((w) => w.v).sort((a, b) => a - b).map((v, i, all) => v - all[i - 1]).slice(1);
    return list.length > 3 && Math.max(...steps) - Math.min(...steps) < 1.5;
  }).flat().filter((w, i, all) => all.indexOf(w) === i);
}

/** Names that may stand under a chart: at least three on one line, at about the same distance. Numbers are names only when they count on, like years. */
function namesIn(row: Row): Word[][] {
  const names: Word[] = [];
  for (const w of row.words) {
    const last = names.at(-1);
    if (last && w.x0 - last.x1 < w.s * 0.5) names.splice(-1, 1, { ...last, t: `${last.t} ${w.t}`, x1: w.x1 });
    else names.push(w);
  }
  const runs: Word[][] = [[]];
  for (const [i, n] of names.entries()) {
    const [last, before] = [names[i - 1], names[i - 2]];
    const change = last && before && runs.at(-1)!.length > 1 ? (mid(n) - mid(last)) / (mid(last) - mid(before)) : 1;
    if (change < 0.8) runs.push([runs.at(-1)!.pop()!]); // the last one was the first of these
    if (change > 1.2) runs.push([]);
    runs.at(-1)!.push(n);
  }
  const counting = (run: Word[]) => run.every((n, i) => /^\d+$/.test(n.t) && (i < 2 || +n.t - +run[i - 1].t === +run[1].t - +run[0].t)) && +run[1].t > +run[0].t;
  return runs.filter((run) => run.length > 2 && run.slice(1).every((n, i) => n.x0 - run[i].x1 > n.s * 0.7) && (run.every((n) => !VALUE.test(n.t)) || counting(run)));
}

/** The lines of a cell. One that would have had room on the line before it was meant to stand alone. */
function cellText(words: Word[], cell: { x0: number; x1: number }, whole: Whole): string {
  const rows = rowsOf(words).map(rowFrom);
  if (isUpright(rows, cell.x1 - cell.x0)) return rows.map((r) => r.words[0].t).join("");
  let text = lineText(rows[0].words);
  for (let i = 1; i < rows.length; i++) {
    const [above, row] = [rows[i - 1], rows[i]];
    const full = isFull(above, row, cell);
    const alone = (hasRoom(above, row, cell.x1 - cell.x0) || BULLET.test(row.words[0].t)) && !isCut(above, row.words[0], full);
    text = alone ? `${text}<br>${lineText(row.words)}` : glue(text, above, row, whole, 0, full);
  }
  return text;
}

/** The dots that lead the eye to a page number. */
const LEADER = /(?:\s?[.·․…]){4,}/;
const lineText = (words: Word[]) => words.map((w) => w.t).join(" ").replace(new RegExp(LEADER, "g"), " …");

// ---- lines into paragraphs -------------------------------------------------------------------------------------

const BULLET = /^(?:[•◦▪▫■□○●◆◇▶▷►※☞✓✔☑➢➤‣∙·ㆍ․*]|[-–—](?!\d)|\(?\d{1,2}[.)](?!\d)|\(?[가나다라마바사아자차카타파하][.)]|[①-⑳㉠-㉭]|[A-Za-z][.)]|\(?[ivx]{1,4}\)|제\d+[조장절항])/;
const DOT = /^[•◦▪▫■□○●◆◇▶▷►➢➤‣∙·ㆍ․*–—-]\s*/;
/** Particles and endings that never begin a word: the word before was cut by the end of the line. */
const TAIL = /^(?:(?:다|을|를|은|는|의|와|과|에서|에게|으로|부터|까지|에는|에도|으로는|에서는|로부터|합니다|됩니다|하였다|되었다|했다|됐다|한다|된다)(?:[.,)]|$)|습니|입니다|었|았|였|겠|렇|러한|루어|려고|므로|면서|졌|렸)/;
/** What a word that stands complete ends in, more often than not. */
const ENDING = /..*(?:[은는을를의에와과로도고며면서게한된할될인등및다던]|까지|부터|보다|처럼|마다|하여)$|..[이가]$/;

/** One number: with commas at every thousand, or in parts, like a date or an account. */
const ONE_NUMBER = /^(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.-]\d+)*)$/;

/**
 * Whether the end of a line cut a number in two: "12,3" and "45,678". One half that is no number by itself is proof.
 * Where both are ("20" and "26"), the line must have been too full for one more digit (`full`), and the two must not
 * look like two of a list: "740, 750," and "760", or a telephone number under another.
 */
function isCut(above: Row, b: Word, full: boolean): boolean {
  const a = above.words.at(-1)!;
  const [head, tail] = [a.t.match(/(?<![\p{Script=Latin}\d.,^-])(?:\d[\d.,-]*)?\d[.,]?$/u)?.[0], b.t.match(/^-?\d(?:[\d.,-]*\d)?/)?.[0]];
  if (a.open || !head || !tail || !ONE_NUMBER.test(head + tail)) return false;
  if (tail[0] === "-") return /\d-\d+$/.test(head); // "02-1234" and "-5678", but not "12" and "-5"
  if (!/[.,]$/.test(head) && !ONE_NUMBER.test(head)) return true;
  // "2026. 11. 3." and "2025 2026" are written with a space.
  if (/\.$/.test(head) && (/^\d{4}\.$/.test(head) || /^\d+\.$/.test(above.words.at(-2)?.t ?? "") || /^\d+\./.test(b.t))) return false;
  if (/^(?:19|20)\d\d$/.test(head) && /^(?:19|20)\d\d(?!\d)/.test(tail)) return false;
  if ([a, above.words.at(-2)].every((w) => /^\d[\d.,-]*$/.test(w?.t ?? "")) || (/,$/.test(head) && /^\d{3},$/.test(b.t))) return false;
  const parts = (n: string) => n.split("-").length;
  return full && (parts(head) === 1 || parts(head) !== parts(tail));
}

/** The room a line left at its end, in em. A line stretched to the margin has it between its words. */
function roomIn(row: Row, right: number): number | null {
  const gaps = row.words.slice(1).map((w, i) => (row.words[i].space === undefined ? NaN : w.x0 - row.words[i].x1 - row.words[i].space! * row.s));
  const room = (right - row.x1 + gaps.reduce((sum, g) => sum + g, 0)) / row.s;
  return Number.isNaN(room) ? null : room;
}
/** What a digit takes at most, in em. A comma or a percent sign after it never begins a line, so the digit needs room for both. */
const digitOf = (w: Word) => 0.64 + (/^\d[.,]/.test(w.t) ? 0.3 : /^\d%/.test(w.t) ? 0.9 : 0);

/** Whether a line had no room for the digit that the next begins with. A short line does not show how wide the lines are. */
function isFilled(a: Row, next: Row, right: number): boolean | null {
  const room = a.words.length > 3 || a.x1 - a.x0 > a.s * 15 ? roomIn(a, right) : Infinity;
  return room === null ? null : room < digitOf(next.words[0]);
}

/** A number that the end of a page cut in two is told on the first of the two pages. */
function mendAcross(pages: Frame[][]) {
  const isProse = (r: Row) => r.words.map((w) => w.t).join("").replace(/[^\p{L}]/gu, "").length > 8 && r.words.every((w, i) => !i || w.x0 - r.words[i - 1].x1 < w.s);
  for (const [i, [frame]] of pages.entries()) {
    const other = pages[i + 1]?.[0];
    if (!frame || !other) continue;
    const [last, first] = [rowsOf(frame.words).map(rowFrom).at(-1), rowsOf(other.words).map(rowFrom)[0]];
    if (!last || !first || Math.abs(last.s - first.s) > 0.1 || !isProse(last) || !isProse(first)) continue;
    const right = Math.max(...frame.words.filter((w) => Math.abs(w.s - last.s) < 0.1).map((w) => w.x1));
    const [a, b] = [last.words.at(-1)!, first.words[0]];
    if (BULLET.test(b.t) || LEADER.test(a.t) || !isCut(last, b, isFilled(last, first, right) ?? false)) continue;
    const rest = b.t.match(/^-?\d(?:[\d.,-]*\d)?%?/)![0];
    a.t += rest;
    b.t = b.t.slice(rest.length);
    if (!b.t) other.words = other.words.filter((w) => w !== b);
  }
}

/** What belongs between the last word of a line and the first of the next. `room`: how much space the line left, in em. */
function seam(a: Word, b: Word, whole: Whole, room: number): string {
  const [end, start] = [a.t.at(-1)!, b.t[0]];
  if (a.open || /[.,:;?!…]/.test(end)) return " ";
  if (/[([{「『“‘<《〈]/.test(end) || /^[)\]}」』”’>》〉.,:;?!%]/.test(start)) return "";
  if (!WIDE.test(end) && !WIDE.test(start)) return /[\p{L}\d][~/-]$/u.test(a.t) ? "" : " ";
  if (!HANGUL.test(end) && !HANGUL.test(start) && WIDE.test(end) && WIDE.test(start)) return "";
  if (/\d$/.test(a.t) && /^(?:[년월일시분초개명원곳건번배회차대층쪽장호세살도억만천백조위점권편줄칸짜대팀]|퍼센트|킬로|미터|달러|가구|시간|주일)/.test(b.t)) return "";
  if (whole.open) return "";
  const [head, tail] = [bare(a.t), bare(b.t)];
  if (whole.known.has(bare(a.t + b.t)) || TAIL.test(b.t)) return "";
  if (!whole.split || room > 1.1) return " ";
  if (!HANGUL.test(end) || !HANGUL.test(start)) return HANGUL.test(end) ? " " : "";
  return ENDING.test(head) || (head === "수" && /^[있없]/.test(tail)) || (whole.known.has(head) && (head.length > 1 || whole.known.has(tail))) ? " " : "";
}

function glue(text: string, above: Row, row: Row, whole: Whole, room = 0, full = false): string {
  const [a, b] = [above.words.at(-1)!, row.words[0]];
  const next = lineText(row.words);
  if (isCut(above, b, full)) return text + next;
  if (/\p{L}[-\u00ad\u2010]$/u.test(a.t) && /^\p{Ll}/u.test(b.t)) {
    const [head, tail] = [a.t.slice(0, -1), b.t];
    const kept = whole.known.has(bare(`${head}-${tail}`)) && !whole.known.has(bare(head + tail));
    return (kept ? text.replace(/[\u00ad\u2010]$/, "-") : text.slice(0, -1)) + next;
  }
  if (/[-–]$/.test(a.t) && /^\d/.test(b.t)) return text + next;
  return text + seam(a, b, whole, room) + next;
}

const width = (w: Word) => w.x1 - w.x0;

const FIGURE = /^[(₩$€+−–-]*\d[\d.,]*[%)]*$/;

/** The cells of a line: words with a wide gap between them do not belong to one sentence, and two numbers seldom do. */
function cellsOf(row: Row): Word[][] {
  const cells: Word[][] = [[row.words[0]]];
  for (let i = 1; i < row.words.length; i++) {
    const [a, b] = [row.words[i - 1], row.words[i]];
    const mark = i === 1 && BULLET.test(a.t) && a.t.length < 5;
    const led = /^[.·․…]+$/.test(a.t) || LEADER.test(a.t);
    const figures = FIGURE.test(a.t) && FIGURE.test(b.t);
    if (b.x0 - a.x1 > Math.max(a.s, b.s) * (mark || led ? 4 : figures ? 0.7 : 1.6)) cells.push([b]);
    else cells.at(-1)!.push(b);
  }
  return cells;
}

function flow(rows: Row[], rules: Rule[], whole: Whole): string[] {
  const out: string[] = [];
  const cells = rows.map(cellsOf);
  const pitch = (i: number) => (rows[i].v - rows[i - 1].v) / Math.max(rows[i].s, rows[i - 1].s);
  let i = 0;
  let prose: Row[] = [];
  const say = () => (out.push(...paragraphs(prose, whole)), (prose = []));
  while (i < rows.length) {
    if (cells[i].length < 2) {
      prose.push(rows[i++]);
      continue;
    }
    // A table goes on while lines have cells. A line of one cell between two of them is a cell that ran over, and so
    // is one that begins where a cell of the table does, or that stands between two lines as wide as the table.
    const start = i;
    let end = i + 1;
    let usual = cells[end]?.length === cells[i].length ? 2.2 : 1.7;
    const near = (k: number) => k < rows.length && pitch(k) < usual * 1.6;
    const ranOver = (k: number) => {
      const r = rows[k];
      if (rows.slice(start, k).some(({ words }) => words.some((w, n) => n > 0 && w.x0 - words[n - 1].x1 > r.s * 0.8 && Math.abs(w.x0 - r.x0) < r.s * 0.3))) return true;
      const below = rules.find((l) => l.at > r.v && l.a < r.x0 + 3 && l.b > r.x1 - 3 && l.b - l.a > (r.x1 - r.x0) * 2);
      return !!below && rules.filter((l) => l.at > rows[start].v && Math.abs(l.a - below.a) + Math.abs(l.b - below.b) < 6).length > 1;
    };
    // Large figures under a table of small ones are no part of it.
    const alike = (k: number) => {
      const sizes = rows.slice(start, k).map((r) => r.s);
      const [least, most] = [Math.min(...sizes), Math.max(...sizes)];
      return k - start < 2 || most > least * 1.2 || (rows[k].s < most * 1.35 && rows[k].s > least / 1.35);
    };
    // A name may take several lines, above and below the numbers of its row.
    const second = Math.min(...cells.slice(start, start + 6).filter((c) => c.length > 1).map((c) => c[1][0].x0));
    const wraps = (k: number) => {
      const next = cells.findIndex((c, n) => n > k && c.length > 1);
      const until = next < 0 || next - k > 6 ? k + 1 : next;
      return k < rows.length && rows.slice(k, until).every((r, n) => cells[k + n].length === 1 && Math.abs(r.x0 - rows[start].x0) < r.s * 0.4 && r.x1 < second - r.s * 0.3 && !BULLET.test(r.words[0].t)) && nameLines(rows.slice(start, until + 1), (_, n) => cells[start + n].length < 2).has(rows[k]);
    };
    while (((near(end) && alike(end)) || wraps(end)) && (cells[end].length > 1 || wraps(end) || (pitch(end) < 2.2 && near(end + 1) && cells[end + 1].length > 1 && pitch(end + 1) < 2.2) || ranOver(end))) usual = Math.max(end === i + 1 ? 1.7 : usual, pitch(end++));
    let from = i;
    // The first line of a cell that runs over may stand above the rest of its row.
    while (end - i > 1 && from > 0 && prose.length && pitch(from) < 1.6 && rules.some((r) => r.at < rows[from - 1].v - rows[from - 1].s * 0.6 && r.at > rows[from - 1].v - rows[from - 1].s * 2.4 && r.b - r.a > 100) && ruledBelow(rows[from - 1], rows[from], rules)) (from--, prose.pop());
    if (from === i && end - i > 2 && prose.length && pitch(i) < 2.6 && areHeads(rows[i - 1], rows.slice(i, end))) (from--, prose.pop());
    say();
    if (end - from > 1) out.push(looseTable(rows.slice(from, end), rules, whole));
    else {
      // A name, and what is said about it: the lines below that begin where the saying began belong to it.
      const [names, first] = [cells[i].slice(0, -1), rowFrom(cells[i].at(-1)!)];
      const block = [first];
      while (end < rows.length && cells[end].length === 1 && pitch(end) < 1.8 && Math.abs(rows[end].x0 - first.x0) < first.s * 0.6 && Math.abs(rows[end].s - first.s) < 1 && !BULLET.test(rows[end].words[0].t)) block.push(rows[end++]);
      const right = Math.max(...block.map((r) => r.x1));
      out.push([...names.map(lineText), block.slice(1).reduce((t, r, k) => glue(t, block[k], r, whole, (right - block[k].x1) / r.s), lineText(first.words))].join(" | "));
    }
    i = end;
  }
  say();
  return out.filter(Boolean);
}
const ruledBelow = (a: Row, b: Row, rules: Rule[]) => !rules.some((r) => r.at > a.v + 1 && r.at < b.v - b.s * 0.7 && r.a < b.x0 + 5 && r.b > b.x0 + 20);

/**
 * Where in the strip between two columns one ends. A heading may stand in the strip, at the left of its column while the
 * numbers under it stand at the right. So the first stretch that the fewest lines enter counts, if words can part there.
 */
function firstClear(busy: number[], from: number, to: number, em: number): number {
  const least = Math.min(...busy.slice(from, to));
  let widest = [from, from];
  let start = from;
  for (let x = from; x <= to; x++) {
    if (x < to && busy[x] === least) continue;
    if (x - start > widest[1] - widest[0]) widest = [start, x];
    if (x - start > em * 0.55) break;
    start = x + 1;
  }
  return (widest[0] + widest[1]) / 2;
}

/**
 * Where the columns end by the first line of a table: all cells under a heading begin no further left than it does and
 * end before the next one, or the same seen from the right. Null when some cell does not keep to that.
 */
function underHeads(rows: Row[], em: number): number[] | null {
  const [heads, ...others] = rows.map(cellsOf).map((cells) => cells.map(rowFrom));
  if (heads.length < 3 || others.some((r) => r.length > heads.length)) return null;
  const left = heads.slice(1).map((h) => h.x0 - em * 0.2);
  const right = heads.slice(0, -1).map((h) => h.x1 + em * 0.2);
  return [left, right].find((cuts) => others.every((cells) => {
    const own = cells.map((c) => cuts.filter((x) => x < c.x0 + em * 0.1).length);
    return cells.every((c, i) => (own[i] === cuts.length || c.x1 < cuts[own[i]] + em * 0.1) && own[i] !== own[i - 1]);
  })) ?? null;
}

/**
 * Lines that hold only a piece of a name, each with the line of numbers it belongs to. It is much closer to that line
 * than two rows are to one another; a heading between the rows is as far from both.
 */
function nameLines(rows: Row[], alone: (r: Row, i: number) => boolean): Map<Row, Row> {
  const out = new Map<Row, Row>();
  const full = rows.flatMap((r, i) => (alone(r, i) && !r.words.every((w) => VALUE.test(w.t)) ? [] : [i]));
  const counted = (i: number) => rows[i].words.filter((w) => VALUE.test(w.t)).length > 0;
  const step = Math.min(...full.slice(1).map((i, n) => rows[i].v - rows[full[n]].v));
  if (full.length < 2) return out;
  for (const [n, i] of [-1, ...full].entries()) {
    const next = full[n] ?? rows.length;
    const gaps = rows.slice(i + 1, next + 1).map((r, k) => (i + k < 0 ? Infinity : r.v - rows[i + k].v));
    if (next === rows.length) gaps.push(Infinity);
    // The widest gap parts what belongs to the row above from what belongs to the row below.
    const widest = Math.max(...gaps);
    const near = (g: number) => g < Math.min(step, widest) * 0.85;
    for (let k = i + 1; k < next && i >= 0 && near(gaps[k - i - 1]) && counted(i); k++) out.set(rows[k], rows[i]);
    for (let k = next - 1; k > i && next < rows.length && near(gaps[k - i]) && counted(next); k--) out.set(rows[k], rows[next]);
  }
  return out;
}

/** Numbers of any length that end at the same place in most lines are a column, however close the next one begins. */
function numberEnds(rows: Row[], em: number): { a: number; b: number }[] {
  const ends = rows.flatMap((r) => r.words.slice(0, -1).flatMap((w, i) => (VALUE.test(w.t) && !/[.,]$/.test(w.t) && /^[^\p{L}(]*\d/u.test(r.words[i + 1].t) ? [{ w, next: r.words[i + 1] }] : [])));
  return clusters(ends, (e) => e.w.x1, em * 0.12).flatMap((same) => {
    const [a, b] = [Math.max(...same.map((e) => e.w.x1)), Math.min(...same.map((e) => e.next.x0))];
    const starts = same.map((e) => e.w.x0);
    const over = rows.filter((r) => r.words.some((w) => w.x0 < a - em * 0.3 && w.x1 > b + em * 0.3)).length;
    return same.length >= Math.max(3, rows.length * 0.6) && Math.max(...starts) - Math.min(...starts) > em * 0.4 && b > a && over <= rows.length * 0.15 ? [{ a, b }] : [];
  });
}

/** Where the columns of a table without lines down end: in the strips that no line of writing enters. */
function columnEnds(rows: Row[]): number[] {
  const em = middle(rows.map((r) => r.s));
  const [x0, x1] = [Math.min(...rows.map((r) => r.x0)), Math.max(...rows.map((r) => r.x1))];
  if (!(x1 > x0)) return [];
  const busy = new Array(Math.ceil(x1 - x0) + 2).fill(0);
  for (const r of rows) {
    const own = new Set<number>();
    r.words.forEach((w, k) => {
      const next = r.words[k + 1];
      const to = next && next.x0 - w.x1 < em * 0.6 ? next.x0 : w.x1;
      for (let x = Math.floor(w.x0 - x0); x <= Math.ceil(to - x0); x++) own.add(x);
    });
    for (const x of own) busy[x]++;
  }
  // One heading may lie over several columns.
  const full = rows.filter((r) => cellsOf(r).length > 1).length; // the rest are pieces of a cell
  const spare = full > 3 ? Math.max(1, Math.floor(full * 0.15)) : 0;
  const need = em * (full > 2 ? 0.55 : 1.2);
  const cuts: number[] = [];
  let start = -1;
  busy.forEach((n, x) => {
    if (n <= spare) start = start < 0 ? x : start;
    else {
      if (start > 0 && x - start >= need) cuts.push(x0 + firstClear(busy, start, x, em));
      start = -1;
    }
  });
  const heads = full < 5 ? underHeads(rows, em) : null; // too few lines to show the strips
  if (heads) return heads;
  for (const { a, b } of numberEnds(rows, em)) if (!cuts.some((c) => c > a - em * 0.1 && c < b + em * 0.1)) cuts.push((a + b) / 2);
  return cuts.sort((a, b) => a - b);
}

/** The heads of narrow columns stand so close that they look like a sentence, but each stands over its own column. */
function areHeads(row: Row, rows: Row[]): boolean {
  const cuts = columnEnds(rows);
  const own = Map.groupBy(rows.flatMap((r) => r.words), (w) => cuts.filter((c) => c < mid(w)).length);
  const over = row.words.map((w) => cuts.filter((c) => c < mid(w)).length);
  const above = (w: Word, i: number) => {
    const col = own.get(over[i]) ?? [];
    const [x0, x1] = [Math.min(...col.map((q) => q.x0)), Math.max(...col.map((q) => q.x1))];
    return Math.min(Math.abs(w.x0 - x0), Math.abs(w.x1 - x1), Math.abs(mid(w) - (x0 + x1) / 2)) < w.s * 0.4;
  };
  return cuts.length > 2 && new Set(over).size === over.length && over.length > cuts.length * 0.7 && row.words.filter(above).length > over.length * 0.8;
}

/** The first line of numbers begins a row of its own, though no line parts it from the heads. */
function isHeadOver(head: { cells: Word[][] }[], line: { cells: Word[][] }): boolean {
  const figure = (cell: Word[]) => cell.length > 0 && cell.every((w) => VALUE.test(w.t) && !/^(?:19|20)\d\d$/.test(w.t));
  const under = line.cells.map((cell, c) => figure(cell) && head.some((l) => l.cells[c].length) && !head.some((l) => figure(l.cells[c])));
  return under.filter(Boolean).length > (line.cells[0].length ? 0 : 1) && !head.some((l) => l.cells.some(figure));
}

/** A table without lines down. */
function looseTable(rows: Row[], rules: Rule[], whole: Whole): string {
  const em = middle(rows.map((r) => r.s));
  const [x0, x1] = [Math.min(...rows.map((r) => r.x0)), Math.max(...rows.map((r) => r.x1))];
  const cuts = columnEnds(rows);
  const column = (w: Word) => cuts.filter((c) => c < Math.min(mid(w), w.x0 + em * 2)).length;
  const all = rows.map((r) => {
    const cells: Word[][] = Array.from({ length: cuts.length + 1 }, () => []);
    for (const w of r.words) cells[column(w)].push(w);
    return { row: r, cells };
  });
  const pieces = nameLines(rows, (_, i) => all[i].cells.every((c, n) => !c.length === n > 0));
  const lines = all.filter((l) => !pieces.has(l.row));
  const ruled = (a: Row, b: Row) => rules.some((r) => r.at > a.v && r.at < b.v - b.s * 0.55 && r.a < x0 + (x1 - x0) * 0.4 && r.b > x0 + (x1 - x0) * 0.6);
  type Line = (typeof lines)[number];
  const filled = (l: Line) => l.cells.filter((c) => c.length).length;
  const rich = (l: Line) => filled(l) > Math.max(1, (cuts.length + 1) / 2);
  const main = lines.filter(rich);
  const banded = main.filter((l, k) => k > 0 && ruled(main[k - 1].row, l.row)).length >= Math.max(1, (main.length - 1) * 0.5);
  const groups: Line[][] = [];
  let ahead: Line[] = [];
  for (const [k, l] of lines.entries()) {
    const last = groups.at(-1);
    const above = lines[k - 1];
    // A cell that ran over stands above and below the middle of its row, or only below. The widest gap parts the rows.
    if (!banded && last && !ahead.length && !l.cells[0].length && filled(l) === 1) {
      const next = lines.findIndex((q, n) => n > k && (q.cells[0].length > 0 || filled(q) > 1));
      const run = lines.slice(k - 1, next < 0 ? undefined : next + 1);
      const gaps = run.slice(1).map((q, n) => q.row.v - run[n].row.v);
      ahead = next < 0 ? [] : run.slice(gaps.findLastIndex((g) => g > Math.max(...gaps) - em * 0.1) + 1, -1);
      if (!ahead.includes(l)) {
        last.push(l);
        continue;
      }
    }
    if (ahead.includes(l)) {
      if (ahead[0] === l) groups.push([l]);
      else last!.push(l);
      continue;
    }
    // Between two lines of the table, whatever stands there is one row, however many lines a cell takes.
    const one = above && !ruled(above.row, l.row) && (banded ? [...last!, l].filter((q) => q.cells[0].length).length < 2 || filled(l) < 2 || !rich(l) || !last!.some(rich) : ahead.length > 0 || (!l.cells[0].length && filled(l) < Math.max(2, cuts.length) && (l.row.v - above.row.v) / em < 1.7));
    if (one && k && !(groups.length === 1 && isHeadOver(last!, l))) last!.push(l);
    else groups.push([l]);
    ahead = [];
  }
  for (const l of all) {
    const own = pieces.get(l.row);
    if (own) groups.find((g) => g.some((q) => q.row === own))!.push(l);
  }
  for (const g of groups) g.sort((a, b) => a.row.v - b.row.v);
  const said = groups.map((g) => g[0].cells.map((_, c) => {
    const parts = g.flatMap((l) => (l.cells[c].length ? [rowFrom(l.cells[c])] : []));
    return parts.slice(1).reduce((text, row, k) => glue(text, parts[k], row, whole), parts[0] ? lineText(parts[0].words) : "");
  }));
  // In a short table a heading at the left and the numbers at the right of one column look like two columns.
  for (let c = cuts.length; c > 0; c--) {
    const [head, ...rest] = said.map((r) => [!!r[c - 1], !!r[c]]);
    if (head[0] !== head[1] && rest.some(([a, b]) => a || b) && rest.every(([a, b]) => (head[0] ? !a : !b))) for (const r of said) r.splice(c - 1, 2, r[c - 1] || r[c]);
  }
  return table(said);
}

function paragraphs(rows: Row[], whole: Whole): string[] {
  if (!rows.length) return [];
  const pitches = rows.slice(1).map((r, i) => (r.v - rows[i].v) / Math.max(r.s, rows[i].s)).filter((p) => p > 0.8 && p < 2.6);
  const usual = pitches.length > 3 ? middle(pitches) : 1.7;
  const left = Math.min(...rows.map((r) => r.x0));
  const right = [...rows.map((r) => r.x1)].sort((a, b) => a - b)[Math.floor((rows.length - 1) * 0.95)];
  const bold = (r: Row) => r.words.every((w) => w.b);
  const isHead = (r: Row) => r.s > whole.body * 1.15;
  const blocks: Row[][] = [];
  for (const r of rows) {
    const block = blocks.at(-1);
    const above = block?.at(-1);
    if (!above || apart(above, r, block!)) blocks.push([r]);
    else block!.push(r);
  }
  return blocks.map((b, i) => say(b, blocks[i + 1]));

  function apart(a: Row, r: Row, block: Row[]): boolean {
    const gap = (r.v - a.v) / Math.max(a.s, r.s);
    if (Math.abs(a.s - r.s) > a.s * 0.12 || bold(a) !== bold(r) || gap > Math.max(1.3 * usual, 1.5) || gap < 0) return true;
    const spare = right - a.x1;
    // "가." and "다." number a list, but they also end sentences.
    const signed = BULLET.test(r.words[0].t) && (!/^[가-힣][.)]/.test(r.words[0].t) || spare > r.s * 2 || /[.!?:;)\]]$/.test(a.words.at(-1)!.t));
    if (signed || LEADER.test(a.words.map((w) => w.t).join(" "))) return true;
    if (isHead(r)) return gap > 1.75 || block.length > 3;
    // The next word had room, so the line ended on purpose. Where words break anywhere, a sentence that is not over goes on.
    if (spare > width(r.words[0]) + r.s * 0.4 && (spare > r.s * 4 || !HANGUL.test(a.words.at(-1)!.t.at(-1)!) || /[다요오음함됨임]$/.test(a.words.at(-1)!.t))) return true;
    const first = block[0];
    return r.x0 - left > r.s * 0.8 && Math.abs(a.x0 - left) < r.s * 0.4 && !BULLET.test(first.words[0].t);
  }
  function say(block: Row[], next?: Row[]): string {
    const text = block.slice(1).reduce((t, r, i) => {
      const a = block[i];
      const room = (right - a.x1) / a.s;
      if (a.words.length > 3 && HANGUL.test(a.words.at(-1)!.t.at(-1)!) && HANGUL.test(r.words[0].t[0])) whole.ends.push({ room, space: middle(a.words.slice(1).map((w, k) => (w.x0 - a.words[k].x1) / a.s)) });
      return glue(t, a, r, whole, room, isFilled(a, r, right) ?? whole.open);
    }, lineText(block[0].words)).trim();
    const words = text.replace(/[^\p{L}]/gu, "").length;
    if (isHead(block[0]) && words > 1 && text.length < 130 && !DOT.test(text)) {
      const ratio = block[0].s / whole.body;
      const mark = ratio >= 1.6 || (whole.heads.length === 1 && ratio >= 1.4) ? "#" : "##";
      return `${mark} ${text}`;
    }
    if (!whole.boldBody && bold(block[0]) && block.length < 3 && words > 1 && text.length < 60 && !/[.,:;다]$/.test(text) && next && !DOT.test(text)) return `### ${text}`;
    if (DOT.test(text)) return `${"  ".repeat(Math.min(3, Math.max(0, Math.round((block[0].x0 - left) / (block[0].s * 1.6)))))}- ${text.replace(DOT, "")}`;
    return text;
  }
}

// ---- pictures --------------------------------------------------------------------------------------------------

const CAPTION = /^[<[(「]?\s*(?:그림|사진|도표|자료|Fig(?:ure|\.)?|Photo|Image|Exhibit)\s*[\d.<\]):]*/i;

/**
 * Pictures that stand upright and alone. Logos that come back, backgrounds, and pictures cut into strips are left out.
 */
async function takePictures(page: Page, sheets: Sheet[], laid: Laid[], signal?: AbortSignal): Promise<Taken> {
  const until = Date.now() + PATIENCE.pictures;
  let lost = 0;
  const often = new Map<string, number>();
  for (const s of sheets) for (const id of new Set(s.shots.map((p) => `${p.id.replace(/^img_p\d+_/, "")}|${p.w}x${p.h}`))) often.set(id, (often.get(id) ?? 0) + 1);
  const out: Picture[] = [];
  for (const [i, s] of sheets.entries()) {
    const good = s.shots.filter((p) => p.id && p.up && p.x1 - p.x0 > 70 && p.y1 - p.y0 > 50 && p.w >= 160 && p.h >= 120 && (p.x1 - p.x0) * (p.y1 - p.y0) < s.w * s.h * 0.85);
    const strips = s.shots.filter((p) => s.shots.some((q) => q !== p && Math.abs(p.x0 - q.x0) < 1 && Math.abs(p.x1 - q.x1) < 1 && (Math.abs(p.y1 - q.y0) < 1.5 || Math.abs(q.y1 - p.y0) < 1.5)));
    for (const p of good) {
      if (strips.includes(p) || (p.id.startsWith("g_") && (often.get(`${p.id}|${p.w}x${p.h}`) ?? 0) > 2)) continue;
      const left = until - Date.now();
      // What was painted over a picture, perhaps to hide a part of it, has to stay on it.
      const taking = left > 0 && (p.under ? page.evaluate(photograph, [i + 1, p] as Aim) : page.evaluate(develop, [i + 1, p.id] as [number, string]));
      const image = taking && (await within(Math.min(left, 15_000), taking).catch(() => undefined));
      signal?.throwIfAborted();
      if (!image) {
        if (image !== null) lost++;
        continue;
      }
      if (out.length >= PICTURES) return { pictures: out, lost, over: true };
      const near = laid[i].rows.filter((r) => r.x1 > p.x0 && r.x0 < p.x1 && (Math.abs(r.y0 - p.y1) < 30 || Math.abs(p.y0 - r.y1) < 24));
      const caption = near.find((r) => CAPTION.test(r.t))?.t;
      out.push({ name: `${i + 1}쪽 그림 ${out.length + 1}`, bytes: Buffer.from(image.data, "base64"), ext: image.ext, w: image.w, h: image.h, about: `${i + 1}쪽.${caption ? ` ${caption}` : ""}`, on: { page: i + 1, box: [p.x0 / s.w, p.y0 / s.h, p.x1 / s.w, p.y1 / s.h] } });
    }
  }
  return { pictures: out, lost, over: false };
}
