// One job: from attached files to a finished deck, with everything the screen shows about it.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import { findChrome, openBrowser, openDeck } from "../browser.ts";
import { deckOf, designs, groups, type Group } from "../designs.ts";
import { choice, dataHome, modelFor } from "../llm/index.ts";
import { orStop } from "../llm/store.ts";
import { Trouble, type LinkId, type Model, type Why } from "../llm/types.ts";
import { build, known, make, oneByOne, sampleFor, type State, type Written } from "../make/build.ts";
import { sampleOf, showName } from "../make/guide.ts";
import { fitted, mustHold, readScans } from "../make/material.ts";
import { showOf, study, unseen, type Original } from "../make/original.ts";
import { makePlan, SHOWN } from "../make/plan.ts";
import type { Plan, Suggestion, Wish } from "../make/types.ts";
import { gather, readFile, type Attached, type Material, type Source } from "../material/index.ts";
import { Unreadable } from "../material/types.ts";

type Phase = "reading" | "planning" | "choosing" | "making" | "done" | "failed";
export type SampleView = { id: string; name: string; fits: string; why: string; photos: boolean; /** slides already written with the person's own words */ own: number[]; busy: boolean };
export type JobView = {
  id: string;
  phase: Phase;
  model: string;
  files: { name: string; size: string; missed: string[]; error?: string }[];
  /** said when the material was too long to be read word for word */
  cut: string | null;
  plan: { title: string; audience: string; minutes: number; slides: { title: string; shows: string }[] } | null;
  /** how many slides the person asked for, 0: as many as suit the material */
  count: number;
  /** what came is a presentation already. kept: it stays the same one, and what of it came along */
  original: { kept: boolean; pages: number; pictures: number; logo: boolean; color: string | null } | null;
  /** counts the plans that were made, so that the pictures of an earlier one are not taken for those of the next */
  round: number;
  /** the five that suit best */
  samples: SampleView[];
  /** those the person wanted to see with their own material, out of all there are */
  tried: SampleView[];
  /** what else would suit, best first */
  also: Suggestion[];
  /** false: the model is too slow to write the five unasked, so they are shown as they are until the person asks */
  paints: boolean;
  design: string | null;
  steps: { no: number; title: string; state: State; version: number }[];
  deck: DeckView | null;
  /** gone: another window started a new one in its place */
  error: { message: string; why: Why | "file" | "gone" } | null;
};
export type DeckView = {
  id: string; title: string; design: string; slides: number; made: string; tally: string; look: { no: number; what: string }[]; photos: string[];
  /** the person changed the kept file in PowerPoint */
  edited: boolean;
};

// ---- Chrome: one for the whole program, opened when needed and closed when nobody has asked for a while ----------
const eyes = oneByOne(300_000, () => shut());
let chrome: Promise<Browser> | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let working = 0;
export async function shut() {
  clearTimeout(idle);
  const open = chrome;
  chrome = null;
  await open?.then((b) => b.close()).catch(() => {});
}
/** Several parts of a job ask at the same moment, so the promise is set before anything is waited for. */
function browser(): Promise<Browser> {
  const open = () => {
    if (!findChrome()) throw new Trouble("other", "구글 크롬이 없습니다. PPT 아카이브는 크롬으로 화면을 그립니다. 크롬을 설치한 뒤 다시 해 주세요.");
    return openBrowser();
  };
  return (chrome = chrome ? chrome.then((b) => (b.isConnected() ? b : open()), open) : (async () => open())());
}
/** A Mac that falls asleep in the middle would lose the answers that are on their way. */
let awake: Bun.Subprocess | undefined;
async function busy<T>(work: () => Promise<T>): Promise<T> {
  clearTimeout(idle);
  if (!working++ && process.platform === "darwin") awake = Bun.spawn(["/usr/bin/caffeinate", "-i", "-w", String(process.pid)], { stdio: ["ignore", "ignore", "ignore"] });
  try {
    return await work();
  } finally {
    if (!--working) awake?.kill(), (idle = setTimeout(shut, 180_000));
  }
}
export const underWay = () => working > 0;

