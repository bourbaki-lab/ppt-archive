// The second wall round a finished deck. Slides are cleaned before they go in (page/clean.ts). Should something slip
// through all the same, the browser itself refuses it: nothing is fetched, and no script runs but the ones named here.
import { createHash } from "node:crypto";

const SEAL = /\n?<meta http-equiv="Content-Security-Policy" content="[^"]*">(?:<style data-frame>[^<]*<\/style>)?/;
const RULES = ["default-src 'none'", "img-src data:", "style-src 'unsafe-inline'", "font-src data:", "media-src data:", "form-action 'none'", "base-uri 'none'"];

/**
 * A slide has the size and the place the deck gives it, and what stands on it ends at its edge, on the screen and on
 * paper. In a layer !important wins over whatever !important a slide may say about itself.
 */
function frame(html: string): string {
  const [w, h] = html.match(/<main\b[^>]*\sdata-size="(\d+)x(\d+)"/)?.slice(1) ?? ["1280", "720"];
  const rules = (list: string[]) => list.map((r) => r + "!important").join(";");
  const box = rules(["transition:none", `width:${w}px`, `height:${h}px`, "min-width:0", "min-height:0", "max-width:none", "max-height:none", "margin:0", "float:none", "zoom:1", "overflow:clip", "overflow-clip-margin:0px"]);
  return `<style data-frame>@layer frame{.deck>.scene{${box}}@media screen{.is-deck .deck>.scene{${rules(["position:absolute", "inset:0"])}}}@media print{.deck>.scene{${rules(["position:relative", "inset:auto", "z-index:auto", "transform:none", "translate:none", "rotate:none", "scale:none", "contain:size layout paint"])}}}}</style>`;
}

/** Close a deck: what it holds now is all it will ever show. The scripts that turn its pages are let in by their fingerprints. */
export function seal(html: string): string {
  const open = html.replace(SEAL, "");
  const scripts = scriptsOf(open).map((text) => ` 'sha256-${createHash("sha256").update(text).digest("base64")}'`);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${[...RULES, `script-src${scripts.join("") || " 'none'"}`].join("; ")}">`;
  // It holds for what comes after it, so it stands as far up as it can.
  const place = [/<meta charset=[^>]*>/i, /<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype[^>]*>/i].map((r) => open.match(r)).find(Boolean);
  const at = place ? place.index! + place[0].length : 0;
  return `${open.slice(0, at)}\n${meta}${frame(open)}${open.slice(at)}`;
}

/** The scripts of the deck itself. One inside a slide was not put there by a design, so it gets no fingerprint. */
function scriptsOf(html: string): string[] {
  const found: string[] = [];
  let slide = 0;
  new HTMLRewriter()
    .on(".deck section", {
      element(el) {
        slide++;
        el.onEndTag(() => void slide--);
      },
    })
    .on("script", {
      element(el) {
        if (!slide && !el.hasAttribute("src")) found.push("");
        else found.push("\0");
      },
      text(t) {
        found[found.length - 1] += t.text;
      },
    })
    .transform(html);
  // A browser reads every line end as one letter, whatever the file has.
  return found.filter((s) => !s.startsWith("\0")).map((s) => s.replace(/\r\n?/g, "\n"));
}
