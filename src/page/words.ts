import { PICTURE } from "./charts.ts";

/** Every element, and with more weight than a deck's own `!important`. */
const ANY = ":not(#_#_)";
const HIDE =
  `text${ANY}{visibility:hidden!important}[data-clipped]${ANY}{background:none!important}${ANY}::marker{color:transparent!important}` +
  `${ANY}{-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important}`;
const ALONE =
  `:is(path,rect,circle,ellipse,line,polyline,polygon,image,img,video,canvas)${ANY}{visibility:hidden!important}` +
  `${ANY},${ANY}::before,${ANY}::after{background:none!important;border-color:transparent!important;outline-color:transparent!important;box-shadow:none!important;text-shadow:none!important}`;
let style: HTMLStyleElement | null = null;
const wear = (css: string) => {
  style?.remove();
  style = document.head.appendChild(document.createElement("style"));
  style.textContent = css;
};

/** Take the words off the slides and leave everything behind them, until `showAll`. */
export function hideWords(): void {
  for (const el of document.querySelectorAll(".deck *")) if (/text/.test(getComputedStyle(el).webkitBackgroundClip)) el.setAttribute("data-clipped", "");
  wear(HIDE);
}

/** The other way round: leave the words and nothing else, until `showAll`. */
export function hideGround(): void {
  wear(ALONE);
}

/** Leave the ground that the drawn charts and diagrams stand on, until `showAll`. */
export function hideDrawings(): void {
  wear(`:is(${PICTURE})${ANY}{opacity:0!important}`);
}

export function showAll(): void {
  style?.remove();
  for (const el of document.querySelectorAll("[data-clipped]")) el.removeAttribute("data-clipped");
}
