// The Claude Code program that the person installed and signed in to by themselves. It is run as it is: its sign-in is its
// own business, and all that is asked here is whether there is one.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { places } from "./places.ts";
import { aside, bare, find, guard, LATE, noFlag, NoSuchFlag, older, run, short, type Found } from "./program.ts";
import { change, kept, type Entry } from "./store.ts";
import { signInThere } from "./terminal.ts";
import { again, said, until, words } from "./trouble.ts";
import { Trouble, type Ask, type Link, type Model } from "./types.ts";

const SERVICE = "Claude Code";
export const HELP = "https://code.claude.com/docs/ko/setup";
/** the first version that tells whether it is signed in; an older one would take the question for a prompt */
const FIRST = "2.1.41";
const OLD = "설치된 Claude Code가 오래되어 쓸 수 없습니다. 터미널에서 claude update를 실행한 뒤 다시 확인해 주세요.";

const ORDER = ["opus", "fable", "sonnet", "haiku"];
const lists = new Map<string, Promise<Entry[]>>();
/** The short names that its own help gives for the models. */
function names({ path, version }: Found): Promise<Entry[]> {
  const tag = `${path} ${version}`;
  if (!lists.has(tag))
    lists.set(
      tag,
      short(path, ["--help"]).then(({ out, late }) => {
        if (late) lists.delete(tag);
        const about = out.match(/--model <model>[\s\S]*?(?=\n\s+-)/)?.[0] ?? "";
        const named = ORDER.filter((n) => new RegExp(`['"]${n}['"]`).test(about));
        return (named.length ? named : ["opus", "sonnet"]).map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) }));
      }),
    );
  return lists.get(tag)!;
}

/** "claude-opus-5-5-20260901" is "Opus 5.5" to a person. A name that is made otherwise stays as it is. */
export const readable = (id: string): string => {
  const [, family, big, small] = id.match(/claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/i) ?? [];
  return family ? `${family[0].toUpperCase()}${family.slice(1)} ${big}${small && small !== "0" ? `.${small}` : ""}` : id;
};
/** Only the program knows which model "opus" is, and it says so with an answer. From then on the list says it too. */
async function named(found: Found): Promise<Entry[]> {
  const { version, ran = {} } = kept().claude ?? {};
  return (await names(found)).map(({ id, name }) => ({ id, name: version === found.version && ran[id] ? readable(ran[id]) : name }));
}
/** True when that is news. */
async function learn({ version }: Found, asked: string, answered: string): Promise<boolean> {
  const known = () => (kept().claude?.version === version ? (kept().claude!.ran ?? {}) : {});
  // when the one that was asked for is overloaded another one may step in, and that says nothing about the name
  if (!answered.toLowerCase().includes(asked.toLowerCase()) || known()[asked] === answered) return false;
  await change((all) => void (all.claude = { version, ran: { ...known(), [asked]: answered } }));
  return true;
}

/** How the person or their company told Claude Code whom to ask, and as whom. It is theirs to say, so it is passed on as it is. */
const own = () => Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => !!e[1] && /^(ANTHROPIC_|CLAUDE_CODE_(USE_|OAUTH_|CLIENT_|CERT_|API_KEY_|PROXY_|SKIP_\w+_AUTH$))/.test(e[0])));

type Account = {
  email?: string;
  /** paid for by use: a key, a gateway, or a cloud like Bedrock */
  billed: boolean;
  /** what it signs in with is written in the settings file of the person, which it otherwise does not get to see here */
  filed: boolean;
};
async function account(found: Found): Promise<Account | null> {
  const env = own();
  const { out, late } = await short(found.path, ["auth", "status"], 5000, env);
  if (late) throw LATE(SERVICE);
  try {
    const { loggedIn, authMethod = "", email } = JSON.parse(out);
    if (!loggedIn) return null;
    const token = authMethod === "oauth_token"; // made with a subscription, or by a gateway
    // without a window a key or token from outside goes before every other sign-in, whatever is told here
    const billed = /third_party|key|console/i.test(authMethod) || !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) || (token && !env.CLAUDE_CODE_OAUTH_TOKEN);
    const given = Object.keys(env).some((k) => /^(CLAUDE_CODE_USE_|CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_(API_KEY|AUTH_TOKEN))/.test(k));
    return { email, billed, filed: authMethod === "api_key_helper" || (!given && (token || /third_party|key/i.test(authMethod))) };
  } catch {
    return null;
  }
}

