// From a plan and a design to a finished deck: slides are written a few at a time, looked at, mended, put together and saved.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import { checkDeck } from "../check.ts";
import { hexFromLab, labOf } from "../color.ts";
import { deckOf } from "../designs.ts";
import { drawDeck, hasDrawings, KIND, type Dropped } from "../draw.ts";
import { deckToPptx, type Exported } from "../export.ts";
import { Trouble, type Model } from "../llm/types.ts";
import { everyWord, type Material } from "../material/index.ts";
import type { Clean } from "../page/clean.ts";
import { putSlides } from "../put.ts";
import { recolorDeck } from "../recolor.ts";
import { seal } from "../seal.ts";
import { sampleFrom, sampleOf, type Sample } from "./guide.ts";
import { inTime, inTurn } from "./material.ts";
import { knownNumbers, strangers, type Known } from "./numbers.ts";
import { series, type Original } from "./original.ts";
import type { Plan, Wish } from "./types.ts";
import { mendSlides, writeSlides, type Remarks } from "./write.ts";

export type State = "waiting" | "writing" | "looking" | "mending" | "done";
export type Step = { no: number; state: State; shot?: Buffer };
export type Work = {
  model: Model;
  browser: Browser;
  material: Material;
  text: string;
  plan: Plan;
  /** the presentation that is to stay the same one */
  original?: Original | null;
  wish: Wish;
  signal?: AbortSignal;
  onStep?: (step: Step) => void;
  /** slides that are written, looked at and mended, so that they need not be paid for again when a later one fails */
  onWritten?: (slides: Written[]) => void;
  /** the model refused to go on, but some of the slides it was asked for had come */
  onTrouble?: (why: unknown) => void;
  /** slides of the same frame that are finished: by the number of the slide that is to follow one */
  like?: Map<number, Written>;
  /** and by the number of such a slide, those that will follow it */
  led?: Map<number, number[]>;
  /** clears a Chrome away that no longer answers, so that the next question finds a new one */
  shut?: () => unknown;
};
export type Written = Clean & { shot: Buffer; must: string[]; may: string[] };
export type Finished = { html: string; pptx: Exported; slides: Written[]; /** what the person should look at, slide by slide */ look: { no: number; what: string }[] };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** The deck of a design with these slides in it instead of its own. */
function assemble(sample: Sample, slides: Clean[], title: string): string {
  const css = slides.map((s) => s.css).filter(Boolean).join("\n");
  const pages = `<title>${escape(title)}</title>\n${css ? `<style>\n${css}\n</style>\n` : ""}${slides.map((s) => s.html).join("\n")}`;
  return seal(putSlides(sample.html, pages).html.replace(/(<meta charset="[^"]+">)/, `$1\n<meta name="hanjang-design" content="${sample.design.id}">`));
}

/**
 * Chrome looks at one deck at a time: many at once are slower than one after another, and too much for a small computer.
 * What takes longer than `limit` is given up, so that the next one gets its turn. `late` clears away what still runs.
 */
export function oneByOne(limit = 300_000, late: () => unknown = () => {}) {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const go = () => inTime(work, limit, late);
    const mine = last.then(go, go);
    last = mine.catch(() => {});
    return mine;
  };
}
export type Eyes = ReturnType<typeof oneByOne>;

async function withFile<T>(html: string, use: (file: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "hanjang-"));
  try {
    const file = join(dir, "deck.html");
    await Bun.write(file, html);
    return await use(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Draw, photograph and measure these slides on their own. One that Chrome cannot take is left empty, so that it does not take the others with it. */
async function look(work: Work, sample: Sample, slides: Clean[], known: Known): Promise<Written[]> {
  try {
    return await lookAt(work, sample, slides, known);
  } catch (e) {
    if (e instanceof Trouble || work.signal?.aborted || !work.browser.isConnected()) throw e;
    console.error(e);
    if (slides.length > 1) {
      const seen: Written[] = [];
      for (const s of slides) seen.push(...(await look(work, sample, [s], known)));
      return seen;
    }
    const [s] = slides;
    const empty = { ...s, html: s.html.replace(/>[\s\S]*$/, "></section>"), css: "", words: "", problems: ["이 장은 그리다가 멈춰서 비웠음. 더 단순한 글과 도형으로 다시 쓴다"] };
    if (s.html === empty.html) throw e;
    return lookAt(work, sample, [empty], known);
  }
}

async function lookAt(work: Work, sample: Sample, slides: Clean[], known: Known): Promise<Written[]> {
  const { browser, plan } = work;
  return withFile(assemble(sample, slides, plan.title), async (file) => {
    const source = await Bun.file(file).text();
    if (hasDrawings(source)) {
      const drawn = await drawDeck(browser, file);
      if (drawn.changed) await Bun.write(file, drawn.html);
    }
    const report = await checkDeck(browser, file, sample.html);
    const of = (list: string[], i: number) => list.filter((m) => +(m.match(/^(\d+)장/)?.[1] ?? 0) === i + 1).map((m) => m.replace(/^\d+장(?:의|이)?\s*/, ""));
    const loose = report.errors.filter((m) => !/^\d+장/.test(m));
    const sharedLoose = loose.filter((m) => !/\bs\d+-/.test(m));
    return slides.map((s, i): Written => {
      const seen = report.slides[i];
      const odd = strangers(s.words.replace(new RegExp(`\\b0?${s.no}\\s*/\\s*${plan.slides.length}\\b`, "g"), " "), s.notes, known).filter((n) => +n !== s.no && +n !== plan.slides.length);
      const copied = report.left.filter((l) => l.no === i + 1).map((l) => `'${l.words.slice(0, 24)}'`);
      return {
        ...s,
        shot: report.shots[i],
        must: [
          ...s.problems,
          ...(slides.length === 1 ? loose : [...loose.filter((m) => m.includes(`s${s.no}-`)), ...(i === 0 ? sharedLoose : [])]),
          ...of(report.errors, i),
          ...(seen?.errors ?? []),
          ...(odd.length ? [`자료에서 찾지 못한 숫자: ${odd.slice(0, 8).join(", ")}${odd.length > 8 ? ` 외 ${odd.length - 8}개` : ""}`] : []),
        ],
        may: [...of(report.warnings, i).filter((m) => !/가상 자료/.test(m)), ...(seen?.warnings ?? []), ...(copied.length ? [`${LEFT}: ${copied.slice(0, 5).join(", ")}${copied.length > 5 ? ` 외 ${copied.length - 5}곳` : ""}`] : [])],
      };
    });
  });
}

/** It may be a word that suits both, so the model decides. The person is told all the same. */
const LEFT = "샘플에 있던 글이 남음";

const worse = (a: Written, b: Written) => a.must.length > b.must.length;

/** Write these slides, look at them and have them mended. With `strict` every slide is looked at with fresh eyes, not only those the checker has something against. */
export async function make(work: Work, sample: Sample, numbers: number[], eyes: Eyes, known: Known, strict = true): Promise<Written[]> {
  const { model, onStep, signal } = work;
  const tell = (state: State, list: { no: number; shot?: Buffer }[]) => list.forEach(({ no, shot }) => onStep?.({ no, state, shot }));
  const job = { ...work, sample };
  tell("writing", numbers.map((no) => ({ no })));
  const first = await writeSlides(job, numbers);
  if (!first.length) return [];
  tell("looking", first);
  let slides = await eyes(() => look(work, sample, first, known));
  for (let round = 0; round < 2; round++) {
    signal?.throwIfAborted();
    // The first round looks at every slide with fresh eyes, if there are eyes. Later ones only at what is still wrong.
    const poor = slides.filter((s) => s.must.length || (strict && !round && (model.sees || s.may.length)));
    if (!poor.length) break;
    tell("mending", poor);
    const remarks: Remarks[] = poor.map((s) => ({ no: s.no, must: s.must, may: s.may, shot: s.shot }));
    // There is a slide already. When nobody can mend it any more, it stays as it is, with what is wrong said.
    const mended = await mendSlides(job, slides, remarks).catch((e) => {
      if (signal?.aborted) throw e;
      return [];
    });
    if (!mended.length) break;
    const seen = await eyes(() => look(work, sample, mended, known));
    slides = slides.map((s) => {
      const now = seen.find((m) => m.no === s.no);
      return now && !worse(now, s) ? now : s;
    });
  }
  tell("done", slides);
  return slides;
}

/** Slides that are written together: as many questions as the model takes at once, two or three slides in each. */
export function batches(numbers: number[], hands: number): number[][] {
  const count = Math.max(Math.ceil(numbers.length / 3), Math.min(hands, Math.ceil(numbers.length / 2)));
  return Array.from({ length: count }, (_, i) => numbers.slice(Math.floor((i * numbers.length) / count), Math.floor(((i + 1) * numbers.length) / count))).filter((b) => b.length);
}

export const known = (m: Material, wish: Wish) => knownNumbers(`${everyWord(m)}\n${wish.words}`);

const dressed = new Map<string, Promise<Sample>>();
/** A company has its colour, and greys beside it. The other colours of a design would only quarrel with it. */
const beside = (hex: string, L: number) => {
  const { a, b } = labOf(hex);
  const much = 0.012 / (Math.hypot(a, b) || 1);
  return hexFromLab({ L, a: a * much, b: b * much });
};
/** The design in the colour of whoever's presentation it is going to be. */
export function sampleFor(browser: Browser, id: string, color: string | null | undefined, eyes: Eyes): Promise<Sample> {
  if (!color) return sampleOf(id);
  const key = `${id} ${color}`;
  let sample = dressed.get(key);
  if (!sample) {
    sample = (async () => {
      const plain = await sampleOf(id);
      const { html, weak } = await eyes(() => recolorDeck(browser, deckOf(id), { primary: color, accent: beside(color, 0.35), alert: beside(color, 0.5) }));
      return weak.length ? plain : sampleFrom(plain.design, html); // better its own colours than words nobody can read
    })();
    dressed.set(key, sample);
    if (dressed.size > 20) dressed.delete(dressed.keys().next().value!);
    sample.catch(() => dressed.delete(key));
  }
  return sample;
}

/** The whole deck. `ready` are slides that were already written for the sample the person picked. */
export async function build(work: Work, design: string, eyes: Eyes, ready: Written[] = []): Promise<Finished> {
  const { model, browser, plan, onStep, signal } = work;
  const sample = await sampleFor(browser, design, work.original?.color, eyes);
  signal?.throwIfAborted();
  const facts = known(work.material, work.wish);
  for (const s of ready) onStep?.({ no: s.no, state: "done", shot: s.shot });
  const rest = plan.slides.map((_, i) => i + 1).filter((n) => !ready.some((r) => r.no === n));
  const made: Written[] = [];
  let trouble: { why: unknown } | undefined;
  const onTrouble = (why: unknown) => void (trouble ??= { why });
  // What had one frame in the original gets one here: a slide goes first, and the others follow it.
  const [like, led, heads] = [new Map<number, Written>(), new Map<number, number[]>(), new Map<number, Promise<unknown>>()];
  for (const group of work.original ? series(plan.slides, work.original, work.material.pictures) : []) {
    const done = ready.find((r) => group.includes(r.no));
    const head = done?.no ?? group[0];
    led.set(head, group.filter((n) => n !== head && rest.includes(n)));
    if (done) for (const n of led.get(head)!) like.set(n, done);
  }
  const waits = [...led.values()].flat();
  const first = [...led.keys()].filter((n) => rest.includes(n)).map((n) => [n]);
  const groups = [...first, ...batches(rest.filter((n) => !waits.includes(n) && !led.has(n)), model.hands), ...[...led.values()].flatMap((g) => batches(g, model.hands))];
  await inTurn(groups, model.hands, async (numbers) => {
    const head = [...led].find(([, g]) => g.includes(numbers[0]))?.[0];
    if (head) await heads.get(head);
    if (trouble) return;
    let ended = () => {};
    if (led.has(numbers[0])) heads.set(numbers[0], new Promise<void>((done) => (ended = done)));
    try {
      const slides = await make({ ...work, onTrouble, like, led }, sample, numbers, eyes, facts);
      for (const s of slides) for (const n of led.get(s.no) ?? []) like.set(n, s);
      made.push(...slides);
      work.onWritten?.(slides);
    } catch (e) {
      onTrouble(e); // the others that are being written are paid for: they are waited for and kept
    } finally {
      ended();
    }
  });
  signal?.throwIfAborted();
  if (trouble) throw trouble.why;
  let slides = [...ready, ...made].sort((a, b) => a.no - b.no);
  const missing = plan.slides.map((_, i) => i + 1).filter((n) => !slides.some((s) => s.no === n));
  if (missing.length) throw new Trouble("other", `${missing.join(", ")}장을 쓰지 못했습니다. 연결한 LLM이 장을 HTML로 답하지 못했습니다. 더 큰 모델을 골라 다시 하면 못 쓴 장부터 이어서 만듭니다.`);
  slides = await eyes(() => look(work, sample, slides, facts));
  signal?.throwIfAborted();
  for (const s of slides) onStep?.({ no: s.no, state: "done", shot: s.shot });
  return withFile(assemble(sample, slides, plan.title), async (file) => {
    const drawn = await eyes(() => drawDeck(browser, file, true));
    await Bun.write(file, drawn.html);
    signal?.throwIfAborted();
    const pptx = await eyes(() => deckToPptx(browser, file));
    return { html: drawn.html, pptx, slides, look: slides.flatMap((s) => remarks(s, drawn.dropped.filter((d) => d.slide === s.no)).map((what) => ({ no: s.no, what }))) };
  });
}

/** The checker speaks to whoever writes HTML. The person has a PowerPoint in front of them. */
export function forPeople(m: string): string | null {
  if (/hanjang draw|이름표가 두 번|스크립트 오류|콘솔 오류|외부 요청|data-keep|제목\(h1/.test(m)) return null; // nothing that could be seen or changed there
  return m
    .replace(/^<img>에는 자료의.*$/, "자료에 없는 그림을 뺐음")
    .replace(/^크기를 정하지 않은 그림.*$/, "그림이 너무 크게 들어감")
    .replace(/: 위에 <.*$/, "")
    .replace(/이 x?[aA]xis\.(?:max|min) \S+에 걸려 잘림.*$/, "이(가) 차트의 축을 벗어나 잘림")
    .replace(/: 0\.48처럼 쓰거나.*$/, "")
    .replace(/연표의 at에서 때를 읽지 못했거나 순서가 섞임.*$/, "연표의 때가 순서대로인지 보기")
    .replace(/(\d)px 넘친/, "$1픽셀 넘친")
    .replace(/너무 작은 글자 [\d.]+px/, "너무 작은 글자")
    .replace(/바탕과 비슷함 [\d.]+:1\([\d.]+ 이상\)/, "바탕과 비슷해 흐림");
}

/** What is left to do on a slide, for the person: a drawing that could not be made is an empty place now. */
function remarks(s: Written, dropped: Dropped[]): string[] {
  return [
    ...s.must.filter((m) => !dropped.some((d) => m.endsWith(d.error))).flatMap((m) => forPeople(m) ?? []),
    ...dropped.map((d) => `${KIND[d.kind]}${d.kind === "chart" ? "를" : "을"} 그리지 못해 그 자리를 비웠음. 파워포인트에서 넣기`),
    ...s.may.filter((m) => m.startsWith(LEFT) || /%로 찍힘/.test(m)).flatMap((m) => forPeople(m) ?? []),
  ];
}
