import type { Browser, Page } from "playwright-core";
import { openDeck } from "./browser.ts";
import type { Drawn } from "./page/charts.ts";
import type { PageApi } from "./page/index.ts";
import { DRAWS } from "./types.ts";

declare const hanjang: PageApi;

export type Dropped = { /** counted from 1 */ slide: number; kind: Drawn["kind"]; error: string };
export type DrawReport = { html: string; /** all of them, and how many of those are diagrams */ drawn: number; diagrams: number; changed: number; errors: string[]; dropped: Dropped[] };

/** Is there anything in this source that draws itself? */
export const hasDrawings = (source: string) => /\sdata-(?:chart|diagram)=/.test(source);

const holds = (page: Page, i: number, what: string) => page.evaluate(([n, one]) => !!document.querySelectorAll(".deck > .scene")[n].querySelector(one), [i, what] as const);

/** The charts and diagrams of the slide on the screen. What colour a diagram stands on only a photograph can tell: it may be a gradient, a grid, or a sheet lying under it. */
export async function drawSlide(page: Page, i: number): Promise<Drawn[]> {
  let ground: string | undefined;
  if (await holds(page, i, "[data-diagram]")) {
    await page.evaluate(() => hanjang.hideDrawings());
    ground = "data:image/png;base64," + (await page.screenshot()).toString("base64");
    await page.evaluate(() => hanjang.showAll());
  }
  return page.evaluate(([n, url]) => hanjang.drawCharts(n, url), [i, ground] as const);
}

/**
 * Draw the charts and diagrams of a deck into its own source, so it shows them anywhere without a script.
 * With `drop`, those that cannot be drawn leave an empty place, so that the rest of the deck can still be saved.
 */
export async function drawDeck(browser: Browser, file: string, drop = false): Promise<DrawReport> {
  const source = await Bun.file(file).text();
  const deck = await openDeck(browser, file);
  const made: (Drawn & { slide: number })[] = [];
  try {
    for (let i = 0; i < deck.count; i++) {
      if (!(await holds(deck.page, i, DRAWS))) continue;
      // Each is drawn while its slide is on the screen: out of sight it may have no size.
      await deck.show(i);
      made.push(...(await drawSlide(deck.page, i)).map((d) => ({ ...d, slide: i + 1 })));
    }
  } finally {
    await deck.close();
  }
  let at = 0;
  const writer = new HTMLRewriter()
    .on(".deck > .scene [data-chart], .deck > .scene [data-diagram]", {
      element(el) {
        const { svg } = made[at++] ?? {};
        if (svg) el.prepend(svg, { html: true });
        else if (drop) el.removeAttribute("data-chart").removeAttribute("data-diagram").setInnerContent("");
      },
    })
    .on(".deck > .scene [data-chart] > svg[data-chart-key], .deck > .scene [data-diagram] > svg[data-diagram-key]", {
      element(el) {
        if (made[at - 1]?.svg) el.remove();
      },
    });
  const html = writer.transform(source);
  return {
    html,
    drawn: made.filter((m) => m.svg).length,
    diagrams: made.filter((m) => m.svg && m.kind === "diagram").length,
    changed: made.filter((m) => m.svg && m.key !== m.current).length,
    errors: made.flatMap((m, i) => (m.error ? [`${i + 1}번째 ${KIND[m.kind]}: ${m.error}`] : [])),
    dropped: drop ? made.flatMap(({ slide, kind, error }) => (error ? [{ slide, kind, error }] : [])) : [],
  };
}
export const KIND = { chart: "차트", diagram: "인포그래픽" };
