// Which slides of each sample deck hold something that PowerPoint can only take as a photograph: a drawing with
// filters or blends, or only the texture behind the slide. Written into designs/<id>/design.json for
// `hanjang show`. Run it after changing a deck.
//   bun docs/photos.ts [id...]
import { join } from "node:path";
import { leave, openBrowser } from "../src/browser.ts";
import * as lib from "../src/designs.ts";
import { deckToPptx } from "../src/export.ts";

const only = process.argv.slice(2);
const queue = lib.designs().filter((d) => !only.length || only.includes(d.id));
const browser = await openBrowser();
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      const { tally } = await deckToPptx(browser, lib.deckOf(d.id));
      const at = (ground: boolean) => [...new Set(tally.photos.filter((p) => (p.why === "바탕 무늬") === ground).map((p) => p.at))];
      const [art, ground] = [at(false), at(true)];
      const photos = { ...(art.length && { art }), ...(ground.length && { ground }) };
      const { photos: _, ...rest } = d;
      await Bun.write(join(lib.HOME, "designs", d.id, "design.json"), JSON.stringify({ ...rest, ...((art.length || ground.length) && { photos }) }, null, 2) + "\n");
      console.log(`${d.id}: 그림 ${art.length}, 바탕 ${ground.length} / ${tally.slides} (${[...new Set(tally.photos.map((p) => p.why))].join(", ")})`);
    }
  }),
);
await browser.close();
leave();
