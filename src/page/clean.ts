// Slides written by a model, made safe and made to fit. The model may have read a document that tells it to plant
// something, so only what a slide is known to need is kept: nothing in it can run or call outside. Its names cannot meet
// the names of other slides, and drawings it asked for by name are put in.

export type Asked = {
  /** what the model answered: <style> and <section class="scene">, one after another */
  answer: string;
  /** the numbers of the slides that were asked for, counted from 1 */
  numbers: number[];
  /** the design's own deck */
  sample: string;
  /** pictures of the material by name, as data: addresses */
  pictures: Record<string, string>;
};
export type Clean = {
  no: number;
  /** as it goes into the deck */
  html: string;
  css: string;
  /** as the model wrote it, for when it has to be written again */
  written: string;
  /** what a person reads on it, the numbers of its charts and diagrams included */
  words: string;
  notes: string;
  title: string;
  problems: string[];
};

const SVG = "http://www.w3.org/2000/svg";
const HTML = "http://www.w3.org/1999/xhtml";
const listed = (names: string) => new Set(names.split(" "));

/** What a slide is made of. All else goes, most of all what one reader takes for words and the next for a tag. */
const ELEMENTS = {
  [HTML]: listed("section article aside header footer nav div p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote figure figcaption table caption colgroup col thead tbody tfoot tr th td span a b strong i em u s del ins mark small sub sup q cite code kbd samp var pre abbr dfn time address bdi bdo ruby rt rp br hr wbr img"),
  [SVG]: listed(
    "svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textPath title desc image marker linearGradient radialGradient stop clipPath mask pattern filter " +
      "feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence",
  ),
};
/** Not for slides, but only boxes with words in them: they stay as such. So do elements that somebody made up. */
const PLAIN: Record<string, string> = Object.fromEntries([..."main center details summary fieldset legend hgroup search menu".split(" ").map((n) => [n, "div"]), ..."button label output data font big tt strike nobr acronym".split(" ").map((n) => [n, "span"])]);
const plainOf = (el: Element) => (el.namespaceURI !== HTML ? undefined : Object.hasOwn(PLAIN, el.localName) ? PLAIN[el.localName] : el instanceof HTMLUnknownElement || el.localName.includes("-") ? "span" : undefined);

const EVERYWHERE = /^(?:class|id|style|lang|dir|title|role|hidden|aria-[a-z]+|data-(?:edit-id|edit-kind|decor|hidden|level|chart|diagram))$/;
const ATTRIBUTES = {
  [HTML]: listed("href src alt width height colspan rowspan span scope headers abbr start reversed type value datetime"),
  [SVG]: listed(
    "xmlns xmlns:xlink xml:space version viewBox preserveAspectRatio width height x y x1 y1 x2 y2 cx cy r rx ry fx fy fr d points dx dy rotate href xlink:href transform transform-origin pathLength textLength lengthAdjust startOffset method side spacing " +
      "gradientTransform gradientUnits spreadMethod offset patternTransform patternUnits patternContentUnits clipPathUnits maskUnits maskContentUnits markerWidth markerHeight markerUnits refX refY orient " +
      "color fill fill-opacity fill-rule stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width opacity display visibility overflow clip-path clip-rule mask mask-type filter marker-start marker-mid marker-end stop-color stop-opacity paint-order vector-effect shape-rendering text-rendering image-rendering " +
      "font-family font-size font-size-adjust font-stretch font-style font-variant font-weight letter-spacing word-spacing text-anchor text-decoration dominant-baseline alignment-baseline baseline-shift writing-mode direction unicode-bidi " +
      "filterUnits primitiveUnits color-interpolation color-interpolation-filters flood-color flood-opacity lighting-color in in2 result type values mode operator k1 k2 k3 k4 stdDeviation radius scale xChannelSelector yChannelSelector baseFrequency numOctaves seed stitchTiles surfaceScale diffuseConstant specularConstant specularExponent azimuth elevation z pointsAtX pointsAtY pointsAtZ limitingConeAngle kernelMatrix kernelUnitLength order divisor bias targetX targetY edgeMode preserveAlpha tableValues slope intercept amplitude exponent",
  ),
};
/** Attributes that are only words: whatever stands in them, nobody follows it. */
const SAYS = /^(?:alt|title|abbr|class|lang|datetime|aria-.+|data-.+)$/;
const PICTURE = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)[;,]/i;
/** More than any of the designs needs on one slide. */
const [OFTEN, SHAPES] = [3, 5000];
/** Numbers of a filter that make Chrome work for minutes, and the most that still looks like something. */
const HEAVY: Record<string, number> = { stdDeviation: 60, radius: 20, numOctaves: 6 };
const NAMES = ["aria-labelledby", "aria-describedby", "aria-controls", "headers"];
const SHAPED = /^(?:type|format|main|point|look|color|colors|icon|down|scale|on|gap|dot|width|labelSize|labelColor|labelAt|dash|grid|legend|axis|xAxis|labels|dots|line|outline|stacked|row)$/;

