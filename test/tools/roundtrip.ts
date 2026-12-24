// How faithful is HTML -> PPTX -> HTML? Photograph the deck before and after and compare.
//   bun test/tools/roundtrip.ts <out dir> <deck.html...>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { leave, openBrowser } from "../../src/browser.ts";
import { deckToPptx } from "../../src/export.ts";
import { pptxToHtml } from "../../src/import.ts";
import { likeness, shots } from "./compare.ts";

const [out, ...files] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await openBrowser();
const rows: string[] = [];
const queue = [...files];

async function work() {
  const page = await browser.newPage();
  for (let file = queue.shift(); file; file = queue.shift()) {
    const name = /^(deck|index|example)\.html$/.test(basename(file)) ? basename(dirname(file)) : basename(file, ".html");
    try {
      const t = performance.now();
      // This machine's own fonts: the shared ones are not here to be photographed.
      const made = await deckToPptx(browser, file, { fonts: "keep" });
      const took = ((performance.now() - t) / 1000).toFixed(1);
      writeFileSync(join(out, name + ".pptx"), made.bytes);
      const back = await pptxToHtml(browser, readFileSync(join(out, name + ".pptx")), name);
      writeFileSync(join(out, name + ".html"), back.html);
      const [before, after] = await Promise.all([shots(browser, file), shots(browser, join(out, name + ".html"))]);
      const scores: number[] = [];
      for (let i = 0; i < before.png.length; i++) {
        const [score, diff] = await likeness(page, before.png[i], after.png[i]);
        scores.push(score);
        if (score < 0.97 || process.env.KEEP) {
          writeFileSync(join(out, `${name}-${i + 1}-a.png`), before.png[i]);
          writeFileSync(join(out, `${name}-${i + 1}-b.png`), after.png[i]);
          writeFileSync(join(out, `${name}-${i + 1}-d.png`), Buffer.from(diff.split(",")[1], "base64"));
        }
      }
      const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
      const c = made.tally;
      rows.push(`${(mean * 100).toFixed(1)}  ${name}  가장 낮음 ${(Math.min(...scores) * 100).toFixed(1)}(${scores.indexOf(Math.min(...scores)) + 1}장)  글 ${c.texts} 도형 ${c.shapes} 표 ${c.tables} 차트 ${c.charts} 사진으로 ${c.photos.length}  ${took}초${back.missing.size ? "  못 읽음 " + [...back.missing].map(([k, v]) => `${k} ${v}`).join(", ") : ""}${made.problems.length + after.problems.length ? "  문제 " + [...made.problems, ...after.problems].slice(0, 2).join(" / ") : ""}`);
    } catch (e) {
      rows.push(`0  ${name}  실패: ${(e as Error).stack?.split("\n").slice(0, 3).join(" ")}`);
    }
  }
}


await Promise.all(Array.from({ length: Math.min(+(process.env.TABS ?? 6), files.length) }, work));
await browser.close();
rows.sort((a, b) => parseFloat(a) - parseFloat(b));
console.log(rows.join("\n"));
leave();
