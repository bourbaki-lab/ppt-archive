import type { Browser } from "playwright-core";
import { pageScript } from "../browser.ts";
import { Trouble, type Image, type Model } from "../llm/types.ts";
import type { Material } from "../material/index.ts";
import type { Clean } from "../page/clean.ts";
import type { PageApi } from "../page/index.ts";
import { drawingHelp, drawnIn, showName, SHOWS, skill, type Sample } from "./guide.ts";
import { fenced, inTime, passages } from "./material.ts";
import { gone, type Original } from "./original.ts";
import type { Plan, Wish } from "./types.ts";

declare const hanjang: PageApi;

/** What changes when somebody's own presentation gets a new look. It comes last, so that it counts for more than what stands above it. */
const KEEPING = `

## 원본 살리기(위의 말과 다르면 이것을 따른다)
- 사람이 가진 발표 자료를 새 디자인으로 옮기는 일이다. 붙어 있는 원본 사진에서 무엇이 무엇과 짝인지 보고, 원본에 있던 글, 이름, 사진, 로고를 하나도 빼지 않는다. 다 쓴 장을 원본 옆에 놓으면 같은 장인 줄 알아야 한다.
- 글은 '이 장에 쓸 사실'에 적힌 원본의 말을 그대로 화면에 둔다. 노트로 옮기거나 뭉뚱그리지 않는다. 다만 '발표자 노트:' 뒤의 말은 원본에서도 화면에 없던 것이니 <aside class="notes">에 그대로 옮긴다. '[차트: …]'와 '[그림: …]'은 자료를 읽은 기계가 붙인 표시이니 어디에도 적지 않는다. 틀린 글자와 띄어쓰기만 고친다. 원본에 없는 말, 물음, 할 일, 출처 줄을 보태지 않는다. 그림을 새로 그려 넣지 않는다.
- 자리, 크기, 색, 글꼴은 새 디자인을 따른다. 원본의 촌스러운 꾸밈은 옮기지 않는다. 한 장에 할 말 하나라는 규칙보다 내용이 다 있는 것이 먼저다.
- 원본의 쪽마다 되풀이되는 차례 줄(메뉴)은 옮기지 않는다. 묶음의 번호와 이름("4 Partners")만 왼쪽 위에 작은 머리말로 둔다.
- 글이 적은 장은 글자와 칸을 키워 화면을 고르게 채운다. 아래쪽을 비워 두지 않는다.
- 사진이 여럿이면 같은 크기의 칸에 줄을 맞춰 크게 놓는다. 사진(그림N)은 모두 object-fit:cover로 칸을 꽉 채워 크기가 똑같이 보이게 한다. 상품이나 사람의 얼굴이 잘리면 object-position으로 맞춘다. 위의 'object-fit:contain'은 로고와, '오려 낸 그림'이라고 적힌 것에만 쓴다. 오려 낸 그림은 원본에서처럼 제 글 곁에 둔다. 사진 곁에 로고와 설명을 붙여 짝이 보이게 한다.
- 로고도 <img data-picture="로고2" alt="해밀">로 넣는다. 로고끼리는 높이를 맞추고(18~30px) 너비도 막아(max-width) 어느 하나가 튀지 않게 한다. object-fit:contain이고 찌그러뜨리지 않는다. 바탕이 비치는 그림이라 흰색이나 밝은 바탕에는 판을 깔지 않는다. 로고의 색이 묻히는 어둡거나 진한 바탕에만 흰 판을 깔고, 판은 모두 같은 크기로 하며 로고 둘레에 8px쯤 비운다(padding). 로고가 여럿인 장은 바탕을 밝게 잡는다. 로고가 없는 이름은 글로 적는다.
- 그림마다 style에 width와 height를 적는다.`;

