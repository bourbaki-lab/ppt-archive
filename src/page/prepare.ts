/** Rewrites that make a slide measurable. They change the open page only, never the file. */

/** ::before and ::after become real elements so their boxes and words can be read. Returns the way back. */
export function realisePseudo(scene: HTMLElement): () => void {
  const counters = new Map<string, number>();
  const count = (cs: CSSStyleDeclaration) => {
    for (const [, name, n] of cs.counterReset.matchAll(/([\w-]+) (-?\d+)/g)) counters.set(name, +n);
    for (const [, name, n] of cs.counterIncrement.matchAll(/([\w-]+) (-?\d+)/g)) counters.set(name, (counters.get(name) ?? 0) + +n);
  };
  const plans: { el: HTMLElement; which: "::before" | "::after"; css: string; text: string }[] = [];
  const read = (el: HTMLElement, which: "::before" | "::after") => {
    const cs = getComputedStyle(el, which);
    if (cs.content === "none" || cs.content === "normal" || cs.display === "none") return;
    count(cs);
    let css = "";
    for (let i = 0; i < cs.length; i++) css += `${cs[i]}:${cs.getPropertyValue(cs[i])};`;
    plans.push({ el, which, css, text: generated(cs.content, counters, el) });
  };
  const visit = (el: HTMLElement) => {
    count(getComputedStyle(el));
    read(el, "::before");
    for (const k of el.children) if (k instanceof HTMLElement) visit(k);
    read(el, "::after");
  };
  visit(scene);
  const copies: Element[] = [];
  for (const { el, which, css, text } of plans) {
    const copy = document.createElement("x-pseudo");
    copy.textContent = text;
    copy.setAttribute("style", css + "content:normal;animation:none;transition:none");
    el.dataset.px = (el.dataset.px ?? "") + which.slice(2, 3);
    which === "::before" ? el.prepend(copy) : el.append(copy);
    copies.push(copy);
  }
  const undo = () => {
    copies.forEach((c) => c.remove());
    plans.forEach(({ el }) => delete el.dataset.px);
  };
  if (document.getElementById("hanjang-px")) return undo;
  const style = document.createElement("style");
  style.id = "hanjang-px";
  style.textContent = `[data-px*=b]::before{content:none!important}[data-px*=a]::after{content:none!important}`;
  document.head.append(style);
  return undo;
}

/** The words of a `content` value: strings, attr() is already resolved by the browser, counters are not. */
function generated(content: string, counters: Map<string, number>, el: Element): string {
  let out = "";
  for (const m of content.matchAll(/"((?:[^"\\]|\\.)*)"|counters?\(\s*([\w-]+)[^)]*?(?:,\s*([\w-]+)\s*)?\)|attr\(\s*([\w-]+)[^)]*\)/g)) {
    if (m[1] !== undefined) out += m[1].replace(/\\(?:([0-9a-f]{1,6}) ?|(.))/gi, (_, h, letter) => (h ? String.fromCodePoint(Math.min(parseInt(h, 16) || 0xfffd, 0x10ffff)) : letter));
    else if (m[4]) out += el.getAttribute(m[4]) ?? "";
    else {
      const n = counters.get(m[2]) ?? 0;
      if (m[3] === "decimal-leading-zero") out += String(n).padStart(2, "0");
      else if (/alpha|latin/.test(m[3] ?? "") && n >= 1) {
        let k = n;
        let letters = "";
        const base = m[3].startsWith("upper") ? 65 : 97;
        while (k > 0) {
          k--;
          letters = String.fromCharCode(base + (k % 26)) + letters;
          k = Math.floor(k / 26);
        }
        out += letters;
      } else out += String(n);
    }
  }
  return out;
}

