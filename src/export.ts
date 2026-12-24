import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright-core";
import { openDeck } from "./browser.ts";
import type { PageApi } from "./page/index.ts";
import { shareFonts } from "./pptx/fonts.ts";
import { writePptx } from "./pptx/write.ts";
import { type Media, type Node, type RasterNode, type Slide } from "./types.ts";

declare const hanjang: PageApi;

export type Tally = { slides: number; texts: number; shapes: number; groups: number; tables: number; charts: number; pictures: number; notes: number; /** what had to be photographed */ photos: { at: number; why: string }[] };
export type Exported = { bytes: Buffer; tally: Tally; problems: string[]; slides: Slide[] };

/** An HTML deck -> .pptx. `fonts: "keep"` writes this machine's own fonts instead of ones that every machine has. */
export async function deckToPptx(browser: Browser, file: string, options: { fonts?: "keep"; onSlide?: (page: Page, index: number) => Promise<void> } = {}): Promise<Exported> {
  const deck = await openDeck(browser, file, 2);
  const { page } = deck;
  try {
    await page.evaluate(() => hanjang.learnFaces());
    // The app seals what a model wrote. Such a deck has every picture inside, so one that points at a file on this
    // computer was planted. A deck somebody writes by hand may have its pictures beside it.
    const sealed = await page.evaluate(() => !!document.querySelector('meta[http-equiv="Content-Security-Policy" i]'));
    const pictures = new Map<string, Media | null>();
    const drawn: Slide[] = [];
    for (let i = 0; i < deck.count; i++) {
      await deck.show(i);
      await options.onSlide?.(page, i);
      const data = await page.evaluate((n) => hanjang.extractSlide(n), i);
      const media: Record<string, Media> = {};
      for (const node of flat(data.nodes)) {
        if (node.k === "raster") {
          const shot = await photograph(page, node, deck.size);
          if (shot) media[node.id] = shot;
        } else if (node.k === "image") {
          if (!pictures.has(node.src)) pictures.set(node.src, loadImage(node.src, !sealed));
          const image = pictures.get(node.src);
          if (image) media[node.src] = image;
          else deck.problems.push(`그림을 읽지 못했습니다: ${node.src.slice(0, 120)}`);
        }
      }
      drawn.push({ ...data, media });
    }
    const title = (await page.title()) || "발표";
    const slides = options.fonts === "keep" ? drawn : shareFonts(drawn);
    const paras = slides.flatMap((s) => flat(s.nodes)).flatMap((n) => (n.k === "text" ? n.paras : n.k === "shape" ? (n.text?.paras ?? []) : []));
    const runs = paras.flatMap((p) => p.lines.flat());
    const head = [...runs].sort((a, b) => b.size - a.size)[0];
    const body = mostUsed(runs.map((r) => r.ea)) ?? "맑은 고딕";
    const bytes = writePptx({ title, size: deck.size, slides, fonts: { head: head?.ea ?? body, body } });
    return { bytes, tally: tallyOf(slides), problems: deck.problems, slides };
  } finally {
    await deck.close();
  }
}

export const flat = (nodes: Node[]): Exclude<Node, { k: "group" }>[] => nodes.flatMap((n) => (n.k === "group" ? flat(n.kids) : [n]));

/** Photograph one element alone, on a transparent ground, with its words hidden (they stay real text). */
async function photograph(page: Page, node: RasterNode, size: { w: number; h: number }): Promise<Media | null> {
  const x = Math.max(0, node.x);
  const y = Math.max(0, node.y);
  const w = Math.min(size.w, node.x + node.w) - x;
  const h = Math.min(size.h, node.y + node.h) - y;
  if (w < 0.5 || h < 0.5) return null;
  const me = `[data-raster="${node.id}"]`;
  const isSlide = node.why === "바탕 무늬";
  const style = await page.addStyleTag({
    content:
      `:is(html,body,.deck${isSlide ? "" : ",.scene"}):not(${me}){background:none!important}*{visibility:hidden!important}` +
      // Never painted by themselves, but a hidden clip or mask would hide what it shapes. Only on this slide:
      // Chrome drops blend modes when the same is done to slides that are not showing.
      `:is(defs,clipPath,mask,pattern,marker) *:not(.scene:not(:has(${me})) *){visibility:visible!important}` +
      `${me}${node.shell ? "" : `,${me} *`}{visibility:visible!important}` +
      (node.words ? "" : `${me} text{visibility:hidden!important}${me},${me} *{-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-decoration-color:transparent!important;text-shadow:none!important}`),
  });
  try {
    const bytes = await page.screenshot({ clip: { x, y, width: w, height: h }, omitBackground: true });
    Object.assign(node, { x, y, w, h });
    return { bytes, ext: "png" };
  } finally {
    await style.evaluate((e) => (e as HTMLElement).remove());
  }
}

function loadImage(src: string, files: boolean): Media | null {
  const data = src.match(/^data:image\/(png|jpe?g|gif)(?:;[^,]*)?;base64,(.*)$/is);
  if (data) return { bytes: Buffer.from(data[2], "base64"), ext: ext(data[1]) };
  if (!files || !/^file:/i.test(src)) return null;
  try {
    const path = fileURLToPath(src.split(/[?#]/)[0]);
    const kind = path.match(/\.(png|jpe?g|gif)$/i)?.[1];
    return kind && statSync(path).isFile() ? { bytes: readFileSync(path), ext: ext(kind) } : null;
  } catch {
    return null;
  }
}
const ext = (s: string): Media["ext"] => (/^png$/i.test(s) ? "png" : /^gif$/i.test(s) ? "gif" : "jpeg");

function mostUsed(list: string[]): string | undefined {
  const n = new Map<string, number>();
  for (const v of list) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function tallyOf(slides: Slide[]): Tally {
  const all = slides.flatMap((s) => flat(s.nodes));
  const count = (k: Node["k"]) => all.filter((n) => n.k === k).length;
  return {
    slides: slides.length,
    texts: count("text"),
    shapes: count("shape"),
    groups: slides.flatMap((s) => s.nodes).filter((n) => n.k === "group").length,
    tables: count("table"),
    charts: count("chart"),
    pictures: count("image"),
    notes: slides.filter((s) => s.notes).length,
    photos: slides.flatMap((s, i) => flat(s.nodes).flatMap((n) => (n.k === "raster" ? [{ at: i + 1, why: n.why }] : []))),
  };
}
