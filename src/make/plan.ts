import { designs } from "../designs.ts";
import { askJson } from "../llm/index.ts";
import type { Model } from "../llm/types.ts";
import type { Material } from "../material/index.ts";
import { catalogue, drawn, frames, knowsShow, SHOWS, skill } from "./guide.ts";
import { fenced } from "./material.ts";
import type { Original } from "./original.ts";
import { MANIEST, type Plan, type SlidePlan, type Suggestion, type Wish } from "./types.ts";

export const SHOWN = 5;

const DESIGNS = `- \`designs\`에 아래 목록의 이름 열 개를 알맞은 차례로 적는다. 앞의 ${SHOWN}개를 사람에게 먼저 보여 준다.`;

const SYSTEM = () => `너는 발표 자료를 짜는 편집자다. 사람이 올린 자료를 읽고, 그 자료로 할 발표의 순서를 짜고, 어울리는 디자인을 고른다. JSON 하나만 답한다.

## 순서 짜기
- 자료를 줄이는 일이 아니라 발표를 짜는 일이다. 듣는 사람이 무엇을 알고 무엇을 하게 할지 먼저 정하고, 거기에 필요한 것만 고른다.
- 사람이 바라는 것(듣는 사람, 시간, 장수, 강조할 것)을 적었으면 그대로 따른다. 적지 않았으면 자료를 보고 가장 그럴듯한 쪽으로 정한다.
- 장수는 '바라는 것'의 끝에 적힌 대로 한다. 많으면 이야기를 몇 부분으로 나누고 한 장에 한 가지씩 담는다. 같은 말을 되풀이하거나 자료에 없는 것을 지어내서 채우지 않는다.
- 제목은 낱말이 아니라 결론 문장이다. 제목만 이어 읽어도 이야기가 되어야 한다. 서른네 글자를 넘기지 않는다. 첫 장은 표지다. 마지막 장은 듣는 사람이 할 일이나 정할 것이다. "감사합니다"나 "목차"만 있는 장은 만들지 않는다.
- 자료가 한국어가 아니어도, 사람이 다른 말로 해 달라고 하지 않았으면 한국어로 쓴다.
- 쉬운 말로 쓴다. 번역투와 과장, 줄표(—)를 쓰지 않는다.

## 이야기 뼈대(하나를 골라 이 자료에 맞게 고쳐 쓴다)
${frames()}

## 장마다 보여 줄 것
${skill("그림 고르기")}

\`shows\`에는 아래 이름 가운데 하나만 적는다.
${Object.entries(SHOWS).map(([id, name]) => `${id}(${name})`).join(", ")}, ${drawn().map((c) => `${c.id}(${c.name})`).join(", ")}

## 사실
- \`facts\`에는 그 장에 쓸 사실과 숫자를 자료에 적힌 그대로 옮기고 있던 자리를 붙인다(파일이 여럿이면 파일 이름도: [2025년 결산.pdf 3쪽]). 장을 쓰는 사람은 이것을 보고 쓰니 빠뜨리지 않는다. 차트를 그릴 장이면 막대와 점 하나하나의 이름과 값을 모두 옮긴다.
- 자료에 없는 숫자, 이름, 날짜, 사례를 만들지 않는다. 자료의 숫자로 셈한 값은 식을 함께 적는다: "차이 6,400원(셈: 14,600 − 8,200 = 6,400)".
- 자료에 '가상 자료'라고 적혀 있으면 그것도 옮긴다.
- 자료에 든 그림은 그 장의 말을 증명할 때만 쓴다. 쓸 그림의 이름을 \`pictures\`에 적고 \`shows\`는 picture로 한다.

## 디자인
${DESIGNS}
- 듣는 사람, 자리, 자료의 성격으로 고른다. 주제가 견본과 같을 필요는 없다.
- 앞의 ${SHOWN}개는 서로 느낌이 뚜렷이 달라야 한다. 첫째는 가장 알맞은 것, 나머지는 다른 길로도 말이 되는 것으로 하고, 한 갈래에서 둘을 넘기지 않는다. 어두운 바탕을 하나 넘게 섞는다. 보고 자료라도 하나쯤은 잡지 기사, 안내문, 큰 글씨처럼 다른 모양을 권한다. 장난스러운 디자인은 자리에 맞을 때만 넣는다.
- "그림이 사진으로 바뀌는" 디자인은 파워포인트에서 그림을 고칠 수 없다. 앞의 ${SHOWN}개에는 많아도 하나만 넣는다.
- \`why\`는 고르는 사람에게 하는 말이다. 이 자료의 무엇이 이 디자인에서 어떻게 보이는지 마흔 글자 안쪽 한 문장으로 쓴다. 존댓말로 쓴다.

## 답하는 꼴
{"title":"발표 제목","audience":"듣는 사람","minutes":10,"aim":"듣고 나서 하게 할 일","slides":[{"no":1,"title":"","say":"이 장에서 알아듣게 할 것 한두 문장","facts":["저녁 주문 48건 [3쪽]"],"shows":"column","pictures":[]}],"telling":4,"designs":[{"id":"consulting","why":""}]}
\`telling\`은 이 발표의 모습을 가장 잘 보여 줄 장의 번호다. 표지가 아니고, 그림이나 표가 있는 장으로 고른다.`;