/** One design as the screen lists it. */
export type Card = { id: string; name: string; group: string; fits: string; photos: boolean; /** what its slides are called */ slides: string[]; /** the slide that shows most of it, beside the cover */ body: number };
let cards: Promise<{ groups: Group[]; cards: Card[] }> | undefined;
export const catalogue = () =>
  (cards ??= (async () => ({
    groups: groups(),
    cards: await Promise.all(
      designs().map(async ({ id, name, group, fits, photos, slides }): Promise<Card> => {
        const all = (await sampleOf(id)).slides;
        const at = all.findIndex((s, i) => i > 0 && i < all.length - 1 && /data-chart|data-diagram|<table/.test(s));
        return { id, name, group, fits, photos: !!photos?.art, slides: slides.map((s) => s.title), body: (at < 0 ? Math.min(2, all.length - 1) : at) + 1 };
      }),
    ),
  }))());

/** A slide of a design as it comes, counted from 1. */
const stock = new Map<string, Promise<Buffer>>();
export function stockShot(id: string, no: number): Promise<Buffer> {
  const name = `${id}/${no}`;
  let shot = stock.get(name);
  if (!shot) {
    shot = busy(() =>
      eyes(async () => {
        const chrome = await browser();
        const deck = await openDeck(chrome, deckOf(id));
        try {
          await deck.show(no - 1);
          return await deck.page.screenshot({ type: "jpeg", quality: 85 });
        } finally {
          await deck.close();
        }
      }),
    );
    stock.set(name, shot);
    if (stock.size > 200) stock.delete(stock.keys().next().value!);
    shot.catch(() => stock.delete(name));
  }
  return shot;
}

/** However many parts of a job ask, the model is asked no more questions at once than it takes. What was asked of the same one earlier still counts. */
const gates = new Map<string, { free: number; waiting: (() => void)[] }>();
export function gated(model: Model, name: string = randomUUID(), answered = () => {}): Model {
  const gate = gates.get(name) ?? { free: model.hands, waiting: [] };
  gates.set(name, gate);
  return {
    get name() {
      return model.name;
    },
    sees: model.sees,
    room: model.room,
    hands: model.hands,
    async ask(a) {
      if (!gate.free) {
        a.signal?.throwIfAborted();
        await new Promise<void>((go, stop) => {
          const onAbort = () => {
            const at = gate.waiting.indexOf(wake);
            if (at >= 0) gate.waiting.splice(at, 1);
            stop(a.signal!.reason);
          };
          const wake = () => {
            a.signal?.removeEventListener("abort", onAbort);
            go();
          };
          gate.waiting.push(wake);
          a.signal?.addEventListener("abort", onAbort, { once: true });
        });
      } else gate.free--;
      try {
        a.signal?.throwIfAborted();
        const answer = await model.ask(a);
        answered();
        return answer;
      } finally {
        const next = gate.waiting.shift();
        if (next) next();
        else gate.free++;
      }
    },
  };
}

const say = (e: unknown): JobView["error"] => {
  if (e instanceof Trouble) return { message: e.message, why: e.why };
  if (e instanceof Unreadable) return { message: e.message, why: "file" };
  console.error(e);
  return { message: `뜻밖의 문제로 멈췄습니다. 다시 해 보고, 또 멈추면 이 글을 함께 알려 주세요: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`, why: "other" };
};

export class Job {
  readonly id = randomUUID();
  readonly view: JobView;
  private readonly listeners = new Set<(v: JobView) => void>();
  private readonly painted = new Map<string, { slides: Promise<Written[]>; done: Written[] | null; stop: AbortController }>();
  /** finished slides of a deck that did not get to its end: they are paid for */
  private readonly written = new Map<string, Written[]>();
  private readonly read = new Map<number, Source>();
  private readonly shots = new Map<number, Buffer>();
  private pictures = 0; // counted through the whole job, so that no address is ever used for two pictures
  private stopper = new AbortController();
  /** as it was read, and as the models get it */
  private gathered!: Material;
  private material!: Material;
  private text = "";
  /** how much the model can hold that the text was made to fit */
  private room = 0;
  private plan!: Plan;
  /** the presentation that was looked at, with what was found on its pages */
  private studied: { material: Material; original: Original | null; sees: boolean } | null = null;
  private original: Original | null = null;
  private model!: Model;
  private link: LinkId | undefined;
  /** the model can be asked: nothing went wrong when it was looked up */
  linked = false;
  /** designs the person asked to see with their material, as long as that has not failed */
  private readonly wanted = new Set<string>();
  /** those of them that are not among the five, in the order they asked */
  private readonly tried = new Set<string>();
  private again: (() => Promise<void>) | null = null;

