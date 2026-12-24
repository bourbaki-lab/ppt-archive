import type { Browser } from "playwright-core";
import { pageScript } from "../browser.ts";
import { Trouble, type Image, type Model } from "../llm/types.ts";
import type { Material } from "../material/index.ts";
import type { Clean } from "../page/clean.ts";
import type { PageApi } from "../page/index.ts";
import { drawingHelp, showName, SHOWS, skill, type Sample } from "./guide.ts";
import { fenced, inTime, passages } from "./material.ts";
import type { Plan, Wish } from "./types.ts";

declare const hanjang: PageApi;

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

type Job = { model: Model; browser: Browser; material: Material; /** the material as the models read it */ text: string; plan: Plan; sample: Sample; wish: Wish; signal?: AbortSignal; onTrouble?: (why: unknown) => void; shut?: () => unknown };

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

function brief({ plan, sample, material, text, wish, model }: Job, numbers: number[]): string {
  const { design } = sample;
  const lead = leaders(plan, sample.slides);
  const mine = numbers.map((n) => plan.slides[n - 1]);
  const help = drawingHelp([...new Set(mine.map((s) => s.shows))]);
  // Of what fits, the design and the material take about a third each. A small model has less left beside all the rest.
  const rest = model.room / 0.7 / 0.9 - 5000 * numbers.length - SYSTEM().length - sample.css.length - help.length - JSON.stringify(plan.slides).length - 3000;
  const third = Math.max(3000, Math.min(model.room * 0.33, rest / 2));
  let left = third;
  const first = new Set(numbers.map((n) => lead[n - 1] - 1));
  const shown = sample.slides.map((html, i) => ({ html, i })).sort((a, b) => +first.has(b.i) - +first.has(a.i) || a.i - b.i).filter(({ html }, at) => (left -= html.length) > 0 || !at).sort((a, b) => a.i - b.i);
  return [
    `# 발표\n제목: ${plan.title}\n듣는 사람: ${plan.audience}\n시간: ${plan.minutes}분\n하려는 일: ${plan.aim}${wish.words.trim() ? `\n사람이 바란 것: ${wish.words.trim()}` : ""}`,
    `# 전체 순서(★이 네가 쓸 장)\n${plan.slides.map((s, i) => `${numbers.includes(i + 1) ? "★" : " "} ${i + 1}. ${s.title} [${showName(s.shows)}]`).join("\n")}`,
    `# 디자인: ${design.name}\n${design.look}\n지킬 것:\n${design.rules.map((r) => `- ${r}`).join("\n")}\n피할 것:\n${design.avoid.map((r) => `- ${r}`).join("\n")}`,
    `## 덱에 이미 들어 있는 스타일\n<style>\n${sample.css}\n</style>`,
    `## 견본의 장(글과 숫자는 이 발표의 것이 아니다)\n${shown.map(({ html, i }) => `[견본 ${i + 1}장${design.slides[i]?.role ? `: ${design.slides[i].role}` : ""}]\n${html}`).join("\n\n")}`,
    ...(help ? [`# 그림 적는 법\n${help}`] : []),
    `# 네가 쓸 장\n${numbers
      .map((n) => {
        const s = plan.slides[n - 1];
        const pictures = s.pictures.map((p) => `${p}(${material.pictures.get(p)!.about}, ${material.pictures.get(p)!.w}×${material.pictures.get(p)!.h})`);
        return `## ${n}장${n === 1 ? " · 표지" : ""}\n제목: ${s.title}\n알아듣게 할 것: ${s.say}\n보여 줄 것: ${showName(s.shows)}${pictures.length ? `: ${pictures.join(", ")}` : ""}\n이 장에 쓸 사실:\n${s.facts.map((f) => `- ${f}`).join("\n") || "- (없음. 숫자를 쓰지 않는다)"}\n견본 ${lead[n - 1]}장의 배치에서 시작한다. 보여 줄 것과 맞지 않으면 배치를 바꾼다.`;
      })
      .join("\n\n")}`,
    `# 자료에서 이 장들에 닿는 곳\n${fenced("자료", passages(text, mine, Math.min(40_000, third)))}`,
    `# 답\n${numbers.map((n) => `<section class="scene …" aria-label="${n}장 · …" data-edit-id="s${n}" data-edit-kind="section">…</section>`).join("\n")}\n위 ${numbers.length}장을 차례로 HTML로만 답한다.`,
  ].join("\n\n");
}