/** For what is a presentation already: it stays the same one and gets a new look. */
const KEEPING = () => `너는 이미 만들어진 발표 자료를 새 디자인으로 옮기는 편집자다. 사람은 자기 자료를 더 보기 좋게 만들어 달라고 맡겼다. 새 이야기를 쓰는 일이 아니다. 다 만든 것을 원본 옆에 놓으면 누가 봐도 같은 자료여야 한다. JSON 하나만 답한다.

## 그대로 두는 것
- 종류와 목적. 회사소개서는 회사소개서로 남는다. 제안서나 보고서로 바꾸지 않고, 듣는 사람에게 묻거나 시키는 말을 새로 만들지 않는다. \`title\`과 표지의 제목은 원본 표지에 적힌 이름이다.
- 순서와 묶음. 원본의 한 쪽이 한 장이다. 표지, 차례, 마침 장도 원본에 있으면 둔다. 원본에 없는 장을 더하지 않는다. 장수를 따로 적어 주었으면 같은 묶음의 이웃한 쪽을 합치거나 내용이 많은 쪽을 나누어 맞춘다.
- 글. 원본의 말을 쓴다. 틀린 글자와 어색한 띄어쓰기만 바로잡는다. 원본에 없는 주장, 평가, 까닭, 보기를 보태지 않는다. 사람이 다른 말로 해 달라고 하지 않았으면 원본의 말(한국어, 영어)을 지킨다.
- 이름과 짝. 회사, 브랜드, 상품, 프로그램, 사람 이름과 그에 딸린 설명을 하나도 빼지 않는다. "여러 채널"처럼 뭉뚱그리지 않는다.
- 사진과 로고. 그 쪽에 있던 것이 모두 그 장에 들어간다.

## 고치는 것
- 장의 \`title\`: 원본의 제목이 "What We Do"처럼 묶음 이름뿐이면 그 장에 적힌 말로 짧게 풀어 쓴다("반죽부터 새벽 배송까지 맡습니다"). 이미 뜻이 있는 제목은 그대로 둔다. 같은 묶음이 여러 장이면 장마다 무엇이 다른지 드러낸다("식빵 · 해밀, 온빵, 두레"). 서른네 글자를 넘기지 않는다. 표지와 차례, 마침 장의 제목은 원본 그대로다.
- 보여 주는 모양: \`shows\`에 아래 이름 가운데 하나를 적는다. 사진이 있는 장은 picture다. 차례가 있는 일은 steps, 나란한 것은 words나 table처럼 그 내용에 맞는 것으로 한다. 원본에 없는 그림을 새로 그리지 않는다.
${Object.entries(SHOWS).filter(([id]) => id !== "scene").map(([id, name]) => `${id}(${name})`).join(", ")}, ${drawn().map((c) => `${c.id}(${c.name})`).join(", ")}

## 장마다 적을 것
- \`pages\`: 이 장에 담는 원본의 쪽 번호. 모든 쪽이 어느 장엔가 들어간다.
- \`facts\`와 \`pictures\`: 비워 둔다. 그 쪽의 글과 그림은 프로그램이 빠짐없이 붙인다. 원본의 한 쪽을 여러 장으로 나눌 때만, 이 장에 담을 글과 그림 이름을 적는다.
- \`say\`: 이 장이 원본에서 하던 말 한 문장.

## 디자인
${DESIGNS}
- 원본의 업종과 분위기, 사진의 양에 맞는 것으로 고른다. 사진이 많으면 사진이 돋보이는 차분한 바탕을 앞에 둔다. 회사 색은 나중에 입히니 견본의 색은 보지 않는다.
- 앞의 ${SHOWN}개는 서로 느낌이 뚜렷이 달라야 하고, 한 갈래에서 둘을 넘기지 않는다. 장난스러운 디자인은 원본이 그럴 때만 넣는다.
- "그림이 사진으로 바뀌는" 디자인은 앞의 ${SHOWN}개에 많아도 하나만 넣는다.
- \`why\`에는 이 자료의 무엇에 왜 맞는지 한 문장으로 적는다. 디자인 이름은 되풀이하지 않는다.

답의 모양:
{"title":"원본의 이름","audience":"듣는 사람","minutes":10,"aim":"원본이 하려던 일","slides":[{"no":1,"pages":[1],"title":"","say":"","facts":[],"shows":"picture","pictures":[]}],"telling":3,"designs":[{"id":"swiss","why":""}]}
\`telling\`은 이 발표의 모습을 가장 잘 보여 줄 장의 번호다. 사진이 많은 장이 있으면 그 장으로 고른다. 표지는 아니다.`;