  constructor(private readonly files: Attached[], private wish: Wish) {
    this.view = { id: this.id, phase: "reading", model: "", files: files.map((f) => ({ name: f.name, size: "", missed: [] })), cut: null, plan: null, count: wish.slides, original: null, round: 0, samples: [], tried: [], also: [], paints: true, design: null, steps: [], deck: null, error: null };
  }

  watch(listener: (v: JobView) => void): () => void {
    this.listeners.add(listener);
    listener(this.view);
    return () => this.listeners.delete(listener);
  }
  private tell(change: Partial<JobView> = {}) {
    Object.assign(this.view, change);
    for (const l of this.listeners) l(this.view);
  }

  /** Whoever the person has chosen by now is asked from here on. */
  private async follow(signal: AbortSignal): Promise<void> {
    this.linked = false;
    const now = choice();
    const found = await orStop(modelFor(now ?? undefined), signal);
    this.link = now?.link ?? choice()?.link;
    // which model it really was may only be known from its answer
    const model: Model = (this.model = gated(found, `${this.link} ${found.name} ${found.hands}`, () => this.model === model && this.view.model !== model.name && this.tell({ model: model.name })));
    this.linked = true;
    this.tell({ model: model.name, paints: model.hands > 1 });
  }

  /** Run one part of the job. When it fails, `retry` runs that part again. */
  private async part(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    this.stopper.abort();
    const mine = (this.stopper = new AbortController());
    this.again = () => this.part(work);
    this.tell({ error: null });
    try {
      await busy(async () => {
        await this.follow(mine.signal);
        await work(mine.signal);
      });
    } catch (e) {
      const stopped = mine.signal.aborted;
      mine.abort(); // the other questions of this part are of no use any more
      if (!stopped) this.tell({ phase: "failed", error: say(e) });
    }
  }

  start() {
    return this.part(async (signal) => {
      this.tell({ phase: "reading" });
      mustHold(this.model);
      const failed: unknown[] = [];
      const sources: Source[] = [];
      for (const [i, file] of this.files.entries()) {
        try {
          const bare = this.read.get(i) ?? (await eyes(async () => readFile(file, await browser(), signal)));
          signal.throwIfAborted();
          this.read.set(i, bare);
          const source = await readScans(bare, this.model, signal);
          signal.throwIfAborted();
          if (this.model.sees) this.read.set(i, source); // its photographs are words now, and need not be read again
          this.view.files[i] = { name: file.name, size: source.size, missed: source.missed };
          if (!source.text.trim()) throw new Unreadable(source.missed[0] ?? "읽을 글이 없는 파일입니다.");
          sources.push(source);
        } catch (e) {
          signal.throwIfAborted();
          if (!(e instanceof Unreadable)) throw e;
          failed.push(e);
          this.view.files[i] = { name: file.name, size: "", missed: [], error: e.message };
        }
        this.tell();
      }
      if (!sources.length) throw this.files.length === 1 ? failed[0] : new Unreadable("읽을 수 있는 파일이 없습니다. 파일마다 적힌 까닭을 보고 다시 올려 주세요.");
      this.gathered = gather(sources);
      this.studied = null;
      await this.arrange(this.wish, signal);
    });
  }
  /** Put the order together and choose the designs. What was made for an earlier order goes only when the new one is there. */
  private async arrange(wish: Wish, signal: AbortSignal): Promise<void> {
    this.tell({ phase: "planning" });
    const keep = !wish.anew && !!showOf(this.gathered);
    // A model without eyes may have been changed for one that has them.
    if (keep && (!this.studied || (this.model.sees && !this.studied.sees))) {
      const seen = await study(this.gathered, this.model, browser, eyes, signal);
      signal.throwIfAborted();
      this.studied = { material: seen?.material ?? this.gathered, original: seen?.original ?? unseen(this.gathered), sees: this.model.sees };
    }
    const material = keep ? this.studied!.material : this.gathered;
    const original = keep ? this.studied!.original : null;
    if (this.material !== material) (this.material = material), (this.room = 0);
    if (this.room !== this.model.room) {
      const { text, cut } = await fitted(this.material, this.model, signal);
      [this.text, this.room, this.view.cut] = [text, this.model.room, cut];
    }
    const plan = await makePlan(this.model, this.material, this.text, wish, signal, original);
    signal.throwIfAborted();
    [this.plan, this.wish, this.original] = [plan, wish, original];
    for (const old of [this.painted, this.written, this.wanted, this.tried]) old.clear();
    const { title, audience, minutes, slides } = plan;
    const found = showOf(this.gathered) && (original ?? unseen(this.gathered));
    this.tell({ original: found ? { kept: keep, pages: found.pages.length, pictures: new Set(found.pages.flatMap((p) => p.pictures.filter((n) => n.startsWith("그림")))).size, logo: !!found.logo, color: found.color } : null, count: wish.slides, round: this.view.round + 1, plan: { title, audience, minutes, slides: slides.map((s) => ({ title: s.title, shows: showName(s.shows) })) } });
    await this.samples(); // the person may have chosen another model in the meantime
  }
  /** The same material with another number of slides, 0 for as many as suit it, or told anew. */
  async rearrange(change: Partial<Wish>): Promise<void> {
    if (!this.plan || this.view.phase !== "choosing") return;
    this.stop();
    await this.part((signal) => this.arrange({ ...this.wish, ...change }, signal));
  }