const SYSTEM = () => `너는 발표 자료의 장을 HTML로 쓰는 디자이너다. 정해진 순서와 디자인을 따라 맡은 장만 쓴다. 답은 HTML뿐이다. 설명, 인사, 코드 울타리를 붙이지 않는다.

## 장 만들기
${skill("장 만들기")}

## 파워포인트에서 고칠 수 있게 하기
${skill("파워포인트에서 고칠 수 있게 하기")}

## 정직하게 쓰기
${skill("정직하게 쓰기")}
- 숫자, 이름, 날짜, 인용은 '이 장에 쓸 사실'과 '자료'에 있는 것만 쓴다. 자료의 숫자로 셈한 값을 쓰면 발표자 노트 끝에 식을 적는다: \`셈: 14,600 − 8,200 = 6,400\`. 셈이 맞는지 기계가 다시 본다.
- 자료에 없는 것은 비워 둔다. 자료에 없는 담당자, 날짜, 전화번호, 고객의 말을 만들지 않는다. 견본에 있던 글과 숫자를 옮겨 오지 않는다.
- 자료에 '가상 자료'라고 적혀 있을 때만 '가상 자료'라고 적는다.
- 출처는 자료의 이름과 자리로 짧게 적는다: "출처: 시범 운행 결과 보고서 3쪽". 파일 이름의 확장자와 기호는 뺀다.

## 디자인을 따르기
- 덱에는 이 디자인의 스타일이 이미 들어 있다. 견본의 클래스와 배치를 그대로 가져다 쓰고 글과 숫자와 그림을 이 발표의 것으로 바꾼다. 견본의 글자 크기, 색, 여백, 선이 이 디자인이다.
- 더할 스타일이 있으면 장 바로 앞에 <style>로 적는다. 그 장에만 먹는다. @keyframes와 @font-face는 쓰지 않는다. 움직임을 넣지 않는다.
- 견본에서 속을 비운 그림(<svg data-keep="2-1" …><!-- 그림 3195자 --></svg>)은 이름만 적어 보인 것이다. 바탕 무늬나 테두리처럼 이 장에도 맞는 꾸밈이면 그 태그를 속이 빈 채로 그대로 적는다. 그러면 원래 그림이 들어간다. 견본의 이야기를 그린 그림(집, 사람, 물건)은 이 발표와 뜻이 맞을 때만 가져온다. 맞지 않으면 빼고, 그 자리는 이 발표에 맞게 새로 그리거나 글을 크게 놓아 채운다.
- 새로 그리는 <svg> 그림은 단순한 도형으로 크게 그린다. 무엇인지 한눈에 알 수 없는 그림이면 그리지 않는 편이 낫다.
- 자료에 든 그림은 <img data-picture="그림1" alt="설명" style="…">로 넣는다. 가로세로 비율을 지킨다(object-fit:contain).
- 견본의 쪽 번호나 머리말 자리에는 이 발표의 것을 적는다. 장마다 붙는 차례 번호('01 · …')는 그 장의 번호로 적는다. 4장이면 04다. 다른 장은 다른 사람이 쓰고 있어서, 견본의 번호를 옮기면 번호가 건너뛰거나 겹친다.

## 글
- 쉬운 한국어로 쓴다(자료를 다른 말로 발표하기로 했으면 그 말로). 번역투, 과장, 줄표(—)를 쓰지 않는다. 화살표로 문장을 잇지 않는다.
- 한 장에 할 말 하나. 화면에는 짧은 글만 두고 나머지는 <aside class="notes">에 말하듯이 적는다. 노트는 두세 문장이면 된다.`;

type Job = { model: Model; browser: Browser; material: Material; /** the material as the models read it */ text: string; plan: Plan; /** the presentation that keeps its words and pictures */ original?: Original | null; sample: Sample; wish: Wish; signal?: AbortSignal; onTrouble?: (why: unknown) => void; shut?: () => unknown; /** finished slides by the number of those that follow their frame, and who follows whom */ like?: Map<number, Clean>; led?: Map<number, number[]> };

/** Which slide of the sample to start from: the first for the cover, the last for the end, and in between one that shows the same kind of thing and was used least. */
export function leaders(plan: Plan, slides: string[]): number[] {
  const used = new Map<number, number>();
  const kind = (html: string) => (/<table/.test(html) ? "table" : /data-chart/.test(html) ? "chart" : /data-diagram/.test(html) ? "diagram" : "");
  return plan.slides.map((s, i) => {
    if (!i) return 1;
    if (i === plan.slides.length - 1) return slides.length;
    const wants = s.shows === "table" ? "table" : s.shows in SHOWS ? "" : "chart";
    const best = slides.map((html, at) => ({ at, cost: (used.get(at) ?? 0) * 3 + (wants && kind(html) !== wants ? 1 : 0) + at / 100 })).slice(1, Math.max(2, slides.length - 1)).sort((a, b) => a.cost - b.cost)[0]!;
    used.set(best.at, (used.get(best.at) ?? 0) + 1);
    return best.at + 1;
  });
}