export function cleanSlides({ answer, numbers, sample, pictures }: Asked): Clean[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString("<!doctype html>" + answer.replace(/^[\s\S]*?(?=<(?:style|section)\b)/, ""), "text/html");
  const from = parser.parseFromString(sample, "text/html");
  const scenes = [...from.querySelectorAll(".deck > .scene")];
  const found: { el: HTMLElement; css: string; said: number }[] = [];
  let css = "";
  for (const el of doc.querySelectorAll("style, section")) {
    if (el.localName === "style") {
      if (!el.closest("section")) css += el.textContent + "\n";
      continue;
    }
    if (el.parentElement?.closest("section")) continue;
    const says = [el.getAttribute("data-edit-id")?.match(/^s(\d+)$/)?.[1], el.getAttribute("aria-label")?.match(/^(\d+)장/)?.[1]].map((n) => +(n ?? 0));
    found.push({ el: el as HTMLElement, css, said: says.find((n) => numbers.includes(n)) ?? (says[0] || says[1]) });
    css = "";
  }
  // Some models answer with the whole deck, or with a slide and then a better version of it. A slide goes where its own
  // number says, and the later one wins. Without a number that was asked for, slides fill the places left, in order.
  const placed = new Map(found.filter((f) => numbers.includes(f.said)).map((f) => [f.said, f]));
  const spare = found.filter((f) => (placed.size ? !f.said : true));
  for (const no of numbers) if (!placed.has(no) && spare.length) placed.set(no, spare.shift()!);
  const slides = [...placed].map(([no, { el, css }]) => ({ no, el, css }));
  const lent = lending(slides, from);
  return slides.sort((a, b) => a.no - b.no).map((s) => clean(s.el, s.no, s.css + lent(s), slides.filter((o) => o !== s).map((o) => o.no), scenes, from, pictures));
}

type Come = { no: number; el: HTMLElement; css: string };

/** The <style> of the first slide of an answer often speaks for the others too: of classes that only it explains, and of a slide by its number. The others borrow those rules. */
function lending(slides: Come[], from: Document): (slide: Come) => string {
  const styles = (el: ParentNode) => [...el.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  const [design, own] = [styles(from), new Map(slides.map((s) => [s, s.css + styles(s.el)]))];
  const speaksOf = (css: string, name: string) => new RegExp(`\\.${name}(?![\\w-])`).test(css);
  return (slide) => {
    const unknown = [...new Set([...slide.el.querySelectorAll("[class]")].flatMap((e) => [...e.classList]))].filter((c) => /^[\w-]+$/.test(c) && !speaksOf(design, c) && !speaksOf(own.get(slide)!, c));
    const names = [`[data-edit-id="s${slide.no}"]`, ...(slide.el.id ? ["#" + CSS.escape(slide.el.id)] : [])];
    const forIt = (selector: string) => unknown.some((c) => speaksOf(selector, c)) || names.some((n) => selector.split(n).slice(1).some((after) => !/^[\w-]/.test(after)));
    const rules = slides.filter((s) => s !== slide).flatMap((s) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(own.get(s)!);
      return [...sheet.cssRules].flatMap((r) => (r instanceof CSSStyleRule && forIt(r.selectorText) ? [r.cssText] : []));
    });
    return [...new Set(rules)].map((r) => r + "\n").join("");
  };
}

