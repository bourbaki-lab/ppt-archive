// Which lines end up as several text boxes in PowerPoint? One line should be one box: people edit it, and
// another font must not make the pieces run into each other.
//   bun test/tools/split.ts <deck.html...>
import { basename, dirname } from "node:path";
import { leave, openBrowser } from "../../src/browser.ts";
import { deckToPptx, flat } from "../../src/export.ts";
import type { TextNode } from "../../src/types.ts";

const browser = await openBrowser();
const queue = process.argv.slice(2);
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const { slides } = await deckToPptx(browser, file);
      const found = slides.flatMap((s, i) => {
        const texts = flat(s.nodes).filter((n): n is TextNode => n.k === "text" && !n.rot && !n.vertical);
        const edge = (n: TextNode) => ({ first: n.paras[0].lines[0], size: Math.max(...n.paras[0].lines[0].map((r) => r.size)) });
        return texts.flatMap((a) =>
          texts.flatMap((b) => {
            const [p, q] = [edge(a), edge(b)];
            const gap = b.x - a.x - a.w;
            const sameLine = Math.abs(a.y + a.h / 2 - b.y - b.h / 2) < p.size * 0.15 && Math.abs(p.size - q.size) < 1 && p.first[0].ea === q.first[0].ea;
            return a !== b && sameLine && gap > -2 && gap < p.size * 0.5 ? [`${i + 1}장 [${a.name.slice(0, 24)}][${b.name.slice(0, 24)}]`] : [];
          }),
        );
      });
      if (found.length) console.log(`${basename(dirname(file))}  ${found.length}  ${found.slice(0, 6).join("  ")}`);
    }
  }),
);
await browser.close();
leave();