  private work(signal: AbortSignal, chrome: Browser) {
    return { model: this.model, browser: chrome, material: this.material, text: this.text, plan: this.plan, original: this.original, wish: this.wish, signal, shut };
  }

  /** Put five designs before the person, first as they are, then with a cover and a slide of their own. With them stands whatever else they asked for. */
  private show() {
    // A small model of one's own needs minutes for a slide. It writes only what the person asks for.
    const write = this.model.hands > 1;
    const samples = this.plan.designs.slice(0, SHOWN).map((s) => this.sample(s.id, write));
    const tried = [...this.tried].map((id) => this.sample(id, false));
    this.tell({ phase: "choosing", design: null, samples, tried, also: this.plan.designs.slice(SHOWN) });
    // One that was stopped a moment ago is still on its way out.
    for (const s of [...samples, ...tried]) if (s.busy && this.painted.get(s.id)?.stop.signal.aborted !== false) this.paint(s.id);
  }
  private sample(id: string, write: boolean): SampleView {
    const d = designs().find((x) => x.id === id)!;
    const own = this.painted.get(id)?.done?.map((s) => s.no) ?? [];
    return { id, why: this.plan.designs.find((s) => s.id === id)?.why ?? "", name: d.name, fits: d.fits, photos: !!d.photos?.art, own, busy: this.linked && !own.length && (write || this.wanted.has(id)) };
  }
  /** To the samples, with whichever model is chosen now. */
  private async samples(): Promise<void> {
    this.stopper.abort();
    const mine = (this.stopper = new AbortController());
    if (!this.plan) return;
    this.tell({ error: null });
    const trouble = await this.follow(mine.signal).then(() => null, say);
    if (mine.signal.aborted) return;
    this.show();
    if (trouble) this.tell({ error: trouble });
  }
  /** Back to the samples, from a deck that is being made or is done. */
  back() {
    return this.samples();
  }
  /** Show one design, any of them, with the person's own material. */
  convert(id: string): void {
    if (!this.plan || !designs().some((d) => d.id === id)) throw new Trouble("other", "없는 디자인입니다.");
    if (this.view.phase !== "choosing") return;
    this.wanted.add(id);
    if (!this.view.samples.some((s) => s.id === id) && !this.tried.has(id)) {
      this.tried.add(id);
      this.view.tried.push(this.sample(id, false));
    }
    if (!this.linked) return void this.samples();
    this.tell({ error: null });
    if (this.painted.get(id)?.stop.signal.aborted !== false) this.paint(id); // not twice for two presses
  }

  /** The person chose, linked or cut off a model. What has not been asked yet goes to the new one, and nothing more to one that is `gone`. */
  relink(gone?: LinkId): void {
    if (gone && gone !== this.link) return;
    if (this.view.phase === "choosing") {
      this.stop();
      this.linked = false; // from this moment on, whatever is pressed looks for the model anew
      if (!gone) return void this.samples();
      // Another one may be ready, but the person has not agreed to give it the material. The next press does that.
      this.show();
      this.tell({ error: { message: "쓰던 LLM의 연결을 끊었습니다. 위에서 다른 LLM을 고르고 이어서 하세요.", why: "login" } });
    } else if (gone && this.running) {
      this.stop();
      this.tell({ phase: "failed", error: { message: "쓰던 LLM의 연결을 끊어서 멈췄습니다. 다른 LLM을 연결하면 이어서 만듭니다.", why: "login" } });
    }
  }

