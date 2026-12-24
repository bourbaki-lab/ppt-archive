import { contrast, hexOf, rgbOf } from "../color.ts";
import { chartName, parseChart } from "../chart/spec.ts";
import { DIAGRAM_NAMES, type DiagramType } from "../diagram/spec.ts";
import { DRAWS } from "../types.ts";
import { load } from "./picture.ts";
import { expandUse, realisePseudo } from "./prepare.ts";
import { titleOf } from "./sheet.ts";
import { color } from "./style.ts";

/**
 * Words on a ground: what recolouring has to keep readable. `dim` is what is left of the contrast of the two colours
 * where the words are see-through or the ground is shaded: 0.8 of it, say.
 */
export type Pair = { fg: string; bg: string; big: boolean; dim: number };
export type Audit = {
  label: string;
  title: string;
  words: string[];
  errors: string[];
  warnings: string[];
  pairs: Pair[];
  /** what it shows besides words: 표, 그림, or the name of a chart or a diagram */
  holds: string[];
  /** share of the slide each flat colour covers, words left out */
  areas: Areas;
};

type Words = { el: Element; node: Node; text: string; rects: DOMRect[]; size: number; bold: boolean };
const NEVER = "style,title,desc,script,.notes,.hud";
/** Lettering that belongs to a picture. A drawn chart is hidden from screen readers too, but people read it. */
const DECOR = "[data-decor],[aria-hidden=true]:not([data-chart-key],[data-diagram-key])";
const SMALLEST = 14.5;

/** Look one slide over. The pictures are data URLs: the slide without its words, as it is, and its words alone. */
export async function auditSlide(index: number, ground: string, shown?: string, ink?: string): Promise<Audit> {
  const scene = document.querySelectorAll<HTMLElement>(".deck > .scene")[index];
  // Words that CSS or <use> put on the slide are read like any others.
  const undo = realisePseudo(scene);
  expandUse(scene);
  const box = scene.getBoundingClientRect();
  const errors = new Set<string>();
  const warnings = new Set<string>();
  const unseen: string[] = [];
  const words = wordsOf(scene, unseen);
  for (const text of unseen) errors.add(`보이지 않는 글자(opacity 0) ${short(text)}`);
  const lines = words.filter((w) => !w.el.closest(DECOR) && !w.el.closest("[role=img] x-pseudo"));

  for (const w of lines) {
    const out = (b: DOMRect, slack: number) => w.rects.some((r) => r.left < b.left - slack || r.right > b.right + slack || r.top < b.top - slack || r.bottom > b.bottom + slack);
    if (out(box, 1.5)) errors.add(`화면 밖으로 나간 글자 ${short(w.text)}`);
    for (let p: Element | null = w.el; p && p !== scene; p = p.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(p);
      if (/hidden|clip/.test(overflowX + overflowY) && out(p.getBoundingClientRect(), 2)) {
        errors.add(`상자에 잘린 글자 ${short(w.text)}`);
        break;
      }
    }
    const over = spill(w, scene);
    if (over) errors.add(`칸을 ${Math.round(over)}px 넘친 글자 ${short(w.text)}`);
    if (w.size < SMALLEST) errors.add(`너무 작은 글자 ${w.size.toFixed(1)}px ${short(w.text)}`);
    else if (w.size < 17.5) warnings.add(`작은 글자 ${w.size.toFixed(1)}px ${short(w.text)}`);
  }
  for (const pair of overlaps(lines, scene)) errors.add("겹친 글자 " + pair);
  const lain = astride(lines, scene);
  for (const text of lain.table) errors.add(`표에 걸친 글자 ${text}: 표를 줄이거나 글을 옮기기`);
  for (const text of lain.box) errors.add(`상자 가장자리에 걸친 글자 ${text}`);

  const picture = await load(ground, box);
  if (shown && ink) {
    const [now, alone] = await Promise.all([load(shown, box), load(ink, box)]);
    const lid = document.head.appendChild(document.createElement("style"));
    lid.textContent = "*{pointer-events:auto!important}";
    for (const w of lines) {
      const at = covered(w, box, picture, now, alone);
      if (at) errors.add(`가려진 글자 ${short(w.text)}${above(w, at, scene)}`);
    }
    lid.remove();
  }
  const pairs = lines.flatMap((w) => {
    const seen = legible(w, scene, box, picture);
    if (!seen) return [];
    const need = seen.pair.big ? 3 : 4.5;
    if (seen.line < need) (seen.shadow ? warnings : errors).add(`글자가 바탕과 비슷함 ${seen.line.toFixed(1)}:1(${need} 이상) ${short(w.text)}`);
    else if (seen.worst < need * 0.6) warnings.add(`글자 일부가 바탕에 묻힘 ${short(w.text)}`);
    return [seen.pair];
  });

  undo();
  for (const el of scene.querySelectorAll("h1,h2,h3,p,li,td,th,blockquote")) if (endsAlone(el)) warnings.add(`마지막 줄이 한두 글자 ${short(el.textContent!)}`);
  for (const [text, from, to] of weightOnly(scene)) warnings.add(`굵기만 다른 강조 ${from}과 ${to}: 파워포인트에서는 똑같아 보임 ${short(text)}`);
  for (const el of scene.querySelectorAll<HTMLElement>("[data-chart]")) for (const m of chartTrouble(el)) warnings.add(m);
  for (const el of scene.querySelectorAll<HTMLElement>("[data-chart],[data-diagram]")) if (bare(el.dataset.chart ?? el.dataset.diagram!)) warnings.add(`그림의 큰 숫자에 쉼표가 없음: format을 #,##0"명"처럼 바꾸기`);
  if (scene.querySelector("[data-diagram]:not([aria-label])")) warnings.add("설명(aria-label)이 없는 인포그래픽");
  for (const el of scene.querySelectorAll("img")) if (sizeless(el, box)) errors.add(`크기를 정하지 않은 그림 ${short(el.alt)}: width와 height를 적기`);
  for (const el of scene.querySelectorAll("img:not([alt])")) warnings.add(`설명(alt)이 없는 그림 ${el.getAttribute("src")?.slice(0, 40)}`);
  const silent = [...scene.querySelectorAll("svg:not(svg svg,[data-diagram-key])")].filter((s) => !s.closest("[aria-hidden=true],[aria-label]:not(.scene)") && !s.querySelector(":scope > title"));
  if (silent.length) warnings.add(`설명(aria-label)도 꾸밈 표시(aria-hidden)도 없는 그림 ${silent.length}개`);
  const title = scene.querySelector("h1,h2,h3")?.textContent?.trim().replace(/\s+/g, " ") ?? "";
  if (!titleOf(scene)) warnings.add("제목이 없음: h1~h3으로 적거나, 보이지 않게 할 장이면 aria-label에 적기");

  return { label: scene.getAttribute("aria-label") ?? "", title, words: words.map((w) => w.text.trim().replace(/\s+/g, " ")), errors: [...errors], warnings: [...warnings], pairs, holds: holdsOf(scene, box), areas: areasOf(picture) };
}

