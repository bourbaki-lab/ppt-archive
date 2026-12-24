// The models that a person can reach: with a plan they pay for, a key, or a server of their own.
import * as anthropic from "./anthropic.ts";
import * as chatgpt from "./chatgpt.ts";
import * as claude from "./claude.ts";
import * as codex from "./codex.ts";
import * as custom from "./custom.ts";
import * as gemini from "./gemini.ts";
import * as openai from "./openai.ts";
import { sweep } from "./program.ts";
import { change, kept, pause, type KeyLink, type Known } from "./store.ts";
import { Passing, words } from "./trouble.ts";
import { Trouble, type Ask, type Choice, type Link, type LinkId, type Model } from "./types.ts";

export { askJson } from "./json.ts";
export { dataHome } from "./store.ts";

const BIG = 180_000;
const SMALL = 24_000;

type Keyed = "anthropic" | "openai" | "gemini";
const KEYED = { anthropic, openai, gemini } as const;
const isKeyed = (id: LinkId): id is Keyed => id in KEYED;

const ABOUT: Record<LinkId, Pick<Link, "name" | "by" | "help">> = {
  chatgpt: { name: "ChatGPT 구독", by: "plan", help: chatgpt.HELP },
  codex: { name: "Codex (내 컴퓨터에 설치된 것)", by: "plan", help: codex.HELP },
  "claude-code": { name: "Claude Code (내 컴퓨터에 설치된 것)", by: "plan", help: claude.HELP },
  anthropic: { name: "Anthropic API 키", by: "key", help: anthropic.HELP },
  openai: { name: "OpenAI API 키", by: "key", help: openai.HELP },
  gemini: { name: "Gemini API 키", by: "key", help: gemini.HELP },
  custom: { name: "직접 연결한 서버", by: "local" },
};
const ALL = Object.keys(ABOUT) as LinkId[];
const SHORT: Record<LinkId, string> = { chatgpt: "ChatGPT", codex: "Codex", "claude-code": "Claude Code", anthropic: "Anthropic", openai: "OpenAI", gemini: "Gemini", custom: "내 서버" };

type State = Pick<Link, "state" | "note" | "models" | "checking" | "address" | "warned">;
const plain = (models: Known[]) => models.map(({ id, name }) => ({ id, name }));

const DAY = 86_400_000;
/** Lists of models change now and then. The old one does until the new one is there, and a key that has ended is noticed. */
async function renew(id: Keyed) {
  const mine = kept()[id];
  if (!mine || Date.now() - mine.seen < DAY) return;
  const same = (now?: KeyLink) => now?.key === mine.key;
  try {
    const models = await KEYED[id].models(mine.key, 10_000);
    await change((all) => void (same(all[id]) && Object.assign(all[id]!, { models: models.length ? models : mine.models, seen: Date.now(), bad: false })));
  } catch (e) {
    if (e instanceof Trouble && e.why === "login") await change((all) => void (same(all[id]) && (all[id]!.bad = true)));
  }
}

const keyed = (id: Keyed): State => {
  const mine = kept()[id];
  if (!mine) return { state: "off", note: "키를 넣으면 쓸 수 있습니다. 쓴 만큼 요금이 나옵니다.", models: [] };
  if (mine.bad) return { state: "login", note: words.key(SHORT[id]), models: [] };
  return { state: "ready", note: `끝이 ${mine.key.slice(-4)}인 키를 씁니다. 쓴 만큼 요금이 나옵니다.`, models: plain(mine.models) };
};