export async function look(): Promise<Pick<Link, "state" | "note" | "models" | "warned">> {
  const found = await find("claude");
  if (!found) return { state: "missing", note: "Claude Code가 설치되어 있지 않습니다. 설치한 뒤 다시 확인해 주세요.", models: [] };
  if (older(found.version, FIRST)) return { state: "missing", note: OLD, models: [] };
  const [who, models] = await Promise.all([account(found), named(found)]);
  if (!who) return { state: "login", note: "Claude Code는 설치되어 있지만 로그인되어 있지 않습니다. 로그인을 누르면 터미널이 열립니다.", models: [] };
  if (who.billed) return { state: "ready", note: "Claude Code가 API 키나 회사의 클라우드 계정으로 연결되어 있습니다. 구독이 아니라 쓴 만큼 요금이 나옵니다.", models };
  return { state: "ready", note: `${who.email ? `${who.email} 계정으로` : "Claude Code에"} 로그인되어 있습니다. 구독 사용량을 씁니다.`, models, warned: true };
}

export async function signIn() {
  const found = await find("claude");
  if (!found) throw new Trouble("login", "Claude Code가 설치되어 있지 않습니다. 먼저 설치해 주세요.");
  if (older(found.version, FIRST)) throw new Trouble("login", OLD);
  return signInThere(SERVICE, found, ["auth", "login"], async () => !!(await account(found).catch(() => null)));
}

/** Without these the model would have hands. A version that does not know them is not used. */
const NEEDED = new Set(["--tools", "--strict-mcp-config", "--setting-sources", "--system-prompt", "-p", "--print", "--input-format", "--output-format"]);

export type Setup = { dir: string; system: string; model: string; effort: string; filed?: boolean; without?: Set<string> };

export function args({ dir, system, model, effort, filed, without = new Set() }: Setup): string[] {
  const flags: string[][] = [
    ["-p"],
    ["--input-format", "stream-json"],
    ["--output-format", "stream-json"],
    ["--verbose"],
    ["--include-partial-messages"],
    ["--tools", ""],
    ["--strict-mcp-config"],
    ["--setting-sources", filed ? "user" : ""],
    ["--permission-mode", "dontAsk"],
    ["--safe-mode"],
    ["--disable-slash-commands"],
    ["--no-session-persistence"],
    without.has("--system-prompt-file") ? (system.startsWith("-") ? [`--system-prompt=${system}`] : ["--system-prompt", system]) : ["--system-prompt-file", join(dir, "system.txt")],
    ["--model", model],
    ["--effort", effort],
  ];
  return flags.filter(([f]) => !without.has(f)).flat();
}

const ENV = {
  // an "@/a/file" in the material must stay what it is, words
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  // versions differ in how long an answer may get before it is cut; a page of 12,000 words has to fit
  CLAUDE_CODE_MAX_OUTPUT_TOKENS: "64000",
};

export function explain(kind: string, text: string, resets?: number): Trouble {
  const why = said(`${kind} ${text}`);
  if (/authentication|oauth/i.test(kind) || /not logged in|\/login|invalid api key|401|oauth/i.test(text))
    return new Trouble("login", "Claude Code 로그인이 끝났습니다. 설정에서 다시 로그인해 주세요.", why);
  if (/max_output_tokens/.test(kind) || /output token maximum/i.test(text)) return new Trouble("length", words.cut(), why);
  if (/rate_limit|billing/.test(kind) || /hit your .{0,20}limit|usage limit|limit reached|\(429\)|credit balance/i.test(text))
    return new Trouble("limit", `Claude Code에서 쓸 수 있는 양을 다 썼습니다.${again(resets ?? until(text))}`, why);
  if (/model_not_found/.test(kind) || /issue with the selected model/i.test(text)) return new Trouble("model", words.model(SERVICE), why);
  if (/too long|context (window|limit)|too large/i.test(text)) return new Trouble("length", words.long(), why);
  if (/overloaded|server_error/.test(kind) || /overloaded|\(5\d\d\)/i.test(text)) return new Trouble("network", words.busy(SERVICE), why);
  if (/connect|network|timed? ?out|ENOTFOUND|ECONN/i.test(text)) return new Trouble("network", words.net(SERVICE), why);
  return new Trouble("other", "Claude Code가 답을 만들지 못했습니다. 다시 시도하거나 다른 모델을 골라 주세요.", why);
}

