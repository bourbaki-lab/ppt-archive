// The whole way from a file to a PowerPoint, over the same addresses the screen uses. The model is a small server that answers from the samples.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { catalogue, JobView } from "../src/app/jobs.ts";
import { serve } from "../src/app/server.ts";
import { findChrome } from "../src/browser.ts";
import { designs } from "../src/designs.ts";
import { places } from "../src/llm/places.ts";
import { sampleOf } from "../src/make/guide.ts";
import { unzip } from "../src/zip.ts";
import { heavyPdf } from "./material/make-heavy.ts";

setDefaultTimeout(60_000);
if (!process.env.HANJANG_DATA) throw new Error("저장소 폴더에서 bun test로 돌려 주세요. 그래야 사람이 쓰는 폴더를 건드리지 않습니다.");

const TEN = ["consulting", "newspaper", "assertion-evidence", "public-notice", "swiss", "data-story", "action-title", "executive-summary", "corporate-report", "slidedoc"];
const NOTE = "# 야간 개방 결과(가상 자료)\n석 달 동안 4,812명이 왔다. 10월 1,204명, 11월 1,590명, 12월 2,018명이다. 비용은 월 630만 원이다.";

/** What the stand-in model does next: answer well, or refuse the way a service does. */
let refuse: (words: string) => boolean = () => false;
/** What it changes about a slide it writes. */
let twist = (html: string, _no: number) => html;
/** One of the two thinks as long as this takes, by default the server of one's own. */
let hold: Promise<unknown> | undefined;
let slow: (door: string, words: string) => boolean = (door) => door === "own";
const holding = (which: typeof slow) => {
  let go = () => {};
  slow = which;
  hold = new Promise<void>((yes) => (go = yes));
  return () => (go(), (hold = undefined), (slow = (door) => door === "own"));
};
let title = "야간 개방을 이어 가자";
/** Every question, and at which of the two doors it came in: a server of one's own, or a big service with a key. */
const asked: { door: "own" | "big"; words: string }[] = [];
const writing = (words: string) => [...words.matchAll(/^## (\d+)장/gm)].map((m) => +m[1]);
/** The slides it was asked to write, question by question. Questions about mending are left out. */
const written = () => asked.map((a) => writing(a.words)).filter((n) => n.length);
const PLAN = {
  audience: "운영위원회", minutes: 5, aim: "연장 승인", telling: 2,
  slides: ["야간 개방을 이어 가자", "석 달 동안 4,812명이 왔다", "달마다 늘었다", "비용은 월 630만 원이다"].map((title, i) => ({ title, say: title, facts: [NOTE], shows: i === 2 ? "column" : "words", pictures: [] })),
  designs: TEN.map((id) => ({ id, why: "숫자가 또렷이 보입니다." })),
};
/** How many slides it plans when it is told to make that many. */
let plans = (count: number) => count;
/** The order it was asked for: as long as the question says, or as it comes. */
const order = (words: string) => {
  const count = +(words.match(/^장수: 꼭 (\d+)장이다/m)?.[1] ?? 0);
  return { title, ...PLAN, slides: count ? Array.from({ length: plans(count) }, (_, i) => PLAN.slides[i] ?? { ...PLAN.slides[3], title: `${i + 1}번째 이야기` }) : PLAN.slides };
};
/** What it answers when a presentation is kept: a slide for each page. */
const kept = (words: string) => {
  const count = +(words.match(/원본은 (\d+)쪽이다/)?.[1] ?? 0);
  return { title, ...PLAN, slides: Array.from({ length: count }, (_, i) => ({ title: `${i + 1}쪽의 제목`, pages: [i + 1], say: "", facts: [`Store ${i + 1} grew by 21 percent`], shows: "picture", pictures: [] })) };
};
const plain = (content: unknown) => (typeof content === "string" ? content : (content as { text?: string }[]).map((c) => c.text ?? "").join("\n"));
async function answer(words: string): Promise<string> {
  if (words.includes('"logos":[')) {
    const page = (n: number) => ({ page: n, title: `${n}쪽의 제목`, words: `Store ${n} grew by 21 percent`, pictures: [...words.matchAll(new RegExp(`^# ${n}쪽\\n그림:\\n((?:- .+\\n)+)`, "gm"))].flatMap((m) => [...m[1].matchAll(/그림\d+/g)].map(([name]) => ({ name, shows: "가게", beside: `${n}호점` }))), logos: [] });
    return JSON.stringify({ pages: [...words.matchAll(/^# (\d+)쪽$/gm)].map((m) => page(+m[1])) });
  }
  if (/"designs":\[/.test(words)) return JSON.stringify(words.includes("새 디자인으로 옮길 순서") ? kept(words) : order(words));
  if (!words.includes("# 네가 쓸 장")) return "좋음";
  const name = words.match(/^# 디자인: (.+)$/m)![1];
  const numbers = writing(words);
  const { slides } = await sampleOf(designs().find((d) => d.name === name)!.id);
  // A model that was talked into mischief: its script, its address and its form must not reach the deck.
  return numbers.map((n) => twist(slides[(n - 1) % slides.length], n).replace(/data-edit-id="s\d+"/, `data-edit-id="s${n}"`).replace("</section>", `<script>window.mischief=1</script><img src="https://mischief.example/a.png" onerror="mischief()"><form action="https://mischief.example"></form></section>`)).join("\n");
}
const model = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  idleTimeout: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const door = pathname.startsWith("/big/") ? "big" : "own";
    if (pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: door === "big" ? "gpt-6.2-sol" : "stand-in", object: "model" }] });
    if (request.method !== "POST" || !/\/(chat\/completions|responses)$/.test(pathname)) return Response.json({}, { status: 404 });
    const body = (await request.json()) as any;
    const words = door === "big" ? `${body.instructions}\n\n${plain(body.input[0].content)}` : body.messages.map((m: { content: unknown }) => plain(m.content)).join("\n\n");
    asked.push({ door, words });
    if (refuse(words)) return Response.json({ error: { message: "quota", type: "insufficient_quota", code: "insufficient_quota" } }, { status: 429 });
    if (slow(door, words)) await hold;
    const text = await answer(words);
    if (door === "own") return Response.json({ id: "1", object: "chat.completion", model: "stand-in", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: text } }] });
    const done = { type: "response.completed", response: { output: [{ type: "message", content: [{ type: "output_text", text }] }] } };
    return new Response(`data: ${JSON.stringify(done)}\n\n`, { headers: { "content-type": "text/event-stream" } });
  },
});
Object.assign(places, { openai: `http://127.0.0.1:${model.port}/big`, codex: "", claude: "" }); // the real programs are left alone