/** A page of an original comes as it stands there, tables and all. */
const listed = (facts: string[]) => facts.map((f) => (f.includes("\n") ? fenced("원본", f) : `- ${f}`)).join("\n");
const systemOf = (job: Job) => SYSTEM() + (job.original ? KEEPING : "");

/** The pages of the original that stand on these slides, as they looked. */
function originals({ original, material, plan, model }: Job, numbers: number[]): { no: number; image: Image }[] {
  if (!original || !model.sees) return [];
  const pages = new Set(numbers.flatMap((n) => plan.slides[n - 1].pages ?? []));
  return (material.sources[0].leaves ?? []).filter((l) => pages.has(l.no)).slice(0, 8).map(({ no, bytes, ext }) => ({ no, image: { bytes, ext } }));
}
const ownLogo = ({ original }: Job, n: number) => (original?.logo ? (n === 1 ? `\n회사 로고(${original.logo})를 크게 놓는다(높이 150~220px). 제목과 겹치지 않게 한다.` : `\n회사 로고(${original.logo})를 오른쪽 위 구석에 작게 놓는다: style="position:absolute;right:56px;top:34px;width:auto;height:46px;max-width:180px;object-fit:contain". 흰 판이 있어야 하면 여기에 padding:8px 12px;background:#fff만 더한다. 견본의 머리말이나 차례가 그 자리에 있으면 옆으로 비킨다.`) : "");

/** Many photographs fill a slide only when the places are reckoned out. */
function shelves(pictures: string[]): string {
  const n = pictures.filter((p) => p.startsWith("그림")).length;
  if (n < 5 || n > 12) return "";
  const cols = n > 6 && n !== 9 ? 4 : 3;
  const rows = Math.ceil(n / cols);
  const [w, h] = [Math.floor((1152 - 24 * (cols - 1)) / cols), Math.floor((554 - 16 * (rows - 1)) / rows)];
  const lines = rows > 2 ? 1 : 2;
  const logo = pictures.some((p) => p.startsWith("로고"));
  return ` 사진 ${n}개는 ${cols}칸 ${rows}줄로 놓는다. 머리말과 제목은 위 130px 안에 두고, 칸은 left:64px, top:138px에서 시작해 너비 ${w}px, 높이 ${h}px, 가로 사이 24px, 세로 사이 16px로 한다. 칸마다 위에서부터 ${logo ? "로고(높이 28px, 너비 160px 안쪽), 6px 띄우고 " : ""}사진(너비 ${w}px, 높이 ${h - (logo ? 34 : 0) - 5 - lines * 23}px), 5px 띄우고 설명(19px, ${lines === 1 ? "한 줄" : "두 줄까지"})을 놓는다. 이 숫자를 그대로 쓴다. 사진을 이보다 높이면 두 줄 설명이 아랫줄 로고에 붙는다. 디자인에 옆 단이 꼭 있어야 하면 너비만 줄인다.`;
}