async function once(found: Found, a: Ask, setup: Setup): Promise<{ answer: string; by?: string }> {
  let streamed = "";
  let whole = "";
  let kind = "";
  let by: string | undefined;
  let resets: number | undefined;
  let result: any;
  let complaint = "";
  const content = [
    ...(a.images ?? []).map(({ bytes, ext }) => ({ type: "image", source: { type: "base64", media_type: `image/${ext}`, data: bytes.toString("base64") } })),
    { type: "text", text: guard(a.prompt) },
  ];
  await run({
    program: found.path,
    args: args(setup),
    env: { ...own(), ...ENV },
    dir: setup.dir,
    input: JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n",
    signal: a.signal,
    silence: () => places.silence,
    silent: () => new Trouble("network", words.silent(SERVICE)),
    line: (line, from) => {
      if (from === "err") return void (complaint += line + "\n");
      let event: any;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (event.type === "system" && event.subtype === "init" && (event.tools?.length || event.mcp_servers?.length))
        throw new Trouble("other", "설치된 Claude Code에서 파일을 만지는 기능을 끌 수 없어 멈췄습니다. Claude Code를 새 판으로 올려 주세요.", said(`tools ${event.tools}`));
      // it would go on trying for three minutes, which does not bring a sign-in back
      if (event.type === "system" && event.subtype === "api_retry") {
        if (event.error_status === 401) throw explain(event.error ?? "", "401");
        streamed = "";
        whole = "";
      }
      if (event.type === "rate_limit_event" && event.rate_limit_info?.status === "rejected") {
        const at = Number(event.rate_limit_info.resetsAt);
        if (at > 0) resets = at < 1e12 ? at * 1000 : at;
      }
      const delta = event.type === "stream_event" && event.event?.type === "content_block_delta" ? event.event.delta : undefined;
      if (delta?.type === "text_delta") {
        const piece = bare(delta.text);
        streamed += piece;
        if (piece) a.onText?.(piece);
      }
      if (event.type === "assistant") {
        if (event.error) kind = event.error;
        else if (event.message?.model !== "<synthetic>") {
          if (typeof event.message?.model === "string") by = event.message.model;
          for (const block of event.message?.content ?? []) if (block.type === "text") whole += bare(block.text);
        }
      }
      if (event.type === "result") result = event;
    },
  });
  const flag = !result || result.is_error || result.subtype !== "success" ? noFlag(complaint) : undefined;
  if (flag) throw new NoSuchFlag(flag);
  if (!result || result.is_error || result.subtype !== "success") throw explain(kind, String(result?.result ?? "") || complaint, resets);
  // a long answer comes in several messages, and the result holds only the last of them
  const answer = streamed || whole || bare(String(result.result ?? ""));
  if (!answer.trim()) throw new Trouble("other", words.odd(SERVICE));
  if (!streamed) a.onText?.(answer);
  return { answer, by };
}

/** `news`: it has become known which model a name stands for. */
export async function model(id?: string, news = () => {}): Promise<Model> {
  const found = await find("claude");
  if (!found) throw new Trouble("login", "Claude Code가 설치되어 있지 않습니다. 설정에서 다른 연결을 골라 주세요.");
  if (older(found.version, FIRST)) throw new Trouble("login", OLD);
  const [known, who] = await Promise.all([named(found), account(found).catch(() => null)]);
  const filed = !!who?.filed;
  const picked = id || known[0].id;
  let name = known.find((m) => m.id === picked)?.name ?? readable(picked);
  return {
    get name() {
      return `${SERVICE} · ${name}`;
    },
    sees: true,
    room: 180_000,
    hands: 4,
    ask: (a) =>
      aside(async (dir) => {
        mkdirSync(join(dir, "empty"));
        writeFileSync(join(dir, "system.txt"), a.system);
        const without = new Set<string>();
        for (;;)
          try {
            const { answer, by } = await once(found, a, { dir, system: a.system, model: picked, effort: a.effort ?? "medium", filed, without });
            if (by) {
              name = readable(by);
              if (await learn(found, picked, by).catch(() => false)) news();
            }
            return answer;
          } catch (e) {
            if (!(e instanceof NoSuchFlag)) throw e;
            // the settings of the person may start programs of theirs, which only the safe mode keeps from happening
            if (NEEDED.has(e.flag) || without.has(e.flag) || (filed && e.flag === "--safe-mode")) throw new Trouble("other", "설치된 Claude Code가 오래되어 안전하게 쓸 수 없습니다. 터미널에서 claude update를 실행해 주세요.", said(e.flag));
            without.add(e.flag);
          }
      }),
  };
}
