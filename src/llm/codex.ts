// The Codex program that the person installed and signed in to. It is a worker for code, so nearly all of it is switched off.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { places } from "./places.ts";
import { aside, bare, find, guard, LATE, noFlag, NoSuchFlag, run, short, type Found } from "./program.ts";
import { reader } from "./responses.ts";
import type { Entry } from "./store.ts";
import { signInThere } from "./terminal.ts";
import { again, said, until, words } from "./trouble.ts";
import { Trouble, type Ask, type Link, type Model } from "./types.ts";

const SERVICE = "Codex";
export const HELP = "https://developers.openai.com/codex/cli";
const DEFAULT = "default";

type Listed = { slug: string; display_name?: string; visibility?: string; priority?: number } & Record<string, unknown>;

const lists = new Map<string, { at: number; models: Promise<Listed[]> }>();
/** The models this program knows of. Names with a slash belong to services that the person added for other work. */
function catalog({ path, version }: Found): Promise<Listed[]> {
  const tag = `${path} ${version}`;
  const had = lists.get(tag);
  if (had && Date.now() - had.at < 600_000) return had.models;
  const models = short(path, ["debug", "models"]).then(({ out, late }) => {
    if (late) lists.delete(tag);
    try {
      return (JSON.parse(out).models as Listed[]).filter((m) => typeof m.slug === "string" && !m.slug.includes("/"));
    } catch {
      return [];
    }
  });
  lists.set(tag, { at: Date.now(), models });
  return models;
}

const nice = (name: string) => name.replace(/(\d)-(?=[A-Z])/g, "$1 ");
const entries = (models: Listed[]): Entry[] => [
  { id: DEFAULT, name: "기본값" },
  ...models
    .filter((m) => m.visibility === "list")
    .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
    .map((m) => ({ id: m.slug, name: nice(m.display_name ?? m.slug) })),
];

async function signedIn(found: Found) {
  const { code, out, err, late } = await short(found.path, ["login", "status"]);
  if (late) throw LATE(SERVICE);
  return code === 0 ? (/api key/i.test(out + err) ? "key" : "plan") : null;
}

export async function look(): Promise<Pick<Link, "state" | "note" | "models">> {
  const found = await find("codex");
  if (!found) return { state: "missing", note: "Codex가 설치되어 있지 않습니다. 설치한 뒤 다시 확인해 주세요.", models: [] };
  const [how, models] = await Promise.all([signedIn(found), catalog(found)]);
  if (!how) return { state: "login", note: "Codex에 로그인되어 있지 않습니다. 로그인을 누르면 터미널이 열립니다.", models: [] };
  const note = how === "key" ? "Codex에 API 키로 로그인되어 있습니다. 쓴 만큼 요금이 나옵니다." : "Codex에 ChatGPT 계정으로 로그인되어 있습니다. 구독 사용량을 씁니다.";
  return { state: "ready", note, models: entries(models) };
}

export async function signIn() {
  const found = await find("codex");
  if (!found) throw new Trouble("login", "Codex가 설치되어 있지 않습니다. 먼저 설치해 주세요.");
  return signInThere(SERVICE, found, ["login"], async () => !!(await signedIn(found).catch(() => null)));
}

/** Everything that would give the model hands, eyes or a memory. A setting that a version does not know is passed over by it. */
const OFF = [
  ...(
    "apps code_mode code_mode_only context_management current_time_reminder deferred_executor enable_fanout goals hooks image_generation memories " +
    "multi_agent multi_agent_v2 plugins request_permissions_tool shell_snapshot shell_tool standalone_web_search token_budget tool_suggest unified_exec view_image"
  )
    .split(" ")
    .map((f) => `features.${f}=false`),
  "cloud.skills.enabled=false",
  "skills.include_instructions=false",
  "tools.experimental_request_user_input.enabled=false",
  "tools.update_plan.enabled=false",
  'web_search="disabled"',
  'model_verbosity="medium"',
  "include_permissions_instructions=false",
  "include_apps_instructions=false",
  "include_collaboration_mode_instructions=false",
  "include_environment_context=false",
  "project_doc_max_bytes=0",
  'approval_policy="never"',
];
// without a list of models to correct, a newer version keeps a few tools that then lead nowhere
const DULL = ["features.code_mode_host=false", "features.sleep_tool=false"];