/** A picture as large as its file happens to be, spread over the slide. */
function sizeless(img: HTMLImageElement, box: DOMRect): boolean {
  const set = img.computedStyleMap();
  const r = img.getBoundingClientRect();
  return ["width", "height"].every((k) => String(set.get(k)) === "auto") && String(set.get("max-height")) === "none" && r.width * r.height > 0.3 * box.width * box.height && Math.abs(r.width / r.height / (img.naturalWidth / img.naturalHeight) - 1) < 0.02;
}

/** Small signs and plain decoration do not count: a slide that has only those is a slide of words. */
function holdsOf(scene: HTMLElement, box: DOMRect): string[] {
  const large = (el: Element) => {
    const r = el.getBoundingClientRect();
    const [w, h] = [Math.min(r.right, box.right) - Math.max(r.left, box.left), Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)];
    return w > 0 && h > 0 && w * h > 0.05 * box.width * box.height;
  };
  const any = (what: string, not = "") => [...scene.querySelectorAll(what)].some((el) => !(not && el.closest(not)) && large(el));
  const charts = [...scene.querySelectorAll<HTMLElement>("[data-chart]")].filter(large).map((el) => {
    try {
      return chartName(parseChart(el.dataset.chart!));
    } catch {
      return "차트";
    }
  });
  const diagrams = [...scene.querySelectorAll<HTMLElement>("[data-diagram]")].flatMap((el) => DIAGRAM_NAMES[el.dataset.diagram!.match(/"type"\s*:\s*"(\w+)"/)?.[1] as DiagramType] ?? []);
  const shows = [...new Set([...charts, ...diagrams, ...(any("table") ? ["표"] : []), ...(any("svg:not(svg svg),img,canvas,video", `${DRAWS},[aria-hidden=true]`) ? ["그림"] : [])])];
  // In a deck that came from PowerPoint a drawing is many shapes, each on its own.
  return shows.length || scene.querySelectorAll(".o>svg,.o>.b").length < 3 ? shows : ["도형"];
}