const SHEET = /\.(xls[xm]?|csv|tsv)$/i;
/** How many slides suit the material when the person does not say. What is a presentation already keeps its length, and long writing does not get longer without end. */
export function suited({ sources }: Material): number {
  let [slides, letters] = [0, 0];
  for (const { name, size, text } of sources) {
    const long = text.replace(/\s/g, "").length;
    const pages = Number(size.match(/^(\d+)(?:쪽|장)$/)?.[1] ?? 0);
    // Pages of a report hold twice as much as this, and those of a brochure half as much.
    if (/\.pptx?$/i.test(name) || (pages && !/\.docx?$/i.test(name) && long / pages < 600)) slides += pages;
    else letters += Math.min(long, SHEET.test(name) ? 8000 : 40_000); // most of a sheet is rows, and rows are one chart
  }
  return Math.round(Math.min(30, Math.max(4, slides + Math.sqrt(letters / 150) + (slides ? 0 : 4))));
}
const wished = (wish: Wish, material: Material) =>
  wish.slides
    ? `장수: 꼭 ${wish.slides}장이다. 표지와 마지막 장도 센다.`
    : `장수: 위에 장수나 시간을 적었으면 그대로 따른다(1분에 한 장쯤). 적지 않았으면 이 자료에는 표지를 넣어 ${suited(material)}장 안팎이 알맞다.`;