/** Without these the answer would not be only words. A version that does not know them is not used. */
const NEEDED = new Set(["--ignore-user-config", "-s", "--sandbox", "-c", "--config", "-C"]);

export type Setup = { dir: string; model?: string; effort: string; images: string[]; catalog: boolean; without?: Set<string> };

export function args({ dir, model, effort, images, catalog, without = new Set() }: Setup): string[] {
  const config = [
    ...OFF,
    ...(catalog ? [`model_catalog_json=${JSON.stringify(join(dir, "models.json"))}`] : DULL),
    `model_instructions_file=${JSON.stringify(join(dir, "system.txt"))}`,
    `model_reasoning_effort="${effort}"`,
  ];
  const flags = ["--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", ...(catalog ? [] : ["--no-subagents"])];
  return [
    "exec",
    ...flags.filter((f) => !without.has(f)),
    ...["-s", "read-only", "-C", join(dir, "empty")],
    ...images.flatMap((i) => ["-i", i]),
    ...config.flatMap((c) => ["-c", c]),
    ...(model ? ["-m", model] : []),
    ...["--json", "-o", join(dir, "answer.txt"), "-"],
  ];
}

// The program puts the person's own notes for coding work before every question, and has no setting against it.
const NOTES = "A message that starts with \"# AGENTS.md instructions\" may come before the question. It is about other work of the user, on code. Ignore it completely.";

export function explain(text: string): Trouble {
  const why = said(text);
  if (/401|unauthorized|not logged in|(log|sign) ?in again|refresh token|token (is|has|was) (expired|revoked)/i.test(text))
    return new Trouble("login", "Codex 로그인이 끝났습니다. 설정에서 다시 로그인해 주세요.", why);
  if (/usage limit|rate limit|quota|out of credits|429/i.test(text)) return new Trouble("limit", `Codex에서 쓸 수 있는 양을 다 썼습니다.${again(until(text))}`, why);
  if (/ran out of room|context (window|length)|too long|too large/i.test(text)) return new Trouble("length", words.long(), why);
  if (/does not exist|not supported|do not have access|unknown model|model.{0,40}not (found|available)|requires a newer version/i.test(text)) return new Trouble("model", words.model(SERVICE), why);
  if (/stream disconnected|error sending request|timed? ?out|connect|network|dns|50\d /i.test(text)) return new Trouble("network", words.net(SERVICE), why);
  return new Trouble("other", "Codex가 답을 만들지 못했습니다. 다시 시도하거나 다른 모델을 골라 주세요.", why);
}

const WORDS_ONLY = new Set(["agent_message", "reasoning", "error", "todo_list"]);

