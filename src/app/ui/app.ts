import type { Choice, Link, LinkId } from "../../llm/types.ts";
import type { Group } from "../../designs.ts";
import { FEWEST, MANIEST } from "../../make/types.ts";
import type { Card, DeckView, JobView, SampleView } from "../jobs.ts";

type State = { links: Link[]; choice: Choice | null; chrome: boolean; decks: DeckView[]; kinds: string[]; /** the largest upload, in bytes */ most: number };
type Links = Pick<State, "links" | "choice">;

// The word this screen was opened with. It leaves the address bar, so that it is not copied along with the address.
const given = new URLSearchParams(location.search).get("k");
const key = given ?? sessionStorage.getItem("k") ?? "";
sessionStorage.setItem("k", key);
history.replaceState(null, "", "/");
history.scrollRestoration = "manual"; // what is shown after a reload is not always what was there before

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $("stage");
type Child = Node | string | null | false | undefined;
type Props = Record<string, unknown>;
/**
 * An element with its properties, its listeners (`onclick`) and what is in it. Words are always words, never HTML.
 * A child that is not there keeps its place, so that patch() finds the others where they were.
 */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false || value === null) continue;
    if (name in el && !name.startsWith("aria-")) (el as unknown as Props)[name] = value;
    else el.setAttribute(name === "className" ? "class" : name, String(value));
  }
  el.append(...kids.map((k) => k || document.createComment("")));
  return el;
}

/** The server said no, and perhaps why. */
class Refused extends Error {
  constructor(readonly status: number, readonly said: Partial<Links> & { error?: string; why?: string }) {
    super(said.error ?? (status === 413 ? "한 번에 올릴 수 있는 크기를 넘었습니다. 파일을 나누어 올려 주세요." : "PPT 아카이브가 답하지 못했습니다. 다시 해 보세요."));
  }
}
async function call<T = Record<string, never>>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const form = body instanceof FormData;
  const answer = await fetch(`/api/${path}`, { method, headers: { "x-hanjang": key, ...(body !== undefined && !form && { "content-type": "application/json" }) }, body: body === undefined ? undefined : form ? body : JSON.stringify(body) }).catch(() => {
    throw new Error("PPT 아카이브가 꺼졌습니다. 다시 켜 주세요.");
  });
  const value = await answer.json().catch(() => null);
  if (!answer.ok || !value) throw new Refused(answer.status, value ?? {});
  return value as T;
}
const at = (path: string) => `/api/${path}${path.includes("?") ? "&" : "?"}k=${key}`;

