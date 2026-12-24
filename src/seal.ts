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
  const { scripts: rawScripts, hasCharset } = inspectHead(open);
  const scripts = rawScripts.map((text) => ` 'sha256-${createHash("sha256").update(text).digest("base64")}'`);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${[...RULES, `script-src${scripts.join("") || " 'none'"}`].join("; ")}">`;
  const tag = `\n${meta}${frame(open)}`;
  // Place inside <head> via HTMLRewriter (after <meta charset> when present) so comments/attributes cannot trap the CSP.
  let placed = false;
  const rewritten = (
    hasCharset
      ? new HTMLRewriter().on("head meta[charset]", {
          element(el) {
            if (placed) return;
            placed = true;
            el.after(tag, { html: true });
          },
        })
      : new HTMLRewriter().on("head", {
          element(el) {
            if (placed) return;
            placed = true;
            el.prepend(tag, { html: true });
          },
        })
  ).transform(open);
  if (placed) return rewritten;
  const place = open.match(/^\s*<!doctype[^>]*>/i) ?? open.match(/<html\b[^>]*>/i);
  const at = place ? place.index! + place[0].length : 0;
  return `${open.slice(0, at)}${tag}${open.slice(at)}`;
}

/** The scripts of the deck itself. Anything inside .deck, a slide, or SVG/MathML gets no fingerprint. */
function inspectHead(html: string): { scripts: string[]; hasCharset: boolean } {
  const found: string[] = [];
  let hasCharset = false;
  let blocked = 0;
  const block = {
    element(el: HTMLRewriterTypes.Element) {
      if (el.selfClosing) return;
      blocked++;
      try {
        el.onEndTag(() => {
          blocked = Math.max(0, blocked - 1);
        });
      } catch {
        blocked = Math.max(0, blocked - 1);
      }
    },
  };
  new HTMLRewriter()
    .on("head meta[charset]", {
      element() {
        hasCharset = true;
      },
    })
    .on(".deck, .deck section, svg, math", block)
    .on("script", {
      element(el) {
        if (!blocked && !el.hasAttribute("src")) found.push("");
        else found.push("\0");
      },
      text(t) {
        if (found.length) found[found.length - 1] += t.text;
      },
    })
    .transform(html);
  // A browser reads every line end as one letter, whatever the file has.
  return { scripts: found.filter((s) => !s.startsWith("\0")).map((s) => s.replace(/\r\n?/g, "\n")), hasCharset };
}