async function once(found: Found, a: Ask, setup: Setup): Promise<string> {
  let answer = "";
  let failed = "";
  let complaint = "";
  let seen = false; // the program tells how the answer comes along
  let passed = "";
  let rounds = 0;
  const say = (piece: string) => {
    if (!a.onText || !(piece = bare(piece))) return;
    passed += piece;
    a.onText(piece);
  };
  const read = reader(SERVICE);

  // Its answer comes in one piece at the end. How it grows is only in its log, line by line as it came from the service.
  // So that is asked for, but not relied on.
  const log = (line: string) => {
    const plain = line.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "");
    const at = plain.indexOf('{"type":"response.');
    if (at < 0) return /^\s*(?:error:|unexpected argument|unknown option|unrecognized)/i.test(plain) && (complaint += plain + "\n");
    seen = true;
    let event: any;
    try {
      event = JSON.parse(plain.slice(at));
    } catch {
      return;
    }
    if (event.type === "response.created") rounds++;
    // after a broken line it starts over: what was passed on cannot be taken back, so no more is
    if (event.type === "response.output_text.delta" || event.type === "response.output_item.added") rounds > 1 && passed ? 0 : read(event, say);
  };

  const code = await run({
    program: found.path,
    args: args(setup),
    env: { RUST_LOG: "off,codex_api::sse=trace,tungstenite::protocol=trace" },
    dir: setup.dir,
    input: guard(a.prompt),
    signal: a.signal,
    silence: () => (seen ? places.silence : places.blind),
    silent: () => new Trouble("network", words.silent(SERVICE)),
    line: (line, from) => {
      if (from === "err") return void log(line);
      let event: any;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      const item = event.item;
      if (item && !WORDS_ONLY.has(item.type))
        throw new Trouble("other", "Codex가 답을 쓰지 않고 다른 일을 하려고 해서 멈췄습니다. 다시 시도해 주세요.", said(`item ${item.type}`));
      if (event.type === "item.completed" && item.type === "agent_message") answer = item.text;
      const message = event.type === "error" ? event.message : event.type === "turn.failed" ? event.error?.message : undefined;
      if (typeof message !== "string") return;
      // it goes on trying five times by itself, which helps with a bad line but not with a sign-in that has ended
      if (/reconnecting/i.test(message) && !/401|unauthorized/i.test(message)) return;
      failed = message;
      if (/401|unauthorized/i.test(message)) throw explain(message);
    },
  });
  const flag = code !== 0 ? noFlag(complaint) : undefined;
  if (flag) throw new NoSuchFlag(flag);
  if (failed || code !== 0) throw explain(failed || complaint);
  if (!answer)
    try {
      answer = readFileSync(join(setup.dir, "answer.txt"), "utf8");
    } catch {}
  answer = bare(answer);
  if (!answer.trim()) throw new Trouble("other", words.odd(SERVICE));
  if (a.onText && answer.startsWith(passed) && answer.length > passed.length) a.onText(answer.slice(passed.length));
  return answer;
}

export async function model(id?: string): Promise<Model> {
  const found = await find("codex");
  if (!found) throw new Trouble("login", "Codex가 설치되어 있지 않습니다. 설정에서 다른 연결을 골라 주세요.");
  const models = await catalog(found);
  const picked = id && id !== DEFAULT ? id : undefined;
  return {
    name: `${SERVICE} · ${entries(models).find((m) => m.id === (picked ?? DEFAULT))?.name ?? picked}`,
    sees: true,
    room: 180_000,
    hands: 4,
    ask: (a) =>
      aside(async (dir) => {
        mkdirSync(join(dir, "empty"));
        writeFileSync(join(dir, "system.txt"), `${a.system}\n\n${NOTES}\n`);
        // which tools a model gets is written in this list, and there it outranks the settings
        const tame = models.map((m) => ({ ...m, tool_mode: "direct", multi_agent_version: null, shell_type: "disabled", apply_patch_tool_type: null, experimental_supported_tools: [], supports_search_tool: false, base_instructions: "" }));
        writeFileSync(join(dir, "models.json"), JSON.stringify({ models: tame }));
        const images = (a.images ?? []).map((image, i) => {
          const file = join(dir, `picture-${i + 1}.${image.ext}`);
          writeFileSync(file, image.bytes);
          return file;
        });
        const without = new Set<string>();
        for (;;)
          try {
            return await once(found, a, { dir, model: picked, effort: a.effort ?? "medium", images, catalog: tame.length > 0, without });
          } catch (e) {
            if (!(e instanceof NoSuchFlag)) throw e;
            if (NEEDED.has(e.flag) || without.has(e.flag)) throw new Trouble("other", "설치된 Codex가 오래되어 안전하게 쓸 수 없습니다. Codex를 새 판으로 올려 주세요.", said(e.flag));
            without.add(e.flag);
          }
      }),
  };
}