const bubble = $("toast");
const windows = () => [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")];
/** An open window lies on top of the page, and nothing outside of it is read aloud. So the words go into it. */
function float() {
  (windows().at(-1) ?? document.body).append(bubble);
  bubble.showPopover?.(); // Safari knows it since 17
}
let hush: ReturnType<typeof setTimeout> | undefined;
function toast(words: string) {
  clearTimeout(hush);
  bubble.textContent = words;
  bubble.classList.add("on");
  float();
  hush = setTimeout(() => (bubble.classList.remove("on"), bubble.hidePopover?.()), Math.max(5000, words.length * 120));
}
/** For those who listen to the screen. */
const tellAloud = (words: string) => $("said").textContent !== words && ($("said").textContent = words);

/** Do something, and say so when it did not work. What was pressed is deaf until that is done: disabled, it would lose the focus. */
const attempt = (work: () => unknown) => async (e?: Event) => {
  const pressed = e?.currentTarget as Element | null | undefined;
  if (pressed?.hasAttribute("aria-busy")) return;
  pressed?.setAttribute("aria-busy", "true");
  try {
    await work();
  } catch (e) {
    toast((e as Error).message);
  } finally {
    pressed?.removeAttribute("aria-busy");
  }
};
const button = (words: string, work: () => unknown, className = "plain", more: Props = {}) => h("button", { type: "button", className, onclick: attempt(work), ...more }, words);

// ---- what is known -------------------------------------------------------------------------------------------------
const state: State = { links: [], choice: null, chrome: true, decks: [], kinds: [], most: Infinity };
let files: File[] = [];
/** why a file could not be read, when it was tried */
const faults = new WeakMap<File, string>();
let words = sessionStorage.getItem("words") ?? "";
/** how many slides the person wants, 0: as many as suit the material */
let count = Number(sessionStorage.getItem("count")) || 0;
/** what is a presentation already is told anew, instead of getting only a new look */
let anew = sessionStorage.getItem("anew") === "1";
let job: JobView | null = null;
let listening: AbortController | null = null;

const note = (now: string) => sessionStorage.setItem("words", (words = now));
const retell = (now: boolean) => sessionStorage.setItem("anew", (anew = now) ? "1" : "");
const many = (now: number) => sessionStorage.setItem("count", String((count = now)));
const running = () => !!job && ["reading", "planning", "making"].includes(job.phase);

/** The link that the server will use, ready or not: no other one may be named. */
const chosen = (): Link | undefined => state.links.find((l) => (state.choice ? l.id === state.choice.link : l.state === "ready"));
const usable = (l?: Link) => !!l && (l.state === "ready" || !!l.checking);
const short = (l: Link) => l.name.replace(/\s*\(.*\)$/, "");
/** Where nothing was picked, Claude Code is asked for the first of its models. */
const modelOf = (l: Link) => l.models.find((m) => m.id === state.choice?.model) ?? (l.id === "claude-code" ? l.models[0] : undefined);
const modelName = (l: Link) => modelOf(l)?.name;
/** Claude Code takes "opus" and decides by itself which one that is. It is known once it has answered. */
const unsaid = (l: Link) => l.id === "claude-code" && !/\d/.test(modelName(l) ?? "0");
const USAGE = "https://chatgpt.com/settings/usage";
const outside = (href: string, name: string) => h("a", { href, target: "_blank", rel: "noreferrer" }, name);

let soon: ReturnType<typeof setTimeout> | undefined;
let wait = 2000;
function learn(now: Partial<State>) {
  Object.assign(state, now);
  showLink();
  if ($<HTMLDialogElement>("settings").open) list();
  if (job) screens[job.phase](job);
  else if (stage.dataset.screen !== "gone") first();
  clearTimeout(soon);
  // ever more rarely: a program that never answers must not be started again and again
  if (state.links.some((l) => l.checking)) soon = setTimeout(() => void refresh().catch(() => {}), (wait = Math.min(wait * 1.5, 60_000)));
  else wait = 2000;
}
const refresh = async (fresh = false) => learn(await call<State>(fresh ? "state/fresh" : "state"));

function showLink() {
  const link = chosen();
  redraw(
    $("link"),
    link?.id === "chatgpt" && usable(link) && h("span", {}, "내 ChatGPT 요금제로 쓰는 중 · ", outside(USAGE, "사용량 관리")),
    button(link ? [short(link), link.checking ? "확인하는 중" : usable(link) ? modelName(link) : "지금은 쓸 수 없음"].filter(Boolean).join(" · ") : "LLM 연결하기", settings, link && usable(link) && !link.checking ? "" : "off"),
  );
}

// ---- the first screen ----------------------------------------------------------------------------------------------
const extension = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();
const MB = 1024 * 1024;
const weight = (n: number) => (n < MB ? `${Math.max(1, Math.round(n / 1024))}KB` : n < 1024 * MB ? `${(Math.ceil((n / MB) * 10) / 10).toLocaleString()}MB` : `${(Math.ceil((n / MB / 1024) * 100) / 100).toLocaleString()}GB`);

const LATER = "발표를 만드는 중이라 새 자료를 받지 않습니다. 다 만든 뒤에 올려 주세요.";
/** New files, from wherever they come. A finished deck makes way for them, samples only when the person says so. */
function take(list: Iterable<File>) {
  const more = [...list];
  if (!more.length) return;
  if (running()) return toast(LATER);
  const add = () => {
    for (const f of more) if (!files.some((x) => x.name === f.name && x.size === f.size)) files.push(f);
    first();
  };
  if (job?.phase === "choosing") return ask("새 자료를 넣고 다시 시작할까요?", `지금 보이는 샘플은 사라집니다. ${kept()}`, "다시 시작하기", () => (leave(), add()), "샘플 계속 보기");
  if (job?.phase === "done") afresh();
  else leave();
  add();
}
const picker = h("input", { type: "file", multiple: true, hidden: true, onchange: () => (take(picker.files ?? []), (picker.value = "")) });
document.body.append(picker);

const MANY = 12;
let all = false;

const COUNTS = [10, 15, 20, 30];
/** How many slides: left to the material, one of the usual numbers, or one's own. */
function counter(id: string, now: number, set: (n: number) => unknown) {
  const own = !!now && !COUNTS.includes(now);
  const pill = (n: number, name: string) => button(name, () => (($<HTMLInputElement>(id).value = ""), set(n)), "", { "aria-pressed": n === now });
  const typed = (e: Event) => {
    const box = e.currentTarget as HTMLInputElement;
    const n = Math.round(Number(box.value));
    if (!(n > 0)) return set(0);
    const fits = Math.min(MANIEST, Math.max(FEWEST, n));
    if (fits !== n) (box.value = String(fits)), toast(`${FEWEST}장부터 ${MANIEST}장까지 만들 수 있습니다.`);
    return set(fits);
  };
  return h(
    "div",
    { className: "pick count", role: "group", "aria-label": "몇 장으로 만들까요?" },
    pill(0, "자료에 맞게"),
    ...COUNTS.map((n) => pill(n, `${n}장`)),
    h("label", { className: own ? "on" : "" }, h("input", { id, type: "number", min: String(FEWEST), max: String(MANIEST), value: own ? String(now) : "", placeholder: "직접", "aria-label": "장수 직접 적기", onchange: typed }), "장"),
  );
}

/** Files that may be a presentation already. Only what is read out of them tells for sure. */
const SHOWS = /\.(pdf|ppt[xm])$/i;
const ways = (now: boolean, set: (anew: boolean) => unknown) =>
  h("div", { className: "pick", role: "group", "aria-label": "원본을 어떻게 할까요?" }, button("원본 살리기", () => set(false), "", { "aria-pressed": !now }), button("새 발표로 짜기", () => set(true), "", { "aria-pressed": now }));

function first() {
  const link = chosen();
  const total = files.reduce((n, f) => n + f.size, 0);
  const heavy = total > state.most;
  const one = (f: File) =>
    h(
      "li",
      { className: faults.has(f) ? "bad" : "" },
      h("div", {}, h("b", {}, f.name), faults.has(f) && h("p", {}, faults.get(f))),
      h("span", { className: "row" }, h("small", {}, weight(f.size)), button("빼기", () => ((files = files.filter((x) => x !== f)), first()), "quiet", { "aria-label": `${f.name} 빼기` })),
    );
  const past = (d: DeckView) =>
    h(
      "li",
      {},
      h("img", { src: at(`decks/${d.id}/slide/1`), alt: "", loading: "lazy" }),
      h("b", {}, d.title),
      h("small", {}, `${new Date(d.made).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })} · ${d.slides}장 · ${d.design}${d.edited ? " · 파워포인트에서 고침" : ""}`),
      h("div", { className: "row" }, button("열기", () => call(`decks/${d.id}/pptx`, {}), "quiet", { "aria-label": `${d.title} 열기` }), save(d, "pptx", "저장", "quiet", `${d.title} 저장`), button("지우기", () => drop1(d), "quiet", { "aria-label": `${d.title} 지우기` })),
    );
  render(
    "first",
    h("h1", {}, "자료를 올리면 발표가 됩니다"),
    h("p", { className: "lead" }, "내용에 어울리는 디자인 샘플 다섯 개를 먼저 보여 드립니다. 하나를 고르면 고칠 수 있는 파워포인트로 만듭니다."),
    state.chrome ? null : h("div", { className: "trouble", style: "margin-top:20px" }, h("p", {}, "구글 크롬이 없습니다. PPT 아카이브는 크롬으로 화면을 그립니다. 설치한 뒤 PPT 아카이브를 다시 켜 주세요."), outside("https://www.google.com/chrome/", "크롬 받기")),
    h(
      "div",
      { className: "start" },
      h(
        "div",
        { className: "drop", onclick: (e: Event) => e.target === e.currentTarget && picker.click() },
        h("h2", {}, files.length ? `자료 ${files.length}개` : "자료를 여기에 놓으세요"),
        files.length ? h("ul", { className: "files" }, ...files.map(one)) : h("ul", { className: "kinds" }, ...["워드", "파워포인트", "엑셀", "PDF", "HTML"].map((k) => h("li", {}, k))),
        heavy && h("p", { className: "over", id: "over", role: "alert" }, `한 번에 ${weight(state.most)}까지 올릴 수 있습니다. 지금은 ${weight(total)}입니다. 큰 파일을 빼거나 나누어 주세요.`),
        button(files.length ? "파일 더하기" : "파일 고르기", () => picker.click()),
      ),
      h(
        "div",
        { className: "wish" },
        h("label", { htmlFor: "words" }, "누구에게, 왜 하는 발표인가요?", h("small", {}, "안 적어도 됩니다")),
        h("textarea", { id: "words", value: words, placeholder: "본부장님께 10분 동안 보고하고 예산 승인을 받으려고 합니다. 비용 이야기를 앞에 두고 싶어요.", oninput: (e: Event) => note((e.currentTarget as HTMLTextAreaElement).value) }),
        files.length === 1 && SHOWS.test(files[0].name) && h("div", { className: "sized way" }, h("b", {}, "회사소개서나 발표 자료인가요?"), ways(anew, (n) => (retell(n), first())), h("p", { className: "where" }, anew ? "내용만 가져와 이야기를 새로 짭니다. 순서와 제목이 달라지고 사진은 일부만 들어갑니다." : "순서, 글, 사진, 로고, 회사 색은 두고 디자인만 새로 합니다. 글이 많은 보고서와 60쪽이 넘는 자료는 발표로 새로 짭니다.")),
        h("div", { className: "sized" }, h("b", {}, "몇 장으로 만들까요?"), counter("count", count, (n) => (many(n), first())), h("p", { className: "where" }, "‘자료에 맞게’는 자료의 양을 보고 정합니다. 장수가 많으면 그만큼 오래 걸리고 LLM 사용량도 늘어납니다.")),
        usable(link) ? button("샘플 5개 보기", () => begin(), "go", { disabled: !files.length || heavy || !state.chrome, "aria-describedby": heavy ? "over" : null }) : button(link ? "LLM 연결 살펴보기" : "LLM 연결하고 시작하기", settings, "go"),
        link && !usable(link) && h("p", { className: "where stuck" }, `${short(link)}: ${link.note} `, button("다시 확인", () => recheck(link.id), "quiet")),
        h("p", { className: "where" }, link ? (link.by === "local" ? "자료는 연결한 주소로만 보냅니다." : `발표를 쓰려고 자료의 글과 그림을 연결한 LLM(${short(link)})에 보냅니다. 그 밖의 곳으로는 보내지 않습니다.`) : "구독 중인 ChatGPT나 Claude를 연결해 씁니다. API 키도 됩니다."),
      ),
    ),
    state.decks.length > 0 &&
      h(
        "section",
        { className: "past" },
        h("h2", {}, "만든 발표"),
        h("p", { className: "where" }, "열어서 고친 것은 PPT 아카이브가 보관하는 파일에 남습니다. 내 폴더에 두려면 ‘저장’을 누르세요."),
        h("ul", {}, ...state.decks.slice(0, all ? undefined : MANY).map(past)),
        !all && state.decks.length > MANY && button(`더 보기(${state.decks.length - MANY}개)`, () => ((all = true), first())),
      ),
  );
}

async function drop1(d: DeckView) {
  await refresh(); // it may have been changed in PowerPoint since the list was drawn
  const now = state.decks.find((x) => x.id === d.id);
  if (!now) return toast("이미 지운 발표입니다.");
  ask("이 발표를 지울까요?", `'${d.title}' 발표를 이 컴퓨터에서 지웁니다. 되돌릴 수 없습니다. ${now.edited ? "파워포인트에서 고쳐 저장한 내용도 함께 지워집니다. " : ""}‘저장’으로 따로 받아 둔 파일은 그대로 있습니다.`, "지우기", async () => learn({ decks: (await call<{ decks: DeckView[] }>(`decks/${d.id}`, undefined, "DELETE")).decks }));
}
const save = (d: DeckView, kind: "pptx" | "html", words: string, className = "plain", name?: string) => h("a", { href: at(`decks/${d.id}/${kind}`), download: "", className, "aria-label": name }, words);

async function begin(instead = false): Promise<void> {
  const form = new FormData();
  for (const f of files) {
    await f.slice(0, 1).arrayBuffer().catch(() => {
      throw new Error(`'${f.name}' 파일을 읽을 수 없습니다. 올린 뒤에 옮기거나 고친 파일이면 빼고 다시 올려 주세요.`);
    });
    form.append("file", f);
  }
  form.append("words", words);
  form.append("slides", String(count));
  if (anew) form.append("anew", "1");
  const active = chosen();
  if (!active) throw new Error("연결된 LLM이 없습니다. 먼저 LLM을 골라 주세요.");
  form.append("link", active.id);
  if (instead) form.append("instead", "1");
  try {
    void listen((await call<{ id: string }>("jobs", form)).id);
  } catch (e) {
    const { why, links, choice } = e instanceof Refused ? e.said : {};
    if (why === "running") return ask("만들고 있는 발표가 있습니다", "멈추고 새로 시작할까요? 멈추면 그 발표는 남지 않습니다.", "멈추고 새로 시작", () => begin(true));
    if (why === "link" && links) learn({ links, choice });
    throw e;
  }
}

let tries = 0;
/** Every change of the job comes as one line. */
async function listen(id: string) {
  listening?.abort();
  const mine = (listening = new AbortController());
  sessionStorage.setItem("job", id);
  try {
    const answer = await fetch(`/api/jobs/${id}/events`, { headers: { "x-hanjang": key }, signal: mine.signal });
    if (answer.status === 404) {
      if (job) toast("이 작업은 끝났거나 다른 창에서 멈췄습니다. 처음 화면에서 다시 시작해 주세요.");
      return leave(), first();
    }
    if (answer.status === 401) return gone();
    if (!answer.ok) throw new Error();
    const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      tries = 0;
      const lines = (rest + value).split("\n");
      rest = lines.pop()!;
      const last = lines.filter(Boolean).at(-1);
      if (last) {
        try {
          show(JSON.parse(last));
        } catch (err) {
          console.error(err);
        }
      }
    }
    throw new Error();
  } catch {
    if (mine.signal.aborted) return;
    if (++tries > 2) return gone();
    setTimeout(() => !mine.signal.aborted && void listen(id), 1500);
  }
}
function leave() {
  listening?.abort();
  if (job) void call(`jobs/${job.id}/stop`, {}).catch(() => {});
  job = null;
  tries = 0;
  browsing = false;
  only = "all";
  depth = 0;
  pressed.clear();
  sessionStorage.removeItem("job");
}
/** Once the deck is done, its material and the words that came with it are over too. */
function afresh() {
  leave();
  files = [];
  note("");
  many(0);
}
const tell = (what: string) => call(`jobs/${job!.id}/${what}`, {});

