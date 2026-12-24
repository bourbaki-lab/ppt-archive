import type { Browser } from "playwright-core";
import { pageScript } from "./browser.ts";
import type { PageApi } from "./page/index.ts";
import { pptxToDeck, type Converted } from "./read/index.ts";

declare const hanjang: PageApi;

/** PowerPoint file -> deck. With a browser at hand, its fonts are measured so that letters land where PowerPoint puts them. */
export async function pptxToHtml(browser: Browser | null, bytes: Buffer, title: string): Promise<Converted> {
  const first = pptxToDeck(bytes, title);
  if (!browser || !first.voices.size) return first;
  const page = await browser.newPage();
  try {
    await page.setContent("<!DOCTYPE html><i></i>");
    await page.addScriptTag({ content: await pageScript() });
    const seen = await page.evaluate((voices) => hanjang.standsOf(voices), [...first.voices.values()]);
    return pptxToDeck(bytes, title, new Map([...first.voices.keys()].map((key, i) => [key, seen[i]])));
  } finally {
    await page.close();
  }
}