async function tidy({ browser, material, sample, plan, shut }: Job, answer: string, numbers: number[]): Promise<Clean[]> {
  const wanted = new Set(numbers.flatMap((n) => plan.slides[n - 1].pictures).concat(answer.match(/그림\d+/g) ?? []));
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
  return inTime(clean, 120_000, shut ?? (() => browser.close()));
}

/** Write some slides of the plan. Those that do not come are asked for once more, and then one by one. What still does not come is missing here. */
export async function writeSlides(job: Job, numbers: number[]): Promise<Clean[]> {
  const done: Clean[] = [];
  const ask = async (some: number[]) => {
    if (some.length) done.push(...(await tidy(job, await job.model.ask({ system: SYSTEM(), prompt: brief(job, some), effort: "medium", signal: job.signal }), some)));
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
  const facts = numbers.map((n) => `${n}장에 쓸 사실:\n${plan.slides[n - 1].facts.map((f) => `- ${f}`).join("\n")}`).join("\n");
  const prompt = [
    images.length ? `아래 장들을 화면으로 찍은 사진이 차례로 ${images.length}장 붙어 있다(${numbers.map((n) => `${n}장`).join(", ")}). 사진과 검사 결과를 보고 고친다.` : "검사 결과를 보고 아래 장들을 고친다.",
    `✗는 모두 고친다. 자료에서 찾지 못했다는 숫자는 자료의 숫자로 바로잡거나 뺀다. 셈한 값이면 노트에 '셈: 식 = 값'을 적는다. ·는 읽고 판단한다. ${images.length ? "사진에서는 이런 것을 본다: 그림이 제목의 뜻과 다르다, 견본의 이야기를 그린 그림이 남았다, 그림이 무엇인지 알아볼 수 없다, 글이나 그림이 한쪽에 몰려 넓은 자리가 비었다, 줄이 어색하게 끊겼다, 글과 그림이 닿거나 겹쳤다, 차트가 너무 작다. " : ""}고칠 곳이 없는 장은 답에 넣지 않는다. 모두 괜찮으면 '좋음' 두 글자만 답한다.`,
    ...slides.filter((s) => numbers.includes(s.no)).map((s) => {
      const r = remarks.find((x) => x.no === s.no)!;
      return `# ${s.no}장: ${plan.slides[s.no - 1].title}\n${[...r.must.map((m) => `✗ ${m}`), ...r.may.map((m) => `· ${m}`)].join("\n") || "검사에 걸린 것 없음"}\n\n지금 HTML:\n${s.written}`;
    }),
    `# 사실\n${facts}`,
    `# 디자인: ${sample.design.name}\n${sample.design.rules.map((r) => `- ${r}`).join("\n")}\n<style>\n${sample.css}\n</style>`,
    ...(drawingHelp([...new Set(numbers.map((n) => plan.slides[n - 1].shows))]) ? [`# 그림 적는 법\n${drawingHelp([...new Set(numbers.map((n) => plan.slides[n - 1].shows))])}`] : []),
    "고친 장만 <section class=\"scene …\">부터 </section>까지 통째로 답한다. 장의 <style>이 있으면 함께 적는다.",
  ].join("\n\n");
  const answer = await model.ask({ system: SYSTEM(), prompt, images, effort: "medium", signal: job.signal });
  if (!/<section\b/.test(answer)) return [];
  const said = [...answer.matchAll(/<section\b[^>]*data-edit-id="s(\d+)"/g)].map((m) => +m[1]).filter((n) => numbers.includes(n));
  return tidy(job, answer, said.length ? said : numbers);
}
