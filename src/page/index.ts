import { auditSlide } from "./audit.ts";
import { drawCharts } from "./charts.ts";
import { cleanSlides } from "./clean.ts";
import { extractSlide } from "./extract.ts";
import { learnFaces, standsOf } from "./fonts.ts";
import { hideDrawings, hideGround, hideWords, showAll } from "./words.ts";

/** What the outside may call through page.evaluate. */
const api = { cleanSlides, auditSlide, extractSlide, drawCharts, hideWords, hideGround, hideDrawings, showAll, standsOf, learnFaces: () => learnFaces(document.querySelectorAll(".deck > .scene")) };
export type PageApi = typeof api;
(globalThis as unknown as { hanjang: PageApi }).hanjang = api;
