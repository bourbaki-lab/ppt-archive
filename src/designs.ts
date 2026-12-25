import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const HOME = join(import.meta.dir, "..");

export type Design = {
  id: string;
  name: string;
  nameEn: string;
  group: string;
  look: string;
  fits: string;
  mood: string;
  /** ground, ink, then the strong colours */
  colors: string[];
  sample: string;
  slides: { title: string; role?: string }[];
  rules: string[];
  avoid: string[];
  /** Slides of the sample where PowerPoint gets a photograph (docs/photos.ts): of a drawing, or only of the texture behind it. */
  photos?: { art?: number[]; ground?: number[] };
};
export type Group = { key: string; name: string; when: string };
export type Chart = { id: string; name: string; nameEn: string; group: string; needs: string; use: string; watch: string; /** the JSON of data-chart or data-diagram, an HTML table, or a picture to rewrite */ chart?: { type: string }; diagram?: { type: string }; table?: boolean; part?: string };
export type Palette = { id: string; name: string; nameEn: string; note: string; colors: Record<"bg" | "surface" | "ink" | "muted" | "primary" | "accent" | "alert", string>; fonts: { head: string; body: string } };
export type Look = { id: string; name: string; nameEn: string; from: string; note: string; colors: string[] | Record<string, string>; serif: boolean; rules: string[]; avoid: string[] };
export type Frame = { id: string; name: string; nameEn: string; when: string; minutes: string; slides: string[]; tips: string[]; designs: string[] };
export type Device = { id: string; name: string; nameEn: string; how: string; slides: string; example: string; watch: string };

const json = <T>(path: string): T => JSON.parse(readFileSync(join(HOME, path), "utf8"));

export const groups = () => json<Group[]>("designs/groups.json");
export const designs = (): Design[] => {
  const order = groups().map((g) => g.key);
  return readdirSync(join(HOME, "designs"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => json<Design>(`designs/${d.name}/design.json`))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
};
export const charts = () => json<{ groups: { key: string; title: string; question: string }[]; charts: Chart[] }>("guide/charts.json");
export const palettes = () => json<Palette[]>("guide/palettes.json");
export const looks = () => json<Look[]>("guide/looks.json");
export const stories = () => json<{ frames: Frame[]; devices: Device[] }>("guide/stories.json");
export const deckOf = (id: string) => join(HOME, "designs", id, "deck.html");

/** Everything that answers to a name exactly. */
export const named = <T extends { id: string; name: string }>(list: T[], name: string) => list.filter((x) => x.id === name.toLowerCase() || x.name === name);

/** The one thing a person means by a name: exact id or name first, then the only partial match. */
export function pick<T extends { id: string; name: string; nameEn: string }>(list: T[], name: string): T | null {
  const plain = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s·\-_/]/g, "");
  const want = plain(name);
  const names = (t: T) => [t.id, t.name, t.nameEn].map(plain);
  const exact = list.find((t) => names(t).includes(want));
  if (exact) return exact;
  const partly = list.filter((t) => names(t).some((n) => n.includes(want)));
  return partly.length === 1 ? partly[0] : null;
}
