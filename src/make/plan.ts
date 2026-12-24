import { designs } from "../designs.ts";
import { askJson } from "../llm/index.ts";
import type { Model } from "../llm/types.ts";
import type { Material } from "../material/index.ts";
import { catalogue, drawn, frames, knowsShow, SHOWS, skill } from "./guide.ts";
import { fenced } from "./material.ts";
import { MANIEST, type Plan, type SlidePlan, type Suggestion, type Wish } from "./types.ts";

export const SHOWN = 5;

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
- \`designs\`에 아래 목록의 이름 열 개를 알맞은 차례로 적는다. 앞의 ${SHOWN}개를 사람에게 먼저 보여 준다.
- 듣는 사람, 자리, 자료의 성격으로 고른다. 주제가 견본과 같을 필요는 없다.
- 앞의 ${SHOWN}개는 서로 느낌이 뚜렷이 달라야 한다. 첫째는 가장 알맞은 것, 나머지는 다른 길로도 말이 되는 것으로 하고, 한 갈래에서 둘을 넘기지 않는다. 어두운 바탕을 하나 넘게 섞는다. 보고 자료라도 하나쯤은 잡지 기사, 안내문, 큰 글씨처럼 다른 모양을 권한다. 장난스러운 디자인은 자리에 맞을 때만 넣는다.
- "그림이 사진으로 바뀌는" 디자인은 파워포인트에서 그림을 고칠 수 없다. 앞의 ${SHOWN}개에는 많아도 하나만 넣는다.
- \`why\`는 고르는 사람에게 하는 말이다. 이 자료의 무엇이 이 디자인에서 어떻게 보이는지 마흔 글자 안쪽 한 문장으로 쓴다. 존댓말로 쓴다.

## 답하는 꼴
{"title":"발표 제목","audience":"듣는 사람","minutes":10,"aim":"듣고 나서 하게 할 일","slides":[{"no":1,"title":"","say":"이 장에서 알아듣게 할 것 한두 문장","facts":["저녁 주문 48건 [3쪽]"],"shows":"column","pictures":[]}],"telling":4,"designs":[{"id":"consulting","why":""}]}
\`telling\`은 이 발표의 모습을 가장 잘 보여 줄 장의 번호다. 표지가 아니고, 그림이나 표가 있는 장으로 고른다.`;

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

export async function makePlan(model: Model, material: Material, text: string, wish: Wish, signal?: AbortSignal): Promise<Plan> {
  const pictures = [...material.pictures].map(([name, p]) => `- ${name}: ${p.about || "설명 없음"} (${p.w}×${p.h})`);
  const prompt = [
    `# 바라는 것\n${wish.words.trim() || "따로 적은 것이 없다. 자료를 보고 정한다."}\n\n${wished(wish, material)}`,
    `# 디자인 목록\n이름 | 한국어 이름 | 갈래 | 어울리는 발표 | 느낌${model.room < 60_000 ? "" : " | 생김새"} | 바탕\n${catalogue(model.room < 60_000, text)}`,
    ...(pictures.length ? [`# 자료에 든 그림\n${pictures.slice(0, 60).join("\n")}`] : []),
    `# 자료\n${fenced("자료", text)}`,
    "이 자료로 할 발표를 짜서 JSON으로 답한다.",
  ].join("\n\n");
  const plan = await askJson(model, { system: SYSTEM(), prompt, effort: "medium", signal }, (v, last) => checkPlan(v, material, last ? 0 : wish.slides));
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
    return { title: text(s.title, `${i + 1}장의 title`), say: said(s.say), facts: (Array.isArray(s.facts) ? s.facts : [s.facts]).map(said).filter(Boolean), shows: shows === "picture" && !pictures.length ? "words" : shows, pictures };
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
    telling: telling > 1 && telling <= slides.length ? telling : Math.max(2, slides.findIndex((s, i) => i && !(s.shows in SHOWS)) + 1),
    designs: list,
  };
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