const short = (s: string) => `'${s.trim().replace(/\s+/g, " ").slice(0, 26)}'`;

export function wordsOf(scene: HTMLElement, unseen: string[] = []): Words[] {
  const list: Words[] = [];
  const walker = document.createTreeWalker(scene, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement!;
    if (!n.textContent!.trim() || el.closest(NEVER)) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    if (opacityOf(el, scene) < 0.02) {
      if (!el.closest(DECOR)) unseen.push(n.textContent!);
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) continue;
    const m = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
    list.push({ el, node: n, text: n.textContent!, rects, size: parseFloat(cs.fontSize) * (m ? Math.hypot(m.a, m.b) : 1), bold: +cs.fontWeight >= 700 });
  }
  return list;
}

function opacityOf(el: Element, scene: Element): number {
  let o = 1;
  for (let p: Element | null = el; p && p !== scene.parentElement; p = p.parentElement) o *= +getComputedStyle(p).opacity;
  return o;
}

/** How far an element is turned on the page, in radians. */
function turnOf(el: Element, scene: Element): number {
  if (el instanceof SVGGraphicsElement) {
    const m = el.getScreenCTM();
    return m ? Math.atan2(m.b, m.a) : 0;
  }
  let t = 0;
  for (let p: Element | null = el; p && p !== scene; p = p.parentElement) {
    const { transform, rotate } = getComputedStyle(p);
    if (transform !== "none") {
      const m = new DOMMatrix(transform);
      t += Math.atan2(m.b, m.a);
    }
    if (rotate !== "none") t += (parseFloat(rotate) * Math.PI) / 180;
  }
  return t;
}
/** The line itself, seen with the page turned back, from the upright box a browser puts around it. */
function straight(r: DOMRect, t: number): DOMRect {
  const [c, s] = [Math.cos(t), Math.sin(t)];
  const spread = c * c - s * s;
  if (Math.abs(s) < 0.02 || Math.abs(spread) < 0.1) return r;
  const w = (r.width * Math.abs(c) - r.height * Math.abs(s)) / spread;
  const h = (r.height * Math.abs(c) - r.width * Math.abs(s)) / spread;
  const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
  return new DOMRect(x * c + y * s - w / 2, y * c - x * s - h / 2, w, h);
}
const sentenceOf = (el: Element): Element => (el instanceof HTMLElement && el.parentElement && getComputedStyle(el).display === "inline" ? sentenceOf(el.parentElement) : el);

function overlaps(words: Words[], scene: Element): Set<string> {
  const found = new Set<string>();
  const seen = words.map((w) => ({ ...w, turn: turnOf(w.el, scene), sentence: sentenceOf(w.el) }));
  for (let i = 0; i < seen.length; i++)
    for (let j = i + 1; j < seen.length; j++) {
      const [a, b] = [seen[i], seen[j]];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const together = Math.abs(a.turn - b.turn) < 0.02;
      // Tightly set words of one sentence reach into each other's box, not into each other.
      const slack = a.sentence === b.sentence ? Math.max(a.size, b.size) * 0.3 : 3;
      const [ours, theirs] = [a, b].map((w) => (together ? w.rects.map((r) => straight(r, a.turn)) : w.rects));
      // Only the inked middle of a line counts, so that tight leading is not reported.
      const hit = ours.some((r) =>
        theirs.some((s) => Math.min(r.right, s.right) - Math.max(r.left, s.left) > slack && Math.min(r.bottom - r.height * 0.2, s.bottom - s.height * 0.2) - Math.max(r.top + r.height * 0.2, s.top + s.height * 0.2) > 3),
      );
      if (hit) found.add(`${short(a.text)} × ${short(b.text)}`);
    }
  return found;
}

