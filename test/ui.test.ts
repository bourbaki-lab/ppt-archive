// The screen itself, in a real browser: what it names, what it keeps, and where the keyboard goes. States that are hard
// to bring about (a second window, a used-up plan, a slow program) are put in between the page and the real server.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import type { DeckView, JobView } from "../src/app/jobs.ts";
import { serve } from "../src/app/server.ts";
import { findChrome } from "../src/browser.ts";
import { designs } from "../src/designs.ts";
import { places } from "../src/llm/places.ts";
import type { Choice, Link } from "../src/llm/types.ts";
import { sampleOf } from "../src/make/guide.ts";
import { emptyHome } from "./home.ts";

setDefaultTimeout(60_000);
emptyHome();

const NOTE = "# 야간 개방 결과(가상 자료)\n석 달 동안 4,812명이 왔다. 비용은 월 630만 원이다.";
const TITLE = "야간 개방을 이어 가자";
const TEN = ["consulting", "newspaper", "assertion-evidence", "public-notice", "swiss", "data-story", "action-title", "executive-summary", "corporate-report", "slidedoc"];
const PLAN = {
  title: TITLE, audience: "운영위원회", minutes: 5, aim: "연장 승인", telling: 2,
  slides: [TITLE, "석 달 동안 4,812명이 왔다", "비용은 월 630만 원이다"].map((title) => ({ title, say: title, facts: [NOTE], shows: "words", pictures: [] })),
  designs: TEN.map((id) => ({ id, why: "숫자가 또렷이 보입니다." })),
};
let silent = false;
let failing = false;
const model = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  idleTimeout: 0,
  async fetch(request) {
    if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "stand-in", object: "model" }, { id: "stand-in-large", object: "model" }] });
    if (request.method !== "POST") return Response.json({}, { status: 404 });
    if (silent) await new Promise((_, no) => request.signal.addEventListener("abort", no));
    const { messages } = (await request.json()) as { messages: { content: unknown }[] };
    const words = messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n\n");
    let content = "좋음";
    if (/"designs":\[/.test(words)) content = JSON.stringify(PLAN);
    else if (failing) content = "쓸 수 없습니다.";
    else if (words.includes("# 네가 쓸 장")) {
      const { slides } = await sampleOf(designs().find((d) => d.name === words.match(/^# 디자인: (.+)$/m)![1])!.id);
      content = [...words.matchAll(/^## (\d+)장/gm)].map((m) => slides[+m[1] - 1].replace(/data-edit-id="s\d+"/, `data-edit-id="s${m[1]}"`)).join("\n");
    }
    return Response.json({ id: "1", object: "chat.completion", model: "stand-in", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }] });
  },
});

// The programs of whoever runs the tests are not asked anything.
const before = { ...places };
Object.assign(places, { codex: "/nowhere/codex", claude: "/nowhere/claude" });
const app = await serve();
const origin = new URL(app.url).origin;
const post = async (path: string, body: unknown = {}, method = "POST") => (await fetch(`${origin}/api/${path}`, { method, headers: { "x-hanjang": new URL(app.url).searchParams.get("k")! }, body: JSON.stringify(body) })).json() as Promise<any>;
let chrome: Browser;
beforeAll(async () => {
  await post("links/custom/connect", { address: `http://127.0.0.1:${model.port}/v1`, model: "stand-in" });
  if (!findChrome()) return;
  // As openBrowser does it, but this one may reach the computer it runs on.
  const launch = () => chromium.launch({ executablePath: findChrome(), timeout: 30_000, args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] });
  chrome = await launch().catch(launch);
});
afterAll(async () => {
  await Promise.race([chrome?.close(), Bun.sleep(3000)]);
  await post("links/custom/disconnect");
  await app.stop();
  await model.stop(true);
  Object.assign(places, before);
}, 60_000);

type State = { links: Link[]; choice: Choice | null; decks: DeckView[]; most: number };
type Setup = { url?: string; state?: (s: State) => void; job?: () => Partial<JobView>; before?: (page: Page) => Promise<unknown> };
const troubles: string[] = [];