// ---- the screens of a job ------------------------------------------------------------------------------------------
const screens = { reading, planning: reading, choosing, making, done, failed } as const;
const reopened = given ? sessionStorage.getItem("job") : null;

function show(v: JobView) {
  const before = job;
  // Opened anew on a finished deck: that one is in the list of the first screen.
  if (!before && v.phase === "done" && v.id === reopened) return leave();
  if (before?.phase === "done" && v.error?.why === "gone") return listening?.abort(); // the deck is done all the same
  job = v;
  if (v.phase !== "choosing") browsing = false; // whoever comes back sees the samples side by side first
  const wrote = before?.phase === "choosing" && v.phase === "choosing" && sampled(v).find((s) => s.own.length && sampled(before).some((b) => b.id === s.id && b.busy));
  if (wrote && (pressed.has(wrote.id) || v.tried.includes(wrote) || !v.paints)) toast(`‘${wrote.name}’ 샘플을 내 자료로 바꿨습니다.`);
  v.files.forEach((f, i) => f.error && files[i]?.name.normalize("NFC") === f.name && faults.set(files[i], f.error));
  screens[v.phase](v);
  if (v.error?.why === "gone") listening?.abort();
  // another window may have changed the LLM, and a finished deck belongs into the list
  if ((before && before.model !== v.model) || (v.phase === "done" && before?.phase !== "done")) void refresh().catch(() => {});
}
/** Put a screen up. The same one again keeps whatever has not changed, so that pictures do not blink and an open list stays open. */
function render(name: string, ...kids: Child[]) {
  const before = stage.dataset.screen;
  if (before !== name) stage.replaceChildren();
  stage.dataset.screen = name;
  redraw(stage, ...kids);
  stage.setAttribute("aria-label", stage.querySelector("h1")!.textContent!);
  if (before && before !== name) scrollTo(0, 0), windows().length || stage.focus({ preventScroll: true });
}
const CONTROLS = "button:not(:disabled),a[href],input,select,textarea,summary";
/** Draw what is in a box anew. The keyboard stays where it was. When that is gone, it goes to what took its place. */
function redraw(box: HTMLElement, ...kids: Child[]) {
  const controls = () => [...box.querySelectorAll<HTMLElement>(CONTROLS)];
  const had = document.activeElement as HTMLElement;
  const place = controls().indexOf(had);
  const fresh = h("div", {}, ...kids);
  if (box.firstElementChild) patch(box.firstElementChild, fresh);
  else box.append(fresh);
  if (place < 0 || (document.activeElement === had && !had.matches(":disabled"))) return;
  const now = controls();
  (now[Math.min(place, now.length - 1)] ?? stage).focus({ preventScroll: true });
}
const LIVE = ["onclick", "oninput", "onsubmit", "onchange", "onload", "onerror"] as const;
/** The old element stays and gets the new listeners. So a listener asks its event for the element, not the one it was made with. */
function patch(old: Element, now: Element) {
  if (old.nodeName !== now.nodeName) return old.replaceWith(now);
  for (const { name } of [...old.attributes]) if (!now.hasAttribute(name) && name !== "aria-busy" && !(name === "open" && old.localName === "details")) old.removeAttribute(name);
  for (const { name, value } of [...now.attributes]) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  for (const on of LIVE) (old as HTMLElement)[on] = (now as HTMLElement)[on] as never;
  if (now instanceof HTMLInputElement) return; // what is being typed stays
  if (now instanceof HTMLTextAreaElement) {
    if (document.activeElement !== old) (old as HTMLTextAreaElement).value = now.value;
    return;
  }
  const [a, b] = [[...old.childNodes], [...now.childNodes]];
  b.forEach((kid, i) => {
    const was = a[i];
    if (!was) old.append(kid);
    else if (was instanceof Element && kid instanceof Element) patch(was, kid);
    else if (was.nodeType !== kid.nodeType) was.replaceWith(kid);
    else if (was.textContent !== kid.textContent) was.textContent = kid.textContent;
  });
  a.slice(b.length).forEach((n) => n.remove());
  if (now instanceof HTMLSelectElement) (old as HTMLSelectElement).value = now.value;
}