const app = await serve();
const origin = new URL(app.url).origin;
const key = new URL(app.url).searchParams.get("k")!;
afterAll(async () => {
  await app.stop();
  await model.stop(true);
}, 60_000);

const call = (path: string, init: RequestInit = {}) => fetch(`${origin}/api/${path}`, { ...init, headers: { "x-hanjang": key, ...init.headers } });
const post = async (path: string, body: unknown = {}): Promise<Record<string, any>> => {
  const answer = await call(path, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) });
  return { status: answer.status, ...((await answer.json()) as Record<string, any>) };
};
const custom = () => post("links/custom/connect", { address: `http://127.0.0.1:${model.port}/v1`, model: "stand-in" });
async function send(more: Record<string, string> = {}, name = "야간 개방.md", text: string | Uint8Array = NOTE) {
  const form = new FormData();
  form.append("file", new File([text as BlobPart], name));
  form.append("words", "운영위원회에 5분");
  for (const [k, v] of Object.entries(more)) form.append(k, v);
  return post("jobs", form);
}
const attach = async (name?: string, text?: string | Uint8Array): Promise<string> => (await send({ instead: "1" }, name, text)).id;
/** Chromes that this program has started. Their helpers are not counted. */
const chromes = async () => (await new Response(Bun.spawn(["ps", "-axo", "ppid=,command="]).stdout).text()).split("\n").filter((l) => l.trim().startsWith(`${process.pid} `) && l.includes("--headless")).length;
/** Watch the job as the screen does, until what is waited for is there. */
async function until(id: string, there: (v: JobView) => boolean): Promise<JobView> {
  const watching = new AbortController();
  const answer = await call(`jobs/${id}/events`, { signal: watching.signal });
  let rest = "";
  try {
    for await (const piece of answer.body!.pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>) {
      const lines = (rest + piece).split("\n");
      rest = lines.pop()!;
      for (const line of lines.filter(Boolean)) {
        const view = JSON.parse(line) as JobView;
        if (there(view)) return view;
      }
    }
  } finally {
    watching.abort();
  }
  throw new Error("작업이 끊겼습니다.");
}

