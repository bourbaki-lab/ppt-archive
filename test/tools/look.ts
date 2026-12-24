// Put pictures side by side: bun test/tools/look.ts <out.png> <columns> <width> <png...>
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { leave, openBrowser } from "../../src/browser.ts";
const [out, cols, width, ...files] = process.argv.slice(2);
const b = await openBrowser();
const p = await b.newPage({ viewport: { width: +cols * (+width + 8) + 8, height: 300 } });
await p.setContent(`<style>body{margin:8px;background:#333;display:grid;gap:8px;grid-template-columns:repeat(${cols},${width}px);color:#fff;font:12px sans-serif}img{width:100%;display:block}</style>${files.map((f) => `<div><img src="data:image/png;base64,${readFileSync(f).toString("base64")}">${basename(f)}</div>`).join("")}`);
const h = await p.evaluate(() => document.documentElement.scrollHeight);
await p.setViewportSize({ width: +cols * (+width + 8) + 8, height: h });
await p.screenshot({ path: out });
await b.close();
leave();