const fileList = (v: JobView) => h("ul", { className: "files" }, ...v.files.map((f) => h("li", { className: f.error ? "bad" : "" }, h("div", {}, h("b", {}, f.name), ...(f.error ? [h("p", {}, f.error)] : f.missed.map((m) => h("p", {}, m)))), h("small", {}, f.error ? "못 읽음" : f.size || "읽는 중"))));
/** Files and places in files that could not be read. */
const unread = (v: JobView) => v.files.flatMap((f) => [...(f.error ? [`${f.name}: ${f.error}`] : []), ...f.missed.map((m) => (v.files.length > 1 ? `${f.name}: ${m}` : m))]);

function reading(v: JobView) {
  const title = v.phase === "reading" ? "자료를 읽고 있습니다" : "발표 순서를 짜고 어울리는 디자인을 고르고 있습니다";
  render("reading", h("div", { className: "reading" }, h("h1", {}, title), h("p", { className: "lead" }, v.phase === "reading" ? "글과 표, 차트의 숫자를 꺼냅니다." : `${v.model}에 물어보고 있습니다. 보통 1분쯤 걸리고, 자료가 길거나 사진이 많으면 몇 분 걸립니다.`), h("div", { className: "bar" }, h("i")), fileList(v), h("p", { style: "margin-top:20px" }, button("그만두기", () => (leave(), first()), "quiet"))));
  if (v.phase === "planning") tellAloud(title);
}

/** The plan is used up: the way to one's own usage comes first then, and asking once more does not help. */
const usedUp = (v: JobView) => v.error?.why === "limit" && chosen()?.id === "chatgpt";
function trouble(v: JobView, ...more: Child[]) {
  if (!v.error) return null;
  return h("div", { className: "trouble", role: "alert" }, h("p", {}, v.error.message), h("div", { className: "row" }, usedUp(v) && h("a", { href: USAGE, target: "_blank", rel: "noreferrer", className: "go" }, "사용량 관리"), ...more));
}
function failed(v: JobView) {
  const why = v.error?.why;
  const over = why === "file" || why === "gone"; // the same once more would lead nowhere
  render(
    "failed",
    h(
      "div",
      { className: "reading" },
      h("h1", { style: "margin-bottom:20px" }, why === "file" ? "자료를 읽지 못했습니다" : "멈췄습니다"),
      trouble(v),
      fileList(v),
      h("div", { className: "row", style: "margin-top:24px" }, !over && button("다시 하기", () => tell("retry"), usedUp(v) ? "plain" : "go"), !over && button("다른 LLM 고르기", settings), !over && !!v.plan && button("샘플로 돌아가기", () => tell("back")), button("처음으로", () => home(), over ? "go" : "plain")),
    ),
  );
}
/** The server does not answer any more. It gets a new address when it starts again, so this screen cannot go on. */
function gone() {
  job = null;
  render(
    "gone",
    h(
      "div",
      { className: "reading" },
      h("h1", {}, "PPT 아카이브가 꺼졌습니다"),
      h("p", { className: "lead" }, "PPT 아카이브를 다시 켜고, 새로 열린 화면에 자료를 다시 올려 주세요. 다 만든 발표는 ‘만든 발표’에 그대로 있습니다."),
      !!words && h("label", { className: "rest" }, "적어 둔 글입니다. 복사해서 다시 쓸 수 있습니다.", h("textarea", { readOnly: true, value: words })),
    ),
  );
}