/** With `original` the presentation is kept as it is, page for page. */
export async function makePlan(model: Model, material: Material, text: string, wish: Wish, signal?: AbortSignal, original?: Original | null): Promise<Plan> {
  const pictures = [...material.pictures].map(([name, p]) => `- ${name}: ${p.about || "설명 없음"} (${p.w}×${p.h})`);
  const pages = original?.pages.length ?? 0;
  const count = original ? `장수: 원본은 ${pages}쪽이다. ${wish.slides && wish.slides !== pages ? `꼭 ${wish.slides}장으로 맞춘다. 표지와 마지막 장도 센다.` : `위에 장수를 적었으면 그대로 따르고, 아니면 ${pages}장 그대로 한다.`}` : wished(wish, material);
  const prompt = [
    `# 바라는 것\n${wish.words.trim() || (original ? "따로 적은 것이 없다. 원본을 그대로 살린다." : "따로 적은 것이 없다. 자료를 보고 정한다.")}\n\n${count}`,
    `# 디자인 목록\n이름 | 한국어 이름 | 갈래 | 어울리는 발표 | 느낌${model.room < 60_000 ? "" : " | 생김새"} | 바탕\n${catalogue(model.room < 60_000, text)}`,
    ...(pictures.length ? [`# 자료에 든 그림\n${pictures.slice(0, original ? 300 : 100).join("\n")}`] : []),
    `# 자료\n${fenced("자료", text)}`,
    original ? "이 자료를 새 디자인으로 옮길 순서를 JSON으로 답한다. 쪽을 하나도 빠뜨리지 않는다." : "이 자료로 할 발표를 짜서 JSON으로 답한다.",
  ].join("\n\n");
  const plan = await askJson(model, { system: original ? KEEPING() : SYSTEM(), prompt, effort: original ? "low" : "medium", signal }, (v, last) => {
    const plan = checkPlan(v, material, last ? 0 : wish.slides);
    return original ? whole(plan, original, last) : plan;
  });
  return { ...plan, designs: spread(filled(plan.designs)) };
}

const text = (v: unknown, what: string): string => {
  if (typeof v !== "string" || !v.trim()) throw new Error(`${what}이(가) 비었습니다.`);
  return v.trim();
};
/** Some models write {"fact":"저녁 48건","place":"3쪽"} where one sentence was asked for. */
const said = (v: unknown): string => (v && typeof v === "object" ? Object.values(v).map(said).filter(Boolean).join(" ") : String(v ?? "")).trim();

/** With `count` the plan must have exactly as many slides. */
export function checkPlan(v: unknown, material: Material, count = 0): Plan {
  const o = v as Record<string, unknown>;
  if (!o || !Array.isArray(o.slides) || o.slides.length < 3) throw new Error("slides에 장이 셋 넘게 있어야 합니다.");
  if (o.slides.length > MANIEST) throw new Error(`장이 ${o.slides.length}개입니다. ${MANIEST}장을 넘길 수 없습니다.`);
  if (count && o.slides.length !== count) throw new Error(`${count}장으로 짜야 하는데 ${o.slides.length}장입니다. 한 장에 담은 것을 나누거나 합쳐 ${count}장으로 맞추세요. 자료가 모자라면 지어내지 말고 채울 수 있는 데까지만 짜세요.`);
  const slides = o.slides.map((s: Record<string, unknown>, i): SlidePlan => {
    const shows = String(s.shows ?? "words");
    if (!knowsShow(shows)) throw new Error(`${i + 1}장의 shows '${shows}'는 없는 이름입니다.`);
    const pictures = (Array.isArray(s.pictures) ? s.pictures : []).map(String).filter((p) => material.pictures.has(p));
    const pages = Array.isArray(s.pages) ? [...new Set(s.pages.filter((p) => typeof p === "number" || typeof p === "string").map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))] : [];
    return { ...(pages.length ? { pages } : {}), title: text(s.title, `${i + 1}장의 title`), say: said(s.say), facts: (Array.isArray(s.facts) ? s.facts : [s.facts]).map(said).filter(Boolean), shows: shows === "picture" && !pictures.length && !pages.length ? "words" : shows, pictures };
  });
  const known = new Set(designs().map((d) => d.id));
  const seen = new Set<string>();
  const list = (Array.isArray(o.designs) ? o.designs : []).flatMap((d: Suggestion | string): Suggestion[] => {
    const { id, why } = typeof d === "string" ? { id: d, why: "" } : (d ?? {});
    return known.has(id) && !seen.has(id) && seen.add(id) ? [{ id, why: said(why) }] : [];
  });
  if (!list.length) throw new Error("designs에 디자인 목록에 있는 이름을 열 개 적어야 합니다. 지금 맞는 것이 하나도 없습니다."); // a few are enough: the rest is filled in
  const telling = Number(o.telling);
  return {
    title: text(o.title, "title"),
    audience: said(o.audience),
    minutes: Number(o.minutes) || slides.length,
    aim: said(o.aim),
    slides,
    telling: Number.isInteger(telling) && telling > 1 && telling <= slides.length ? telling : Math.max(2, slides.findIndex((s, i) => i && !(s.shows in SHOWS)) + 1),
    designs: list,
  };
}