/** Words from elsewhere that lie on a table, or half on a painted box: a table that grew, or a line set too close to it. */
export function astride(words: Words[], scene: Element): { table: string[]; box: string[] } {
  const found = { table: new Set<string>(), box: new Set<string>() };
  const page = scene.getBoundingClientRect();
  const tables = [...scene.querySelectorAll("table")];
  const boxes = [...scene.querySelectorAll<HTMLElement>("*")].filter((el) => {
    if (!(el instanceof HTMLElement) || el.closest(`table,${NEVER},${DECOR}`)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 80 || r.height < 60 || (r.width > page.width * 0.97 && r.height > page.height * 0.97)) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && opacityOf(el, scene) > 0.3 && ((color(cs.backgroundColor, 1)?.a ?? 0) > 0.3 || ["Top", "Bottom", "Left", "Right"].every((s) => parseFloat(cs[`border${s}Width` as "borderTopWidth"]) > 0 && color(cs[`border${s}Color` as "borderTopColor"], 1)?.a));
  });
  for (const w of words) {
    if (Math.abs(turnOf(w.el, scene)) > 0.02) continue;
    for (const r of w.rects) {
      const [top, bottom] = [r.top + r.height * 0.14, r.bottom - r.height * 0.2]; // where the letters are in the line
      for (const t of tables) {
        const b = t.getBoundingClientRect();
        if (!t.contains(w.el) && !w.el.closest("[data-chart],[data-diagram]") && Math.min(r.right, b.right) - Math.max(r.left, b.left) > 8 && Math.min(bottom, b.bottom) - Math.max(top, b.top) > 1) found.table.add(short(w.text));
      }
      for (const el of boxes) {
        const b = el.getBoundingClientRect();
        if (el.contains(w.el) || w.el.contains(el)) continue;
        if (Math.min(r.right, b.right) - Math.max(r.left, b.left) > 8 && [b.top, b.bottom].some((y) => y > top + 3 && y < bottom - 3)) found.box.add(short(w.text));
      }
    }
  }
  return { table: [...found.table], box: [...found.box] };
}

/**
 * How far words stick out of the painted box they were written in: a band of fixed height that got one line too many.
 * Words placed by hand (a label hung under a bar) may leave the box; words that simply flow in it may not.
 */
function spill(w: Words, scene: Element): number {
  if (w.el instanceof SVGElement) return 0;
  for (let p: Element | null = w.el; p && p !== scene; p = p.parentElement) {
    const cs = getComputedStyle(p);
    const edges = ["Top", "Bottom", "Left", "Right"].filter((s) => parseFloat(cs[`border${s}Width` as "borderTopWidth"]) > 0 && color(cs[`border${s}Color` as "borderTopColor"], 1)?.a);
    if ((cs.backgroundImage !== "none" || (color(cs.backgroundColor, 1)?.a ?? 0) > 0.05 || edges.length === 4) && !/^inline$/.test(cs.display)) {
      const b = p.getBoundingClientRect();
      // Only the inked middle of a line counts: tall line boxes stick out of tight badges without anyone seeing it.
      return Math.max(0, ...w.rects.map((r) => Math.max(b.top - (r.top + r.height * 0.2), r.bottom - r.height * 0.2 - b.bottom, b.left - r.left, r.right - b.right) - 3));
    }
    if (/absolute|fixed/.test(cs.position)) return 0;
  }
  return 0;
}

/**
 * Contrast of words against what is really behind them, gradients and pictures included.
 * `line` is the middle of the line that is hardest to read, so a white line on a white ground is not hidden by its neighbours.
 */
function legible(w: Words, scene: Element, box: DOMRect, picture: ImageData): { pair: Pair; line: number; worst: number; shadow: boolean } | null {
  const cs = getComputedStyle(w.el);
  const fg = color(w.el instanceof SVGElement ? cs.fill : cs.webkitTextFillColor || cs.color, opacityOf(w.el, scene));
  if (!fg || fg.a < 0.05) return null; // words filled with a gradient or a picture
  const ink = rgbOf(fg.hex);
  type Sample = { ratio: number; at: number[] };
  const samples: Sample[] = [];
  const lines: number[] = [];
  for (const r of w.rects) {
    const from = samples.length;
    const columns = Math.min(24, Math.max(3, Math.round(r.width / 12)));
    for (const row of [0.3, 0.5, 0.7])
      for (let c = 0; c < columns; c++) {
        const x = Math.round(r.left - box.left + (r.width * (c + 0.5)) / columns);
        const y = Math.round(r.top - box.top + r.height * row);
        if (x < 0 || y < 0 || x >= picture.width || y >= picture.height) continue;
        const i = (y * picture.width + x) * 4;
        const at = [...picture.data.slice(i, i + 3)];
        samples.push({ ratio: contrast(ink.map((v, k) => v * fg.a + at[k] * (1 - fg.a)), at), at });
      }
    const own = samples.slice(from).map((s) => s.ratio).sort((a, b) => a - b);
    if (own.length) lines.push(own[own.length >> 1]);
  }
  if (!samples.length) return null;
  samples.sort((a, b) => a.ratio - b.ratio);
  const middle = samples[samples.length >> 1];
  const shadow = cs.textShadow !== "none" || parseFloat(cs.webkitTextStrokeWidth) > 0;
  const line = Math.min(...lines);
  return { pair: { fg: "#" + fg.hex.toLowerCase(), bg: hexOf(middle.at), big: w.size >= 24 || (w.size >= 18.6 && w.bold), dim: Math.min(1, line / contrast(ink, middle.at)) }, line, worst: samples[Math.floor(samples.length * 0.15)].ratio, shadow };
}