  private paint(id: string) {
    const stop = new AbortController();
    const mark = (change: Partial<SampleView>) => {
      const s = [...this.view.samples, ...this.view.tried].find((x) => x.id === id);
      if (s) Object.assign(s, change), this.tell();
    };
    let refused: unknown;
    const slides = busy(async () => {
      const chrome = await browser();
      const slides = await make({ ...this.work(stop.signal, chrome), onTrouble: (e) => void (refused = e) }, await sampleFor(chrome, id, this.original?.color, eyes), [1, this.plan.telling], eyes, known(this.material, this.wish), false);
      if (!slides.length) throw new Trouble("other", "LLM의 답에서 슬라이드를 찾지 못했습니다. 한 번 더 해 보거나 다른 LLM을 골라 주세요.");
      return slides;
    });
    const entry = { slides, done: null as Written[] | null, stop };
    this.painted.set(id, entry);
    mark({ busy: true });
    slides.then(
      (done) => {
        entry.done = done;
        // It may have been stopped too late to be stopped, and asked for once more. What is there is there.
        const now = this.painted.get(id);
        if (now !== entry && !now?.done) now?.stop.abort(), this.painted.set(id, entry);
        mark({ busy: false, own: this.painted.get(id)!.done!.map((s) => s.no) });
        if (refused instanceof Trouble && /^(limit|login)$/.test(refused.why) && this.view.phase === "choosing") this.tell({ error: say(refused) });
      },
      (e) => {
        if (this.painted.get(id) !== entry) return;
        this.painted.delete(id);
        mark({ busy: false });
        if (stop.signal.aborted || this.view.phase !== "choosing") return;
        const failed = (e: unknown): JobView["error"] => {
          const { message, why } = e instanceof Trouble ? say(e)! : { message: "한 번 더 눌러 보세요.", why: "other" as const };
          return { message: why === "limit" || why === "login" ? message : `‘${designs().find((d) => d.id === id)!.name}’ 샘플을 내 자료로 바꾸지 못했습니다. ${message}`, why };
        };
        // The stock pictures stay and the design can still be picked. What nobody asked for fails in silence, unless it stops everything else too.
        const waited = this.wanted.delete(id);
        if (waited || (e instanceof Trouble && (e.why === "limit" || e.why === "login"))) this.tell({ error: failed(e) });
        if (!(e instanceof Trouble)) console.error(e);
      },
    );
  }
  sampleShot(id: string, no: number) {
    return this.painted.get(id)?.done?.find((s) => s.no === no)?.shot;
  }
  slideShot(no: number) {
    return this.shots.get(no);
  }

  pick(id: string) {
    if (!this.plan || !designs().some((d) => d.id === id)) throw new Trouble("other", "없는 디자인입니다.");
    for (const [other, p] of this.painted) if (other !== id && !p.done) p.stop.abort();
    this.shots.clear();
    return this.part(async (signal) => {
      this.view.steps = this.plan.slides.map((s, i) => ({ no: i + 1, title: s.title, state: "waiting", version: 0 }));
      this.tell({ phase: "making", design: id, deck: null });
      const chrome = await browser();
      const pending = this.painted.get(id)?.slides.catch(() => []);
      const painted = pending
        ? await new Promise<Written[]>((go, stop) => {
            if (signal.aborted) return stop(signal.reason);
            const onAbort = () => stop(signal.reason);
            signal.addEventListener("abort", onAbort, { once: true });
            pending.then(
              (v) => (signal.removeEventListener("abort", onAbort), go(v)),
              () => (signal.removeEventListener("abort", onAbort), go([])),
            );
          })
        : [];
      signal.throwIfAborted();
      const before = this.written.get(id) ?? [];
      const ready = [...before, ...painted.filter((p) => !before.some((b) => b.no === p.no))];
      const finished = await build(
        {
          ...this.work(signal, chrome),
          onStep: ({ no, state, shot }) => {
            if (signal.aborted) return;
            const step = this.view.steps[no - 1];
            step.state = state;
            if (shot) this.shots.set(no, shot), (step.version = ++this.pictures);
            this.tell();
          },
          onWritten: (slides) => void this.written.set(id, [...(this.written.get(id) ?? []).filter((w) => !slides.some((s) => s.no === w.no)), ...slides]),
        },
        id,
        eyes,
        ready,
      );
      signal.throwIfAborted();
      const deck = await keep(this.plan.title, id, finished);
      signal.throwIfAborted(); // it is in the list, but the person has gone elsewhere
      this.written.delete(id);
      this.tell({ phase: "done", deck });
    });
  }

