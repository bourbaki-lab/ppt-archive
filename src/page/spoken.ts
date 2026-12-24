import type { Node } from "../types.ts";
import type { Sheet } from "./sheet.ts";

const HUSHED = "[aria-hidden=true],[data-decor]";
const PICTURE = "svg,img,canvas,video,iframe,object,embed,table,[data-chart]";

/**
 * What a screen reader will say in PowerPoint. A picture is told once, by its own label, and its other parts only decorate.
 * So does everything CSS paints. A picture nobody described stays unmarked: PowerPoint's accessibility check should find it.
 */
export function describe(sheet: Sheet): void {
  const pictures = new Map<Element, Node[]>();
  const hushed = (n: Node) => !!sheet.from.get(n)?.closest(HUSHED);
  for (const n of sheet.out) {
    if (n.k === "group") for (const k of n.kids) if (k.k === "shape" && k.text && hushed(k)) k.decor = true;
    if (n.k === "text" || (n.k === "shape" && n.text)) {
      if (hushed(n)) n.decor = true;
      continue;
    }
    const el = sheet.from.get(n);
    const picture = el?.closest('[role="img"]') ?? el?.closest("[data-diagram]") ?? el?.closest(PICTURE);
    if (!picture || picture.closest("[aria-hidden=true]")) n.decor = true;
    else pictures.set(picture, [...(pictures.get(picture) ?? []), n]);
  }
  for (const [el, parts] of pictures) {
    const whole = parts.find((n) => n.k === "group") ?? parts.find((n) => n.k !== "shape") ?? parts[0];
    for (const n of parts) if (n !== whole) n.decor = true;
    const says = el.getAttribute("aria-label") || el.getAttribute("alt") || el.querySelector(":scope > title")?.textContent || "";
    if (says.trim()) whole.alt = says.trim().replace(/\s+/g, " ");
    else if (el.getAttribute("alt") === "") whole.decor = true;
  }
  // The group speaks for the photographs in it.
  for (const n of sheet.out) if (n.k === "group" && (n.alt || n.decor)) for (const k of n.kids) if (k.k !== "shape") k.decor = true;
}