function clean(section: HTMLElement, no: number, before: string, others: number[], scenes: Element[], from: Document, pictures: Record<string, string>): Clean {
  const problems: string[] = [];
  const self = section.id;
  let css = before;
  for (const style of section.querySelectorAll("style")) (css += style.textContent + "\n"), style.remove();
  const written = `${css.trim() ? `<style>\n${css.trim()}\n</style>\n` : ""}${section.outerHTML}`;
  const emptied = (): Clean => ({ no, html: `<section class="scene" data-edit-id="s${no}" data-edit-kind="section" aria-label="${no}장"></section>`, css: "", written, words: "", notes: "", title: "", problems: ["장에 스크립트가 들어 있어 비웠음. 글과 도형만으로 다시 쓴다"] });

  // The same drawing or picture asked for again and again makes a file of gigabytes out of a short answer.
  const times = new Map<string, number>();
  const often = (name: string) => {
    times.set(name, (times.get(name) ?? 0) + 1);
    if (times.get(name) === OFTEN + 1) problems.push(`같은 그림(${name.slice(0, 20)})을 한 장에 ${OFTEN}번 넘게 넣음`);
    return times.get(name)! > OFTEN;
  };
  const sheet = new Map<string, Element>();
  for (const ask of section.querySelectorAll("svg[data-keep]")) {
    const [slide, at] = ask.getAttribute("data-keep")!.split("-").map(Number);
    const kept = scenes[slide - 1]?.querySelectorAll("svg")[at - 1];
    // A short drawing was shown whole and may have been changed; a long one came back empty.
    if (ask.querySelector("path,rect,circle,ellipse,line,polyline,polygon,text,use,image,g")) ask.removeAttribute("data-keep");
    else if (kept && often(ask.getAttribute("data-keep")!)) ask.remove();
    else if (kept) ask.replaceWith(carry(kept, ask, from, sheet));
    else problems.push(`data-keep="${ask.getAttribute("data-keep")!.slice(0, 20)}"라는 그림은 견본에 없음`), ask.remove();
  }
  if (sheet.size) {
    const svg = document.createElementNS(SVG, "svg");
    for (const [name, value] of Object.entries({ width: "0", height: "0", style: "position:absolute", "aria-hidden": "true", "data-decor": "" })) svg.setAttribute(name, value);
    svg.appendChild(document.createElementNS(SVG, "defs")).append(...sheet.values());
    section.prepend(svg);
  }
  for (const img of section.querySelectorAll("img")) {
    const name = img.getAttribute("data-picture") ?? img.getAttribute("src") ?? "";
    if (Object.hasOwn(pictures, name)) often(name) ? img.remove() : img.setAttribute("src", pictures[name]);
    else problems.push(`<img>에는 자료의 그림만 쓸 수 있음: data-picture="그림1" (지금 '${name.slice(0, 30)}')`), img.remove();
  }
  sweep(section);
  if (unfold(section)) problems.push("<use>로 그림을 너무 많이 겹쳐 베껴 뺐음. 도형을 직접 그린다");
  const settled = settle(section);
  if (!settled) return emptied();
  section = settled;

  // Names: two slides may both have drawn a gradient called "g".
  const own = new Set([...section.querySelectorAll("[id]")].map((e) => e.id));
  const rename = (id: string) => (own.has(id) ? `s${no}-${id}` : id);
  const refs = (s: string) => s.replace(/url\(\s*["']?#([^"')]+)["']?\s*\)/g, (whole, id) => (own.has(id) ? `url(#${rename(id)})` : whole));
  for (const el of section.querySelectorAll("*")) {
    if (el.id) el.id = rename(el.id);
    for (const { name, value } of [...el.attributes])
      if (/(?:^|:)href$/.test(name) && value.startsWith("#")) el.setAttribute(name, "#" + rename(value.slice(1)));
      else if (value.includes("url(") && !SAYS.test(name)) el.setAttribute(name, refs(value));
      else if (NAMES.includes(name)) el.setAttribute(name, value.split(/\s+/).map(rename).join(" "));
    // The deck counts and turns its pages by these.
    if (/\b(?:scene|deck|hud|is-active|is-deck)\b/.test(el.getAttribute("class") ?? "")) el.classList.remove("scene", "deck", "hud", "is-active", "is-deck");
  }
  const used = new Set<string>();
  const label = (el: Element, rest: string) => {
    let id = `s${no}-${rest.replace(/^s\d+-/, "")}`;
    for (let n = 2; used.has(id); n++) id = `s${no}-${rest.replace(/^s\d+-/, "")}-${n}`;
    used.add(id);
    el.setAttribute("data-edit-id", id);
  };
  for (const el of section.querySelectorAll("[data-edit-id]")) label(el, el.getAttribute("data-edit-id")!);
  for (const el of section.querySelectorAll("h1,h2,h3,p,ul,ol,table,figure")) if (!el.hasAttribute("data-edit-id") && !el.closest("svg,.notes")) label(el, el.localName), el.setAttribute("data-edit-kind", /^h/.test(el.localName) ? "heading" : el.localName === "p" ? "text" : el.localName === "table" ? "table" : el.localName === "figure" ? "figure" : "list");

  section.classList.remove("deck", "hud", "is-active", "is-deck", "notes");
  section.classList.add("scene");
  // The frame of a sealed deck outranks every rule, but not what stands on the slide itself.
  if (/!\s*important/i.test(section.getAttribute("style") ?? "")) section.setAttribute("style", section.style.cssText.replace(/\s*!important/g, ""));
  section.removeAttribute("id");
  section.removeAttribute("hidden");
  section.setAttribute("data-edit-id", `s${no}`);
  section.setAttribute("data-edit-kind", "section");
  const notes = section.querySelector("aside.notes")?.textContent?.trim() ?? "";
  const heads = [...section.querySelectorAll("h1,h2,h3")].filter((h) => !h.closest(".notes"));
  const title = (heads[0]?.textContent ?? section.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
  section.setAttribute("aria-label", `${no}장 · ${title.replace(/^\d+장\s*·\s*/, "").slice(0, 60)}`);
  if (!heads.length) problems.push("제목(h1~h3)이 없음");
  // The class comes first: slides are found in the source of a deck by it.
  for (const { name, value } of [...section.attributes]) if (name !== "class") section.removeAttribute(name), section.setAttribute(name, value);
  for (const el of section.querySelectorAll("[data-chart],[data-diagram]")) {
    el.querySelectorAll("svg").forEach((s) => s.remove());
    if (el.hasAttribute("data-chart")) el.removeAttribute("data-diagram"); // one place, one drawing
  }

  for (const what of new Set([...css.matchAll(/@(keyframes|font-face|layer|container|import)\b/g)].map((m) => m[1]))) problems.push(`<style>의 @${what}은(는) 쓸 수 없어 뺐음.${what === "keyframes" ? " 움직임 없이 처음부터 다 보이게 적는다" : ""}`);

  const html = readable(section);
  const twice = read(html);
  if (!twice || twice.outerHTML !== section.outerHTML || sweep(twice).length) return emptied();
  return { no, html, css: scoped(css, no, self, others, own, refs), written, words: wordsOf(section), notes, title, problems };
}

/** The source of a slide, with the numbers of its charts and diagrams in single quotes so that a person can read them. */
function readable(section: Element): string {
  const said: string[] = [];
  const MARK = "\ue000"; // a letter that nobody writes
  const copy = section.cloneNode(true) as Element;
  for (const el of copy.querySelectorAll("[data-chart],[data-diagram]"))
    for (const name of ["data-chart", "data-diagram"]) if (el.hasAttribute(name)) el.setAttribute(name, `${MARK}${said.push(el.getAttribute(name)!) - 1}`);
  const quote = (s: string) => s.replace(/[&<>']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;" })[c]!);
  return copy.outerHTML.replace(new RegExp(` (data-(?:chart|diagram))="${MARK}(\\d+)"`, "g"), (whole, name, n) => (said[n] === undefined ? whole : ` ${name}='${quote(said[n])}'`));
}

/** Copies of copies: ten uses in each of five groups are a hundred thousand shapes. Takes out those that come to too many, or go round in a circle. */
function unfold(section: Element): number {
  const named = new Map<string, Element>();
  for (const e of section.querySelectorAll("[id]")) if (!named.has(e.id)) named.set(e.id, e);
  const known = new Map<Element, number>();
  const weigh = (el: Element, path: Element[]): number => {
    if (known.has(el)) return known.get(el)!;
    if (path.includes(el)) return Infinity;
    let n = 1;
    for (const child of el.children) n += weigh(child, [...path, el]);
    const target = el.localName === "use" && named.get((el.getAttribute("href") ?? el.getAttribute("xlink:href") ?? "").slice(1));
    if (target) n += weigh(target, [...path, el]);
    known.set(el, n);
    return n;
  };
  let [sum, gone] = [0, 0];
  for (const use of section.querySelectorAll("use")) {
    const n = weigh(use, []);
    if (sum + n > SHAPES) use.remove(), gone++;
    else sum += n;
  }
  return gone;
}

// ---- only what is known -------------------------------------------------------------------------------------------

/** Takes everything out that is not on the lists, and says what that was. */
function sweep(el: Element, gone: string[] = []): string[] {
  for (const node of [...el.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    let child = node as Element;
    const plain = plainOf(child);
    if (plain) {
      const box = child.ownerDocument.createElement(plain);
      for (const { name, value } of child.attributes) if (EVERYWHERE.test(name)) box.setAttribute(name, value);
      box.append(...child.childNodes);
      child.replaceWith(box);
      child = box;
    }
    const inside = el.namespaceURI === SVG;
    const known = node.nodeType === Node.ELEMENT_NODE && ELEMENTS[child.namespaceURI as typeof SVG]?.has(child.localName);
    // HTML in the middle of a drawing, or a piece of a drawing outside of one, will be read as something else next time.
    if (known && (child.namespaceURI === SVG ? inside || child.localName === "svg" : !inside)) sweep(child, gone);
    else gone.push(child.nodeName), child.remove();
  }
  for (const { name, value } of [...el.attributes]) {
    const drop = () => (gone.push(name), el.removeAttribute(name));
    if (Object.hasOwn(HEAVY, name) && value.split(/[\s,]+/).some((n) => !(+n <= HEAVY[name]))) el.setAttribute(name, String(HEAVY[name]));
    if (!EVERYWHERE.test(name) && !ATTRIBUTES[el.namespaceURI as typeof SVG]?.has(name)) drop();
    else if (/(?:^|:)href$/.test(name)) {
      // Letters that cannot be seen are left out by a browser before it looks where a link goes.
      const to = value.replace(/[\0-\x20\x7f-\xa0]/g, "");
      if (to.startsWith("#")) to !== value && el.setAttribute(name, to);
      else if (el.localName !== "image" || !PICTURE.test(value)) drop();
    } else if (name === "src") PICTURE.test(value) || drop();
    else if (name === "id") /^[^\s"'()\\<>#]+$/.test(value) || drop();
    else if (name === "style") {
      if (isSimple(value)) continue;
      const { style } = el as HTMLElement;
      gone.push(...tame(style));
      style.cssText ? el.setAttribute(name, style.cssText) : el.removeAttribute(name);
    } else if (!SAYS.test(name) && (calls(value) || (name === "visibility" && value !== "hidden"))) drop();
  }
  return gone;
}

/** The slide the way a browser finds it in the file. Null when it is not one slide with nothing before or behind it. */
function read(html: string): HTMLElement | null {
  const { body } = new DOMParser().parseFromString(`<!doctype html><main>${html}</main><i></i>`, "text/html");
  const [main, end] = body.children;
  const [slide] = main.children;
  return body.children.length === 2 && end.localName === "i" && main.childNodes.length === 1 && slide?.localName === "section" ? (slide as HTMLElement) : null;
}

/**
 * What was swept is written out and read again until both are the same. Taking things out can leave a box in a place where
 * a browser would close the paragraph round it, and that is no harm. But when something comes to light that was not there
 * the first time, it was hidden on purpose: then there is no slide.
 */
function settle(section: HTMLElement): HTMLElement | null {
  for (let round = 0; round < 4; round++) {
    const html = section.outerHTML;
    const again = read(html);
    if (!again || sweep(again).length) return null;
    if (again.outerHTML === html) return again;
    section = again;
  }
  return null;
}

// ---- CSS ------------------------------------------------------------------------------------------------------------

/** An address inside the slide itself: a name in it, or a picture that is all there. */
const DATA_PIC = "data:image\\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\\.microsoft\\.icon)[;,][a-z0-9+/=._~:%-]*";
const OWN = new RegExp(`url\\(\\s*(?:"#[^"'\\\\()\\s;]*"|'#[^"'\\\\()\\s;]*'|#[^\\s"'\\\\();]*|"${DATA_PIC}"|'${DATA_PIC}'|${DATA_PIC})\\s*\\)`, "gi");
const CALLS = /url\s*\(|(?:^|[^\w-])(?:src|image|element|expression)\s*\(|image-set|@import|@font-face|<url|javascript:|behaviou?r\s*:|-moz-binding/i;

/**
 * Does this ask for anything from outside? Letters may be written as numbers in CSS (u\72l is url), and what looks
 * harmless may change its face when somebody undoes them, so it is looked at until there is nothing left to undo.
 */
function calls(css: string): boolean {
  for (let round = 0; round < 12; round++) {
    if (CALLS.test(css.replace(OWN, "own"))) return true;
    const next = css.replace(/\\(?:([0-9a-f]{1,6})\s?|([^]))/gi, (_, code, letter) => (code ? String.fromCodePoint(Math.min(parseInt(code, 16) || 0xfffd, 0x10ffff)) : letter));
    if (next === css) return false;
    css = next;
  }
  return true; // nobody writes letters like that by accident
}

/** Declarations that can stay as they were written, in the words and colours of the model. */
const isSimple = (css: string) => !/[\\<@{}\n\r]|\/\*|url\s*\(|fixed|visibility|transition|animation|filter|!|\ball\s*:|position\s*:\s*var/i.test(css) && !calls(css);

/** A blur over half the slide, in boxes that stand in each other, takes gigabytes. */
const isLight = (filter: string) => !/calc|var\(|env\(/i.test(filter) && [...filter.replace(/url\([^)]*\)/gi, "").matchAll(/([\d.]+)(px|[a-z]+)/gi)].every(([, n, unit]) => {
  const u = unit.toLowerCase();
  return /^(?:deg|rad|turn|s)$/.test(u) || +n <= (u === "px" ? 60 : /^r?em$/.test(u) ? 3 : 0);
});

/** Goes through declarations as the browser itself has read them. Says which ones had to go. */
function tame(style: CSSStyleDeclaration): string[] {
  const gone: string[] = [];
  const drop = (name: string) => (gone.push(name), style.removeProperty(name));
  for (const name of [...style]) {
    const value = style.getPropertyValue(name);
    if (calls(value) || (/filter$/.test(name) && !isLight(value)) || (name === "position" && !/^(?:static|relative|absolute|sticky|fixed)$/.test(value))) drop(name);
    // It would stay on the screen, or shine through, while other slides are shown. "all" sets the visibility too.
    else if (name === "all" || (name === "visibility" && value !== "hidden") || /^(?:-webkit-)?(?:transition|animation)/.test(name)) drop(name);
    else if (name === "position" && value === "fixed") gone.push(name), style.setProperty(name, "absolute", style.getPropertyPriority(name));
  }
  // The parts of a shorthand with var() in it read as empty, and only the whole shows what it says.
  if (calls(style.cssText)) for (const name of [...style]) if (!style.getPropertyValue(name)) drop(name);
  if (calls(style.cssText)) gone.push("style"), (style.cssText = "");
  return gone;
}

type Owner = { cssRules: CSSRuleList; deleteRule(i: number): void };

/** Rules a slide brought along work on that slide alone. What goes into the deck is what the browser understood of them. */
function scoped(css: string, no: number, self: string, others: number[], own: Set<string>, refs: (s: string) => string): string {
  const prune = (owner: Owner) => {
    for (let i = owner.cssRules.length; i--; ) {
      const rule = owner.cssRules[i];
      if (rule instanceof CSSStyleRule) {
        // Inside @scope a selector looks for things within the slide only, so the slide itself and all round it are :scope.
        rule.selectorText = rule.selectorText
          .replace(/(^|,\s*)(?:(?::root|html|body|\.deck)[\s>]+)+(?=[^\s,]*\.scene(?![\w-]))/g, "$1")
          .replace(/(^|,\s*)(?:(?::root|html|body|\.deck)[\s>]+)*(?::root|html|body|\.deck)(?=[\s,>]|$)/g, "$1:scope")
          .replace(/\.scene(?![\w-])|\[data-edit-id="s(\d+)"\]/g, (whole, said) => (others.includes(+said) ? whole : ":scope"))
          .replace(/#((?:[\w-]|[^\x00-\x7f])+)/g, (whole, id) => (own.has(id) ? `#s${no}-${id}` : id === self ? ":scope" : whole));
      } else if (!(rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule || rule instanceof CSSNestedDeclarations)) {
        owner.deleteRule(i);
        continue;
      }
      if ("style" in rule) tame(rule.style), (rule.style.cssText = refs(rule.style.cssText));
      if ("cssRules" in rule) prune(rule);
    }
  };
  const sheetOf = (text: string) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    return sheet;
  };
  const inScope = (text: string) => `@scope (.scene[data-edit-id="s${no}"]){\n${text}\n}`;
  // A </style> among them would end the style sheet of the deck.
  const shut = (text: string) => text.replace(/</g, "\\3c ");
  const sheet = sheetOf(css);
  prune(sheet);
  const rules = [...sheet.cssRules].map((r) => r.cssText).filter((text) => {
    // Read once more where it will stand. A rule that ends anywhere but at its own end is left out.
    const [scope, ...more] = sheetOf(inScope(shut(text))).cssRules;
    return !calls(text) && !more.length && scope instanceof CSSScopeRule && scope.cssRules.length === 1 && scope.cssRules[0].cssText === text;
  });
  return rules.length ? inScope(rules.map(shut).join("\n")) : "";
}

// ---- drawings of the sample, and words ------------------------------------------------------------------------------

/** A drawing of the sample. What it borrows from other places goes once into the `sheet` of the slide. */
function carry(kept: Element, ask: Element, from: Document, sheet: Map<string, Element>): Element {
  const copy = kept.cloneNode(true) as Element;
  const has = new Set([...copy.querySelectorAll("[id]")].map((e) => e.id));
  const frame = (el: Element) => !el.closest(".scene"); // stays in the deck whatever the slides are
  const need = (el: Element) => [el, ...el.querySelectorAll("*")].flatMap((e) => [...e.attributes].flatMap((a) => (/(?:^|:)href$/i.test(a.name) && a.value.startsWith("#") ? [a.value.slice(1)] : [...a.value.matchAll(/url\(\s*["']?#([^"')]+)/g)].map((m) => m[1]))));
  for (let list = need(copy); list.length; ) {
    const next: string[] = [];
    for (const id of new Set(list)) {
      const source = has.has(id) || [...sheet.values()].some((e) => e.id === id || e.querySelector("#" + CSS.escape(id))) ? null : from.getElementById(id);
      if (!source || frame(source)) continue;
      const one = source.cloneNode(true) as Element;
      sheet.set(id, one);
      next.push(...need(one));
    }
    list = next;
  }
  for (const name of ["style", "class", "aria-label", "aria-hidden"]) if (ask.hasAttribute(name)) copy.setAttribute(name, ask.getAttribute(name)!);
  copy.removeAttribute("data-edit-id");
  return copy;
}

/** Marks for the ends of lines and of cells, which no text holds. */
const [BREAK, APART] = ["\u0001", "\u0002"];
/** What the slide says, with a point between numbers that do not belong together. */
function wordsOf(section: Element): string {
  const copy = section.cloneNode(true) as Element;
  for (const el of copy.querySelectorAll(".notes,style,title,desc,[aria-hidden=true],[data-decor]")) el.remove();
  // Letters of one word may be split over several elements: 87<small>곳</small>.
  for (const el of copy.querySelectorAll("br")) el.replaceWith(" "); // 1억<br>2,000만 is one amount
  for (const el of copy.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li,div,text,tspan,dt,dd,figure,figcaption,header,footer,blockquote")) el.before(BREAK), el.after(BREAK);
  for (const el of copy.querySelectorAll("td,th")) el.before(APART), el.after(APART);
  // A badge 3 beside 6분 is not 36. Only a number that rolls has every digit in an element of its own, and then there are three or more.
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  const said = texts.map((n) => n.data);
  const rolls = (at: number) => {
    let [from, to] = [at, at];
    while (/^[\d,.]$/.test(said[from - 1] ?? "")) from--;
    while (/^[\d,.]$/.test(said[to] ?? "")) to++;
    return to - from > 2 && from < at && to > at;
  };
  texts.forEach((n, i) => i && /\d$/.test(said[i - 1]) && /^\d/.test(said[i]) && !rolls(i) && (n.data = APART + n.data));
  const out: string[] = [copy.textContent ?? ""];
  for (const el of copy.querySelectorAll("[data-chart],[data-diagram]")) {
    try {
      const spec = JSON.parse(el.getAttribute("data-chart") ?? el.getAttribute("data-diagram")!);
      // What the numbers are written with counts as a part of them: 48 with the format 0"억 원" is read as 48억 원.
      const dig = (v: unknown, name = "", format = ""): void => {
        if (SHAPED.test(name) || (spec.type === "matrix" && /^[xy]$/.test(name) && typeof v === "number")) return;
        if (Array.isArray(v)) v.forEach((x) => dig(x, name, format));
        else if (v && typeof v === "object" && "color" in v && v.color === "none" && "values" in v && Array.isArray(v.values)) {
          // The part of a waterfall nobody sees, but for the points that have a color of their own.
          const seen = "colors" in v && Array.isArray(v.colors) ? v.colors : [];
          dig(v.values.filter((_, i) => seen[i]), "values", "format" in v ? String(v.format) : format);
        } else if (v && typeof v === "object") {
          const own = "format" in v ? String(v.format) : format;
          Object.entries(v).forEach(([k, x]) => dig(x, k, own));
        } else if (typeof v === "number" && !/^(?:min|max|step|x)$/.test(name)) {
          const [, unit] = format.split(";")[0].match(/[0#]"([^"]+)"/) ?? [];
          out.push(`${APART}${v}${unit ?? ""}${APART}`);
        } else if (typeof v === "string" || typeof v === "number") out.push(`${APART}${v}${APART}`);
      };
      dig(spec);
    } catch {
      // The drawing itself will say what is wrong with it.
    }
  }
  return out
    .join("")
    .replace(/[\s\u0001]*\u0002[\s\u0001\u0002]*/g, " · ")
    .replace(/\s*\u0001[\s\u0001]*(?=[^\p{L}\p{N}\s]{0,2}\d)/gu, " · ") // 12만 and 15만 one under the other are two numbers, 48 and 억 원 are one
    .replace(/[\s\u0001]+/g, " ")
    .replace(/^[ ·]+|[ ·]+$/g, "");
}