/**
 * Where something drawn later lies on a letter, if it does. `alone` holds the words with nothing around them, so it tells
 * where ink is due. Where the slide as it is looks just like the slide without its words, that ink is under something.
 */
function covered(w: Words, box: DOMRect, ground: ImageData, now: ImageData, alone: ImageData): DOMRect | null {
  const apart = (a: ImageData, b: ImageData, i: number) => Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
  const range = document.createRange();
  let at = 0;
  for (const letter of w.text) {
    range.setStart(w.node, at);
    range.setEnd(w.node, (at += letter.length));
    if (!letter.trim()) continue;
    let [due, gone] = [0, 0];
    const rects = [...range.getClientRects()];
    for (const r of rects)
      for (let y = Math.max(0, Math.floor(r.top - box.top)); y < Math.min(alone.height, r.bottom - box.top); y++)
        for (let x = Math.max(0, Math.floor(r.left - box.left)); x < Math.min(alone.width, r.right - box.left); x++) {
          const i = (y * alone.width + x) * 4;
          const ink = alone.data[i + 3] / 255;
          const change = apart(alone, ground, i) * ink;
          // Faint ink, and ink much like its ground, tells nothing here: `legible` looks at that.
          if (ink < 0.5 || change < 40) continue;
          due++;
          if (apart(now, ground, i) < change * 0.3) gone++;
        }
    if (due > 12 && gone / due > 0.35) return rects[0];
  }
  return null;
}

/** What lies on those words, named the way one finds it in the source. */
function above(w: Words, at: DOMRect, scene: HTMLElement): string {
  const stack = document.elementsFromPoint(at.left + at.width / 2, at.top + at.height / 2);
  const own = stack.findIndex((el) => el.contains(w.el));
  const top = stack.slice(0, Math.max(0, own)).find((el) => scene.contains(el));
  if (!top) return "";
  const home = top.closest<HTMLElement>("[data-edit-id]");
  return `: 위에 <${top.tagName.toLowerCase()}${top.classList.length ? ` class="${top.classList}"` : ""}>${home && home !== scene ? `(${home.dataset.editId})` : ""}이 덮음`;
}

/** A paragraph whose last line holds one or two letters. */
function endsAlone(el: Element): boolean {
  if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || el.closest(DECOR)) return false;
  const range = document.createRange();
  range.selectNodeContents(el);
  const lines: { top: number; bottom: number; left: number; right: number }[] = [];
  for (const r of range.getClientRects()) {
    if (r.width < 1) continue;
    // A small unit beside a big number is on the same line although it starts lower.
    const line = lines.find((l) => Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top) > Math.min(l.bottom - l.top, r.height) * 0.5);
    if (line) Object.assign(line, { top: Math.min(line.top, r.top), bottom: Math.max(line.bottom, r.bottom), left: Math.min(line.left, r.left), right: Math.max(line.right, r.right) });
    else lines.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
  }
  const last = lines.at(-1);
  return lines.length > 1 && last!.right - last!.left < parseFloat(getComputedStyle(el).fontSize) * 2.1 && Math.max(...lines.map((l) => l.right - l.left)) > 200;
}

