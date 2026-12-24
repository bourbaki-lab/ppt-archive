export type SlidePlan = {
  /** a conclusion in one sentence */
  title: string;
  /** what the speaker wants understood here */
  say: string;
  /** what has to stand on the slide, copied exactly from the material, each with its place: "저녁 48건 [3쪽]" */
  facts: string[];
  /** a chart or diagram of guide/charts.json, or one of SHOWS */
  shows: string;
  /** names of pictures from the material: 그림1, 로고2 */
  pictures: string[];
  /** when an original is kept: its pages that stand here */
  pages?: number[];
};
export type Suggestion = { id: string; why: string };
export type Plan = {
  title: string;
  audience: string;
  minutes: number;
  aim: string;
  slides: SlidePlan[];
  /** the slide, counted from 1, that shows best what this deck will look like */
  telling: number;
  designs: Suggestion[];
};
/** How few and how many slides a deck may have. */
export const FEWEST = 3;
export const MANIEST = 60;
/** What the person said along with the files. `slides` is how many they want, 0 when that is left to the material. */
export type Wish = { words: string; slides: number; /** what is a presentation already is told anew, instead of being kept as it is */ anew?: boolean };

export type Slide = { html: string; css: string };