const server = async (): Promise<State> => ({ ...(await answering()), address: kept().custom?.address });
async function answering(): Promise<State> {
  const mine = kept().custom;
  if (!mine) return { state: "off", note: "Ollama나 LM Studio처럼 직접 켠 서버의 주소를 넣으면 쓸 수 있습니다.", models: [] };
  const own = mine.key ? `, 키 끝 ${mine.key.slice(-4)}` : "";
  try {
    const models = await custom.models(mine.address, mine.key, 4000);
    if (models.length && JSON.stringify(models) !== JSON.stringify(mine.models)) await change((all) => void (all.custom?.address === mine.address && (all.custom.models = models)));
    const all = models.length ? models : mine.models;
    const first = all.filter((m) => m.id === mine.model);
    return { state: "ready", note: `${mine.address}${own}`, models: plain([...first, ...all.filter((m) => m.id !== mine.model)]) };
  } catch (e) {
    if (e instanceof Trouble && e.why === "login") return { state: "login", note: words.key("연결한 서버"), models: [] };
    // it has no list, which was found when it was connected
    if (e instanceof Trouble && e.why !== "network") return { state: "ready", note: `${mine.address}${own}`, models: plain(mine.models) };
    return { state: "off", note: `${mine.address} 서버가 대답하지 않습니다. 서버를 켠 뒤 다시 확인하거나 주소를 고쳐 주세요.`, models: [] };
  }
}

const state = (id: LinkId): State | Promise<State> =>
  id === "chatgpt" ? chatgpt.look() : id === "codex" ? codex.look() : id === "claude-code" ? claude.look() : id === "custom" ? server() : keyed(id);

const LATE: State = { state: "off", checking: true, note: "상태를 확인하는 중입니다. 잠시 뒤에 다시 확인해 주세요.", models: [] };
const UNSURE: State = { state: "off", checking: true, note: "상태를 확인하지 못했습니다. 다시 확인해 주세요.", models: [] };
const before = new Map<LinkId, State>();
let now: { at: number; links: Promise<Link[]> } | undefined;
let last: Link[] = [];

/** All seven, those that can be used first. Never costs anything, and a slow one does not hold up the rest. `fresh`: the person asked to look again. */
export function links(fresh = false): Promise<Link[]> {
  void sweep();
  if (!fresh && now && Date.now() - now.at < 4000) return now.links;
  const all = Promise.all(
    ALL.map(async (id): Promise<Link> => {
      let late = false;
      const real = (async () => state(id))()
        .then((s) => (before.set(id, s), s), () => before.get(id) ?? UNSURE)
        .finally(() => late && now?.links === all && again()); // whoever asks next is told what is known by then
      const s = await Promise.race([real, pause(1700).then(() => ((late = true), before.get(id) ?? LATE))]);
      return { id, ...ABOUT[id], ...s };
    }),
  ).then((all) => (last = [...all.filter((l) => l.state === "ready"), ...all.filter((l) => l.state !== "ready")]));
  now = { at: Date.now(), links: all };
  const plan = chatgpt.look().state === "ready" && Date.now() - (kept().chatgpt?.seen ?? 0) > DAY / 4;
  for (const work of [renew("anthropic"), renew("openai"), renew("gemini"), plan ? chatgpt.models(10_000) : undefined]) work?.catch(() => {});
  return all;
}
const again = () => void (now = undefined);

/** People paste keys with quotes, line breaks and the word before them, or a whole line out of a settings file. */
function key(id: LinkId, given?: string): string {
  const text = (given ?? "")
    .replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/^["'“‘]?[a-z_$][\w:$]*=(?=["'“‘]?[\w.+/-]{16,}=*["'”’;,]*$)|[;,]+$/gi, "")
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/^(?:Authorization:)?Bearer/i, "")
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "");
  if (!text) throw new Trouble("login", "키가 비어 있습니다. 키를 붙여 넣어 주세요.");
  if (!/^[\x21-\x7e]+$/.test(text)) throw new Trouble("login", "키에 들어갈 수 없는 글자가 있습니다. 키만 다시 복사해 붙여 넣어 주세요.");
  // a key put in the wrong box must not be shown to another company
  const whose: LinkId | undefined = /(^|[^\w.-])sk-ant\b/.test(text) ? "anthropic" : /(^|[^\w.-])(AIza|AQ\.)/.test(text) ? "gemini" : /(^|[^\w.-])sk-(proj|svcacct|admin)\b/.test(text) ? "openai" : undefined;
  if (whose && whose !== id && id !== "custom") throw new Trouble("login", `이것은 ${SHORT[whose]} 키입니다. '${ABOUT[whose].name}' 칸에 넣어 주세요.`);
  return text;
}