/** Words in a line that stand out by weight alone, where PowerPoint shows both weights alike: it knows normal and bold, and nothing between. */
function weightOnly(scene: HTMLElement): [text: string, from: string, to: string][] {
  const bold = (s: CSSStyleDeclaration) => +s.fontWeight >= 600;
  return [...scene.querySelectorAll("b,strong,em,i,u,mark,span")].flatMap((el) => {
    const around = el.parentElement!;
    if (!el.textContent!.trim() || el.closest(`svg,aside,${DECOR}`) || ![...around.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) return [];
    const [own, its] = [getComputedStyle(el), getComputedStyle(around)];
    const alone = own.display === "inline" && own.backgroundColor === "rgba(0, 0, 0, 0)" && (["color", "fontSize", "fontStyle", "fontFamily", "textDecorationLine"] as const).every((k) => own[k] === its[k]);
    return alone && own.fontWeight !== its.fontWeight && bold(own) === bold(its) ? [[el.textContent!, its.fontWeight, own.fontWeight]] : [];
  });
}

/** Is a value of a thousand or more written without its comma? */
function bare(told: string): boolean {
  try {
    const { axis, xAxis, ...spec } = JSON.parse(told) as { format?: string; axis?: unknown; xAxis?: unknown; series?: Record<string, unknown>[] };
    const body = spec.series ? { ...spec, series: spec.series.map(({ x: _x, ...rest }) => rest) } : spec;
    const large = (v: unknown): boolean => (typeof v === "number" ? Math.abs(v) >= 1000 : typeof v === "object" && v !== null && Object.values(v).some(large));
    return !!spec.format && !spec.format.includes(",") && large(body);
  } catch {
    return false; // drawing it reports that
  }
}

function chartTrouble(el: HTMLElement): string[] {
  const list: string[] = [];
  if (!el.getAttribute("aria-label")) list.push("설명(aria-label)이 없는 차트");
  try {
    const spec = parseChart(el.dataset.chart!);
    const top = Math.max(...spec.series.flatMap((s) => s.values.map((v) => Math.abs(v ?? 0))));
    if (!/^(pie|doughnut)$/.test(spec.type) && spec.stacked !== "percent" && top > 2 && /%/.test((spec.format ?? "").replace(/"[^"]*"/g, "")))
      list.push(`차트 숫자가 ${top * 100}%로 찍힘: 0.48처럼 쓰거나 format을 0"%"로 바꾸기`);
  } catch {
    // drawing the chart reports it
  }
  for (const words of struck(el)) list.push(`선이 숫자를 지나감 ${short(words)}`);
  return list;
}

/** Words in a chart with a line of the chart running through them. */
function struck(chart: Element): string[] {
  const words = [...chart.querySelectorAll<SVGTextElement>("svg[data-chart-key] text")].map((t) => {
    const r = t.getBoundingClientRect();
    return { text: t.textContent!, l: r.left + 1, r: r.right - 1, t: r.top + r.height * 0.28, b: r.bottom - r.height * 0.26 };
  });
  const hit = new Set<string>();
  for (const line of chart.querySelectorAll<SVGPathElement>("svg[data-chart-key] path[fill=none]")) {
    const m = line.getScreenCTM();
    if (!m) continue;
    const long = line.getTotalLength();
    for (let at = 0; at <= long; at += 3) {
      const p = line.getPointAtLength(at).matrixTransform(m);
      const word = words.find((w) => p.x > w.l && p.x < w.r && p.y > w.t && p.y < w.b);
      if (word) hit.add(word.text);
    }
  }
  return [...hit];
}

/** How much of the slide each colour covers: `flat` counts exact colours, `near` counts look-alikes together under the commonest of them. */
export type Areas = Record<"flat" | "near", Record<string, number>>;
function areasOf({ data }: ImageData): Areas {
  const count = new Map<number, number>();
  for (let i = 0; i < data.length; i += 16) {
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  // Cork, brushed metal and other textures are hundreds of near colours, none of them common.
  const near = new Map<number, { hex: number; most: number; sum: number }>();
  for (const [hex, n] of count) {
    const key = (((hex >> 16) + 16) >> 5 << 8) | ((((hex >> 8) & 255) + 16) >> 5 << 4) | (((hex & 255) + 16) >> 5);
    const kind = near.get(key) ?? { hex, most: 0, sum: 0 };
    kind.sum += n;
    if (n > kind.most) Object.assign(kind, { hex, most: n });
    near.set(key, kind);
  }
  const total = data.length / 16;
  const share = (list: [number, number][]) => Object.fromEntries(list.sort((a, b) => b[1] - a[1]).slice(0, 24).filter(([, n]) => n / total > 0.002).map(([k, n]) => ["#" + k.toString(16).padStart(6, "0"), +(n / total).toFixed(4)]));
  return { flat: share([...count]), near: share([...near.values()].map((k) => [k.hex, k.sum])) };
}
