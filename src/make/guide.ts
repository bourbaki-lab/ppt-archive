// What the models are told comes out of the same files people and other agents read, so the two cannot drift apart.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { charts, deckOf, designs, HOME, stories, type Design, groups } from "../designs.ts";

const read = (path: string) => readFileSync(join(HOME, path), "utf8");

/** One part of SKILL.md, without the sentences that are about running commands. */
export function skill(title: string): string {
  const all = read("SKILL.md");
  const from = all.indexOf(`\n## ${title}\n`);
  if (from < 0) throw new Error(`SKILL.md에 '${title}'이 없습니다.`);
  const to = all.indexOf("\n## ", from + 5);
  return all.slice(from + `\n## ${title}\n`.length, to < 0 ? undefined : to).split(/(?<=\.) |(?<=\n)/).filter((s) => !/`hanjang (?:show|list|draw)|시작하기 전에 이렇게|--main --point/.test(s)).join(" ").replace(/\n /g, "\n").replace(/```text[\s\S]*?```/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
}

/** Everything a plan may ask to be shown, and how each is written. */
export const SHOWS = { words: "그림 없이 글을 크게", number: "숫자 하나를 크게", table: "표", scene: "svg로 직접 그린 장면", picture: "자료에 든 사진이나 그림" };
export const drawn = () => charts().charts.filter((c) => c.chart || c.diagram || c.table);
export const knowsShow = (id: string) => Object.hasOwn(SHOWS, id) || drawn().some((c) => c.id === id);
export const showName = (id: string) => Object.hasOwn(SHOWS, id) ? (SHOWS as Record<string, string>)[id] : drawn().find((c) => c.id === id)?.name ?? id;

/** How to write down the drawings these slides need, and no others. */
export function drawingHelp(ids: string[]): string {
  const wanted = drawn().filter((c) => ids.includes(c.id));
  const parts: string[] = [];
  if (wanted.some((c) => c.chart)) parts.push("### 차트(data-chart)\n" + read("guide/charts.md").split("\n## 보기")[0].replace(/^# .*\n/, "").trim());
  if (wanted.some((c) => c.diagram)) {
    const all = read("guide/diagrams.md");
    const kinds = new Set(wanted.flatMap((c) => (c.diagram ? [c.diagram.type] : [])));
    const each = all.split(/\n(?=\*\*[^*]+\*\* `)/).slice(1).filter((s) => kinds.has(s.match(/`(\w+)`/)![1])).map((s) => s.split("\n### ")[0].split("\n숫자 꼴(")[0].trim());
    parts.push("### 인포그래픽(data-diagram)\n" + all.split("\n## 열일곱 가지")[0].split("```html")[0].replace(/^# .*\n/, "").replace(/\n어떤 말에[^\n]*/, "").trim() + "\n" + all.slice(all.indexOf("- 칸 크기는"), all.indexOf("\n## 열일곱 가지")).trim() + "\n\n" + each.join("\n\n"));
  }
  parts.push(...wanted.map((c) => `- ${c.name}: ${c.use} 조심할 것: ${c.watch}${c.chart || c.diagram ? `\n  보기: ${JSON.stringify(c.chart ?? c.diagram)}` : ""}`));
  return parts.join("\n\n");
}

/** What a slide draws already, by its names in the guide, whatever the plan had in mind for it. */
export function drawnIn(html: string): string[] {
  return [...html.matchAll(/\sdata-(chart|diagram)\s*=\s*(["'])([\s\S]*?)\2/gi)].flatMap(([, attribute, , spec]) => {
    const kind = attribute.toLowerCase();
    const type = spec.replace(/&quot;/g, '"').match(/"type"\s*:\s*"([\w-]+)"/)?.[1];
    const like = drawn().filter((c) => (kind === "chart" ? c.chart : c.diagram));
    return (like.find((c) => (c.chart ?? c.diagram)!.type === type) ?? (kind === "chart" ? like[0] : undefined))?.id ?? [];
  });
}

const SHELL = /^\s*(?:\.is-deck|\.hud|@keyframes (?:hud|slide-in)|@media|html,body\{|\.deck,\.is-deck|\.scene,\.is-deck|\.notes,\.hud|\*\{box-sizing|\/\* (?:스크립트가 없으면|발표 모드 \*))/;

export type Sample = { design: Design; html: string; css: string; slides: string[] };

/** A design to learn from: its rules, its style without the frame all decks share, and its slides with the big drawings folded. */
export async function sampleOf(id: string): Promise<Sample> {
  const design = designs().find((d) => d.id === id);
  if (!design) throw new Error(`없는 디자인입니다: ${id}`);
  return sampleFrom(design, await Bun.file(deckOf(id)).text());
}

/** The same from a deck of this design that was changed, in its colours for one. */
export function sampleFrom(design: Design, html: string): Sample {
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n").split("\n").filter((l) => l.trim() && !SHELL.test(l)).join("\n");
  const slides = html.split(/(?=<section\b[^>]*\sclass="(?:[^"]*\s)?scene[\s"])/).slice(1).map((s, i) => fold(s.slice(0, s.lastIndexOf("</section>") + 10), i));
  return { design, html, css, slides };
}

/** Drawings are most of a slide. A long one is only named, and can be asked back by that name. */
function fold(slide: string, at: number): string {
  let n = 0;
  return slide.replace(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/g, (whole, attrs: string, inside: string) => {
    const key = `${at + 1}-${++n}`;
    if (/\swidth="0"/.test(attrs)) return ""; // a cupboard of shapes for the other drawings, nothing one sees
    return inside.length < 700 ? whole.replace("<svg", `<svg data-keep="${key}"`) : `<svg data-keep="${key}"${attrs}><!-- 그림 ${inside.length}자 --></svg>`;
  }).replace(/(data-(?:chart|diagram)=)'([^']{900})[^']*'/g, "$1'$2…'").replace(/\n\s*/g, "\n");
}

export const frames = () => stories().frames.map((f) => `- ${f.name}(${f.when}): ${f.slides.map((s) => s.split(" → ")[0]).join(" / ")}`).join("\n");

/** The catalogue a plan chooses designs from. Models like what stands first, so every material gets an order of its own. */
export function catalogue(short: boolean, material: string): string {
  const kind = new Map(groups().map((g) => [g.key, g.name]));
  const place = (id: string) => Bun.hash.crc32(id + material.slice(0, 5000));
  const dark = (hex: string) => parseInt(hex.slice(1, 3), 16) * 0.3 + parseInt(hex.slice(3, 5), 16) * 0.59 + parseInt(hex.slice(5, 7), 16) * 0.11 < 110;
  return [...designs()].sort((a, b) => place(a.id) - place(b.id)).map((d) => [d.id, d.name, kind.get(d.group), d.fits, d.mood, ...(short ? [] : [d.look]), dark(d.colors[0]) ? "어두운 바탕" : "밝은 바탕", ...(d.photos?.art ? [`그림이 사진으로 바뀌는 장 ${d.photos.art.length}/${d.slides.length}`] : [])].join(" | ")).join("\n");
}