type Page = { src: string; name: string };
/** One picture as large as it goes, and the ones beside it with a button or an arrow key. */
function zoom(pages: Page[], no = 0) {
  const box = $<HTMLDialogElement>("zoom");
  const { src, name } = pages[no];
  if (!box.open) box.replaceChildren(); // not the picture of whatever was looked at before
  const turn = (by: number) => pages[no + by] && zoom(pages, no + by);
  const here = () => box.classList.remove("wait");
  if (box.querySelector("img")?.getAttribute("src") !== src) box.classList.add("wait");
  redraw(
    box,
    h("img", { src, alt: name, onload: here, onerror: here }),
    h("div", { className: "line" }, h("span", { role: "status" }, name), pages.length > 1 && button("이전", () => turn(-1), "", { "aria-disabled": !no }), pages.length > 1 && button("다음", () => turn(1), "", { "aria-disabled": no === pages.length - 1 }), button("닫기", () => box.close(), "")),
  );
  box.onclick = (e) => e.target === box && box.close();
  box.onkeydown = (e) => turn(({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[e.key] ?? NaN);
  if (!box.open) box.showModal();
  if (pages[no + 1]) new Image().src = pages[no + 1].src; // the next one is there when it is wanted
}
const shot = (src: string, tag: string, mine: boolean, wait: boolean, name: string, open: () => void) => h("div", { className: "pic" }, h("button", { type: "button", className: `shot${wait ? " wait" : ""}`, "aria-label": `${name} 크게 보기`, onclick: open }, h("img", { src, alt: "", loading: "lazy" })), h("p", { className: mine ? "mine" : "" }, tag));

// ---- the samples ---------------------------------------------------------------------------------------------------
/** All designs there are. They come when the first samples are shown. */
let catalog: { groups: Group[]; cards: Card[] } | undefined;
let coming: Promise<void> | undefined;
const everything = () => (coming ??= call<{ groups: Group[]; cards: Card[] }>("designs").then((v) => void (catalog = v)).catch((e) => ((coming = undefined), Promise.reject(e))));
/** all of them are on the screen, which kind only, and how far down the person was */
let browsing = false;
let only = "all";
let depth = 0;

const sampled = (v: JobView) => [...v.samples, ...v.tried];
const ownShot = (id: string, no: number) => at(`jobs/${job!.id}/sample/${id}/${no}?v=${job!.round}`);
/** What can be paged through: slides with the person's own words first, then the sample as it comes. */
const pagesOf = (id: string, name: string, own: number[]): Page[] => [
  ...own.map((no) => ({ src: ownShot(id, no), name: `${name} · 내 자료로 쓴 ${no}번째 장` })),
  ...(catalog?.cards.find((c) => c.id === id)?.slides ?? [""]).map((title, i, { length }) => ({ src: at(`stock/${id}/${i + 1}`), name: `${name} · 샘플 ${length > 1 ? `${i + 1}/${length}. ` : ""}${title}` })),
];
/** what the person asked for by hand, and wants to hear of */
const pressed = new Set<string>();
const convert = (id: string) => (pressed.add(id), tell(`own/${id}`));
/** The same button all the way, so that the keyboard stays on it: ask for it, wait for it, look at it. */
const convertButton = (id: string, name: string, own: number[], busy: boolean, className = "plain") =>
  own.length
    ? button("크게 보기", () => zoom(pagesOf(id, name, own)), className, { "aria-label": `${name}, 내 자료로 쓴 것 크게 보기` })
    : button(busy ? "내 자료로 쓰는 중" : "내 자료로 바꾸기", () => (busy ? undefined : convert(id)), className, { "aria-label": `${name}, ${busy ? "내 자료로 쓰는 중" : "내 자료로 바꾸기"}`, "aria-disabled": busy });
const makeButton = (id: string, name: string, className = "go") => button("이걸로 만들기", () => (browsing && (depth = scrollY), tell(`pick/${id}`)), className, { "aria-label": `${name} 디자인, 이걸로 만들기` });

function toAll() {
  return everything().then(() => {
    if (job?.phase !== "choosing") return;
    browsing = true;
    choosing(job);
    scrollTo(0, depth);
  });
}
function toFive() {
  depth = scrollY;
  browsing = false;
  choosing(job!);
}

/** A sample beside a slide of its own, large enough to compare. */
function beside(s: SampleView) {
  const cover = s.own.find((no) => no === 1);
  const page = s.own.find((no) => no > 1);
  const pages = pagesOf(s.id, s.name, s.own);
  const body = catalog?.cards.find((c) => c.id === s.id)?.body;
  const stock = s.busy ? "샘플 · 내 자료로 쓰는 중" : "샘플";
  return h(
    "li",
    { className: "sample" },
    h("div", { className: "about" }, h("h2", {}, s.name), h("p", { className: "why" }, s.why || s.fits), h("p", { className: "note" }, s.photos ? "글과 표는 고칠 수 있고, 일부 그림은 사진으로 들어갑니다." : "파워포인트에서 글, 표, 그림을 모두 고칠 수 있습니다."), h("div", { className: "row" }, makeButton(s.id, s.name), convertButton(s.id, s.name, s.own, s.busy, "quiet"))),
    shot(cover ? ownShot(s.id, cover) : `/previews/${s.id}.webp`, cover ? "내 자료로 쓴 표지" : stock, !!cover, s.busy, `${s.name}, 표지`, () => zoom(pages)),
    shot(page ? ownShot(s.id, page) : body ? at(`stock/${s.id}/${body}`) : `/previews/${s.id}.webp`, page ? `내 자료로 쓴 본문(${page}번째 장)` : stock, !!page, s.busy, `${s.name}, 본문`, () => zoom(pages, page ? s.own.indexOf(page) : s.own.length + (body ?? 1) - 1)),
  );
}

/** Every design. Nothing is written here unless the person presses the button for it. */
function browse(v: JobView) {
  const { groups, cards } = catalog!;
  const known = new Map(sampled(v).map((s) => [s.id, s]));
  const suits = [...v.samples, ...v.also].map((s) => s.id);
  const mine = [...v.tried, ...v.samples].filter((s) => s.own.length || s.busy);
  const kinds = [
    { key: "all", name: "전체", when: "", size: cards.length },
    { key: "suits", name: "이 자료에 추천", when: "자료를 읽고 고른 것입니다", size: suits.length },
    { key: "mine", name: "내 자료로 바꾼 것", when: "표지와 본문을 나란히 놓고 견주어 보세요", size: mine.length },
    ...groups.map((g) => ({ ...g, size: cards.filter((c) => c.group === g.key).length })),
  ];
  const now = kinds.find((k) => k.key === only && k.size) ?? kinds[0];
  only = now.key;
  const show = (key: string) => {
    only = key;
    browse(job!);
    scrollTo(0, Math.min(scrollY, stage.querySelector<HTMLElement>(".head")!.offsetTop - 24));
  };
  const card = (c: Card) => {
    const { own = [], busy = false, why = "" } = known.get(c.id) ?? {};
    const done = own.length > 0;
    return h(
      "li",
      {},
      shot(done ? ownShot(c.id, own[0]) : `/previews/${c.id}.webp`, done ? "내 자료로 씀" : busy ? "샘플 · 내 자료로 쓰는 중" : `샘플 · ${c.slides.length}장`, done, busy, `${c.name}, 표지`, () => zoom(pagesOf(c.id, c.name, own))),
      h("h3", {}, c.name, suits.includes(c.id) && h("small", {}, "추천")),
      h("p", { className: "fits" }, why || v.also.find((s) => s.id === c.id)?.why || c.fits, c.photos && h("small", {}, "파워포인트에서는 그림 일부가 사진으로 들어갑니다.")),
      h("div", { className: "row" }, convertButton(c.id, c.name, own, busy), makeButton(c.id, c.name, done ? "go" : "quiet")),
    );
  };
  const section = (name: string, when: string, list: Child) => h("section", {}, h("h2", {}, `${name} `, h("small", {}, when)), list);
  const grid = (list: Card[]) => h("ul", { className: "all" }, ...list.map(card));
  const inside = now.key === "mine" ? h("ul", { className: "samples" }, ...mine.map(beside)) : grid(now.key === "suits" ? suits.flatMap((id) => cards.find((c) => c.id === id) ?? []) : cards.filter((c) => c.group === now.key));
  render(
    "browsing",
    h("div", { className: "head" }, h("div", {}, h("h1", {}, `전체 샘플 ${cards.length}개`), h("p", { className: "lead" }, `그림을 누르면 샘플을 넘겨 봅니다. ${v.paints ? "추천 다섯 개는 미리 써 두고, 나머지는" : "내 컴퓨터의 모델은 느려서"} ‘내 자료로 바꾸기’를 누른 것만 표지와 본문 한 장을 내 자료로 써 봅니다.${v.paints ? "" : " 하나에 몇 분 걸립니다."}`))),
    h("div", { className: "tools" }, trouble(v, button("LLM 바꾸기", settings)), button("추천 샘플로 돌아가기", toFive), h("div", { className: "pick", role: "group", "aria-label": "종류" }, ...kinds.map((k) => button(`${k.name} ${k.size}`, () => k.size > 0 && show(k.key), "", { "aria-pressed": k === now, "aria-disabled": !k.size })))),
    h("div", { className: "sections" }, ...(now.key === "all" ? groups.map((g) => section(g.name, g.when, grid(cards.filter((c) => c.group === g.key)))) : [section(now.name, now.when, inside)])),
  );
}

function choosing(v: JobView) {
  if (browsing && catalog) return browse(v);
  if (!catalog) void everything().then(() => job?.phase === "choosing" && choosing(job)).catch(() => {});
  const busy = v.samples.some((s) => s.busy);
  const missed = unread(v);
  render(
    "choosing",
    trouble(v, button("LLM 바꾸기", settings)),
    h(
      "div",
      { className: "head" },
      h("div", {}, h("h1", {}, v.plan!.title), h("p", { className: "lead" }, !v.paints ? "마음에 드는 디자인을 고르면 바로 만듭니다. 내 컴퓨터의 모델은 느려서 ‘내 자료로 바꾸기’를 누른 샘플만 먼저 써 봅니다. 하나에 몇 분 걸립니다." : busy ? "어울리는 디자인 다섯 개입니다. 내 자료로 쓴 표지와 본문이 하나씩 채워집니다. 기다리지 않고 골라도 됩니다." : "마음에 드는 디자인을 고르면 바로 만듭니다.")),
      button("다른 샘플 보러 가기", toAll),
    ),
    missed.length > 0 && h("div", { className: "unread" }, h("b", {}, "못 읽은 자료가 있습니다. 이대로 고르면 발표에 들어가지 않습니다."), h("ul", {}, ...missed.map((m) => h("li", {}, m)))),
    h(
      "details",
      { className: "outline" },
      h("summary", {}, `${v.plan!.slides.length}장으로 짰습니다. 순서 보기`),
      h("ol", {}, ...v.plan!.slides.map((s) => h("li", {}, s.title, h("small", {}, s.shows)))),
      h("p", { className: "where" }, `듣는 사람: ${v.plan!.audience || "정하지 않음"} · ${v.plan!.minutes}분. 생각한 것과 다르면 바라는 것을 고쳐 적고 다시 시작하세요. `, button("바라는 것 고치기", () => home(() => $("words").focus()), "quiet")),
    ),
    !v.original && !anew && v.files.length === 1 && SHOWS.test(v.files[0].name) && h("p", { className: "where", style: "margin-bottom:14px" }, "글이 많거나 60쪽이 넘는 자료라, 원본을 살리지 않고 발표로 새로 짰습니다."),
    v.original &&
      h(
        "div",
        { className: "sized resize way" },
        h("b", {}, "원본"),
        ways(!v.original.kept, (n) => rethink(n)),
        h("p", { className: "where" }, v.original.kept ? `원본 ${v.original.pages}쪽의 순서와 글${v.original.pictures ? `, 사진 ${v.original.pictures}장` : ""}${v.original.logo ? ", 로고" : ""}${v.original.color ? ", 회사 색" : ""}을 살립니다.` : "내용만 가져와 이야기를 새로 짰습니다. 원본의 순서와 사진을 살리려면 ‘원본 살리기’를 누르세요.", v.original.kept && v.original.color && h("i", { className: "dye", style: `background:${v.original.color}`, "aria-hidden": "true" })),
      ),
    h("div", { className: "sized resize" }, h("b", {}, "장수 바꾸기"), counter("recount", v.count, (n) => recount(n)), v.count > 0 && v.plan!.slides.length !== v.count && h("p", { className: "where" }, `${v.count}장을 골랐는데 LLM이 ${v.plan!.slides.length}장으로 짰습니다.${v.plan!.slides.length < v.count ? " 자료가 모자라면 지어내서 채우지 않습니다." : ""}`)),
    v.cut ? h("p", { className: "lead", style: "margin-bottom:18px" }, v.cut) : null,
    v.tried.length > 0 && h("section", { className: "chosen" }, h("h2", {}, "내가 고른 샘플"), h("ul", { className: "samples" }, ...v.tried.map(beside)), h("h2", {}, "추천 샘플")),
    h("ul", { className: "samples five" }, ...v.samples.map(beside)),
    h("div", { className: "more" }, h("p", {}, "마음에 드는 것이 없으면 전체에서 골라 보세요. 원하는 것만 내 자료로 바꿔 볼 수 있습니다."), button("다른 샘플 보러 가기", toAll, "plain", { "aria-label": "전체 샘플에서 고르기" })),
  );
  if (!busy && v.samples.some((s) => s.own.length)) tellAloud("샘플을 내 자료로 다 썼습니다.");
}

/** Another number of slides is another order, and the samples are written anew. */
function recount(n: number) {
  if (n === job!.count) return;
  ask(n ? `${n}장으로 다시 짤까요?` : "자료에 맞는 장수로 다시 짤까요?", "자료는 다시 올리지 않아도 됩니다. 발표 순서와 샘플을 새로 쓰기 때문에 LLM을 그만큼 더 씁니다.", "다시 짜기", () => (pressed.clear(), many(n), tell(`count/${n}`)), "그대로 두기");
}

/** The other way with the same file. */
function rethink(now: boolean) {
  if (now === !job!.original?.kept) return;
  ask(now ? "새 발표로 다시 짤까요?" : "원본을 살려 다시 짤까요?", `자료는 다시 올리지 않아도 됩니다. ${now ? "내용만 가져와 이야기를 새로 짭니다." : "원본의 순서, 글, 사진, 로고, 색을 살립니다."} 샘플을 새로 쓰기 때문에 LLM을 그만큼 더 씁니다.`, "다시 짜기", () => (pressed.clear(), retell(now), tell(`anew/${now ? 1 : 0}`)), "그대로 두기");
}

const DOING = { waiting: "차례를 기다림", writing: "쓰는 중", looking: "살펴보는 중", mending: "고치는 중", done: "" };
const tile = (no: number, title: string, src: string | null, doing: string, ...more: Child[]) =>
  h("li", {}, src ? h("button", { type: "button", className: `shot${doing ? " wait" : ""}`, "aria-label": `${no}장 크게 보기`, onclick: () => zoom([{ src, name: `${no}장. ${title}` }]) }, h("img", { src, alt: "" })) : h("div", { className: `shot${doing === DOING.waiting ? "" : " wait"}` }, doing), h("p", {}, h("b", {}, String(no)), h("span", {}, title, src && doing ? h("small", {}, doing) : null)), ...more);

function making(v: JobView) {
  const total = v.steps.length;
  const ready = v.steps.filter((s) => s.state === "done").length;
  render(
    "making",
    h("div", { className: "head" }, h("div", {}, h("h1", {}, ready === total ? "파워포인트로 저장하고 있습니다" : `${total}장 가운데 ${ready}장이 됐습니다`), h("p", { className: "lead" }, `장마다 쓰고, 화면으로 찍어 보고, 넘친 글과 자료에 없는 숫자를 고칩니다. 쓰는 LLM: ${v.model}`)), button("샘플로 돌아가기", () => tell("back"))),
    h("div", { className: "bar known", style: "margin-top:0", role: "progressbar", "aria-label": "다 된 장", "aria-valuemin": 0, "aria-valuemax": total, "aria-valuenow": ready }, h("i", { style: `width:${Math.max(3, (ready / total) * 100)}%` })),
    h("ul", { className: "slides" }, ...v.steps.map((s) => tile(s.no, s.title, s.version ? at(`jobs/${v.id}/slide/${s.no}?v=${s.version}`) : null, DOING[s.state]))),
  );
  // Four times on the way at most: whoever listens should not hear every slide.
  const quarter = Math.floor((ready / total) * 4);
  if (quarter) tellAloud(quarter === 4 ? "파워포인트로 저장하고 있습니다." : `${total}장 가운데 ${Math.ceil((quarter * total) / 4)}장이 됐습니다.`);
}

function done(v: JobView) {
  const d = v.deck!;
  const flagged = new Set(d.look.map((l) => l.no));
  const list = (title: string, about: string, items: string[]) => (items.length ? h("div", {}, h("h2", {}, title), about ? h("p", { className: "where" }, about) : null, h("ul", {}, ...items.map((i) => h("li", {}, i)))) : null);
  render(
    "done",
    h("div", { className: "head" }, h("div", {}, h("h1", {}, d.title), h("p", { className: "lead" }, `${d.slides}장 · ${d.design} · ${d.tally}`), h("p", { className: "where" }, "파워포인트로 열어 고친 것은 PPT 아카이브가 보관하는 파일에 남습니다. 내 폴더에 두려면 ‘PPTX 저장’을 누르세요.")), h("div", { className: "row" }, button("파워포인트로 열기", () => call(`decks/${d.id}/pptx`, {}), "go"), save(d, "pptx", "PPTX 저장"), save(d, "html", "HTML 저장"))),
    h(
      "div",
      { className: "done" },
      h("ul", { className: "slides" }, ...v.steps.map((s) => tile(s.no, s.title, at(`decks/${d.id}/slide/${s.no}`), "", flagged.has(s.no) && h("p", { className: "flag" }, "확인할 곳이 있습니다")))),
      h(
        "aside",
        {},
        list("확인할 곳", "고치지 못했거나 사람이 봐야 하는 곳입니다.", d.look.map((l) => `${l.no}장: ${l.what}`)) ?? h("div", {}, h("h2", {}, "검사에서 걸린 곳이 없습니다"), h("p", { className: "where" }, "넘치거나 겹친 글을 찾지 못했습니다. 10까지의 정수와 100을 뺀 숫자는 모두 자료와 맞춰 보았고, 어긋난 것이 없습니다.")),
        h("p", { className: "where" }, "뜻이 맞는지는 검사하지 못합니다. 발표하기 전에 작은 숫자까지 한 번 읽어 확인해 주세요."),
        list("사진으로 들어간 곳", "파워포인트에 없는 효과라 고칠 수 없습니다. 글은 고칠 수 있습니다.", d.photos),
        list("자료에서 못 읽은 것", "", unread(v)),
        h("div", { className: "row" }, button("다른 샘플로 다시 만들기", () => tell("back")), button("새 자료 올리기", () => (afresh(), first()), "quiet")),
      ),
    ),
  );
}

const kept = () => (files.length ? "올린 자료와 적은 글은 그대로 있습니다." : "적은 글은 그대로 있고, 자료는 다시 올려야 합니다.");
/** To the first screen. Only what was written since is given up, never what the person attached or typed. */
function home(then = () => {}) {
  const go = () => (leave(), first(), scrollTo(0, 0), then());
  if (running()) return ask("만드는 일을 그만둘까요?", `지금까지 한 일은 사라집니다. ${kept()}`, "그만두기", go, "계속 만들기");
  if (job?.phase === "choosing") return ask("처음 화면으로 돌아갈까요?", `지금 보이는 샘플은 사라집니다. ${kept()}`, "처음으로", go, "샘플 계속 보기");
  go();
}

// ---- windows -------------------------------------------------------------------------------------------------------
/** With an empty `no` there is nothing to decide, only something to know. */
function ask(title: string, about: string, yes: string, work: () => unknown, no = "취소") {
  const box = $<HTMLDialogElement>("ask");
  box.replaceChildren(h("h2", { id: "ask-title" }, title), h("p", {}, about), h("div", { className: "row" }, button(yes, async () => (box.close(), await work()), "go"), !!no && button(no, () => box.close())));
  if (!box.open) box.showModal();
  [...box.querySelectorAll("button")].at(-1)!.focus(); // Enter must not delete anything
}
for (const box of document.querySelectorAll("dialog"))
  box.addEventListener("close", () => {
    if (bubble.classList.contains("on")) float();
    // what the window was opened with may be gone by now, and then the focus stays behind in it
    if (box.contains(document.activeElement) || document.activeElement === document.body) (windows().at(-1)?.querySelector("button") ?? stage).focus({ preventScroll: true });
  });

function settings() {
  list();
  const box = $<HTMLDialogElement>("settings");
  if (!box.open) box.showModal();
  void attempt(refresh)();
}
const SAYS = { plan: "구독으로 쓰기", key: "API 키로 쓰기(쓴 만큼 냅니다)", local: "내 컴퓨터나 회사 서버의 모델" };
const CLAUDE_TERMS = "https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use";
const ORDER: LinkId[] = ["chatgpt", "codex", "claude-code", "anthropic", "openai", "gemini", "custom"]; // always the same, or a form would change its place while one types
const open = new Set<LinkId>();
const signing = new Map<LinkId, object>();
const row = (id: LinkId) => $(`link-${id}`);

async function recheck(id: LinkId) {
  await refresh(true);
  const l = state.links.find((x) => x.id === id)!;
  toast(l.state === "ready" ? "이제 쓸 수 있습니다." : l.note);
}
async function signIn(id: LinkId, another = false) {
  const mine = {};
  signing.set(id, mine);
  list();
  try {
    const { first, links, choice } = await call<Links & { first?: boolean }>(`links/${id}/signin`, { another });
    learn({ links, choice });
    if (first) ask("내 ChatGPT 요금제를 쓰고 있습니다", "PPT 아카이브가 보내는 물음은 내 ChatGPT 요금제의 사용량에 들어갑니다. 얼마나 썼는지는 ChatGPT 설정의 사용량에서 보고 줄일 수 있습니다.", "알겠습니다", () => {}, "");
  } finally {
    if (signing.get(id) === mine) signing.delete(id), list();
  }
}

function list() {
  const now = chosen();
  const one = (l: Link) => {
    const using = l === now;
    const ready = l.state === "ready";
    const chatgpt = l.id === "chatgpt";
    const { address } = l;
    const stored = l.by === "plan" ? chatgpt && ready : l.state !== "off" || !!address;
    const enter = () => {
      if (open.delete(l.id)) return list();
      open.add(l.id);
      list();
      row(l.id).querySelector("input")!.focus();
    };
    const form = () =>
      h(
        "form",
        {
          onsubmit: (e: Event) => {
            e.preventDefault();
            const typed = Object.fromEntries([...new FormData(e.currentTarget as HTMLFormElement)].filter(([, value]) => value));
            void attempt(async () => {
              const v = await call<Links>(`links/${l.id}/connect`, typed);
              open.delete(l.id);
              learn(v);
              row(l.id).querySelector("button")?.focus();
              toast("연결했습니다.");
            })(e);
          },
        },
        l.id === "custom" && h("label", { className: "wide" }, "주소", h("input", { type: "url", name: "address", placeholder: "http://127.0.0.1:11434/v1", required: true, value: address ?? "" })),
        l.id === "custom" && h("label", { className: "wide" }, "모델 이름", h("input", { type: "text", name: "model", placeholder: "비워 두면 목록의 첫째", spellcheck: false })),
        h("label", {}, l.id === "custom" ? "키(없으면 비워 두기)" : "API 키", h("input", { type: "password", name: "key", autocomplete: "off", spellcheck: false, required: l.id !== "custom" })),
        h("button", { type: "submit", className: "go" }, "연결"),
        l.help ? h("p", { className: "wide" }, outside(l.help, "키 만드는 곳"), ". 키는 이 컴퓨터에만 저장합니다.") : null,
      );
    const select = () =>
      h(
        "label",
        {},
        "모델",
        h("select", { onchange: (e: Event) => void attempt(async () => learn(await call<Links>("choice", { link: l.id, model: (e.target as HTMLSelectElement).value })))() }, ...l.models.map((m) => h("option", { value: m.id, selected: m.id === state.choice?.model }, m.name))),
      );
    const act = [
      ready && !using && button("이걸로 쓰기", async () => learn(await call<Links>("choice", { link: l.id }))),
      ready && using && button("시험해 보기", async () => {
        const { seconds, by } = await call<{ seconds: number; by: string }>("try", { link: l.id, model: state.choice?.model });
        toast(`대답이 ${seconds.toFixed(1)}초 만에 왔습니다. 답한 모델: ${by}`);
        await refresh();
      }),
      chatgpt && !ready && button("Continue with ChatGPT", () => void attempt(() => signIn(l.id))(), "plain black"),
      chatgpt && ready && button("다른 계정으로 로그인", () => void attempt(() => signIn(l.id, true))(), "quiet"),
      l.by === "plan" && !chatgpt && l.state === "login" && button("로그인하기", () => void attempt(() => signIn(l.id))()),
      l.state === "missing" && l.help && outside(l.help, "설치 방법"),
      !ready && !chatgpt && (l.by === "plan" || (l.id === "custom" && stored)) && button("다시 확인", () => recheck(l.id)),
      l.by !== "plan" && !ready && button(open.has(l.id) ? "그만두기" : address ? "주소 고치기" : l.id === "custom" ? "주소 넣기" : l.state === "login" ? "키 다시 넣기" : "키 넣기", enter, "plain", { "aria-expanded": open.has(l.id) }),
      (stored || (using && !ready)) && button("연결 끊기", async () => learn(await call<Links>(`links/${l.id}/disconnect`, {})), "quiet"),
    ];
    const about = signing.has(l.id) ? `${chatgpt ? "브라우저" : "터미널"}에서 로그인을 마치면 이어집니다. 그 창을 닫았으면 다시 눌러 주세요.` : l.note;
    return h("li", { id: `link-${l.id}` }, h("div", { className: "line" }, h("div", {}, h("h3", {}, l.name, using && h("small", { className: ready ? "" : "off" }, ready ? "쓰는 중" : l.checking ? "고른 연결, 확인하는 중" : "고른 연결, 지금은 쓸 수 없음")), h("p", {}, about)), h("div", { className: "act" }, ...act)), l.warned && h("p", { className: "warn" }, "주의: Anthropic 약관은 다른 앱이 Claude 구독으로 요청을 보내는 것을 허용하지 않습니다. 예고 없이 막힐 수 있으니 Codex나 API 키로 쓰는 것을 권합니다. ", outside(CLAUDE_TERMS, "Anthropic 약관 보기")), using && l.models.length > 1 && select(), using && ready && unsaid(l) && h("p", {}, "어느 버전이 답하는지는 Claude Code가 정합니다. ‘시험해 보기’를 누르면 여기에 나옵니다."), !ready && open.has(l.id) && form());
  };
  const by = (kind: Link["by"]) => state.links.filter((l) => l.by === kind).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  redraw(
    $("settings"),
    h("div", { className: "head" }, h("h1", { id: "settings-title", style: "font-size:25px" }, "LLM 연결"), button("닫기", () => $<HTMLDialogElement>("settings").close())),
    h("p", { className: "lead" }, "자료를 읽고 장을 쓰는 일은 연결한 LLM이 합니다. 이미 구독 중인 것이 있으면 그것으로 씁니다."),
    running() && h("p", { className: "lead now" }, `지금 하는 일은 처음에 고른 LLM(${job!.model})이 끝까지 합니다. 여기서 바꾸면 그다음부터 쓰고, 그 연결을 끊으면 멈춥니다.`),
    ...(["plan", "key", "local"] as const).flatMap((kind) => [h("p", { className: "group" }, SAYS[kind]), h("ul", { className: "links" }, ...by(kind).map(one))]),
    h("p", { className: "where", style: "border-top:1px solid var(--line);padding-top:16px" }, "구글 AI Pro나 Ultra 구독은 연결할 수 없습니다. 구글 약관이 다른 앱에서 그 구독으로 부르는 것을 막고, 계정이 정지될 수 있습니다. Gemini는 API 키로 써 주세요."),
  );
}

// ---- the whole window ----------------------------------------------------------------------------------------------
$("home").onclick = () => home();
let inside = 0;
const holds = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
window.addEventListener("dragenter", (e) => holds(e) && (inside++, stage.querySelector(".drop")?.classList.add("over")));
window.addEventListener("dragleave", (e) => holds(e) && --inside <= 0 && ((inside = 0), stage.querySelector(".drop")?.classList.remove("over")));
window.addEventListener("dragover", (e) => holds(e) && e.preventDefault());
window.addEventListener("drop", (e) => {
  if (!holds(e)) return;
  e.preventDefault();
  inside = 0;
  stage.querySelector(".drop")?.classList.remove("over");
  const all = [...e.dataTransfer!.files];
  const good = all.filter((f) => state.kinds.includes(extension(f.name)) || /\.(doc|xls|ppt|hwpx?|pages|numbers|key)$/i.test(f.name));
  if (good.length < all.length) toast("워드, 파워포인트, 엑셀, PDF, HTML 파일만 받습니다.");
  if (good.length) take(good);
});
// Back from a program or a server that was started meanwhile
window.addEventListener("focus", () => state.links.length && ($<HTMLDialogElement>("settings").open || !usable(chosen())) && void refresh().catch(() => {}));
// A page that is opened anew has no files any more. The words it finds again.
window.addEventListener("beforeunload", (e) => !job && files.length && e.preventDefault());

/** What the Mac app calls. */
Object.assign(window, {
  hanjangBusy: running,
  hanjangPick: () => (running() ? toast(LATER) : picker.click()),
  hanjangSettings: settings,
  hanjangHome: () => home(),
  hanjangTake: (list: { name: string; type: string; base64: string }[]) => take(list.map((f) => new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: f.type }))),
});

try {
  await refresh();
  picker.accept = state.kinds.join(",");
  const last = sessionStorage.getItem("job");
  if (last) void listen(last);
} catch (e) {
  render("closed", h("div", { className: "reading" }, h("h1", {}, "PPT 아카이브를 열지 못했습니다"), h("p", { className: "lead" }, (e as Error).message)));
}