describe("화면 서버", () => {
  test("열쇠를 모르면 아무것도 답하지 않는다", async () => {
    for (const path of ["state", "decks/x/pptx", "jobs/x/events"]) expect((await fetch(`${origin}/api/${path}`)).status).toBe(401);
    expect((await fetch(`${origin}/api/state?k=${key.replace(/./g, "0")}`)).status).toBe(401);
    expect((await fetch(`${origin}/api/jobs?k=${key}`, { method: "POST" })).status).toBe(401); // an address alone changes nothing
    expect((await call("state")).status).toBe(200);
  });
  test("다른 웹 페이지와 다른 이름으로 온 요청은 거절한다", async () => {
    expect((await call("state", { headers: { origin: "https://mischief.example" } })).status).toBe(403);
    expect((await call("state", { headers: { host: "mischief.example" } })).status).toBe(403);
  });
  test("첫 화면에 열쇠가 적혀 있지 않고, 폴더 밖의 파일은 주지 않는다", async () => {
    const page = await fetch(app.url);
    expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(await page.text()).not.toContain(key);
    for (const path of ["/previews/..%2f..%2fpackage.webp", "/..%2fpackage.json", "/src/cli.ts"]) expect((await fetch(origin + path)).status).toBe(404);
    expect((await call("decks/..%2f..%2f..%2fetc/html")).status).toBe(404);
  });
});