function brief(job: Job, numbers: number[]): string {
  const { plan, sample, material, text, wish, model, original } = job;
  const { design } = sample;
  const lead = leaders(plan, sample.slides);
  const heads = [...new Set(numbers.flatMap((n) => job.like?.get(n) ?? []))];
  const mine = numbers.map((n) => plan.slides[n - 1]);
  const help = drawingHelp([...new Set(mine.map((s) => s.shows))]);
  // Of what fits, the design and the material take about a third each. A small model has less left beside all the rest.
  const rest = model.room / 0.7 / 0.9 - 5000 * numbers.length - SYSTEM().length - sample.css.length - help.length - JSON.stringify(plan.slides).length - 3000;
  const third = Math.max(3000, Math.min(model.room * 0.33, rest / 2));
  let left = third;
  const first = new Set(numbers.map((n) => lead[n - 1] - 1));
  // Slides that follow a finished one need no other to start from.
  const shown = (numbers.every((n) => job.like?.has(n)) ? [] : sample.slides).map((html, i) => ({ html, i })).sort((a, b) => +first.has(b.i) - +first.has(a.i) || a.i - b.i).filter(({ html }, at) => (left -= html.length) > 0 || !at).sort((a, b) => a.i - b.i);
  const start = (n: number) => {
    const head = job.like?.get(n)?.no;
    if (head) return `원본에서 ${head}장과 같은 틀이다. 위에 있는 ${head}장의 HTML에서 바탕, 머리말, 칸의 자리와 크기, 글자 크기, 로고 크기, 스타일을 그대로 두고 제목과 글과 그림만 이 장의 것으로 바꾼다. 그림이 그보다 적으면 칸의 크기와 줄은 그대로 두고 남는 칸을 비운다.`;
    const led = job.led?.get(n);
    return `견본 ${lead[n - 1]}장의 배치에서 시작한다. 보여 줄 것과 맞지 않으면 배치를 바꾼다.${led?.length ? ` ${led.join(", ")}장이 이 장의 틀을 그대로 따라 쓴다. 제목이 더 길거나 설명이 두 줄이어도 견디게 칸을 고르고 넉넉하게 짠다.` : ""}${original ? shelves(plan.slides[n - 1].pictures) : ""}`;
  };
  return [
    `# 발표\n제목: ${plan.title}\n듣는 사람: ${plan.audience}\n시간: ${plan.minutes}분\n하려는 일: ${plan.aim}${wish.words.trim() ? `\n사람이 바란 것: ${wish.words.trim()}` : ""}`,
    `# 전체 순서(★이 네가 쓸 장)\n${plan.slides.map((s, i) => `${numbers.includes(i + 1) ? "★" : " "} ${i + 1}. ${s.title} [${showName(s.shows)}]`).join("\n")}`,
    `# 디자인: ${design.name}\n${design.look}\n지킬 것:\n${design.rules.map((r) => `- ${r}`).join("\n")}\n피할 것:\n${design.avoid.map((r) => `- ${r}`).join("\n")}`,
    ...(original?.color ? [`## 회사 색\n${original.color}. 견본의 강조색은 이미 이 색과 회색으로 바뀌어 있다. 묶음 번호, 가는 선, 짧고 큰 강조에 이 색을 써서 어느 장에서나 한 회사의 자료로 보이게 한다. 작은 글자에는 쓰지 않고, 넓은 바탕에는 많아야 표지에만 쓴다.`] : []),
    `## 덱에 이미 들어 있는 스타일\n<style>\n${sample.css}\n</style>`,
    ...(shown.length ? [`## 견본의 장(글과 숫자는 이 발표의 것이 아니다)\n${shown.map(({ html, i }) => `[견본 ${i + 1}장${design.slides[i]?.role ? `: ${design.slides[i].role}` : ""}]\n${html}`).join("\n\n")}`] : []),
    ...(heads.length ? [`# 이 발표에서 다 만든 장(같은 틀)\n${heads.map((h) => `[${h.no}장]\n${h.written}`).join("\n\n")}`] : []),
    ...(help ? [`# 그림 적는 법\n${help}`] : []),
    ...(originals(job, numbers).length ? [`# 원본 사진\n붙어 있는 사진은 차례로 원본의 ${originals(job, numbers).map((o) => `${o.no}쪽`).join(", ")}이다.`] : []),
    `# 네가 쓸 장\n${numbers
      .map((n) => {
        const s = plan.slides[n - 1];
        const pictures = s.pictures.map((p) => `${p}(${material.pictures.get(p)!.about}, ${material.pictures.get(p)!.w}×${material.pictures.get(p)!.h})`);
        return `## ${n}장${n === 1 ? " · 표지" : ""}${original && s.pages?.length ? ` · 원본 ${s.pages.join(", ")}쪽` : ""}${ownLogo(job, n)}\n제목: ${s.title}\n알아듣게 할 것: ${s.say}\n보여 줄 것: ${showName(s.shows)}${pictures.length ? `: ${pictures.join(", ")}` : ""}\n이 장에 쓸 사실:\n${listed(s.facts) || "- (없음. 숫자를 쓰지 않는다)"}\n${start(n)}${original && pictures.length ? ` 위에 적은 그림 ${pictures.length}개를 모두 넣는다.` : ""}`;
      })
      .join("\n\n")}`,
    // The pages of an original are there already, whole.
    ...(original ? [] : [`# 자료에서 이 장들에 닿는 곳\n${fenced("자료", passages(text, mine, Math.min(40_000, third)))}`]),
    `# 답\n${numbers.map((n) => `<section class="scene …" aria-label="${n}장 · …" data-edit-id="s${n}" data-edit-kind="section">…</section>`).join("\n")}\n위 ${numbers.length}장을 차례로 HTML로만 답한다.`,
  ].join("\n\n");
}