/** The page as a person opens it. `state` changes what the server says of the links and decks; `job` stands in for a job that is under way. */
async function open({ url = app.url, state, job, before }: Setup = {}): Promise<Page> {
  const page = await chrome.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (e) => troubles.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && troubles.push(m.text()));
  if (state)
    await page.route("**/api/state", async (route) => {
      const answer = await route.fetch();
      const now = (await answer.json()) as State;
      state(now);
      await route.fulfill({ json: now });
    });
  if (job) {
    await page.addInitScript(() => sessionStorage.setItem("job", "stand-in"));
    await page.route("**/api/jobs/stand-in/**", (route) => (route.request().url().endsWith("/events") ? route.fulfill({ contentType: "application/x-ndjson", body: `${JSON.stringify({ ...VIEW, ...job() })}\n` }) : route.fulfill({ json: {} })));
    await page.route(/\/api\/(stock|jobs\/stand-in\/(sample|slide))\//, (route) => route.fulfill({ path: `${import.meta.dir}/../docs/previews/swiss.webp` }));
  }
  await before?.(page);
  await page.goto(url);
  await page.waitForSelector("h1");
  return page;
}
const VIEW: JobView = {
  id: "stand-in", phase: "choosing", model: "내 서버 · stand-in", files: [{ name: "야간 개방.md", size: "글자 40자", missed: [] }], cut: null,
  plan: { title: TITLE, audience: "운영위원회", minutes: 5, slides: [{ title: TITLE, shows: "글" }] }, count: 0, original: null, round: 1,
  samples: TEN.slice(0, 5).map((id) => ({ id, name: designs().find((d) => d.id === id)!.name, fits: "", why: "또렷합니다.", photos: false, own: [], busy: true })),
  tried: [], also: TEN.slice(5).map((id) => ({ id, why: "" })), paints: true, design: null, steps: [], deck: null, error: null,
};
const file = (name: string, content: string | Buffer = NOTE) => ({ name, mimeType: "", buffer: Buffer.from(content) });
const attach = (page: Page, ...list: ReturnType<typeof file>[]) => page.locator("input[type=file]").setInputFiles(list);
const focused = (page: Page) => page.evaluate(() => document.activeElement!.getAttribute("aria-label") ?? document.activeElement!.getAttribute("name") ?? (document.activeElement!.id || document.activeElement!.textContent));
const text = (page: Page, selector: string) => page.locator(selector).innerText();
const press = (page: Page, name: string, within = "body") => page.locator(within).getByRole("button", { name, exact: true }).click();
/** What the page can be asked for again and again, until it is so. */
const until = (page: Page, selector: string, words: string) => page.waitForFunction(([s, w]) => document.querySelector(s)?.textContent?.includes(w), [selector, words] as const);

const link = (s: State, id: string) => s.links.find((l) => l.id === id)!;
const slowCodex = (s: State) => (Object.assign(link(s, "codex"), { state: "off", checking: true, note: "상태를 확인하는 중입니다.", models: [] }), (s.choice = { link: "codex" }));