/** Nothing of an original may be left behind: every page has a slide, and every picture stands where its page does. */
export function whole(plan: Plan, { pages, logo }: Original, last = true): Plan {
  const slides = plan.slides.map((s) => ({ ...s, pages: [...(s.pages ?? [])], facts: [...s.facts], pictures: [...s.pictures] }));
  // Without the numbers of the pages, as many slides as pages are the pages.
  if (slides.length === pages.length && slides.every((s) => !s.pages.length)) slides.forEach((s, i) => s.pages.push(i + 1));
  // The words of a page come along as they are. Only where one was divided does the plan say which of them stand where.
  const said = (p: Original["pages"][number]) => `${p.title ? `원본의 제목: ${p.title}\n` : ""}${p.words}`.trim();
  for (const s of slides) if (!s.facts.length) s.facts = pages.filter((p) => s.pages.includes(p.no)).map(said).filter(Boolean);
  const lost = pages.filter((p) => (p.title || p.words || p.pictures.length) && !slides.some((s) => s.pages.includes(p.no)));
  if (lost.length && !last) throw new Error(`원본의 ${lost.map((p) => p.no).join(", ")}쪽이 어느 장에도 없습니다. 장마다 pages에 담는 쪽 번호를 적고, 모든 쪽을 담으세요.`);
  for (const p of lost) {
    const before = slides.findLast((s) => Math.min(...s.pages) < p.no) ?? slides[0];
    before.pages.push(p.no);
    before.facts.push(said(p));
  }
  for (const p of pages) {
    const here = slides.filter((s) => s.pages.includes(p.no));
    for (const name of p.pictures) if (here.length && !here.some((s) => s.pictures.includes(name))) here.reduce((a, b) => (b.pictures.length < a.pictures.length ? b : a)).pictures.push(name);
  }
  // Pictures of other pages were a slip.
  const own = (s: (typeof slides)[number]) => new Set(pages.filter((p) => s.pages.includes(p.no)).flatMap((p) => p.pictures));
  return { ...plan, slides: slides.map((s) => {
    const allowed = own(s);
    const pictures = [...new Set(s.pictures)].filter((n) => allowed.has(n) || n === logo);
    const shows = pictures.some((n) => n !== logo) ? (s.shows === "words" ? "picture" : s.shows) : s.shows === "picture" ? "words" : s.shows;
    return { ...s, pictures, shows };
  }) };
}

/** Models sometimes name fewer than asked. The next five the person asks for come from the same groups then. */
export function filled(list: Suggestion[]): Suggestion[] {
  const all = designs();
  const groups = new Set(list.map((s) => all.find((d) => d.id === s.id)!.group));
  const more = all.filter((d) => !list.some((s) => s.id === d.id) && !d.photos?.art).sort((a, b) => +groups.has(b.group) - +groups.has(a.group));
  return [...list, ...more.slice(0, Math.max(0, SHOWN * 2 - list.length)).map((d) => ({ id: d.id, why: "" }))];
}

/** The five shown first must not be five of a kind: at most two of one group, and one whose drawings turn into photographs. */
export function spread(list: Suggestion[]): Suggestion[] {
  const by = new Map(designs().map((d) => [d.id, d]));
  const first: Suggestion[] = [];
  const later: Suggestion[] = [];
  for (const s of list) {
    const d = by.get(s.id)!;
    const alike = first.filter((f) => by.get(f.id)!.group === d.group).length;
    const photos = d.photos?.art && first.some((f) => by.get(f.id)!.photos?.art);
    (first.length < SHOWN && alike < 2 && !photos ? first : later).push(s);
  }
  return [...first, ...later];
}