/** What the original had and this slide has not. */
function forgotten({ original, plan, material }: Job, slide: Clean): string[] {
  if (!original) return [];
  const { pages = [], pictures } = plan.slides[slide.no - 1];
  const has = (name: string) => new RegExp(`data-picture=["']${name}["']`).test(slide.written);
  const nameOf = (name: string) => material.pictures.get(name)!.name;
  const readable = `${slide.title} ${slide.words} ${pictures.filter(has).map(nameOf).join(" ")}`;
  const lacks = pictures.filter((p) => !has(p) && !(p.startsWith("로고") && p !== original.logo && !gone([{ no: 0, title: "", words: `${nameOf(p)} ${nameOf(p)}`, pictures: [] }], readable).length));
  const lost = gone(original.pages.filter((p) => pages.includes(p.no)), readable);
  const some = lost.slice(0, 6).map((l) => `'${l.slice(0, 40)}'`).join(", ");
  return [
    ...(lacks.length ? [`원본에 있던 그림이 빠짐: ${lacks.map((p) => `${p}(${p.startsWith("로고") ? nameOf(p) : material.pictures.get(p)!.about.slice(0, 40)})`).join(", ")}`] : []),
    ...(lost.length ? [`원본에 있던 글이 빠짐: ${some}${lost.length > 6 ? ` 외 ${lost.length - 6}곳` : ""}`] : []),
  ];
}

async function tidy(job: Job, answer: string, numbers: number[]): Promise<Clean[]> {
  const { browser, material, sample, plan, shut } = job;
  const wanted = new Set(numbers.flatMap((n) => plan.slides[n - 1].pictures).concat(answer.match(/(?:그림|로고)\d+/g) ?? []));
  const pictures = Object.fromEntries([...wanted].flatMap((name) => (material.pictures.has(name) ? [[name, `data:image/${material.pictures.get(name)!.ext};base64,${material.pictures.get(name)!.bytes.toString("base64")}`]] : [])));
  const clean = async () => {
    const page = await browser.newPage();
    try {
      await page.addScriptTag({ content: await pageScript() });
      return await page.evaluate((asked) => hanjang.cleanSlides(asked), { answer, numbers, sample: sample.html, pictures });
    } finally {
      await page.close();
    }
  };
  const slides = await inTime(clean, 120_000, shut ?? (() => browser.close()));
  // What a slide that follows another one leaves unsaid, a ground or the setting of the captions, it has from that one.
  const under = (no: number) => {
    const head = job.like?.get(no);
    return head?.css ? `${head.css.replaceAll(`[data-edit-id="s${head.no}"]`, `[data-edit-id="s${no}"]`)}\n` : "";
  };
  return slides.map((s) => ({ ...s, css: under(s.no) + s.css, problems: [...s.problems, ...forgotten(job, s)] }));
}

/** Write some slides of the plan. Those that do not come are asked for once more, and then one by one. What still does not come is missing here. */
export async function writeSlides(job: Job, numbers: number[]): Promise<Clean[]> {
  const done: Clean[] = [];
  const ask = async (some: number[]) => {
    if (some.length) done.push(...(await tidy(job, await job.model.ask({ system: systemOf(job), prompt: brief(job, some), images: originals(job, some).map((o) => o.image), effort: "medium", signal: job.signal }), some)));
  };
  const missing = () => numbers.filter((n) => !done.some((d) => d.no === n));
  await ask(numbers).catch((e) => {
    if (job.signal?.aborted || !(e instanceof Trouble) || e.why !== "other") throw e; // an empty or a strange answer may be better the next time
  });
  const rest = async () => {
    await ask(missing());
    if (numbers.length > 1) for (const n of missing()) await ask([n]);
  };
  await rest().catch((e) => {
    if (!done.length || job.signal?.aborted) throw e;
    job.onTrouble?.(e); // what has come is paid for, and kept
  });
  return done.sort((a, b) => a.no - b.no);
}

export type Remarks = { no: number; must: string[]; may: string[]; shot?: Buffer };

