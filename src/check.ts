import type { Browser, Page } from "playwright-core";
import { openDeck } from "./browser.ts";
import type { Audit } from "./page/audit.ts";
import { drawSlide, KIND } from "./draw.ts";
import type { Drawn } from "./page/charts.ts";
import type { PageApi } from "./page/index.ts";

declare const hanjang: PageApi;

export type Report = {
  slides: Audit[];
  /** Things that belong to the whole file rather than to one slide. */
  errors: string[];
  warnings: string[];
  /** Words of the design the deck was made from that are still there. */
  left: { no: number; words: string }[];
  shots: Buffer[];
  sheet: Buffer;
};

/** The words a design came with, so that a deck made from it can be searched for leftovers. */
export function sampleWords(html: string): Set<string> {
  const at = html.search(/<body\b/i);
  const body = (at >= 0 ? html.slice(at) : html).replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, " ");
  return new Set(body.split(/<[^>]*>/).map(tidy).filter((s) => s.length >= 7 && /[가-힣a-z]{2}/i.test(s)));
}
const tidy = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

/** Photograph the shown slide without its words and measure the words against that picture. With `shown`, the slide as it is, covered words are found too. */
async function audit(page: Page, i: number, shown?: Buffer): Promise<Audit> {
  await page.evaluate(() => hanjang.hideWords());
  const ground = await page.screenshot();
  await page.evaluate(() => hanjang.showAll());
  const pictures = [ground];
  if (shown) {
    await page.evaluate(() => hanjang.hideGround());
    pictures.push(shown, await page.screenshot({ omitBackground: true }));
    await page.evaluate(() => hanjang.showAll());
  }
  return page.evaluate(([n, urls]) => hanjang.auditSlide(n, ...urls), [i, pictures.map((p) => "data:image/png;base64," + p.toString("base64")) as [string, string?, string?]] as const);
}

const UNSEEN: Audit = { label: "", title: "", words: [], errors: [], warnings: [], pairs: [], holds: [], areas: { flat: {}, near: {} } };

/** Only the measurements, without the photographs. */
export async function auditDeck(browser: Browser, file: string): Promise<Audit[]> {
  const deck = await openDeck(browser, file);
  try {
    const slides: Audit[] = [];
    for (let i = 0; i < deck.count; i++) {
      await deck.show(i);
      slides.push(await audit(deck.page, i));
    }
    return slides;
  } finally {
    await deck.close();
  }
}

/** Look a whole deck over and photograph every slide. `sample` is the design it was made from. */
export async function checkDeck(browser: Browser, file: string, sample?: string): Promise<Report> {
  const source = await Bun.file(file).text();
  const deck = await openDeck(browser, file);
  const { page } = deck;
  const slides: Audit[] = [];
  const shots: Buffer[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const charts: (Omit<Drawn, "svg"> & { at: number })[] = [];
  try {
    for (let i = 0; i < deck.count; i++) {
      const faced = await deck.show(i);
      const shot = await page.screenshot();
      if (faced && shots.at(-1)?.equals(shot)) errors.push(`${i + 1}장이 앞 장과 똑같음`);
      shots.push(shot);
      slides.push(faced ? await audit(page, i, shot) : UNSEEN);
      if (faced) charts.push(...(await drawSlide(page, i)).map(({ svg, ...c }) => ({ ...c, at: i })));
    }
    for (const kind of ["chart", "diagram"] as const)
      charts.filter((c) => c.kind === kind).forEach((c, i) => {
        const which = `${c.at + 1}장의 ${KIND[kind]}${charts.filter((k) => k.kind === kind && k.at === c.at).length > 1 ? `(덱 전체에서 ${i + 1}번째)` : ""}`;
        if (c.error) errors.push(`${which}: ${c.error}`);
        else if (c.key !== c.current) errors.push(`${which}${kind === "chart" ? "가" : "이"} ${c.current ? "적은 내용과 다름" : "아직 그려지지 않음"}: hanjang draw로 그리기`);
        errors.push(...(c.problems?.errors ?? []).map((p) => `${which}: ${p}`));
        warnings.push(...(c.problems?.warnings ?? []).map((p) => `${which}: ${p}`));
      });
    errors.push(...new Set(deck.problems));
    const ids = [...source.matchAll(/\s(?:id|data-edit-id)="([^"]+)"/g)].map((m) => m[0].trim());
    const twice = new Set(ids.filter((id, i) => ids.indexOf(id) !== i));
    if (twice.size) errors.push(`같은 이름표가 두 번 쓰임: ${[...twice].slice(0, 4).join(", ")}`);
    const old = sample ? sampleWords(sample) : new Set<string>();
    const left = slides.flatMap((s, i) => [...new Set(s.words.filter((w) => old.has(w)))].map((words) => ({ no: i + 1, words })));
    if (sample) {
      const title = (html: string) => html.match(/<title>([^<]*)/)?.[1];
      if (title(source) === title(sample)) warnings.push(`파일 제목(<title>)이 견본 그대로임: '${title(sample)}'`);
      if (left.length) warnings.push(`견본에도 있는 글 ${left.length}곳: ${left.slice(0, 5).map((l) => `${l.no}장 '${l.words.slice(0, 24)}'`).join(", ")}. 새 주제에 맞는 말이면 그대로 둔다`);
    }
    if (/가상 자료/.test(source)) warnings.push("'가상 자료' 표시가 남아 있음: 진짜 자료라면 출처로 바꾸기");
    return { slides, errors, warnings, left, shots, sheet: await contactSheet(browser, shots, deck.size) };
  } finally {
    await deck.close();
  }
}

/** All slides in one picture, three in a row. */
export async function contactSheet(browser: Browser, shots: Buffer[], size: { w: number; h: number }): Promise<Buffer> {
  const columns = shots.length < 3 ? shots.length : 3;
  const width = 600;
  const page = await browser.newPage({ viewport: { width: columns * (width + 10) + 10, height: 400 } });
  try {
    const cells = shots.map((s, i) => `<figure><img src="data:image/png;base64,${s.toString("base64")}" height="${Math.round((width * size.h) / size.w)}"><figcaption>${i + 1}</figcaption></figure>`).join("");
    await page.setContent(
      `<style>body{margin:0;background:#2a2b2e;color:#fff;font:600 14px/1 sans-serif}main{display:grid;grid-template-columns:repeat(${columns},${width}px);gap:10px;padding:10px}figure{margin:0}img{width:100%;display:block}figcaption{padding:6px 2px 4px}</style><main>${cells}</main>`,
      { waitUntil: "load" },
    );
    return await page.screenshot({ fullPage: true });
  } finally {
    await page.close();
  }
}
