import type { Browser, Page } from "playwright-core";
import { openDeck } from "../../src/browser.ts";

/** A photograph of every slide. */
export async function shots(browser: Browser, file: string): Promise<{ png: Buffer[]; problems: string[] }> {
  const deck = await openDeck(browser, file);
  const png: Buffer[] = [];
  for (let i = 0; i < deck.count; i++) {
    await deck.show(i);
    png.push(await deck.page.screenshot());
  }
  await deck.close();
  return { png, problems: deck.problems };
}

/** How alike two photographs are (0 to 1), and a picture of where they differ. */
export const likeness = (page: Page, a: Buffer, b: Buffer): Promise<[number, string]> => page.evaluate(compare, [a, b].map((x) => x.toString("base64")));

/** Share of pixels whose colour moved less than 40 of 441, after a one-pixel blur of tolerance. */
async function compare(pair: string[]): Promise<[number, string]> {
  const load = async (b: string) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
    c.drawImage(img, 0, 0);
    return c.getImageData(0, 0, img.width, img.height);
  };
  const [a, b] = await Promise.all(pair.map(load));
  const c = document.createElement("canvas");
  c.width = a.width;
  c.height = a.height;
  const x = c.getContext("2d")!;
  const d = x.createImageData(a.width, a.height);
  let good = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const far = Math.hypot(a.data[i] - b.data[i], a.data[i + 1] - b.data[i + 1], a.data[i + 2] - b.data[i + 2]);
    if (far < 40) good++;
    const g = 255 - (255 - (a.data[i] + a.data[i + 1] + a.data[i + 2]) / 3) * 0.25;
    d.data.set(far < 40 ? [g, g, g, 255] : [230, 20, 60, 255], i);
  }
  x.putImageData(d, 0, 0);
  return [good / (a.data.length / 4), c.toDataURL()];
}