describe.skipIf(!findChrome())("자료에서 발표까지", () => {
  beforeAll(async () => {
    await post("links/openai/connect", { key: "test-key-0001" });
    const { links } = await post("links/custom/connect", { address: `http://127.0.0.1:${model.port}/v1`, model: "stand-in" });
    for (const id of ["custom", "openai"]) expect(links.find((l: { id: string }) => l.id === id).state).toBe("ready");
    expect((await post("choice", { link: "custom", model: "stand-in" })).status).toBe(200);
  });

  test("샘플에 내 글을 넣어 보여 주고, LLM을 바꾸면 그때부터 자료는 새 LLM에만 간다", async () => {
    await post("choice", { link: "openai" });
    const before = await chromes();
    const id = await attach();
    let most = 0;
    const watch = setInterval(async () => (most = Math.max(most, await chromes())), 100);
    const samples = await until(id, (v) => v.phase === "choosing" && v.samples.some((s) => s.own.length > 0));
    expect(samples.paints).toBe(true);
    expect(samples.model).toContain("OpenAI");
    const own = samples.samples.find((s) => s.own.length)!;
    expect(own.own).toEqual([1, 2]);
    expect((await call(`jobs/${id}/sample/${own.id}/2`)).headers.get("content-type")).toBe("image/png");

    await post("choice", { link: "custom", model: "stand-in" });
    const now = await until(id, (v) => v.model.includes("stand-in"));
    expect(now.phase).toBe("choosing");
    expect(now.paints).toBe(false); // one of one's own is too slow for that
    const big = asked.filter((a) => a.door === "big").length;
    await post(`jobs/${id}/pick/${own.id}`);
    expect((await until(id, (v) => v.phase === "done" || v.phase === "failed")).phase).toBe("done");
    expect(asked.filter((a) => a.door === "big").length).toBe(big);
    // What was written for the sample is not paid for twice.
    expect(asked.filter((a) => a.door === "own" && a.words.includes("# 네가 쓸 장")).flatMap((a) => writing(a.words))).toEqual([3, 4]);
    clearInterval(watch);
    expect(most - before).toBeLessThanOrEqual(1);
  });

  test("올리면 샘플 다섯 개를 먼저 보여 주고, 고르면 만들고, 저장한 것을 다시 꺼낸다", async () => {
    asked.length = 0;
    const id = await attach();
    const samples = await until(id, (v) => v.phase === "choosing");
    expect(samples.samples.map((s) => s.id)).toHaveLength(5);
    expect(samples.deck).toBeNull(); // nothing is made before the person picks
    expect(samples.plan!.slides).toHaveLength(4);
    expect(asked[0].words).toContain("4,812명");
    expect(asked[0].words).toContain("운영위원회에 5분");

    const [first] = samples.samples;
    await post(`jobs/${id}/pick/${first.id}`);
    const { deck, steps } = await until(id, (v) => v.phase === "done" || v.phase === "failed");
    expect(deck).toMatchObject({ title, slides: 4, edited: false });
    expect(steps.every((s) => s.state === "done")).toBe(true);
    // The stand-in copied the numbers of the sample: that is said, slide by slide.
    expect(deck!.look.some((l) => /자료에서 찾지 못한 숫자/.test(l.what))).toBe(true);

    const pptx = await call(`decks/${deck!.id}/pptx`);
    expect(decodeURIComponent(pptx.headers.get("content-disposition")!)).toContain(`${title}.pptx`);
    const parts = unzip(Buffer.from(await pptx.arrayBuffer()));
    expect([...parts.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(4);
    const html = await (await call(`decks/${deck!.id}/html`)).text();
    expect(html).not.toContain("mischief");
    expect((await call(`decks/${deck!.id}/slide/1`)).headers.get("content-type")).toContain("image/png");

    const mine = async () => ((await (await call("state")).json()) as { decks: { id: string; edited: boolean }[] }).decks.find((d) => d.id === deck!.id);
    expect((await mine())!.edited).toBe(false);
    // Saved again from PowerPoint, which also leaves a file of its own beside it while the deck is open.
    const folder = join(process.env.HANJANG_DATA!, "decks", deck!.id);
    const file = (await readdir(folder)).find((n) => n.endsWith(".pptx"))!;
    await Bun.write(join(folder, `~$${file.slice(2)}`), "x");
    await Bun.write(join(folder, file), "고친 것");
    expect((await mine())!.edited).toBe(true);
    expect(await (await call(`decks/${deck!.id}/pptx`)).text()).toBe("고친 것");
    await call(`decks/${deck!.id}`, { method: "DELETE" });
    expect((await call(`decks/${deck!.id}/html`)).status).toBe(404);
  });

  test("고른 장수대로 만들고, 다시 올리지 않고 장수를 바꾼다", async () => {
    asked.length = 0;
    const lengths = [14, 24]; // the first answer is too short, and it is told so
    plans = (count) => lengths.shift() ?? count;
    const { id } = await send({ instead: "1", slides: "24" });
    const long = await until(id, (v) => v.phase === "choosing");
    expect([long.count, long.round, long.plan!.slides.length]).toEqual([24, 1, 24]);
    expect(asked.map((a) => a.words.includes("24장으로 짜야 하는데 14장입니다."))).toEqual([false, true]);
    await post(`jobs/${id}/own/${long.samples[0].id}`);
    await until(id, (v) => v.samples[0].own.length > 0);

    // A model that will not: what there is, is shown.
    plans = () => 9;
    await post(`jobs/${id}/count/12`);
    const short = await until(id, (v) => v.round === 2 && v.phase === "choosing");
    expect([short.count, short.plan!.slides.length, short.samples[0].own]).toEqual([12, 9, []]); // the sample was one of another order
    plans = (count) => count;
    // When no new order comes, the one before is still there.
    refuse = () => true;
    await post(`jobs/${id}/count/30`);
    expect((await until(id, (v) => v.phase === "failed")).error!.why).toBe("limit");
    refuse = () => false;
    await post(`jobs/${id}/back`);
    expect(await until(id, (v) => v.phase === "choosing")).toMatchObject({ count: 12, round: 2, plan: { slides: { length: 9 } } });
    await post(`jobs/${id}/count/999`);
    expect((await until(id, (v) => v.round === 3 && v.phase === "choosing")).plan!.slides).toHaveLength(60);
    asked.length = 0;
    await post(`jobs/${id}/count/0`);
    expect((await until(id, (v) => v.round === 4 && v.phase === "choosing")).plan!.slides).toHaveLength(4);
    expect(asked[0].words).toContain("이 자료에는 표지를 넣어 5장 안팎이 알맞다.");

    await post(`jobs/${id}/count/24`);
    const again = await until(id, (v) => v.round === 5 && v.phase === "choosing");
    await post(`jobs/${id}/pick/${again.samples[0].id}`);
    const { deck, steps } = await until(id, (v) => v.phase === "done" || v.phase === "failed");
    expect([deck!.slides, steps.length]).toEqual([24, 24]);
    const parts = unzip(Buffer.from(await (await call(`decks/${deck!.id}/pptx`)).arrayBuffer()));
    expect([...parts.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(24);
    await call(`decks/${deck!.id}`, { method: "DELETE" });
  });

  test("사진이 많은 330MB짜리 회사소개서로도 샘플을 보여 준다", async () => {
    asked.length = 0;
    const id = await attach("회사소개서.pdf", heavyPdf(330, 12));
    const { files, samples } = await until(id, (v) => v.phase === "choosing" || v.phase === "failed");
    expect(files).toEqual([{ name: "회사소개서.pdf", size: "12쪽", missed: [] }]);
    expect(samples).toHaveLength(5);
    expect(asked[0].words).toContain("Store 12 grew by 21 percent");
    await post(`jobs/${id}/stop`);
  });

  test("발표 자료를 올리면 원본을 살리고, 다시 올리지 않고 새로 짜게 바꿀 수 있다", async () => {
    await post("choice", { link: "openai" });
    try {
      asked.length = 0;
      const id = await attach("회사소개서.pdf", heavyPdf(4, 4));
      const seen = (words: string) => words.includes('"logos":[');
      const first = await until(id, (v) => v.phase === "choosing" || v.phase === "failed");
      expect(first.original).toEqual({ kept: true, pages: 4, pictures: 4, logo: false, color: null });
      expect(first.plan!.slides.map((s) => s.title)).toEqual([1, 2, 3, 4].map((n) => `${n}쪽의 제목`));
      expect(asked.filter((a) => seen(a.words)).map((a) => a.words.match(/^# \d+쪽$/gm)!.join()).sort()).toEqual(["# 1쪽,# 2쪽,# 3쪽", "# 4쪽"]);
      expect(asked.find((a) => a.words.includes('"designs":['))!.words).toContain("딸린 글: 4호점"); // what was seen is what the order is made from

      await post(`jobs/${id}/anew/1`);
      const anew = await until(id, (v) => v.round === 2 && v.phase === "choosing");
      expect([anew.original!.kept, anew.original!.pages]).toEqual([false, 4]);
      expect(asked.findLast((a) => a.words.includes('"designs":['))!.words).not.toContain("호점");

      // The pages are not looked at a second time.
      asked.length = 0;
      await post(`jobs/${id}/anew/0`);
      const back = await until(id, (v) => v.round === 3 && v.phase === "choosing");
      expect([back.original!.kept, asked.some((a) => seen(a.words))]).toEqual([true, false]);

      // The stand-in leaves the photographs out: the person is told on which slide.
      await post(`jobs/${id}/pick/${back.samples[0].id}`);
      const { deck } = await until(id, (v) => v.phase === "done" || v.phase === "failed");
      expect(asked.some((a) => /^## 1장 · 표지 · 원본 1쪽$/m.test(a.words))).toBe(true);
      for (const no of [1, 2, 3, 4]) expect(deck!.look.some((l) => l.no === no && l.what.startsWith("원본에 있던 그림이 빠짐: 그림"))).toBe(true);
      await call(`decks/${deck!.id}`, { method: "DELETE" });
    } finally {
      await custom();
    }
    // Notes are no presentation: there is nothing to keep.
    expect((await until(await attach(), (v) => v.phase === "choosing")).original).toBeNull();
  });

  test("전체 샘플에서 누른 것만 내 자료로 바꾸고, 만들다가 돌아와도 그대로 있다", async () => {
    const { groups, cards } = (await (await call("designs")).json()) as Awaited<ReturnType<typeof catalogue>>;
    expect(cards.map((c) => c.id)).toEqual(designs().map((d) => d.id));
    expect(new Set(cards.map((c) => c.group))).toEqual(new Set(groups.map((g) => g.key)));
    const [far, farther] = cards.map((c) => c.id).filter((c) => !TEN.includes(c));
    expect((await call(`stock/${far}/2`)).headers.get("content-type")).toBe("image/jpeg");
    for (const no of [0, 99, "x"]) expect((await call(`stock/${far}/${no}`)).status).toBe(404);

    const id = await attach();
    const first = await until(id, (v) => v.phase === "choosing");
    expect([...first.samples, ...first.also].map((s) => s.id).sort()).toEqual([...TEN].sort());
    asked.length = 0;
    await Promise.all([post(`jobs/${id}/own/${far}`), post(`jobs/${id}/own/${far}`)]); // pressed twice
    const mine = await until(id, (v) => v.tried.some((s) => s.own.length > 0));
    expect(mine.tried).toMatchObject([{ id: far, own: [1, 2], busy: false }]);
    expect(mine.samples.every((s) => !s.own.length && !s.busy)).toBe(true); // a slow model writes nothing unasked
    expect(written()).toEqual([[1, 2]]);
    expect((await call(`jobs/${id}/sample/${far}/2`)).headers.get("content-type")).toBe("image/png");
    // One of the five stays among the five.
    await post(`jobs/${id}/own/${first.samples[1].id}`);
    const five = await until(id, (v) => v.samples[1].own.length > 0);
    expect(five.tried.map((s) => s.id)).toEqual([far]);
    expect((await post(`jobs/${id}/own/nothing`)).status).toBe(400);

    // A used-up plan is said, and the button works again afterwards.
    refuse = () => true;
    await post(`jobs/${id}/own/${farther}`);
    const stopped = await until(id, (v) => !!v.error);
    refuse = () => false;
    expect([stopped.phase, stopped.error!.why, stopped.tried[1]]).toEqual(["choosing", "limit", expect.objectContaining({ id: farther, own: [], busy: false })]);
    await post(`jobs/${id}/own/${farther}`);
    expect((await until(id, (v) => v.tried[1].own.length > 0)).error).toBeNull();

    await post(`jobs/${id}/pick/${farther}`);
    await until(id, (v) => v.phase === "making");
    await post(`jobs/${id}/back`);
    const back = await until(id, (v) => v.phase === "choosing");
    expect(back.samples.map((s) => s.id)).toEqual(first.samples.map((s) => s.id));
    expect(back.tried.map((s) => [s.id, s.own])).toEqual([[far, [1, 2]], [farther, [1, 2]]]);
    asked.length = 0;
    await post(`jobs/${id}/pick/${far}`);
    const done = await until(id, (v) => v.phase === "done" || v.phase === "failed");
    expect(done.deck!.design).toBe(designs().find((d) => d.id === far)!.name);
    expect(written()).toEqual([[3, 4]]); // what was written for the sample is used
    await call(`decks/${done.deck!.id}`, { method: "DELETE" });
  });

  test("바꾸는 중에 LLM을 바꾸면, 누른 것은 새 LLM이 이어서 쓴다", async () => {
    const id = await attach();
    await until(id, (v) => v.phase === "choosing");
    const far = designs().find((d) => !TEN.includes(d.id))!;
    let go = () => {};
    hold = new Promise<void>((yes) => (go = yes));
    try {
      asked.length = 0;
      await post(`jobs/${id}/own/${far.id}`);
      while (!written().length) await Bun.sleep(20);
      asked.length = 0;
      await post("choice", { link: "openai" });
      const mine = await until(id, (v) => v.tried[0].own.length > 0);
      expect(mine.model).toContain("OpenAI");
      expect(asked.filter((a) => writing(a.words).length && a.words.includes(`# 디자인: ${far.name}\n`)).map((a) => a.door)).toEqual(["big"]);
    } finally {
      go();
      hold = undefined;
      await post("choice", { link: "custom", model: "stand-in" });
    }
  });

  test("쓰던 LLM을 끊으면, 사람이 다시 누르기 전에는 다른 LLM에도 자료가 가지 않는다", async () => {
    const id = await attach();
    const { samples } = await until(id, (v) => v.phase === "choosing");
    asked.length = 0;
    expect((await post("links/custom/disconnect")).choice.link).toBe("openai"); // it is ready, but nobody has asked it
    expect((await until(id, () => true)).error!.why).toBe("login");
    await Bun.sleep(700);
    expect(asked).toEqual([]);
    await post(`jobs/${id}/own/${samples[3].id}`);
    const mine = await until(id, (v) => v.samples[3].own.length > 0);
    expect(mine.model).toContain("OpenAI");
    expect(mine.error).toBeNull();

    // Cutting off one that is not in use changes nothing: what is under way is not asked for twice.
    await until(id, (v) => v.samples.every((s) => s.own.length));
    await custom();
    await post("choice", { link: "openai" });
    const go = holding((door, words) => door === "big" && writing(words).length > 0);
    try {
      asked.length = 0;
      const next = await attach();
      while (written().length < 5) await Bun.sleep(20);
      asked.length = 0;
      await post("links/custom/disconnect");
      go();
      await until(next, (v) => v.samples.every((s) => s.own.length));
      expect(written()).toEqual([]);
    } finally {
      go();
      await custom();
    }
  });

  test("순서를 짜는 동안 바꾼 LLM이 그다음부터 쓰고, 바꾸자마자 골라도 끝까지 만든다", async () => {
    await post("choice", { link: "openai" });
    const go = holding((door) => door === "big");
    try {
      asked.length = 0;
      const id = await attach();
      while (!asked.length) await Bun.sleep(20);
      await custom();
      go();
      const { model, paints, samples } = await until(id, (v) => v.phase === "choosing" && v.model.includes("stand-in"));
      expect([model.includes("stand-in"), paints]).toEqual([true, false]);
      expect(asked.map((a) => a.door)).toEqual(["big"]); // the order, and nothing after it

      // The other way round: five are being written, the model is changed and a design picked at once.
      const phases: string[] = [];
      await post("choice", { link: "openai" });
      await until(id, (v) => v.samples.some((s) => s.busy));
      await post("choice", { link: "custom", model: "stand-in" });
      asked.length = 0;
      await post(`jobs/${id}/pick/${samples[1].id}`);
      await until(id, (v) => (phases.push(v.phase), v.phase === "done" || v.phase === "failed"));
      expect([...new Set(phases)].filter((p) => p !== "choosing" || phases.indexOf(p) > phases.indexOf("making"))).toEqual(["making", "done"]);
      expect(new Set(asked.map((a) => a.door))).toEqual(new Set(["own"]));
    } finally {
      go();
      await custom();
    }
  });

  test("한 장만 오고 나머지를 거절당하면, 온 것은 보여 주고 까닭도 말한다", async () => {
    const id = await attach();
    const { samples } = await until(id, (v) => v.phase === "choosing");
    twist = (html, no) => (no === 1 ? "" : html);
    refuse = (words) => writing(words).join() === "1";
    try {
      await post(`jobs/${id}/own/${samples[0].id}`);
      const half = await until(id, (v) => v.samples[0].own.length > 0 && !!v.error);
      expect(half.samples[0].own).toEqual([2]);
      expect(half.error!.why).toBe("limit");
    } finally {
      twist = (html) => html;
      refuse = () => false;
    }
  });

  test("사용량이 다 되면 그렇게 말하고, 이어서 다시 할 수 있다", async () => {
    refuse = () => true;
    const id = await attach();
    const stopped = await until(id, (v) => v.phase === "failed");
    expect(stopped.error!.why).toBe("limit");
    refuse = () => false;
    await post(`jobs/${id}/retry`);
    const { samples } = await until(id, (v) => v.phase === "choosing" || v.phase === "failed" && v.error!.why !== "limit");

    // The same while slides are written: what is there stays, and only the rest is asked for again.
    refuse = (words) => writing(words).includes(4);
    asked.length = 0;
    await post(`jobs/${id}/pick/${samples[0].id}`);
    expect((await until(id, (v) => v.phase === "failed")).error!.why).toBe("limit");
    expect(written()).toEqual([[1, 2], [3, 4]]);
    refuse = () => false;
    asked.length = 0;
    await post(`jobs/${id}/retry`);
    const { deck } = await until(id, (v) => v.phase === "done" || v.phase === "failed" && !v.error);
    expect(written()).toEqual([[3, 4]]);
    expect(deck!.slides).toBe(4);
  });

  test("끝내 못 그린 차트가 있어도 나머지는 저장하고, 무엇이 비었는지 말한다", async () => {
    twist = (html, no) => (no === 3 ? html.replace("</section>", `<figure data-chart='{"type":"없는 차트"}' style="position:absolute;left:80px;top:500px;width:400px;height:150px"></figure></section>`) : html);
    title = `${"긴 제목 ".repeat(11)}${"🌙".repeat(20)}: 끝`;
    const id = await attach();
    const { samples } = await until(id, (v) => v.phase === "choosing");
    await post(`jobs/${id}/pick/${samples[0].id}`);
    const { deck, phase, error } = await until(id, (v) => v.phase === "done" || v.phase === "failed");
    twist = (html) => html;
    title = "야간 개방을 이어 가자";
    expect([phase, error]).toEqual(["done", null]);
    const of = deck!.look.filter((l) => l.no === 3).map((l) => l.what).join("\n");
    expect(of).toContain("차트를 그리지 못해 그 자리를 비웠음");
    expect(of).not.toContain("없는 차트"); // that is said once, in words for people
    // The title is cut in the middle of its moons, and the file can be saved all the same.
    for (const what of ["pptx", "html"]) expect((await call(`decks/${deck!.id}/${what}`)).status).toBe(200);
  });

  test("다른 창에서 새로 시작하려 하면 먼저 묻고, 멈춘 창에는 멈췄다고 말한다", async () => {
    const first = await attach();
    const ask = await send();
    expect(ask).toMatchObject({ status: 409, why: "running" });
    const gone = until(first, (v) => v.phase === "failed");
    const second = await send({ instead: "1" });
    expect(second.status).toBe(200);
    expect((await gone).error!.why).toBe("gone");
    await post(`jobs/${second.id}/stop`);
  });

  test("화면에 적힌 LLM과 쓰는 LLM이 다르면 자료를 보내지 않는다", async () => {
    const before = asked.length;
    const refused = await send({ link: "openai" });
    expect(refused).toMatchObject({ status: 409, why: "link", choice: { link: "custom" } });
    expect(refused.links.length).toBeGreaterThan(1);
    expect(asked.length).toBe(before);
    const right = await send({ link: "custom" });
    expect(right.status).toBe(200);
    await post(`jobs/${right.id}/stop`);
  });

  test("못 읽는 파일은 LLM을 부르기 전에 까닭을 말한다", async () => {
    const before = asked.length;
    const id = await attach("옛 문서.doc", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]));
    const { error, phase } = await until(id, (v) => v.phase === "failed" || v.phase === "choosing");
    expect(phase).toBe("failed");
    expect(error).toMatchObject({ why: "file" });
    expect(error!.message).toMatch(/docx/);
    expect(asked.length).toBe(before);
  });
});