/** <use> becomes a copy of what it points to. One that points to a thing it stands in draws nothing, and copies of copies end somewhere. */
export function expandUse(scene: HTMLElement): void {
  const NS = "http://www.w3.org/2000/svg";
  let copies = 0;
  for (let round = 0; round < 6; round++) {
    const uses = [...scene.querySelectorAll<SVGUseElement>("use")];
    if (!uses.length) return;
    for (const use of uses) {
      let target = document.getElementById((use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? "").slice(1));
      if (target?.contains(use) || (copies += target?.querySelectorAll("*").length ?? 0) > 50_000) target = null;
      const outer = document.createElementNS(NS, "g");
      for (const a of use.attributes) if (!/^(xlink:)?href$|^(x|y|width|height|id)$/.test(a.name)) outer.setAttribute(a.name, a.value);
      if (target?.closest("[data-decor]")) outer.setAttribute("data-decor", "");
      const inner = document.createElementNS(NS, "g");
      const [x, y] = [+(use.getAttribute("x") ?? 0), +(use.getAttribute("y") ?? 0)];
      let shift = `translate(${x} ${y})`;
      const view = target?.tagName === "symbol" ? target.getAttribute("viewBox") : null;
      if (view) {
        const [vx, vy, vw, vh] = view.trim().split(/[ ,]+/).map(Number);
        // Without a size of its own it fills the drawing it stands in.
        if (vw > 0 && vh > 0) {
          const around = use.ownerSVGElement!;
          const room = around.viewBox.baseVal?.width ? around.viewBox.baseVal : { width: around.clientWidth, height: around.clientHeight };
          const [w, h] = (["width", "height"] as const).map((k) => (use.hasAttribute(k) ? use[k].baseVal.value : room[k]));
          const k = Math.min(w / vw, h / vh);
          shift += ` translate(${(w - vw * k) / 2} ${(h - vh * k) / 2}) scale(${k}) translate(${-vx} ${-vy})`;
          // Seen through the frame it was given, as a <symbol> is.
          if (getComputedStyle(target!).overflow !== "visible") inner.setAttribute("data-frame", `${x} ${y} ${w} ${h}`);
        }
      }
      inner.setAttribute("transform", shift);
      if (target?.tagName === "symbol") for (const c of target.children) inner.append(c.cloneNode(true));
      else if (target) {
        const c = target.cloneNode(true) as Element;
        c.removeAttribute("id");
        inner.append(c);
      }
      outer.append(inner);
      use.replaceWith(outer);
    }
  }
}

export type Turn = { m: DOMMatrix; origin: [number, number] };
const MOVES = ["transform", "rotate", "translate", "scale"];

/**
 * Take HTML transforms off the layout and remember them. Boxes are then measured upright and the
 * transform is applied to points afterwards, which is what a rotated PowerPoint shape needs.
 * `restore` puts them back, for the photographs.
 */
export function liftTransforms(scene: HTMLElement): { turns: Map<Element, Turn>; restore(): void } {
  const turns = new Map<Element, Turn>();
  for (const el of scene.querySelectorAll<HTMLElement>("*")) {
    if (el instanceof SVGElement && el.tagName !== "svg") continue;
    const cs = getComputedStyle(el);
    if ([cs.transform, cs.rotate, cs.translate, cs.scale].every((v) => v === "none")) continue;
    // The browser ignores a transform on words inside a line.
    if (cs.display === "inline" && !/^(img|svg|canvas|video)$/i.test(el.tagName)) continue;
    const m = new DOMMatrix();
    const px = (v: string, base: number) => (v.endsWith("%") ? (parseFloat(v) / 100) * base : parseFloat(v) || 0);
    if (cs.translate !== "none") {
      const [a, b = "0"] = cs.translate.split(" ");
      const box = el instanceof SVGElement ? (el as Element).getBoundingClientRect() : { width: el.offsetWidth, height: el.offsetHeight };
      m.translateSelf(px(a, box.width), px(b, box.height));
    }
    if (cs.rotate !== "none") m.rotateSelf(parseFloat(cs.rotate));
    if (cs.scale !== "none") {
      const [a, b] = cs.scale.split(" ").map(Number);
      m.scaleSelf(a, b ?? a);
    }
    if (cs.transform !== "none") m.multiplySelf(new DOMMatrix(cs.transform));
    const o = cs.transformOrigin.split(" ").map(parseFloat);
    turns.set(el, { m, origin: [o[0], o[1]] });
  }
  const before = [...turns.keys()].map((el) => [el, el.getAttribute("style")] as const);
  for (const el of turns.keys()) for (const p of MOVES) (el as HTMLElement).style.setProperty(p, "none", "important");
  return {
    turns,
    restore() {
      for (const [el, style] of before) style === null ? el.removeAttribute("style") : el.setAttribute("style", style);
    },
  };
}