/** Show the model what its slides look like and what the checker says, and take back the ones it changed. */
export async function mendSlides(job: Job, slides: Clean[], remarks: Remarks[]): Promise<Clean[]> {
  const { model, plan, sample } = job;
  const images: Image[] = model.sees ? remarks.flatMap((r) => (r.shot ? [{ bytes: r.shot, ext: "png" as const }] : [])) : [];
  const numbers = remarks.map((r) => r.no);
  const old = images.length ? originals(job, numbers) : [];
  const help = drawingHelp([...new Set([...numbers.map((n) => plan.slides[n - 1].shows), ...slides.filter((s) => numbers.includes(s.no)).flatMap((s) => drawnIn(s.written))])]);
  const facts = numbers.map((n) => `${n}장에 쓸 사실:\n${listed(plan.slides[n - 1].facts)}`).join("\n");
  const prompt = [
    images.length ? `아래 장들을 화면으로 찍은 사진이 차례로 ${images.length}장 붙어 있다(${numbers.map((n) => `${n}장`).join(", ")}). 사진과 검사 결과를 보고 고친다.` : "검사 결과를 보고 아래 장들을 고친다.",
    `✗는 모두 고친다. 자료에서 찾지 못했다는 숫자는 자료의 숫자로 바로잡거나 뺀다. 셈한 값이면 노트에 '셈: 식 = 값'을 적는다. ·는 읽고 판단한다. ${images.length ? "사진에서는 이런 것을 본다: 그림이 제목의 뜻과 다르다, 견본의 이야기를 그린 그림이 남았다, 그림이 무엇인지 알아볼 수 없다, 글이나 그림이 한쪽에 몰려 넓은 자리가 비었다, 줄이 어색하게 끊겼다, 글과 그림이 닿거나 겹쳤다, 차트가 너무 작다. " : ""}${old.length ? "원본과 견주어 빠진 글, 이름, 사진, 로고가 있는지, 짝이 바뀌지 않았는지, 로고가 바탕에 묻히지 않았는지도 본다. 사진의 가장자리가 칸에 맞춰 잘리는 것은 괜찮다. 상품이나 사람의 얼굴이 잘렸으면 object-position만 옮기고, 칸을 줄이거나 contain으로 바꾸지 않는다. " : ""}고칠 곳이 없는 장은 답에 넣지 않는다. 모두 괜찮으면 '좋음' 두 글자만 답한다.`,
    ...numbers.flatMap((n) => (job.like?.has(n) ? [`${n}장은 ${job.like.get(n)!.no}장과 같은 틀이다. 바탕, 머리말, 칸의 자리와 크기는 바꾸지 않고 넘치거나 빠지거나 틀린 것만 고친다.`] : job.original && shelves(plan.slides[n - 1].pictures) ? [`${n}장:${shelves(plan.slides[n - 1].pictures)}`] : [])),
    ...(old.length ? [`그 뒤에 붙은 ${old.length}장은 원본의 ${old.map((o) => `${o.no}쪽`).join(", ")}이다.`] : []),
    ...slides.filter((s) => numbers.includes(s.no)).map((s) => {
      const r = remarks.find((x) => x.no === s.no)!;
      return `# ${s.no}장: ${plan.slides[s.no - 1].title}\n${[...r.must.map((m) => `✗ ${m}`), ...r.may.map((m) => `· ${m}`)].join("\n") || "검사에 걸린 것 없음"}\n\n지금 HTML:\n${s.written}`;
    }),
    `# 사실\n${facts}`,
    `# 디자인: ${sample.design.name}\n${sample.design.rules.map((r) => `- ${r}`).join("\n")}\n<style>\n${sample.css}\n</style>`,
    ...(help ? [`# 그림 적는 법\n${help}\n\n그려지지 않은 그림은 이대로 고쳐 적고, 여기에 없는 종류면 그 말을 글과 상자로 옮긴다. 그리지 못한 그림의 글은 화면에 나오지 않는다.`] : []),
    "고친 장만 <section class=\"scene …\">부터 </section>까지 통째로 답한다. 장의 <style>이 있으면 함께 적는다.",
  ].join("\n\n");
  const answer = await model.ask({ system: systemOf(job), prompt, images: [...images, ...old.map((o) => o.image)], effort: "medium", signal: job.signal });
  if (!/<section\b/.test(answer)) return [];
  const said = [...new Set([...answer.matchAll(/<section\b[^>]*data-edit-id="s(\d+)"/g)].map((m) => +m[1]).filter((n) => numbers.includes(n)))];
  return tidy(job, answer, said.length ? said : numbers);
}