  retry() {
    return this.again?.();
  }
  stop() {
    this.stopper.abort();
    for (const p of this.painted.values()) if (!p.done) p.stop.abort();
  }
  get running() {
    return /^(reading|planning|making)$/.test(this.view.phase);
  }
  /** A new one takes its place. Whoever still looks at this one is told, unless the deck is there already. */
  replaced() {
    this.stop();
    if (this.view.phase === "done") return;
    this.tell({ phase: "failed", error: { message: "다른 창에서 새 발표를 시작해서 이 발표는 멈췄습니다.", why: "gone" } });
  }
}

// ---- finished decks stay on the disk of this computer --------------------------------------------------------------
const decksHome = () => join(dataHome, "decks");
const fileName = (title: string) => title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").replace(/^\.+/, "").trim().match(/^.{0,60}/su)![0].toWellFormed().trim() || "발표";

async function keep(title: string, design: string, { html, pptx, slides, look }: Awaited<ReturnType<typeof build>>): Promise<DeckView> {
  const id = randomUUID();
  const folder = join(decksHome(), id);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const t = pptx.tally;
  const pages = (list: number[]) => [...new Set(list)].sort((a, b) => a - b).join(", ") + "장";
  const deck: DeckView = {
    id,
    title,
    design: designs().find((d) => d.id === design)!.name,
    slides: slides.length,
    made: new Date().toISOString(),
    tally: [`글상자 ${t.texts}`, `도형 ${t.shapes}`, ...(t.tables ? [`표 ${t.tables}`] : []), ...(t.charts ? [`차트 ${t.charts}`] : []), ...(t.pictures ? [`그림 ${t.pictures}`] : [])].join(" · "),
    look,
    photos: [...Map.groupBy(t.photos, (p) => p.why)].map(([why, all]) => `${why}: ${pages(all.map((p) => p.at))}`),
    edited: false,
  };
  await Promise.all([Bun.write(join(folder, "deck.html"), html), Bun.write(join(folder, `${fileName(title)}.pptx`), pptx.bytes), ...slides.map((s) => Bun.write(join(folder, `${s.no}.png`), s.shot))]);
  const saved = (await stat(join(folder, `${fileName(title)}.pptx`))).mtimeMs;
  await Bun.write(join(folder, "deck.json"), JSON.stringify({ ...deck, saved })); // last: a folder without it was never finished
  return deck;
}

const ID = /^[0-9a-f-]{36}$/;
async function kept(id: string): Promise<{ deck: DeckView; folder: string; pptx: string } | null> {
  if (!ID.test(id)) return null;
  const folder = join(decksHome(), id);
  try {
    const { saved, ...deck } = await Bun.file(join(folder, "deck.json")).json();
    const pptx = join(folder, (await readdir(folder)).find((n) => n.endsWith(".pptx") && !n.startsWith("~$"))!); // PowerPoint puts a ~$ file beside one that is open
    return { deck: { ...deck, edited: !!saved && Math.abs((await stat(pptx)).mtimeMs - saved) > 1 }, folder, pptx };
  } catch {
    return null;
  }
}
export async function decks(): Promise<DeckView[]> {
  const all = await Promise.all((await readdir(decksHome()).catch(() => [])).map(kept));
  return all.flatMap((k) => (k ? [k.deck] : [])).sort((a, b) => b.made.localeCompare(a.made));
}
export async function deckFile(id: string, what: "pptx" | "html" | number): Promise<{ path: string; name: string } | null> {
  const it = await kept(id);
  if (!it) return null;
  const name = fileName(it.deck.title);
  return what === "pptx" ? { path: it.pptx, name: `${name}.pptx` } : what === "html" ? { path: join(it.folder, "deck.html"), name: `${name}.html` } : { path: join(it.folder, `${what}.png`), name: `${what}.png` };
}
export async function dropDeck(id: string) {
  if (ID.test(id)) await rm(join(decksHome(), id), { recursive: true, force: true });
}