describe.skipIf(!findChrome())("화면", () => {
  test("고른 LLM이 아직 대답하지 않아도 다른 것을 대신 적지 않고, 적은 것을 서버에 알린다", async () => {
    let sent = "";
    const page = await open({
      state: slowCodex,
      before: (page) =>
        page.route("**/api/jobs", (route) => {
          sent = route.request().postDataBuffer()!.toString();
          return route.fulfill({ status: 409, json: { error: "쓰는 LLM이 바뀌었습니다.", why: "link", links: [{ id: "custom", name: "직접 연결한 서버", by: "local", state: "ready", note: "", models: [] }], choice: { link: "custom" } } });
        }),
    });
    expect(await text(page, "#link")).toContain("Codex · 확인하는 중");
    expect(await text(page, ".wish")).toContain("LLM(Codex)에 보냅니다");
    await attach(page, file("야간 개방.md"));
    await press(page, "샘플 5개 보기");
    await until(page, "#toast", "쓰는 LLM이 바뀌었습니다.");
    expect(sent).toMatch(/name="link"\s+codex\s/);
    // Now the screen names the other one, and waits for the person.
    expect(await text(page, "#link")).toContain("직접 연결한 서버");
    expect(await text(page, ".wish")).toContain("자료는 연결한 주소로만 보냅니다.");
    expect(await text(page, ".drop")).toContain("야간 개방.md");
    await page.close();
  });

  test("대답하지 않는 서버를 골라 두었으면 다시 확인하거나 고치거나 끊을 수 있다", async () => {
    const page = await open({ state: (s) => Object.assign(link(s, "custom"), { state: "off", address: "http://127.0.0.1:9/v1", note: "http://127.0.0.1:9/v1 서버가 대답하지 않습니다.", models: [] }) });
    expect(await text(page, "#link")).toContain("직접 연결한 서버 · 지금은 쓸 수 없음");
    expect(await text(page, ".wish")).toContain("서버가 대답하지 않습니다");
    expect(await page.getByRole("button", { name: "샘플 5개 보기" }).count()).toBe(0);
    await press(page, "LLM 연결 살펴보기");
    const names = await page.locator("#link-custom button").allInnerTexts();
    expect(names).toEqual(["다시 확인", "주소 고치기", "연결 끊기"]);
    await press(page, "주소 고치기", "#link-custom");
    expect(await page.inputValue("#link-custom [name=address]")).toBe("http://127.0.0.1:9/v1");
    await page.close();
  });

  test("설정을 다시 그려도 치던 키와 초점이 남고, 닫으면 초점이 제자리로 돌아온다", async () => {
    let asked = 0;
    const page = await open({ state: (s) => (asked++, Object.assign(link(s, "claude-code"), { state: "off", checking: true })) });
    await page.focus("#link button");
    await page.keyboard.press("Enter");
    await press(page, "키 넣기", "#link-anthropic");
    expect(await focused(page)).toBe("key");
    expect(await page.locator("#link-claude-code button").allInnerTexts()).toContain("다시 확인"); // as its line says
    expect(await page.locator("#settings .warn").count()).toBe(0); // only for someone signed in with a subscription
    await page.keyboard.type("typed-by-hand");
    const now = asked;
    while (asked < now + 1) await Bun.sleep(100); // a link is still being looked at, so the screen asks again by itself
    await page.waitForTimeout(200);
    expect(await page.inputValue("#link-anthropic [name=key]")).toBe("typed-by-hand");
    expect(await focused(page)).toBe("key");
    await press(page, "키 넣기", "#link-openai"); // a second form does not close the first
    expect(await page.inputValue("#link-anthropic [name=key]")).toBe("typed-by-hand");
    await page.focus("#link-custom select");
    await page.selectOption("#link-custom select", "stand-in-large");
    await until(page, "#link", "stand-in-large");
    expect(await page.evaluate(() => document.activeElement!.localName)).toBe("select");
    await page.keyboard.press("Escape");
    expect(await focused(page)).toContain("직접 연결한 서버");
    await post("choice", { link: "custom", model: "stand-in" });
    await page.close();
  });

  test("못 읽는 파일 하나 때문에 적은 글과 자료를 잃지 않는다", async () => {
    const page = await open();
    await attach(page, file("옛 문서.doc", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2])));
    await page.fill("#words", "운영위원회에 5분");
    await press(page, "샘플 5개 보기");
    await until(page, "h1", "자료를 읽지 못했습니다");
    await press(page, "처음으로");
    expect(await page.inputValue("#words")).toBe("운영위원회에 5분");
    expect(await text(page, ".files .bad")).toContain(".docx로 저장해서"); // and the reason stands beside the file
    // The words are typed after the screen was drawn anew, and still count.
    await page.locator("#words").pressSequentially(", 짧게");
    await press(page, "옛 문서.doc 빼기");
    expect(await focused(page)).toBe("파일 고르기");
    expect(await page.inputValue("#words")).toBe("운영위원회에 5분, 짧게");
    await page.close();
  });

  test("자료에서 발표까지: 묻지 않고 버리는 것이 없고, 검사한 만큼만 말한다", async () => {
    const page = await open();
    await attach(page, file("야간 개방.md"), file("옛 문서.doc", Buffer.from([0xd0, 0xcf])));
    await page.fill("#words", "운영위원회에 5분");
    await press(page, "샘플 5개 보기");
    await page.waitForSelector(".samples");
    expect(await text(page, ".unread")).toContain("옛 문서.doc");
    expect(await text(page, "main .head .lead")).toContain("‘내 자료로 바꾸기’를 누른 샘플만"); // a model at home is too slow for all five
    // PPT 아카이브 asks first, and so do new files. Both leave everything as it is when the person says no.
    await press(page, "PPT 아카이브");
    await press(page, "샘플 계속 보기", "#ask");
    await page.evaluate(() => (window as any).hanjangTake([{ name: "새것.md", type: "", base64: btoa("new") }]));
    expect(await text(page, "#ask")).toContain("다시 시작할까요?");
    await press(page, "샘플 계속 보기", "#ask");
    expect(await text(page, "main h1")).toBe(TITLE);
    await page.click(".outline summary");
    await press(page, "바라는 것 고치기");
    await press(page, "처음으로", "#ask");
    expect(await focused(page)).toBe("words");
    expect([await page.inputValue("#words"), await page.locator(".files li").count()]).toEqual(["운영위원회에 5분", 2]);

    await press(page, "샘플 5개 보기");
    await page.locator(".sample .go").first().click();
    await page.waitForSelector(".slides");
    await page.evaluate(() => (window as any).hanjangTake([{ name: "새것.md", type: "", base64: btoa("new") }]));
    await until(page, "#toast", "만드는 중이라");
    await page.waitForSelector(".done");
    expect(await text(page, "main .head")).toContain("PPT 아카이브가 보관하는 파일");
    expect(await text(page, "aside")).toContain("뜻이 맞는지는 검사하지 못합니다.");
    expect(await text(page, "aside")).not.toContain("숫자는 모두");

    // A finished deck makes way for new files, and is in the list.
    await page.evaluate(() => (window as any).hanjangTake([{ name: "새것.md", type: "", base64: btoa("new") }]));
    expect(await page.locator(".files li").allInnerTexts()).toEqual([expect.stringContaining("새것.md")]);
    expect(await focused(page)).toBe("자료를 올리면 발표가 됩니다");
    const [name] = (await Array.fromAsync(new Bun.Glob("decks/*/*.pptx").scan(process.env.HANJANG_DATA!))).slice(0, 1);
    const kept = Bun.file(`${process.env.HANJANG_DATA}/${name}`);
    await Bun.sleep(20);
    await Bun.write(kept, await kept.arrayBuffer()); // as PowerPoint does when the person saves
    await press(page, `${TITLE} 지우기`);
    await page.waitForSelector("#ask[open]");
    expect(await text(page, "#ask")).toContain("파워포인트에서 고쳐 저장한 내용도 함께 지워집니다.");
    expect(await focused(page)).toBe("취소");
    await press(page, "지우기", "#ask");
    await page.waitForFunction(() => !document.querySelector(".past"));
    expect(await focused(page)).not.toContain("PPT 아카이브\n");
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
    await page.close();
  });

  test("알림이 와도 초점과 펼친 순서가 그대로이고, 아래로 내려가 있어도 알림이 보인다", async () => {
    let error: JobView["error"] = null;
    const page = await open({ job: () => ({ error, samples: VIEW.samples.map((s) => ({ ...s, busy: !error })) }) });
    await page.waitForSelector(".samples");
    await page.click(".outline summary");
    const last = page.locator(".sample .go").last();
    await last.focus();
    const name = await focused(page);
    error = { message: "연결한 서버에 남은 금액이 없습니다.", why: "limit" };
    await page.waitForSelector(".trouble");
    expect(await focused(page)).toBe(name);
    expect(await page.locator(".outline").getAttribute("open")).toBe("");
    const { y, height } = (await page.locator(".trouble").boundingBox())!;
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + height).toBeLessThan(860);
    // The notice goes while its own button is what the settings were opened with.
    await press(page, "LLM 바꾸기");
    error = null;
    await page.waitForFunction(() => !document.querySelector(".trouble"));
    await page.keyboard.press("Escape");
    await page.waitForFunction((title) => document.activeElement!.getAttribute("aria-label") === title, TITLE);
    await page.close();
  });

  test("전체 샘플을 펼쳐 보고, 원하는 것만 내 자료로 바꾸고, 나란히 견주고, 거기서 고른다", async () => {
    const page = await open();
    const sent: string[] = [];
    page.on("request", (r) => r.method() === "POST" && sent.push(new URL(r.url()).pathname.split("/").slice(4).join("/")));
    await attach(page, file("야간 개방.md"));
    await press(page, "샘플 5개 보기");
    await page.waitForSelector(".five");
    expect(await page.locator(".five .sample").count()).toBe(5);
    await press(page, "전체 샘플에서 고르기"); // the one below the five
    await until(page, "h1", `전체 샘플 ${designs().length}개`);
    expect(await page.locator(".all > li").count()).toBe(designs().length);
    expect(await page.locator(".sections h2").count()).toBe(6);

    // Look through one as it comes. Arrow keys turn its slides, and the ends are the ends.
    const far = designs().find((d) => d.group === "explain" && !TEN.includes(d.id))!;
    await press(page, `${far.name}, 표지 크게 보기`);
    const line = () => text(page, "#zoom .line span");
    expect(await line()).toContain(`샘플 1/${far.slides.length}.`);
    await page.keyboard.press("ArrowLeft");
    expect(await line()).toContain(`샘플 1/${far.slides.length}.`);
    await page.keyboard.press("ArrowRight");
    expect(await line()).toContain(`샘플 2/${far.slides.length}.`);
    await press(page, "다음", "#zoom");
    expect(await line()).toContain(`샘플 3/${far.slides.length}.`);
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>("#zoom img")!.naturalWidth > 1000 && !document.querySelector("#zoom.wait"));
    await press(page, "닫기", "#zoom");
    expect(await focused(page)).toBe(`${far.name}, 표지 크게 보기`);
    expect(sent.filter((s) => s.startsWith("own"))).toEqual([]); // looking costs nothing

    // Only what is pressed is changed, and the keyboard stays where it is.
    await page.getByRole("group", { name: "종류" }).getByRole("button", { name: /^설명·교육/ }).click();
    expect(await page.locator(".all > li").count()).toBe(designs().filter((d) => d.group === "explain").length);
    await page.getByRole("button", { name: `${far.name}, 내 자료로 바꾸기`, exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: `${far.name}, 내 자료로 쓴 것 크게 보기` }).waitFor();
    expect(await focused(page)).toBe(`${far.name}, 내 자료로 쓴 것 크게 보기`);
    expect(sent.filter((s) => s.startsWith("own"))).toEqual([`own/${far.id}`]);
    expect(await text(page, "#toast")).toContain(far.name);
    await page.keyboard.press("Enter");
    expect(await line()).toBe(`${far.name} · 내 자료로 쓴 1번째 장`);
    await page.keyboard.press("Escape");
    await page.getByRole("group", { name: "종류" }).getByRole("button", { name: "내 자료로 바꾼 것 1" }).click();
    expect(await page.locator(".samples .pic p.mine").count()).toBe(2); // cover and slide, side by side

    // One that fails is named. A filter that empties is left for good, so that nothing jumps at the next press.
    failing = true;
    await page.getByRole("group", { name: "종류" }).getByRole("button", { name: /^전체/ }).click();
    const other = designs().find((d) => d.group === "web" && !TEN.includes(d.id))!;
    await press(page, `${other.name}, 내 자료로 바꾸기`);
    await until(page, ".trouble", `‘${other.name}’ 샘플을 내 자료로 바꾸지 못했습니다.`);
    failing = false;
    await press(page, `${other.name}, 내 자료로 바꾸기`);
    await page.getByRole("button", { name: `${other.name}, 내 자료로 쓴 것 크게 보기` }).waitFor();
    expect(await page.locator(".trouble").count()).toBe(0);
    expect(await page.locator(".all > li").count()).toBe(designs().length);

    // Back with the five, it stands above them. Going there again starts where the person was.
    await press(page, "추천 샘플로 돌아가기");
    expect(await page.locator(".sample h2").allInnerTexts()).toEqual([far.name, other.name, ...TEN.slice(0, 5).map((id) => designs().find((d) => d.id === id)!.name)]);
    await press(page, "다른 샘플 보러 가기");
    await press(page, `${far.name} 디자인, 이걸로 만들기`);
    await page.waitForSelector(".slides");
    await press(page, "샘플로 돌아가기");
    await page.waitForSelector(".five");
    expect(await text(page, ".chosen > h2 >> nth=0")).toBe("내가 고른 샘플");
    await page.close();
  });

  test("전체 샘플에서도 알림이 보이고, 좁은 화면에서 옆으로 넘치지 않는다", async () => {
    let error: JobView["error"] = null;
    const page = await open({ job: () => ({ error, samples: VIEW.samples.map((s) => ({ ...s, busy: !error })) }) });
    await press(page, "다른 샘플 보러 가기");
    await page.waitForSelector(".all");
    await page.locator(".all > li").nth(40).scrollIntoViewIfNeeded();
    error = { message: "연결한 서버에 남은 금액이 없습니다.", why: "limit" };
    await page.waitForSelector(".trouble");
    // The smallest window of the Mac app is 900 by 640.
    for (const [width, height] of [[1280, 860], [900, 640], [390, 800]]) {
      await page.setViewportSize({ width, height });
      await page.locator(".all > li").nth(60).scrollIntoViewIfNeeded();
      const box = (await page.locator(".trouble").boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThan(height / 2);
    }
    for (const width of [1280, 900, 560, 390]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
    await page.close();
  });

  test("크게 본 그림은 낮은 화면에서도 닫기까지 다 보인다", async () => {
    const page = await open({ job: () => ({}) });
    for (const [width, height] of [[1366, 650], [1280, 860], [420, 800]]) {
      await page.setViewportSize({ width, height });
      await page.locator(".sample .shot").first().click();
      for (const part of ["#zoom img", "#zoom button >> nth=2"]) {
        const box = (await page.locator(part).boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
      }
      await press(page, "닫기", "#zoom");
    }
    await page.close();
  });

  test("다른 창에서 만들고 있으면 멈출지 묻고, 멈춘 창에는 처음으로만 있다", async () => {
    const sent: string[] = [];
    const page = await open({
      before: async (page) => {
        await page.route("**/api/jobs", (route) => (sent.push(route.request().postDataBuffer()!.toString()), route.fulfill(sent.length === 1 ? { status: 409, json: { error: "만들고 있는 발표가 있습니다.", why: "running" } } : { json: { id: "new" } })));
        await page.route("**/api/jobs/new/events", (route) => route.fulfill({ body: `${JSON.stringify({ ...VIEW, id: "new", phase: "reading" })}\n` }));
      },
    });
    await attach(page, file("야간 개방.md"));
    await press(page, "샘플 5개 보기");
    await page.waitForSelector("#ask[open]");
    expect(await text(page, "#ask")).toContain("멈추고 새로 시작할까요?");
    expect(sent[0]).not.toContain('name="instead"');
    await press(page, "멈추고 새로 시작", "#ask");
    await until(page, "h1", "자료를 읽고 있습니다");
    expect(sent[1]).toMatch(/name="instead"\s+1\s/);
    await page.close();

    const other = await open({ job: () => ({ phase: "failed", error: { message: "다른 창에서 새 발표를 시작해서 이 발표는 멈췄습니다.", why: "gone" } }) });
    await until(other, "h1", "멈췄습니다");
    expect(await other.locator("main button").allInnerTexts()).toEqual(["처음으로"]);
    await other.close();
  });

  test("올릴 수 있는 크기를 넘으면 얼마인지 말한다", async () => {
    const page = await open({ state: (s) => (s.most = 1024 * 1024) });
    await attach(page, file("큰 것.md", Buffer.alloc(1.2 * 1024 * 1024)), file("작은 것.md"));
    expect(await text(page, ".over")).toContain("한 번에 1MB까지 올릴 수 있습니다. 지금은 1.3MB입니다.");
    expect(await page.getByRole("button", { name: "샘플 5개 보기" }).isDisabled()).toBe(true);
    await press(page, "큰 것.md 빼기");
    expect(await focused(page)).toBe("작은 것.md 빼기");
    expect(await page.locator(".over").count()).toBe(0);
    expect(await page.getByRole("button", { name: "샘플 5개 보기" }).isDisabled()).toBe(false);
    await page.close();
  });

  test("장수를 고르면 그대로 보내고, 샘플을 보다가도 바꾼다", async () => {
    const sent: string[] = [];
    let count = 0;
    const page = await open({
      job: () => ({ count, plan: { ...VIEW.plan!, slides: Array.from({ length: 9 }, () => ({ title: TITLE, shows: "글" })) } }),
      before: async (page) => {
        await page.addInitScript(() => sessionStorage.removeItem("job"));
        await page.route("**/api/jobs", (route) => (sent.push(route.request().postDataBuffer()!.toString().match(/name="slides"\r\n\r\n(\d+)/)![1]), route.fulfill({ json: { id: "stand-in" } })));
      },
    });
    const on = (within: string) => page.locator(`${within} [aria-pressed=true]`).allInnerTexts();
    await attach(page, file("야간 개방.md"));
    expect(await on(".wish")).toEqual(["자료에 맞게"]);
    await press(page, "20장", ".wish");
    expect(await on(".wish")).toEqual(["20장"]);
    await page.fill("#count", "200");
    await press(page, "샘플 5개 보기"); // leaving the box is enough
    await page.waitForSelector(".samples");
    expect(sent).toEqual(["60"]);

    const asked = page.waitForRequest("**/api/jobs/stand-in/count/15");
    await press(page, "15장", ".resize");
    expect(await text(page, "#ask")).toContain("15장으로 다시 짤까요?");
    count = 15;
    await press(page, "다시 짜기", "#ask");
    await asked;
    await until(page, ".resize", "15장을 골랐는데 LLM이 9장으로 짰습니다. 자료가 모자라면");
    expect(await on(".resize")).toEqual(["15장"]);
    await page.close();
  });

  test("발표 자료를 올리면 원본을 살릴지 새로 짤지 고르고, 샘플을 보다가도 바꾼다", async () => {
    let sent = "";
    let original: JobView["original"] = { kept: false, pages: 19, pictures: 62, logo: true, color: "#d6246e" };
    const page = await open({
      job: () => ({ original }),
      before: async (page) => {
        await page.addInitScript(() => sessionStorage.removeItem("job"));
        await page.route("**/api/jobs", (route) => ((sent = route.request().postDataBuffer()!.toString()), route.fulfill({ json: { id: "stand-in" } })));
      },
    });
    const on = () => page.locator(".way [aria-pressed=true]").allInnerTexts();
    await attach(page, file("메모.md"));
    expect(await page.locator(".way").count()).toBe(0); // notes have no look to keep
    await press(page, "메모.md 빼기");
    await attach(page, file("회사소개서.pdf"));
    expect(await on()).toEqual(["원본 살리기"]);
    expect(await text(page, ".way")).toContain("디자인만 새로 합니다.");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/first.png` });
    await press(page, "새 발표로 짜기", ".way");
    expect(await focused(page)).toBe("새 발표로 짜기");
    expect(await text(page, ".way")).toContain("이야기를 새로 짭니다.");
    await press(page, "샘플 5개 보기");
    await page.waitForSelector(".samples");
    expect(sent).toMatch(/name="anew"\s+1\s/);

    expect(await on()).toEqual(["새 발표로 짜기"]);
    const asked = page.waitForRequest("**/api/jobs/stand-in/anew/0");
    await press(page, "원본 살리기", ".way");
    expect(await text(page, "#ask")).toContain("원본을 살려 다시 짤까요?");
    original = { ...original, kept: true };
    await press(page, "다시 짜기", "#ask");
    await asked;
    await until(page, ".way", "원본 19쪽의 순서와 글, 사진 62장, 로고, 회사 색을 살립니다.");
    expect(await on()).toEqual(["원본 살리기"]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/choosing.png` });
    for (const width of [900, 390]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
    await page.close();
  });

  test("1GB가 넘으면 GB로 말한다", async () => {
    const page = await open({ state: (s) => (s.most = 1024 ** 3) });
    const heavy = join(tmpdir(), `hanjang-heavy-${process.pid}.pdf`);
    writeFileSync(heavy, "%PDF-1.7");
    try {
      truncateSync(heavy, 1.25 * 1024 ** 3); // takes no room on the disk
      await page.locator("input[type=file]").first().setInputFiles(heavy);
      expect(await text(page, ".over")).toContain("한 번에 1GB까지 올릴 수 있습니다. 지금은 1.25GB입니다.");
    } finally {
      rmSync(heavy);
    }
    await page.close();
  });

  test("지난 발표는 모두 볼 수 있고, 단추마다 어느 발표인지 말한다", async () => {
    const deck = (i: number): DeckView => ({ id: `d${i}`, title: `발표 ${i}`, design: "스위스 에디토리얼", slides: 4, made: "2026-12-01T00:00:00Z", tally: "", look: [], photos: [], edited: i === 1 });
    const page = await open({ state: (s) => (s.decks = Array.from({ length: 14 }, (_, i) => deck(i + 1))) });
    expect(await page.locator(".past li").count()).toBe(12);
    expect(await text(page, ".past li >> nth=0")).toContain("파워포인트에서 고침");
    await page.getByRole("button", { name: "더 보기(2개)" }).focus();
    await page.keyboard.press("Enter");
    expect(await page.locator(".past li").count()).toBe(14);
    expect(await focused(page)).toBe("발표 13 열기");
    expect(await page.getByRole("link", { name: "발표 14 저장" }).count()).toBe(1);
    await page.close();
  });

  test("만드는 동안 네 번까지만 소리로 알리고, 그만둘 때는 묻는다", async () => {
    let ready = 1;
    const page = await open({ job: () => ({ phase: "making", steps: Array.from({ length: 8 }, (_, i) => ({ no: i + 1, title: `${i + 1}번째`, state: i < ready ? "done" : "writing", version: 0 })) }) });
    const said = () => page.locator("#said").textContent();
    await until(page, "h1", "8장 가운데 1장이 됐습니다");
    expect(await said()).toBe("");
    ready = 3;
    await until(page, "h1", "8장 가운데 3장이 됐습니다");
    expect(await said()).toBe("8장 가운데 2장이 됐습니다.");
    expect(await page.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("3");
    await press(page, "PPT 아카이브");
    expect(await text(page, "#ask")).toContain("그만둘까요?");
    await page.close();
  });

  test("알림은 새 기능이 없는 사파리에서도, 열린 창 위에서도 보인다", async () => {
    const page = await open({
      before: async (page) => {
        await page.addInitScript(() => {
          delete (HTMLElement.prototype as any).showPopover;
          delete (HTMLElement.prototype as any).hidePopover;
        });
        await page.route("**/api/try", (route) => route.fulfill({ status: 400, json: { error: "서버가 대답하지 않습니다." } }));
      },
    });
    await press(page, "직접 연결한 서버 · stand-in");
    await press(page, "시험해 보기", "#link-custom");
    await until(page, "#toast", "서버가 대답하지 않습니다.");
    const { x, y, width, height } = (await page.locator("#toast").boundingBox())!;
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.id, [x + width / 2, y + height / 2])).toBe("toast");
    await page.close();
  });

  test("단추와 초점 테두리가 또렷하다", async () => {
    const page = await open();
    const ratio = await page.evaluate(() => {
      const light = (color: string) => {
        const [r, g, b] = color.match(/[\d.]+/g)!.slice(0, 3).map((v) => +v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const between = (a: string, b: string) => ((x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05))(light(a), light(b));
      const go = document.querySelector<HTMLButtonElement>(".go")!;
      go.disabled = false;
      go.focus();
      const { color, backgroundColor, outlineColor } = getComputedStyle(go);
      return { words: between(color, backgroundColor), ring: between(outlineColor, getComputedStyle(document.body).backgroundColor), beside: between(outlineColor, backgroundColor) };
    });
    expect(ratio.words).toBeGreaterThan(4.5);
    expect(ratio.ring).toBeGreaterThan(3);
    expect(ratio.beside).toBeGreaterThan(3);
    await page.close();
  });

  test.skipIf(process.platform === "win32")("Claude Code의 'Opus'가 어느 버전이었는지 답을 받는 대로 보여 준다", async () => {
    const home = mkdtempSync(join(tmpdir(), "hanjang-claude-"));
    const program = join(home, "claude");
    writeFileSync(program, `#!/bin/sh\nexec '${process.execPath}' '${join(import.meta.dir, "unit/fake/claude.ts")}' "$@"\n`, { mode: 0o755 });
    Object.assign(process.env, { FAKE_HOME: home, FAKE_MODE: "", FAKE_ANSWERS: "claude-opus-5-5" });
    places.claude = program;
    const other = await serve(); // a job that another test left behind would ask, and know the version, before anything is pressed
    const [door, k] = [new URL(other.url).origin, new URL(other.url).searchParams.get("k")!];
    try {
      await fetch(`${door}/api/choice`, { method: "POST", headers: { "x-hanjang": k }, body: JSON.stringify({ link: "claude-code" }) });
      await fetch(`${door}/api/state/fresh`, { headers: { "x-hanjang": k } }); // a moment ago it was not installed
      const page = await open({ url: other.url });
      const [top, mine] = ["#link", "#link-claude-code"];
      await until(page, top, "Claude Code · Opus");
      expect(await text(page, top)).not.toMatch(/\d/);
      await page.locator(top).getByRole("button").click();
      await until(page, mine, "어느 버전이 답하는지는");
      expect(await page.locator("#settings .warn").allInnerTexts()).toEqual([expect.stringMatching(/Anthropic 약관은 .*허용하지 않습니다.*Codex나 API 키/)]);
      expect(await page.locator(`${mine} .warn a`).getAttribute("href")).toStartWith("https://code.claude.com/docs/en/legal-and-compliance");
      expect(existsSync(join(home, "calls.jsonl"))).toBe(false); // it is not asked behind the person's back
      await press(page, "시험해 보기", mine);
      await until(page, "#toast", "답한 모델: Claude Code · Opus 5.5");
      await until(page, top, "Claude Code · Opus 5.5");
      expect(await page.locator(`${mine} option`).allInnerTexts()).toEqual(["Opus 5.5", "Fable", "Sonnet"]);
      expect(await text(page, mine)).not.toContain("어느 버전이 답하는지는");
      await press(page, "닫기", "#settings");

      // a job finds out as well, from the first answer it gets
      process.env.FAKE_ANSWERS = "claude-opus-5-6";
      await attach(page, file("야간 개방.md"));
      await press(page, "샘플 5개 보기");
      await until(page, top, "Claude Code · Opus 5.6");
      await page.close();
    } finally {
      await other.stop();
      for (const name of ["FAKE_HOME", "FAKE_MODE", "FAKE_ANSWERS"]) delete process.env[name];
      places.claude = "/nowhere/claude";
      await post("choice", { link: "custom", model: "stand-in" });
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("PPT 아카이브가 꺼지면 그렇게 말하고, 적은 글을 돌려준다", async () => {
    const other = await serve();
    const page = await open({ url: other.url });
    await attach(page, file("야간 개방.md"));
    await page.fill("#words", "운영위원회에 5분");
    silent = true;
    await press(page, "샘플 5개 보기");
    await until(page, "h1", "발표 순서를 짜고");
    await other.stop();
    await until(page, "h1", "PPT 아카이브가 꺼졌습니다");
    expect(await page.inputValue("main textarea")).toBe("운영위원회에 5분");
    silent = false;
    await page.close();
  });

  test("화면에서 오류가 나지 않았다", () => expect(troubles).toEqual([]));
});