export async function connect(id: LinkId, given: { key?: string; address?: string; model?: string }): Promise<void> {
  if (isKeyed(id)) {
    const text = key(id, given.key);
    const models = await KEYED[id].models(text);
    if (!models.length) throw new Trouble("model", `${SHORT[id]}에서 이 키로 쓸 수 있는 모델을 찾지 못했습니다. 키의 권한을 확인해 주세요.`);
    await change((all) => void (all[id] = { key: text, models, seen: Date.now() }));
  } else if (id === "custom") {
    if (!given.address?.trim()) throw new Trouble("other", "서버의 주소를 넣어 주세요.");
    const text = given.key?.trim() ? key(id, given.key) : undefined;
    const address = custom.tidy(given.address, text);
    const model = given.model?.trim() || undefined;
    let models: Known[];
    try {
      models = await custom.models(address, text);
    } catch (e) {
      if (e instanceof Passing && e.why === "network") throw new Trouble("network", `${address} 에서 대답이 없습니다. 서버가 켜져 있는지, 주소가 맞는지 확인해 주세요.`, { cause: e });
      // some servers have no list; then the name has to be given
      if (!(e instanceof Trouble && (e.why === "model" || e.why === "other"))) throw e;
      await custom.notPage(address, text, model);
      if (!model) throw e;
      models = [];
    }
    if (model && !models.some((m) => m.id === model)) {
      if (models.length) throw new Trouble("model", `서버에 ${model} 모델이 없습니다. 이름을 확인하거나 비워 두고 목록에서 골라 주세요.`);
      models = [{ id: model, name: model }];
    }
    if (!models.length) throw new Trouble("model", "서버에 쓸 수 있는 모델이 없습니다. 서버에 모델을 먼저 받아 주세요.");
    await change((all) => void (all.custom = { address, ...(text ? { key: text } : {}), ...(model ? { model } : {}), models, seen: Date.now() }));
  } else throw new Trouble("login", `${SHORT[id]}는 로그인으로 연결합니다. 로그인을 눌러 주세요.`);
  again();
}

/** Forget a link here. The programs stay signed in: that is between them and the person. */
export async function disconnect(id: LinkId): Promise<void> {
  try {
    if (id === "chatgpt") await chatgpt.signOut();
  } finally {
    await change((all) => {
      if (id === "custom" || isKeyed(id)) delete all[id];
      if (all.choice?.link === id) delete all.choice;
    });
    before.delete(id);
    // the programs can be used as before; the others are gone until they are connected again
    if (id !== "codex" && id !== "claude-code") last = last.filter((l) => l.id !== id);
    again();
  }
}

/** `another`: with another account than the one before, which only ChatGPT needs to be told. */
export async function signIn(id: LinkId, { another }: { another?: boolean } = {}): Promise<{ open?: string; done: Promise<void> }> {
  const how = id === "chatgpt" ? () => chatgpt.signIn({ another }) : id === "codex" ? codex.signIn : id === "claude-code" ? claude.signIn : undefined;
  if (!how) throw new Trouble("login", `'${ABOUT[id].name}' 연결에는 로그인이 필요하지 않습니다. 설정에서 키나 주소를 넣어 주세요.`);
  const started: { open?: string; done: Promise<void> } = await how();
  const done = started.done.finally(() => (before.delete(id), again()));
  done.catch(() => {}); // it is up to the caller to listen
  return { ...started, done };
}

/** What the person chose, or else the first link that could be used when it was last looked at. */
export function choice(): Choice | null {
  const mine = kept().choice;
  if (mine) return mine;
  const first = last.find((l) => l.state === "ready");
  return first ? { link: first.id } : null;
}

export async function choose(c: Choice): Promise<void> {
  if (!ALL.includes(c?.link)) throw new Trouble("other", "모르는 연결입니다. 목록에서 골라 주세요.");
  await change((all) => void (all.choice = { link: c.link, ...(c.model ? { model: String(c.model) } : {}) }));
}

