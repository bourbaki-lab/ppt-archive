import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser } from "playwright-core";
import { openBrowser } from "../../src/browser.ts";
import { readFile } from "../../src/material/index.ts";
import { heavyHtml, heavyPdf, heavySlides } from "./make-heavy.ts";

setDefaultTimeout(60_000);
const chrome = await openBrowser().catch(() => null);
const browser = chrome as Browser;
afterAll(() => chrome?.close());

// Chrome hangs up on whoever hands it more than 100 MB in one go, so each of these is heavier than that.
describe.skipIf(!chrome)("100MB가 넘는 자료", () => {
  const RULE = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`;
  for (const [name, make] of [["회사소개서.pdf", () => heavyPdf(130, 6)], ["소개.html", () => heavyHtml(110, 6, RULE)], ["소개.pptx", () => heavySlides(110, 6)]] as const) {
    test(`${name}: 글과 그림을 빠짐없이 읽는다`, async () => {
      const bytes = make();
      expect(bytes.length).toBeGreaterThan(105 << 20);
      const { text, pictures, missed } = await readFile({ name, bytes }, browser);
      for (let i = 0; i < 6; i++) expect(text).toContain(`Store ${i + 1} grew by ${i + 10} percent`);
      expect([pictures.length, missed]).toEqual([6, []]);
      for (const p of pictures) expect([p.w > 1000, p.bytes.length > 100_000]).toEqual([true, true]);
      expect(browser.isConnected()).toBe(true);
    });
  }
});