const from = (models: Known[], id?: string): Known | undefined => models.find((m) => m.id === id) ?? (id ? { id, name: id } : models[0]);

/** What is left for the material when question and answer share the room. A token is one letter of Korean or a little more. */
const holds = (tokens: number | undefined, none: number, most = BIG) => (tokens ? Math.round(Math.min(most, Math.max(4000, tokens * 0.7))) : none);

export async function modelFor(c?: Choice): Promise<Model> {
  void sweep();
  let picked = c ?? kept().choice ?? null;
  if (!picked) {
    await links();
    picked = choice();
  }
  if (!picked) throw new Trouble("login", "연결된 모델이 없습니다. 설정에서 쓰고 있는 AI를 먼저 연결해 주세요.");
  if (!ALL.includes(picked.link)) throw new Trouble("other", "모르는 연결입니다. 목록에서 골라 주세요.");
  const { link: id, model: wanted } = picked;
  if (id === "codex") return codex.model(wanted);
  if (id === "claude-code") return claude.model(wanted, again);
  const none = new Trouble("model", `${SHORT[id]}에서 쓸 수 있는 모델을 모릅니다. 설정에서 모델을 골라 주세요.`);
  if (id === "chatgpt") {
    const s = chatgpt.look();
    if (s.state !== "ready") throw new Trouble("login", s.note);
    const model = from(s.models.length ? s.models : await chatgpt.models(), wanted);
    if (!model) throw none;
    const ask = async (a: Ask) => {
      try {
        return await chatgpt.ask(model, a);
      } catch (e) {
        again(); // the account may have been turned down, which the settings screen has to show
        throw e;
      }
    };
    return { name: `ChatGPT · ${model.name}`, sees: true, room: BIG, hands: 5, ask };
  }
  if (id === "custom") {
    const mine = kept().custom;
    if (!mine) throw new Trouble("login", "연결한 서버가 없습니다. 설정에서 서버의 주소를 넣어 주세요.");
    const model = from(mine.models, wanted ?? mine.model);
    if (!model) throw none;
    // a computer of one's own takes minutes to read what a big service reads at once
    const hosted = /^https:/.test(mine.address);
    return { name: `${SHORT.custom} · ${model.name}`, sees: model.sees ?? false, room: holds(model.room, SMALL, hosted ? 120_000 : 60_000), hands: hosted ? 2 : 1, ask: (a) => custom.ask(mine, model, a) };
  }
  const mine = kept()[id];
  if (!mine) throw new Trouble("login", `${SHORT[id]} 키가 없습니다. 설정에서 키를 넣어 주세요.`);
  const model = from(mine.models, wanted);
  if (!model) throw none;
  return {
    name: `${SHORT[id]} · ${model.name}`,
    sees: model.sees ?? true,
    room: holds(model.room, BIG),
    hands: 5,
    ask: async (a) => {
      try {
        return await KEYED[id].ask(mine.key, model, a);
      } catch (e) {
        // the settings screen has to show it too
        if (e instanceof Trouble && e.why === "login") await change((all) => void (all[id]?.key === mine.key && (all[id]!.bad = true))), again();
        throw e;
      }
    },
  };
}

/** One tiny question, to see that it really answers, and who. */
export async function tryOut(c: Choice): Promise<{ seconds: number; answer: string; by: string }> {
  const model = await modelFor(c);
  const start = performance.now();
  const late = AbortSignal.timeout(120_000);
  try {
    const answer = await model.ask({ system: "짧게 한국어로만 답한다.", prompt: "연결을 확인하는 중입니다. '잘 연결되었습니다.'라고만 답해 주세요.", effort: "low", signal: late });
    return { seconds: Math.round((performance.now() - start) / 100) / 10, answer: answer.trim().slice(0, 200), by: model.name };
  } catch (e) {
    if (late.aborted) throw new Trouble("network", "2분이 지나도 답이 오지 않았습니다. 잠시 뒤에 다시 시도하거나 다른 연결을 골라 주세요.");
    throw e;
  }
}
