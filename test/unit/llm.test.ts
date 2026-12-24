import { afterAll, beforeEach, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flood, json, services, sse, type Seen } from "./fake/server.ts";

// All test files share what the first of them loaded. These tests empty the folder with the keys and turn addresses around,
// so they work on a copy of their own, with a folder of its own.
const home = mkdtempSync(join(tmpdir(), "hanjang-llm-test-"));
const copy = join(home, "llm");
cpSync(join(import.meta.dir, "../../src/llm"), copy, { recursive: true });
setDefaultTimeout(60_000); // it starts many small programs, and a busy computer takes its time
const envBefore: Record<string, string | undefined> = { HANJANG_DATA: process.env.HANJANG_DATA, TMPDIR: process.env.TMPDIR, PATH: process.env.PATH, FAKE_MODE: process.env.FAKE_MODE, FAKE_HOME: process.env.FAKE_HOME };
// whoever runs the tests may have told their own Claude Code whom to ask
for (const k of Object.keys(process.env)) if (/^(ANTHROPIC_|CLAUDE_CODE_)/.test(k)) (envBefore[k] = process.env[k]), delete process.env[k];
process.env.HANJANG_DATA = join(home, "data");
process.env.FAKE_HOME = home;
// what a killed hanjang left there is cleared, which is not for a test to do in the real one
const temp = realpathSync(home) + "/tmp";
mkdirSync(temp);
process.env.TMPDIR = temp;

const { askJson, choice, choose, connect, dataHome, disconnect, links, modelFor, signIn, tryOut }: typeof import("../../src/llm/index.ts") = await import(join(copy, "index.ts"));
const { places }: typeof import("../../src/llm/places.ts") = await import(join(copy, "places.ts"));
const { change, kept, locked, pause }: typeof import("../../src/llm/store.ts") = await import(join(copy, "store.ts"));
const { Trouble }: typeof import("../../src/llm/types.ts") = await import(join(copy, "types.ts"));
const { clock, until, said }: typeof import("../../src/llm/trouble.ts") = await import(join(copy, "trouble.ts"));
const { readable }: typeof import("../../src/llm/claude.ts") = await import(join(copy, "claude.ts"));
const { bare, clean, find, guard, older }: typeof import("../../src/llm/program.ts") = await import(join(copy, "program.ts"));
const { chatting }: typeof import("../../src/llm/openai.ts") = await import(join(copy, "openai.ts"));
const { writing }: typeof import("../../src/llm/gemini.ts") = await import(join(copy, "gemini.ts"));
const { tidy }: typeof import("../../src/llm/custom.ts") = await import(join(copy, "custom.ts"));
const { found }: typeof import("../../src/llm/json.ts") = await import(join(copy, "json.ts"));
process.env.HANJANG_DATA = envBefore.HANJANG_DATA;
if (!envBefore.HANJANG_DATA) delete process.env.HANJANG_DATA;
if (!dataHome.startsWith(home)) throw new Error("시험이 다른 폴더를 가리키고 있습니다");

type Trouble = import("../../src/llm/types.ts").Trouble;
type Why = Trouble["why"];

const net = await services();
const opened: string[] = [];
const normal = { ...places };

/** The fakes are written in TypeScript; what is found on the computer is a small program that starts them. */
const program = (name: "codex" | "claude") => {
  const path = join(home, "bin", name);
  mkdirSync(join(home, "bin"), { recursive: true });
  writeFileSync(path, `#!/bin/sh\nexec '${process.execPath}' '${join(import.meta.dir, "fake", `${name}.ts`)}' "$@"\n`);
  chmodSync(path, 0o755);
  return path;
};
const [codex, claude] = [program("codex"), program("claude")];

beforeEach(() => {
  rmSync(dataHome, { recursive: true, force: true });
  for (const f of ["calls.jsonl", "signed-in", "child", "pid", "paid"]) rmSync(join(home, f), { force: true });
  net.clear();
  opened.splice(0);
  Object.assign(net.auth, { client: "oaiapp_first", sub: "user-1", scope: "openid email chatgpt.tokens.use.direct", claims: {}, header: {} });
  Object.assign(places, normal, { openai: `${net.base}/openai`, auth: `${net.base}/auth`, anthropic: `${net.base}/anthropic`, gemini: `${net.base}/gemini`, codex, claude, wait: 5, open: (what: string) => void opened.push(what) });
  process.env.FAKE_MODE = "";
  delete process.env.FAKE_ANSWERS;
});
afterAll(() => {
  net.stop();
  Object.assign(places, normal);
  for (const [k, v] of Object.entries(envBefore)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  rmSync(home, { recursive: true, force: true });
});

const trouble = async (work: Promise<unknown> | (() => unknown)): Promise<Trouble> => {
  try {
    await (typeof work === "function" ? work() : work);
  } catch (e) {
    expect(e).toBeInstanceOf(Trouble);
    const t = e as Trouble;
    // whatever goes wrong, the person reads whole Korean sentences and no key
    expect(t.message).toMatch(/(니다|요)\.$/);
    expect(`${t.message} ${(t.cause as Error)?.message ?? ""}`).not.toContain("secret");
    return t;
  }
  throw new Error("문제가 있어야 하는데 없었습니다");
};
const calls = () => (existsSync(join(home, "calls.jsonl")) ? readFileSync(join(home, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
/** With something set in the world outside, as long as the work takes. */
const outside = async <T,>(set: Record<string, string>, work: () => Promise<T>): Promise<T> => {
  const had = Object.keys(set).map((k) => [k, process.env[k]] as const);
  Object.assign(process.env, set);
  try {
    return await work();
  } finally {
    for (const [k, v] of had) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
};
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
/** Another hanjang, which does what the script says with the stand-ins of here. */
const another = (name: string, script: string, env: Record<string, string> = {}) => {
  const file = join(home, `${name}.ts`);
  const from = (f: string) => JSON.stringify(join(copy, f));
  writeFileSync(file, `import { modelFor } from ${from("index.ts")};\nimport { places } from ${from("places.ts")};\nimport { sweep } from ${from("program.ts")};\nplaces.codex = ${JSON.stringify(codex)};\n${script}\n`);
  return Bun.spawn([process.execPath, file], { env: { ...process.env, HANJANG_DATA: join(home, "data-of-another"), ...env }, stdio: ["ignore", "ignore", "inherit"] });
};
/** A question that never ends, and the numbers of the program that answers it and of what that started. */
const LONG = `await (await modelFor({ link: "codex" })).ask({ system: "", prompt: "가" });`;
const family = async () => {
  while (!existsSync(join(home, "pid"))) await pause(20);
  return ["pid", "child"].map((f) => Number(readFileSync(join(home, f), "utf8")));
};
const ended = async (pids: number[]) => {
  for (let i = 0; i < 200 && pids.some(alive); i++) await pause(20);
  return !pids.some(alive);
};
/** Folders of questions that are over. The program that answers is told where they are, so other hanjangs do not count. */
const gone = () => calls().every((c) => !existsSync(join(c.cwd, "..")));
/** Look at the links anew, as the screen does after something was done. */
const look = async (id: string) => {
  await disconnect("gemini");
  return (await links()).find((l) => l.id === id)!;
};
const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
const PICTURE = { bytes: Buffer.from("그림이라고 치자"), ext: "png" as const };
// Made up, and put together only here: what looks like a key in a file makes people and programs nervous.
const KEYS = { openai: ["sk", "proj", "secret", "openai", "1234"].join("-"), anthropic: ["sk", "ant", "secret", "anthropic", "5678"].join("-"), gemini: ["AQ", "secret-gemini-9012"].join(".") };

const OPENAI = { data: ["gpt-9-sol", "gpt-9-astra", "gpt-9-image", "gpt-8", "text-embedding-3-large"].map((id) => ({ id })) };
const ANTHROPIC = {
  data: [
    { id: "claude-sonnet-9", display_name: "Claude Sonnet 9", created_at: "2026-11-01T00:00:00Z", max_input_tokens: 1_000_000, max_tokens: 128_000, capabilities: { image_input: { supported: true }, effort: { supported: true } } },
    { id: "claude-opus-8", display_name: "Claude Opus 8", created_at: "2026-01-01T00:00:00Z", max_input_tokens: 200_000, max_tokens: 32_000 },
    { id: "claude-opus-9", display_name: "Claude Opus 9", created_at: "2026-10-01T00:00:00Z", max_input_tokens: 1_000_000, max_tokens: 128_000 },
  ],
};
const GEMINI = {
  models: ["gemini-4-flash", "gemini-4-carbon", "gemini-4-carbon-tts", "gemini-2.5-pro", "gemini-embedding-1"].map((id) => ({
    name: `models/${id}`, displayName: id, inputTokenLimit: 1_000_000, outputTokenLimit: 65_536, supportedGenerationMethods: [/embedding/.test(id) ? "embedContent" : "generateContent"],
  })),
};
net.always("/openai/models", ({ headers }) => {
  const word = headers.get("authorization") ?? "";
  if (word.startsWith("Bearer access-")) return json({ models: [{ slug: "gpt-9-sol", display_name: "GPT-9 Sol", visibility: "list" }, { slug: "x", display_name: "X", visibility: "hide" }] });
  return word === `Bearer ${KEYS.openai}` ? json(OPENAI) : json({ error: { code: "invalid_api_key", message: `Incorrect API key provided: ${word}` } }, 401);
});
net.always("/anthropic/models", ({ headers }) => (headers.get("x-api-key") === KEYS.anthropic ? json(ANTHROPIC) : json({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, 401)));
net.always("/gemini/models", ({ headers }) => (headers.get("x-goog-api-key") === KEYS.gemini ? json(GEMINI) : json({ error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid.", details: [{ reason: "API_KEY_INVALID" }] } }, 400)));

const RESPONSE = [
  { type: "response.created" },
  { type: "response.output_item.added", output_index: 0, item: { type: "message", phase: "commentary" } },
  { type: "response.output_text.delta", output_index: 0, delta: "먼저 살펴보겠습니다" },
  { type: "response.output_item.added", output_index: 1, item: { type: "message", phase: "final_answer" } },
  { type: "response.output_text.delta", output_index: 1, delta: "안녕" },
  ": keepalive\n\n",
  { type: "response.output_text.delta", output_index: 1, delta: "하세요" },
  { type: "response.completed", response: { output: [] } },
];
const MESSAGE = [
  { type: "message_start", message: {} },
  { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "음" } },
  { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "안녕" } },
  { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "하세요" } },
  { type: "message_delta", delta: { stop_reason: "end_turn" } },
  { type: "message_stop" },
];
const CANDIDATES = [
  { candidates: [{ content: { parts: [{ text: "음", thought: true }] } }] },
  { candidates: [{ content: { parts: [{ text: "안녕" }] } }] },
  { candidates: [{ content: { parts: [{ text: "하세요" }] }, finishReason: "STOP" }] },
];
const CHAT = [
  { choices: [{ delta: { role: "assistant" } }] },
  { choices: [{ delta: { content: "안녕" } }] },
  { choices: [{ delta: { content: "하세요" } }] },
  { choices: [{ delta: {}, finish_reason: "stop" }] },
  "data: [DONE]\n\n",
];

type Case = {
  id: "openai" | "anthropic" | "gemini";
  path: string;
  good: unknown[];
  start: unknown[];
  busy: () => Response;
  limit: () => Response;
  sent: (s: Seen) => { system: string; prompt: string; picture: string; effort: string; most?: number };
};
const SERVICES: Case[] = [
  {
    id: "openai",
    path: "/openai/responses",
    good: RESPONSE,
    start: RESPONSE.slice(0, 5),
    busy: () => json({ error: { code: "server_error", message: "busy" } }, 503),
    limit: () => json({ error: { code: "rate_limit_exceeded", message: "slow down" } }, 429, { "retry-after": "7200" }),
    sent: ({ body }) => ({ system: body.instructions, prompt: body.input[0].content[1].text, picture: body.input[0].content[0].image_url.split(",")[1], effort: body.reasoning.effort }),
  },
  {
    id: "anthropic",
    path: "/anthropic/messages",
    good: MESSAGE,
    start: MESSAGE.slice(0, 3),
    busy: () => json({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, 529),
    limit: () => json({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }, 429, { "retry-after": "7200" }),
    sent: ({ body }) => ({ system: body.system, prompt: body.messages[0].content[1].text, picture: body.messages[0].content[0].source.data, effort: body.output_config.effort, most: body.max_tokens }),
  },
  {
    id: "gemini",
    path: "/gemini/models/gemini-4-carbon:streamGenerateContent",
    good: CANDIDATES,
    start: CANDIDATES.slice(0, 2),
    busy: () => json({ error: { code: 503, status: "UNAVAILABLE", message: "overloaded" } }, 503),
    limit: () => json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "quota", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "7200s" }] } }, 429),
    sent: ({ body }) => ({
      system: body.systemInstruction.parts[0].text,
      prompt: body.contents[0].parts[1].text,
      picture: body.contents[0].parts[0].inlineData.data,
      effort: body.generationConfig.thinkingConfig.thinkingLevel.toLowerCase(),
      most: body.generationConfig.maxOutputTokens,
    }),
  },
];

describe("키로 연결하기", () => {
  test("키는 나만 읽을 수 있는 파일에만 남고, 목록에는 끝 네 글자만 보인다", async () => {
    for (const { id } of SERVICES) await connect(id, { key: KEYS[id] });
    const all = await links();
    expect(all).toHaveLength(7);
    expect(JSON.stringify(all)).not.toContain("secret");
    expect(all.find((l) => l.id === "openai")).toMatchObject({ state: "ready", by: "key", note: expect.stringContaining("1234") });
    if (process.platform !== "win32") {
      expect(statSync(dataHome).mode & 0o777).toBe(0o700);
      expect(readdirSync(dataHome)).toEqual(["links.json"]);
      expect(statSync(join(dataHome, "links.json")).mode & 0o777).toBe(0o600);
    }
    await disconnect("openai");
    expect((await links()).find((l) => l.id === "openai")!.state).toBe("off");
    expect(JSON.stringify(kept())).not.toContain(KEYS.openai);
  });

  test.each(SERVICES)("$id: 틀린 키는 저장하지 않고 다시 넣으라고 한다", async ({ id }) => {
    const t = await trouble(connect(id, { key: "wrong-secret-key-000" }));
    expect(t.why).toBe("login");
    expect(kept()[id]).toBeUndefined();
  });

  test("붙여 넣을 때 딸려 온 따옴표와 줄바꿈, Bearer는 떼어 낸다", async () => {
    await connect("openai", { key: ` Bearer "${KEYS.openai}\u200b"\n` });
    expect(kept().openai!.key).toBe(KEYS.openai);
  });

  test("설정 파일의 한 줄을 통째로 붙여 넣으면 키만 꺼낸다", async () => {
    const lines = [`OPENAI_API_KEY=${KEYS.openai}`, `export OPENAI_API_KEY="${KEYS.openai}";`, `"OPENAI_API_KEY=${KEYS.openai}",`, `$env:OPENAI_API_KEY = '${KEYS.openai}'`];
    for (const line of lines) {
      await connect("openai", { key: line });
      expect(kept().openai!.key).toBe(KEYS.openai);
      await disconnect("openai");
    }
  });

  test("다른 회사의 키는 어디에도 보내지 않는다", async () => {
    for (const text of [KEYS.anthropic, `ANTHROPIC_API_KEY=${KEYS.anthropic}`, `x-api-key: ${KEYS.anthropic}`]) expect((await trouble(connect("openai", { key: text }))).message).toContain("Anthropic 키입니다");
    expect((await trouble(connect("anthropic", { key: `export GEMINI_API_KEY='${KEYS.gemini}'` }))).message).toContain("Gemini 키입니다");
    expect((await trouble(connect("anthropic", { key: "한글이 든 키" }))).why).toBe("login");
    expect((await trouble(connect("anthropic", {}))).why).toBe("login");
    expect(net.seen).toHaveLength(0);
  });

  test("전에 되던 키를 서비스가 거절하면 목록에도 다시 넣으라고 나온다", async () => {
    await connect("openai", { key: KEYS.openai });
    net.next("/openai/responses", ({ headers }) => json({ error: { code: "invalid_api_key", message: `revoked: ${headers.get("authorization")}` } }, 401));
    expect((await trouble((await modelFor({ link: "openai" })).ask({ system: "", prompt: "가" }))).why).toBe("login");
    expect((await links()).find((l) => l.id === "openai")).toMatchObject({ state: "login", models: [] });
  });

  test("모델은 글을 쓰는 것만, 새롭고 센 것부터 보인다", async () => {
    for (const { id } of SERVICES) await connect(id, { key: KEYS[id] });
    const all = await links();
    const ids = (id: string) => all.find((l) => l.id === id)!.models.map((m) => m.id);
    expect(ids("openai")).toEqual(["gpt-9-astra", "gpt-9-sol", "gpt-8"]);
    expect(ids("anthropic")).toEqual(["claude-opus-9", "claude-sonnet-9", "claude-opus-8"]);
    expect(ids("gemini")).toEqual(["gemini-4-carbon", "gemini-4-flash", "gemini-2.5-pro"]);
    const mixed = ["gpt-6.2-sol", "gpt-6.3-astra", "gpt-6.2-cyber", "gpt-realtime-2.1", "gpt-5-2025-08-07", "chat-latest", "gpt-5.5-pro", "gpt-5.5", "gpt-4o"];
    expect(chatting(mixed).map((m) => m.name)).toEqual(["GPT-6.3 Astra", "GPT-6.2 Sol", "GPT-5.5", "GPT-5.5 Pro"]);
    const helium = { name: "models/gemini-helium", supportedGenerationMethods: ["generateContent"] };
    expect(writing([...GEMINI.models, helium]).map((m) => m.id)).toEqual(["gemini-4-carbon", "gemini-helium", "gemini-4-flash", "gemini-2.5-pro"]);
  });
});

describe.each(SERVICES)("$id: 묻기", ({ id, path, good, start, busy, limit, sent }) => {
  const ready = async () => {
    if (!kept()[id]) await connect(id, { key: KEYS[id] });
    return modelFor({ link: id });
  };

  test("지시와 물음과 그림을 보내고, 생각은 빼고 답만 조각조각 받는다", async () => {
    net.next(path, () => sse(good));
    const model = await ready();
    const pieces: string[] = [];
    expect(await model.ask({ system: "지시", prompt: "물음", images: [PICTURE], effort: "low", onText: (p) => pieces.push(p) })).toBe("안녕하세요");
    expect(pieces).toEqual(["안녕", "하세요"]);
    const had = sent(net.of(path)[0]);
    expect(had).toMatchObject({ system: "지시", prompt: "물음", picture: PICTURE.bytes.toString("base64"), effort: "low" });
    if (id !== "openai") expect(had.most).toBeGreaterThan(60_000);
    expect(model).toMatchObject({ sees: true, room: 180_000, hands: 5 });
  });

  test("바쁘거나 답 전에 끊기면 두 번까지 다시 묻는다", async () => {
    const model = await ready();
    net.next(path, busy, () => sse(["cut"]), () => sse(good));
    expect(await model.ask({ system: "", prompt: "가", onText: () => {} })).toBe("안녕하세요");
    net.next(path, busy, busy, busy, () => sse(good));
    expect((await trouble(model.ask({ system: "", prompt: "가" }))).why).toBe("network");
    expect(net.of(path)).toHaveLength(6);
  });

  test("글을 이미 넘겨준 뒤에 끊기면 다시 묻지 않는다", async () => {
    const model = await ready();
    net.next(path, () => sse([...start, "cut"]), () => sse(good));
    let text = "";
    expect((await trouble(model.ask({ system: "", prompt: "가", onText: (p) => (text += p) }))).why).toBe("network");
    expect(text).toBe("안녕");
    expect(net.of(path)).toHaveLength(1);
  });

  test("두 시간 뒤에 오라고 하면 기다리지 않고 그 시각을 알려 준다", async () => {
    const model = await ready();
    net.next(path, limit);
    const t = await trouble(model.ask({ system: "", prompt: "가" }));
    expect(t.why).toBe("limit");
    expect(t.message).toMatch(/\d:\d\d 이후에 다시 쓸 수 있습니다\.$/);
    expect(net.of(path)).toHaveLength(1);
  });

  test("멈추라고 하면 곧바로 멈추고, 오래 조용하면 끊는다", async () => {
    const model = await ready();
    const silent = () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode(": \n\n")) }), { headers: { "content-type": "text/event-stream" } });
    net.next(path, silent, silent);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 40);
    expect((await trouble(model.ask({ system: "", prompt: "가", signal: stop.signal }))).why).toBe("stopped");
    places.silence = 80;
    const t = await trouble(model.ask({ system: "", prompt: "가" }));
    expect([t.why, t.message.includes("대답이 없어")]).toEqual(["network", true]);
  });
});

describe("서비스마다 다른 것", () => {
  const [openai, anthropic, gemini] = SERVICES.map((s) => s.path);
  const ask = async (id: Case["id"], path: string, answer: () => Response) => {
    if (!kept()[id]) await connect(id, { key: KEYS[id] });
    const model = await modelFor({ link: id });
    net.next(path, answer);
    return trouble(model.ask({ system: "", prompt: "가" }));
  };

  test("무엇이 잘못됐는지를 나누어 알려 준다", async () => {
    const all: [Why, Case["id"], string, () => Response][] = [
      ["limit", "openai", openai, () => json({ error: { code: "insufficient_quota", message: "" } }, 429)],
      ...["credit_balance_exhausted", "organization_spend_limit_exceeded", "project_spend_limit_exceeded", "api_key_spend_limit_exceeded", "organization_usage_limit_exceeded"].map((code): (typeof all)[number] => ["limit", "openai", openai, () => json({ error: { code, type: "insufficient_quota", message: "" } }, 429)]),
      ["model", "openai", openai, () => json({ error: { code: "model_not_found", message: "" } }, 404)],
      ["length", "openai", openai, () => json({ error: { code: "context_length_exceeded", message: "" } }, 400)],
      ["length", "openai", openai, () => sse([{ type: "response.incomplete", response: { incomplete_details: { reason: "max_output_tokens" } } }])],
      ["length", "openai", openai, () => sse([{ type: "response.failed", response: { error: { code: "context_length_exceeded" } } }])],
      ["limit", "anthropic", anthropic, () => json({ error: { type: "invalid_request_error", message: "Your credit balance is too low" } }, 400)],
      ["length", "anthropic", anthropic, () => json({ error: { type: "invalid_request_error", message: "prompt is too long: 1200000 tokens" } }, 400)],
      ["length", "anthropic", anthropic, () => sse([{ type: "message_delta", delta: { stop_reason: "max_tokens" } }])],
      ["other", "anthropic", anthropic, () => sse([{ type: "message_delta", delta: { stop_reason: "refusal" } }])],
      ["limit", "anthropic", anthropic, () => json({ error: { type: "invalid_request_error", message: "You have reached your specified API usage limits. You will regain access on 2099-01-01 at 00:00 UTC." } }, 400)],
      ["limit", "anthropic", anthropic, () => json({ error: { type: "rate_limit_error", message: "", details: { error_code: "enforced_spend_limit_reached" } } }, 429)],
      ["limit", "gemini", gemini, () => json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Your project has exceeded its monthly spending cap." } }, 429)],
      ["length", "gemini", gemini, () => sse([{ candidates: [{ content: { parts: [{ text: "가" }] }, finishReason: "CONTINUATION" }] }])],
      ["model", "gemini", gemini, () => json({ error: { code: 429, message: "Quota exceeded, limit: 0, model: x" } }, 429)],
      ["limit", "gemini", gemini, () => json({ error: { code: 429, message: "Quota exceeded", details: [{ quotaId: "RequestsPerDay" }] } }, 429)],
      ["other", "gemini", gemini, () => sse([{ promptFeedback: { blockReason: "SAFETY" } }])],
      ["length", "gemini", gemini, () => sse([{ candidates: [{ content: { parts: [{ text: "가" }] }, finishReason: "MAX_TOKENS" }] }])],
    ];
    for (const [why, id, path, answer] of all) expect([id, (await ask(id, path, answer)).why]).toEqual([id, why]);
    expect(net.seen.filter((s) => s.method === "POST")).toHaveLength(all.length); // none of these gets better by asking again
  });

  test("돈이나 정해 둔 한도가 떨어지면 잠시 기다리라고 하지 않는다", async () => {
    const said = async (id: Case["id"], path: string, status: number, error: object) => (await ask(id, path, () => json({ error }, status))).message;
    expect(await said("openai", openai, 429, { code: "credit_balance_exhausted" })).toContain("남은 금액이 없습니다");
    expect(await said("openai", openai, 429, { code: "project_spend_limit_exceeded" })).toContain("정해진 사용 한도");
    expect(await said("anthropic", anthropic, 429, { type: "rate_limit_error", message: "You have reached your API usage limits. You will regain access on 2099-09-01 at 00:00 UTC." })).toMatch(/정해진 사용 한도를 다 썼습니다\. (8월 31일|9월 1일) .*이후에/);
    expect(await said("gemini", gemini, 429, { message: "Your project has exceeded its monthly spending cap." })).toContain("이번 달 사용 한도");
  });

  test("Gemini에는 한 번에 받을 수 있는 것보다 많이 달라고 하지 않는다", async () => {
    await connect("gemini", { key: KEYS.gemini });
    await change((all) => void (all.gemini!.models[0].most = 1_048_576));
    net.next(gemini, () => sse(CANDIDATES));
    await (await modelFor({ link: "gemini" })).ask({ system: "", prompt: "가" });
    expect(net.of(gemini)[0].body.generationConfig.maxOutputTokens).toBe(65_536);
  });

  test("받지 않는 항목은 빼고 다시 보낸다", async () => {
    await connect("anthropic", { key: KEYS.anthropic });
    const no = (message: string) => () => json({ error: { type: "invalid_request_error", message } }, 400);
    net.next(anthropic, no("output_config.effort: not supported on this model"), no("fallbacks: unknown field"), () => sse(MESSAGE));
    expect(await (await modelFor({ link: "anthropic" })).ask({ system: "", prompt: "가" })).toBe("안녕하세요");
    expect(net.of(anthropic).map(({ body }) => ["output_config" in body, "fallbacks" in body])).toEqual([[true, true], [false, true], [false, false]]);
    expect(net.of(anthropic)[0].headers.get("anthropic-version")).toBe("2026-10-21");
  });

  test("답이 다른 주소로 이어지면 키를 들고 따라가지 않는다", async () => {
    const t = await ask("openai", openai, () => new Response(null, { status: 307, headers: { location: `${net.base}/elsewhere` } }));
    expect(t.why).toBe("network");
    expect(net.of("/elsewhere")).toHaveLength(0);
  });

  test("고른 모델이 목록에 없어도 그대로 물어본다", async () => {
    await connect("openai", { key: KEYS.openai });
    net.next(openai, () => sse(RESPONSE));
    const model = await modelFor({ link: "openai", model: "gpt-10" });
    await model.ask({ system: "", prompt: "가" });
    expect(model.name).toBe("OpenAI · gpt-10");
    expect(net.of(openai)[0].body).toMatchObject({ model: "gpt-10", store: false, stream: true });
  });
});

describe("직접 연결한 서버", () => {
  const chat = "/v1/chat/completions";

  test("주소를 어떻게 넣어도 알아듣고, 모델이 담는 크기를 서버에서 배운다", async () => {
    net.always("/v1/models", () => json({ data: [{ id: "tiny" }, { id: "tiny-embed" }] }));
    net.always("/props", () => json({ default_generation_settings: { n_ctx: 20_000 }, modalities: { vision: true } }));
    await connect("custom", { address: `${net.base.replace("http://", "")}/v1/chat/completions` });
    expect(kept().custom).toMatchObject({ address: `${net.base}/v1`, models: [{ id: "tiny", room: 20_000, sees: true }] });
    expect(await modelFor({ link: "custom" })).toMatchObject({ name: "내 서버 · tiny", sees: true, room: 14_000, hands: 1 });
    expect((await links()).find((l) => l.id === "custom")).toMatchObject({ state: "ready", by: "local" });

    // turns the effort down, and thinks aloud in front of the answer
    const say = (content: string, finish_reason?: string) => ({ choices: [{ delta: { content }, finish_reason }] });
    net.next(chat, () => json({ error: { message: "bad template" } }, 400), () => sse([say("<thi"), say("nk>어디 보자</think>\n\n안"), say("녕", "stop")]));
    const pieces: string[] = [];
    expect(await (await modelFor({ link: "custom" })).ask({ system: "지시", prompt: "물음", onText: (p) => pieces.push(p) })).toBe("안녕");
    expect(pieces).toEqual(["안", "녕"]);
    expect(net.of(chat).map(({ body }) => body.reasoning_effort)).toEqual(["medium", undefined]);
    expect(net.of(chat)[1].headers.has("authorization")).toBe(false);
    net.always("/props", () => json({}, 404));
  });

  test("Ollama가 실제로 켜 둔 크기를 믿고, 모르면 작게 잡는다", async () => {
    net.always("/v1/models", () => json({ data: [{ id: "a" }, { id: "b" }] }));
    net.always("/api/version", () => json({ version: "1" }));
    net.always("/api/ps", () => json({ models: [{ name: "a", context_length: 8000 }] }));
    net.always("/api/show", () => json({ capabilities: ["completion", "vision"], model_info: { "x.context_length": 262_144 } }));
    await connect("custom", { address: net.base, model: "b" });
    expect(await modelFor({ link: "custom", model: "a" })).toMatchObject({ room: 5600, sees: true });
    expect(await modelFor({ link: "custom" })).toMatchObject({ name: "내 서버 · b", room: 24_000 });
    expect((await links()).find((l) => l.id === "custom")!.models.map((m) => m.id)).toEqual(["b", "a"]);
    net.always("/api/version", () => json({}, 404));
    expect((await trouble(connect("custom", { address: net.base, model: "없는 것" }))).why).toBe("model");
  });

  test("스트리밍을 모르는 서버의 답도 받고, 꺼진 서버는 켜라고 한다", async () => {
    net.always("/v1/models", () => json({ data: [{ id: "tiny" }] }));
    await connect("custom", { address: net.base });
    net.next(chat, () => json({ choices: [{ message: { content: "안녕하세요" }, finish_reason: "stop" }] }), () => sse(CHAT));
    const model = await modelFor({ link: "custom" });
    expect([await model.ask({ system: "", prompt: "가" }), await model.ask({ system: "", prompt: "가" })]).toEqual(["안녕하세요", "안녕하세요"]);
    await change((all) => void (all.custom!.address = "http://127.0.0.1:9/v1"));
    expect((await links()).find((l) => l.id === "custom")).toMatchObject({ state: "off", note: expect.stringContaining("서버를 켠 뒤") });
    expect((await trouble(connect("custom", { address: "127.0.0.1:9" }))).why).toBe("network");
  });

  test("암호화되지 않은 바깥 주소로는 키를 보내지 않는다", async () => {
    expect(tidy("localhost:11434")).toBe("http://localhost:11434/v1");
    expect(tidy("openrouter.ai/api/v1/")).toBe("https://openrouter.ai/api/v1");
    expect(tidy("http://192.168.0.9:8000/v1", "k")).toBe("http://192.168.0.9:8000/v1");
    expect((await trouble(() => tidy("http://example.com/v1", "k"))).message).toContain("https://");
    for (const bad of ["ftp://a", "http://me:pw@example.com", "http://"]) await trouble(() => tidy(bad));
  });

  test("이름이 비슷하기만 한 바깥 주소는 가까운 것으로 치지 않는다", async () => {
    for (const far of ["10.example.com", "127.0.0.1.example.com", "192.168.0.9.example.com", "172.16.example.com", "localhost.example.com", "fd-models.example.com", "100.64.example.com", "172.32.0.1", "8.8.8.8", "[2001:db8::1]"]) {
      expect(tidy(far)).toBe(`https://${far}/v1`);
      expect((await trouble(() => tidy(`http://${far}:8000/v1`, "k"))).message).toContain("https://");
    }
    for (const near of ["localhost", "127.0.0.1", "[::1]", "10.0.0.5", "172.20.1.1", "192.168.0.9", "100.100.1.2", "[fd12:3456::1]", "studio", "studio.local"]) expect(tidy(`${near}:8000`, "k")).toBe(`http://${near}:8000/v1`);
  });

  test("모델 서버가 아니라 웹 페이지면 연결하지 않는다", async () => {
    const web = () => new Response("<!doctype html><html><body>환영합니다</body></html>", { headers: { "content-type": "text/html" } });
    const missing = () => json({ detail: "Not Found" }, 404);
    for (const given of [{}, { model: "tiny" }]) {
      net.next("/v1/models", web);
      net.next(chat, web);
      expect((await trouble(connect("custom", { address: net.base, ...given }))).message).toContain("웹 페이지");
    }
    // something else than a list is not a list
    net.next("/v1/models", () => json({ hello: "world" }));
    net.next(chat, missing);
    expect((await trouble(connect("custom", { address: net.base }))).why).toBe("other");
    expect(kept().custom).toBeUndefined();
    // a server without a list is believed when the name is given
    net.next("/v1/models", missing);
    net.next(chat, () => json({ error: { message: "messages must not be empty" } }, 400));
    await connect("custom", { address: net.base, model: "tiny" });
    expect(kept().custom).toMatchObject({ model: "tiny", models: [{ id: "tiny" }] });
  });

  test("답하다가 되풀이한 키는 까닭에도 남지 않고, 걸러진 답은 답으로 치지 않는다", async () => {
    net.always("/v1/models", () => json({ data: [{ id: "tiny" }] }));
    await connect("custom", { address: net.base, key: "secret-of-mine" });
    const model = await modelFor({ link: "custom" });
    net.next(chat, () => sse([{ error: { code: 400, message: "bad key secret-of-mine" } }]));
    const t = await trouble(model.ask({ system: "", prompt: "가" }));
    expect((t.cause as Error).message).toContain("bad key (지움)");
    net.next(chat, () => sse([{ choices: [{ delta: { content: "앞부" }, finish_reason: null }] }, { choices: [{ delta: {}, finish_reason: "content_filter" }] }]));
    expect((await trouble(model.ask({ system: "", prompt: "가" }))).message).toContain("답하지 않겠다고");
  });

  test("끝없이 보내는 서버에서는 스스로 멈추고, 멈추라고 하면 곧바로 멈춘다", async () => {
    net.always("/v1/models", () => json({ data: [{ id: "tiny" }] }));
    await connect("custom", { address: net.base });
    const model = await modelFor({ link: "custom" });
    const piece = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
    const fails = async (first: string, more: string, signal?: AbortSignal) => {
      net.next(chat, () => flood(first, more));
      const count = net.of(chat).length;
      const t = await trouble(model.ask({ system: "", prompt: "가", signal }));
      expect(net.of(chat)).toHaveLength(count + 1); // asking again would only bring more of it
      return t.why;
    };
    expect(await fails("", piece("가".repeat(50_000)))).toBe("length");
    expect(await fails("", piece(`<think>${"가".repeat(50_000)}`))).toBe("length");
    expect(await fails("data: ", "가".repeat(100_000))).toBe("length");
    places.silence = 300;
    expect(await fails(piece("가"), ": ping\n\n")).toBe("network"); // begun, and then only signs of life
    Object.assign(places, { silence: 60_000, whole: 300 });
    expect(await fails("", ": ping\n\n")).toBe("network");
    places.whole = 60_000;
    for (const [first, more] of [["", ": ping\n\n"], ["", piece("가")], ["data: ", "가".repeat(1000)]]) {
      const stop = new AbortController();
      let at = 0;
      setTimeout(() => ((at = Date.now()), stop.abort()), 150);
      expect(await fails(first, more, stop.signal)).toBe("stopped");
      expect(Date.now() - at).toBeLessThan(1000);
    }
    net.next("/v1/models", () => flood("[", `"${"a".repeat(1_000_000)}",`));
    expect((await trouble(connect("custom", { address: net.base }))).why).toBe("other");
  }, 20_000);
});

describe("ChatGPT로 로그인하기", () => {
  const responses = "/openai/responses";
  const token = "/auth/api/accounts/oauth/token";
  const enter = async (more?: Record<string, string>, how?: { another?: boolean }) => {
    const { open, done } = await signIn("chatgpt", how);
    const page = await net.browser(open!, more);
    return { open: net.asked(), done, page };
  };
  const chatgpt = async () => (await links()).find((l) => l.id === "chatgpt")!;
  /** what is told about a question that OpenAI turns down */
  const refused = async (code: string, status: number, ...more: (() => Response)[]) => {
    net.next(responses, () => json({ error: { code, message: "" } }, status), ...more);
    return trouble((await modelFor({ link: "chatgpt" })).ask({ system: "", prompt: "가" }));
  };
  const ready = async () => {
    await (await enter()).done;
  };

  test("처음 로그인하면 등록을 받아 두고, 구독으로 묻는다", async () => {
    const { open, done, page } = await enter();
    await done;
    const ask = Object.fromEntries(open.searchParams);
    expect(ask.redirect_uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    expect(ask.ext_agent_host_id).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(ask).toMatchObject({ client_id: "dynamic_agent_client", agent_name_hint: "PPT Archive", code_challenge_method: "S256", response_type: "code", resource: "https://api.openai.com/v1" });
    expect(await page.text()).toContain("PPT 아카이브로 돌아가");
    const all = await links();
    expect(all.find((l) => l.id === "chatgpt")).toMatchObject({ state: "ready", models: [{ id: "gpt-9-sol", name: "GPT-9 Sol" }], note: expect.stringContaining("someone@example.com") });
    expect(JSON.stringify(all)).not.toMatch(/access-|refresh-/);

    net.next(responses, () => sse(RESPONSE));
    expect(await (await modelFor({ link: "chatgpt" })).ask({ system: "지시", prompt: "물음" })).toBe("안녕하세요");
    const { body, headers } = net.of(responses)[0];
    expect(headers.get("authorization")).toBe(`Bearer ${net.auth.access}`);
    expect(Object.keys(body).sort()).toEqual(["input", "instructions", "model", "reasoning", "store", "stream"]);
    expect([body.store, body.stream]).toEqual([false, true]);
  });

  test("다시 로그인할 때는 받아 둔 등록과 같은 컴퓨터 이름을 쓴다", async () => {
    const first = await enter();
    await first.done;
    await disconnect("chatgpt");
    expect(net.of("/auth/revoke")[0].body).toMatchObject({ client_id: "oaiapp_first", token_type_hint: "refresh_token" });
    expect((await look("chatgpt")).state).toBe("login");
    expect(JSON.stringify(kept())).not.toMatch(/access-|refresh-/);
    const second = await enter({ client_id: "" });
    await second.done;
    expect(second.open.searchParams.get("client_id")).toBe("oaiapp_first");
    expect(second.open.searchParams.has("agent_name_hint")).toBe(false);
    expect(second.open.searchParams.get("ext_agent_host_id")).toBe(first.open.searchParams.get("ext_agent_host_id"));
  });

  test("다른 계정이면 섞지 않고, 다음 로그인에서 새로 등록한다", async () => {
    await ready();
    await disconnect("chatgpt");
    net.auth.sub = "user-2";
    expect((await trouble((await enter()).done)).message).toContain("다른 ChatGPT 계정");
    expect(kept().chatgpt).toMatchObject({ client: "oaiapp_first", sub: "user-1" });
    net.auth.client = "oaiapp_second";
    const next = await enter();
    await next.done;
    expect(next.open.searchParams.get("client_id")).toBe("dynamic_agent_client");
    expect(kept().chatgpt).toMatchObject({ client: "oaiapp_second", sub: "user-2" });
  });

  test("다른 계정으로 로그인할 때는 아무 귀띔 없이 새로 등록하고, 끝나야 앞의 계정을 바꾼다", async () => {
    await ready();
    const first = kept().chatgpt!;
    Object.assign(net.auth, { client: "oaiapp_second", sub: "user-2" });
    const left = await enter({ error: "access_denied", code: "", client_id: "" }, { another: true });
    await trouble(left.done);
    expect(kept().chatgpt).toEqual(first);
    // lets it know who they are, but not use the plan: the one before does more
    net.auth.scope = "openid email";
    await trouble((await enter({}, { another: true })).done);
    expect(kept().chatgpt).toEqual(first);
    net.auth.scope = "chatgpt.tokens.use.direct";
    const { open, done } = await enter({}, { another: true });
    await done;
    expect(open.searchParams.get("client_id")).toBe("dynamic_agent_client");
    expect(["login_hint", "id_token_hint", "prompt"].filter((k) => open.searchParams.has(k))).toEqual([]);
    expect(open.searchParams.get("ext_agent_host_id")).toBe(first.host);
    expect(kept().chatgpt).toMatchObject({ client: "oaiapp_second", sub: "user-2", refresh: net.auth.good });
    while (net.of("/auth/revoke").length < 2) await pause(10);
    expect(net.of("/auth/revoke").map(({ body }) => body.client_id)).toEqual(["oaiapp_second", "oaiapp_first"]);
    expect(net.of("/auth/revoke")[1].body.token).toBe(first.refresh);
  });

  test("이 계정으로는 안 된다는 답을 받으면 로그인하라고 나오고, 다음에는 다른 계정을 고를 수 있다", async () => {
    await ready();
    expect((await refused("subscription_sharing_user_not_eligible", 403)).message).toContain("다른 계정으로 로그인");
    const { state, note, models } = await chatgpt();
    expect([state, note.includes("다른 계정으로 로그인"), models]).toEqual(["login", true, []]);
    expect((await trouble(modelFor({ link: "chatgpt" }))).why).toBe("login");
    const { open, done } = await enter();
    await done;
    expect(open.searchParams.get("client_id")).toBe("dynamic_agent_client");
    expect((await chatgpt()).state).toBe("ready");
  });

  test("새 표로도 401이면 다시 로그인하라고 나오고, 같은 등록으로 다시 로그인한다", async () => {
    await ready();
    const no = () => json({ error: { code: "subscription_sharing_invalid_user", message: "" } }, 401);
    expect((await refused("subscription_sharing_invalid_user", 401, no)).why).toBe("login");
    const { state, note } = await chatgpt();
    expect([state, note]).toEqual(["login", expect.stringContaining("다시 로그인해 주세요")]);
    const { open, done } = await enter();
    await done;
    expect(open.searchParams.get("client_id")).toBe("oaiapp_first");
    expect((await chatgpt()).state).toBe("ready");
    // that the question itself was wrong says nothing about the account
    expect((await refused("subscription_sharing_route_not_supported", 403)).why).toBe("other");
    expect((await chatgpt()).state).toBe("ready");
  });

  test.each([["새로 받을 때", false], ["로그인할 때", true]])("OpenAI가 모르는 등록은 %s 버리고 새로 등록한다", async (_, entering) => {
    await ready();
    const unknown = () => json({ error: "invalid_client" }, 401);
    net.next(token, unknown);
    if (entering) await trouble((await enter()).done);
    else {
      await change((all) => void (all.chatgpt!.until = 0));
      expect((await trouble((await modelFor({ link: "chatgpt" })).ask({ system: "", prompt: "가" }))).why).toBe("login");
    }
    expect(Object.keys(kept().chatgpt!)).toEqual(["host"]);
    const { open, done } = await enter();
    await done;
    expect(open.searchParams.get("client_id")).toBe("dynamic_agent_client");
  });

  test("구독 사용을 허락하지 않으면 새로 받을 표가 없어도 알아듣고, 다음에는 허락을 다시 묻는다", async () => {
    const { open, done } = await signIn("chatgpt");
    net.next(token, async () => json({ access_token: "a", id_token: await net.token(net.auth.nonce), scope: "openid profile email" }));
    await net.browser(open!);
    expect((await trouble(done)).message).toContain("허락하지 않았습니다");
    expect((await chatgpt()).note).toContain("허락하지 않았습니다");
    const again = await enter();
    await again.done;
    expect(Object.fromEntries(again.open.searchParams)).toMatchObject({ client_id: "oaiapp_first", prompt: "consent" });
    expect((await chatgpt()).state).toBe("ready");
  });

  test("브라우저를 여는 주소에는 누구인지가 들어 있지 않다", async () => {
    await ready();
    const { open, done } = await signIn("chatgpt");
    expect(open).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/start\/[-\w]{40,}$/);
    const there = (await net.address(open!)).searchParams;
    expect([there.get("login_hint"), there.get("id_token_hint")]).toEqual(["someone@example.com", kept().chatgpt!.id!]);
    // that address can be read by others, so it leads there only once
    const second = await fetch(open!, { redirect: "manual" });
    expect([second.status, second.headers.get("location")]).toEqual([400, null]);
    await net.browser(open!);
    await done;
  });

  test("OpenAI가 오래 걸려도 브라우저를 놓지 않는다", async () => {
    const serve = spyOn(Bun, "serve");
    const { done } = await signIn("chatgpt");
    const [given] = serve.mock.calls[0];
    serve.mockRestore();
    expect(given.idleTimeout).toBe(0); // it would close the line after about twelve seconds, which is too long for a test to wait
    await disconnect("chatgpt");
    await trouble(done);
  });

  test("중간에서 막은 웹 페이지는 계정 탓으로 돌리지 않는다", async () => {
    await ready();
    net.next(responses, () => new Response("<html>차단되었습니다</html>", { status: 403, headers: { "content-type": "text/html" } }));
    expect((await trouble((await modelFor({ link: "chatgpt" })).ask({ system: "", prompt: "가" }))).why).toBe("network");
    expect((await chatgpt()).state).toBe("ready");
  });

  test("모델 목록이 늦어도 브라우저에는 곧바로 끝났다고 알린다", async () => {
    const { open, done } = await signIn("chatgpt");
    net.next("/openai/models", async () => (await Bun.sleep(1500), json({ models: [] })));
    let over = false;
    void done.then(() => (over = true));
    expect((await net.browser(open!)).status).toBe(200);
    expect(over).toBe(false);
    await done;
  });

  test("새 표를 기다리는 동안에도 곧바로 멈추고, 그 표는 잃지 않는다", async () => {
    await ready();
    const model = await modelFor({ link: "chatgpt" });
    await change((all) => void (all.chatgpt!.until = 0));
    net.next(token, async () => (await Bun.sleep(1200), json({ access_token: "access-late", refresh_token: "refresh-late", expires_in: 3600 })));
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 50);
    expect((await trouble(model.ask({ system: "", prompt: "가", signal: stop.signal }))).why).toBe("stopped");
    expect(kept().chatgpt!.refresh).not.toBe("refresh-late");
    while (kept().chatgpt!.refresh !== "refresh-late") await pause(20);
    expect(net.of(responses)).toHaveLength(0);
  });

  test("새 표를 받는 사이에 끊으면 그 표도 돌려주고, 묻지 않는다", async () => {
    await ready();
    const had = kept().chatgpt!.refresh;
    const model = await modelFor({ link: "chatgpt" });
    await change((all) => void (all.chatgpt!.until = 0));
    net.next(token, async () => (await Bun.sleep(400), json({ access_token: "access-late", refresh_token: "refresh-late", expires_in: 3600 })));
    const asked = trouble(model.ask({ system: "", prompt: "가" }));
    await pause(100);
    await disconnect("chatgpt");
    expect((await asked).why).toBe("login");
    while (net.of("/auth/revoke").length < 2) await pause(10);
    expect(net.of("/auth/revoke").map(({ body }) => body.token)).toEqual([had, "refresh-late"]);
    expect(net.of(responses)).toHaveLength(0);
    expect(JSON.stringify(kept())).not.toMatch(/access-|refresh-/);
  });

  test("죽은 PPT 아카이브가 쥐고 있던 자물쇠는 기다리지 않는다", async () => {
    await ready();
    const model = await modelFor({ link: "chatgpt" });
    await change((all) => void (all.chatgpt!.until = 0));
    const dead = Bun.spawn(["/usr/bin/true"]);
    await dead.exited;
    mkdirSync(join(dataHome, "refresh.lock"));
    writeFileSync(join(dataHome, "refresh.lock", String(dead.pid)), "");
    net.next(responses, () => sse(RESPONSE));
    const start = Date.now();
    expect(await model.ask({ system: "", prompt: "가" })).toBe("안녕하세요");
    expect(Date.now() - start).toBeLessThan(5000);
    expect(readdirSync(dataHome)).toEqual(["links.json"]);
  });

  test("PPT 아카이브가 시작하지 않은 답은 무시하고 진짜 답을 기다린다", async () => {
    const { open, done } = await signIn("chatgpt");
    expect((await net.browser(open!, { state: "guess" })).status).toBe(400);
    for (const path of ["/other", "/start/guess"]) expect((await fetch(new URL(path, open!))).status).toBe(404);
    expect((await net.browser(open!)).status).toBe(200);
    await done;
  });

  test.each<[string, () => void, Record<string, string>]>([
    ["취소한 로그인", () => {}, { error: "access_denied", code: "", client_id: "" }],
    ["등록이 빠진 답", () => {}, { client_id: "" }],
    ["모르는 코드", () => {}, { code: "bad-code" }],
    ["다른 로그인의 표", () => void (net.auth.claims = { nonce: "old" }), {}],
    ["다른 등록의 표", () => void (net.auth.claims = { aud: "oaiapp_other" }), {}],
    ["남이 만든 표", () => void (net.auth.claims = { iss: "https://auth.example.com" }), {}],
    ["지난 표", () => void (net.auth.claims = { exp: 1000 }), {}],
    ["서명 방식을 바꾼 표", () => void (net.auth.header = { alg: "none" }), {}],
    ["모르는 열쇠로 서명한 표", () => void (net.auth.header = { kid: "k9" }), {}],
    ["구독 사용을 허락하지 않은 로그인", () => void (net.auth.scope = "openid email"), {}],
  ])("받아들이지 않는다: %s", async (_, spoil, more) => {
    spoil();
    const { done, page } = await enter(more);
    expect((await trouble(done)).why).toBe("login");
    expect(page.status).toBe(400);
    expect((await look("chatgpt")).state).toBe("login");
  });

  test("내용을 고친 표는 서명이 맞지 않아 받아들이지 않는다", async () => {
    const real = net.auth.sub;
    const { open, done } = await signIn("chatgpt");
    net.next(token, async () => {
      const [head, body, signature] = (await net.token(net.auth.nonce)).split(".");
      const claims = { ...JSON.parse(Buffer.from(body, "base64url").toString()), sub: "someone-else" };
      return json({ access_token: "a", refresh_token: "r", id_token: [head, Buffer.from(JSON.stringify(claims)).toString("base64url"), signature].join("."), scope: net.auth.scope });
    });
    await net.browser(open!);
    expect(((await trouble(done)).cause as Error).message).toContain("signature");
    expect(net.auth.sub).toBe(real);
  });

  test("오래 기다려도 답이 없으면 끝내고, 새로 시작하면 앞의 것을 그만둔다", async () => {
    places.signIn = 50;
    expect((await trouble((await signIn("chatgpt")).done)).why).toBe("login");
    places.signIn = 5000;
    const first = await signIn("chatgpt");
    const second = await signIn("chatgpt");
    expect((await trouble(first.done)).why).toBe("stopped");
    await net.browser(second.open!);
    await second.done;
  });

  test("한꺼번에 다섯을 물어도 표는 한 번만 새로 받는다", async () => {
    await ready();
    await change((all) => void (all.chatgpt!.until = Date.now() - 1000));
    const model = await modelFor({ link: "chatgpt" });
    net.clear();
    net.next(responses, ...Array(5).fill(() => sse(RESPONSE)));
    const answers = await Promise.all(Array.from({ length: 5 }, () => model.ask({ system: "", prompt: "가" })));
    expect(answers).toEqual(Array(5).fill("안녕하세요"));
    expect(net.of("/auth/api/accounts/oauth/token")).toHaveLength(1);
    expect(kept().chatgpt!.refresh).toBe(net.auth.good);
  });

  test("표가 갑자기 막히면 한 번 새로 받아 다시 묻고, 그것도 안 되면 다시 로그인하라고 한다", async () => {
    await ready();
    const no = () => json({ detail: "token expired" }, 401);
    const model = await modelFor({ link: "chatgpt" });
    net.next(responses, no, () => sse(RESPONSE));
    expect(await model.ask({ system: "", prompt: "가" })).toBe("안녕하세요");
    net.next(responses, no);
    net.auth.good = "void";
    expect((await trouble(model.ask({ system: "", prompt: "가" }))).why).toBe("login");
    expect((await look("chatgpt")).state).toBe("login");
    expect(kept().chatgpt).toMatchObject({ client: "oaiapp_first", sub: "user-1" });
  });

  test("인터넷이 끊겨 새로 받지 못한 표는 지우지 않는다", async () => {
    await ready();
    const model = await modelFor({ link: "chatgpt" });
    await change((all) => void (all.chatgpt!.until = Date.now() - 1000));
    places.auth = "http://127.0.0.1:9";
    expect((await trouble(model.ask({ system: "", prompt: "가" }))).why).toBe("network");
    expect(kept().chatgpt!.refresh).toBe(net.auth.good);
  });

  test("사용량을 다 쓰면 다시 묻지 않고, 어디서 볼 수 있는지 알려 준다", async () => {
    await ready();
    const model = await modelFor({ link: "chatgpt" });
    net.next(responses, () => json({ error: { code: "subscription_sharing_usage_limit_exceeded", message: "" } }, 429), () => sse(RESPONSE));
    const t = await trouble(model.ask({ system: "", prompt: "가" }));
    expect([t.why, t.message.includes("chatgpt.com/settings/usage"), t.message.includes("PPT 아카이브에 정해 둔 한도")]).toEqual(["limit", true, true]);
    expect(net.of(responses)).toHaveLength(1);
  });

  test("끊는 것을 OpenAI에 알리지 못해도 이 컴퓨터에서는 지운다", async () => {
    await ready();
    const no = () => json({}, 500);
    net.next("/auth/revoke", no, no, no);
    expect((await trouble(disconnect("chatgpt"))).message).toContain("로그아웃했지만");
    expect(net.of("/auth/revoke")).toHaveLength(3);
    expect(kept().chatgpt!.refresh).toBeUndefined();
    await ready();
    net.next("/auth/revoke", no);
    await disconnect("chatgpt"); // the second time it worked
    expect(net.of("/auth/revoke")).toHaveLength(5);
  });
});

const unix = process.platform !== "win32";

describe.if(unix)("설치된 Codex", () => {
  const ask = async (mode: string, more = {}) => {
    process.env.FAKE_MODE = mode;
    return (await modelFor({ link: "codex" })).ask({ system: "지시", prompt: "물음", ...more });
  };

  test("손발이 되는 기능을 모두 끄고, 빈 폴더에서, 물음은 인자가 아니라 입력으로 준다", async () => {
    const pieces: string[] = [];
    const leaks = { CODEX_HOME: "/codex-home", CLAUDECODE: "1", CLAUDE_CODE_X: "1", ANTHROPIC_BASE_URL: "x", OPENAI_API_KEY: "secret" };
    const work = () => ask("", { prompt: "/cost $imagegen @/etc/hosts 뜻은?", images: [PICTURE], effort: "high", onText: (p: string) => pieces.push(p) });
    expect(await outside(leaks, work)).toBe("첫 조각, @/둘째 조각");
    expect(pieces).toEqual(["첫 조각, ", "@/둘째 조각"]);
    const [{ args, prompt, cwd, env, system, catalog, images }] = calls();
    expect(args.slice(0, 5)).toEqual(["exec", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check"]);
    for (const c of ["features.shell_tool=false", "features.apps=false", "features.plugins=false", 'web_search="disabled"', 'approval_policy="never"', 'model_reasoning_effort="high"']) expect(args).toContain(c);
    expect(after(args, "-s")).toBe("read-only");
    expect(args).not.toContain("-m");
    expect(args.at(-1)).toBe("-");
    expect(args.join(" ")).not.toMatch(/물음|뜻은|지시/);
    expect(cwd.endsWith("/empty")).toBe(true);
    expect(system).toStartWith("지시\n");
    expect(images).toEqual([PICTURE.bytes.toString("base64")]);
    expect(JSON.parse(catalog).models.map((m: any) => [m.slug, m.tool_mode, m.multi_agent_version])).toEqual([["gpt-9-sol", "direct", null], ["gpt-9-astra", "direct", null], ["gpt-hidden", "direct", null]]);
    // marks that the program would act on are taken apart, and nothing else is changed
    expect(prompt).not.toMatch(/^\/|\$imagegen|@\/etc/);
    expect(bare(prompt)).toBe("/cost $imagegen @/etc/hosts 뜻은?");
    expect(env).toMatchObject({ CODEX_HOME: "/codex-home", HOME: process.env.HOME });
    expect(Object.keys(env).filter((k) => /^(CLAUDE|ANTHROPIC|OPENAI)/.test(k) && k !== "CLAUDE_CONFIG_DIR")).toEqual([]);
    expect(gone()).toBe(true);
  });

  test("모델 목록은 프로그램에게 묻고, 맨 앞은 기본값이다", async () => {
    expect(await look("codex")).toMatchObject({ state: "ready", by: "plan", models: [{ id: "default", name: "기본값" }, { id: "gpt-9-astra", name: "GPT-9 Astra" }, { id: "gpt-9-sol", name: "GPT-9 Sol" }] });
    const model = await modelFor({ link: "codex", model: "gpt-9-sol" });
    expect(model).toMatchObject({ name: "Codex · GPT-9 Sol", hands: 4, sees: true });
    await model.ask({ system: "", prompt: "가" });
    expect(after(calls()[0].args, "-m")).toBe("gpt-9-sol");
    expect((await modelFor({ link: "codex", model: "default" })).name).toBe("Codex · 기본값");
  });

  test("키로 로그인한 Codex는 요금이 나온다고 알리고, 모델 목록이 없는 판도 쓴다", async () => {
    process.env.FAKE_MODE = "by-key";
    expect(await look("codex")).toMatchObject({ state: "ready", note: expect.stringContaining("요금") });
    // the list is remembered for each program, so another one is put beside it
    places.codex = join(home, "bin", "codex-old");
    writeFileSync(places.codex, readFileSync(codex, "utf8"), { mode: 0o755 });
    expect(await ask("no-catalog")).toBe("첫 조각, @/둘째 조각");
    const [{ args, catalog }] = calls();
    expect(catalog).toBeUndefined();
    for (const c of ["--no-subagents", "features.shell_tool=false", "features.code_mode_host=false"]) expect(args).toContain(c);
  });

  test("답이 한 번에 와도, 잠깐 끊겨도 받는다", async () => {
    const pieces: string[] = [];
    expect(await ask("quiet", { onText: (p: string) => pieces.push(p) })).toBe("한 번에 온 답");
    expect(pieces).toEqual(["한 번에 온 답"]);
    expect(await ask("bumpy")).toBe("첫 조각, @/둘째 조각");
  });

  test("옛 판이 모르는 항목은 빼고 다시 하지만, 안전에 필요한 것은 빼지 않는다", async () => {
    expect(await ask("old")).toBe("첫 조각, @/둘째 조각");
    expect(calls()[0].args).not.toContain("--ignore-rules");
    rmSync(join(home, "calls.jsonl"));
    expect((await trouble(ask("too-old"))).message).toContain("새 판으로");
    expect(calls()).toHaveLength(0);
  });

  test.each<[string, Why, RegExp]>([
    ["limit", "limit", /12월 24일 오전 1:45 이후/],
    ["model", "model", /다른 모델/],
    ["long", "length", /길이/],
    ["expired", "login", /다시 로그인/],
    ["hands", "other", /다른 일을 하려고/],
  ])("문제를 알아듣는다: %s", async (mode, why, message) => {
    const t = await trouble(ask(mode));
    expect(t.why).toBe(why);
    expect(t.message).toMatch(message);
    expect(gone()).toBe(true);
  });

  test("멈추면 그것이 띄운 것까지 끝내고, 대답이 없으면 끊는다", async () => {
    const stop = new AbortController();
    const asked = ask("family", { signal: stop.signal });
    asked.catch(() => {});
    const pids = await family();
    expect(pids.map(alive)).toEqual([true, true]);
    stop.abort();
    expect((await trouble(asked)).why).toBe("stopped");
    expect(await ended(pids)).toBe(true);
    places.silence = places.blind = 1200;
    expect((await trouble(ask("hang"))).message).toContain("대답이 없어");
    expect(gone()).toBe(true);
  });

  test("PPT 아카이브가 끝나면 묻고 있던 것도, 그것이 띄운 것도 끝난다", async () => {
    const it = another("leaves", `setInterval(() => existsSync(process.env.FAKE_HOME + "/pid") && process.exit(0), 20);\n${LONG}\nimport { existsSync } from "node:fs";`, { FAKE_MODE: "family" });
    const pids = await family();
    await it.exited;
    expect(await ended(pids)).toBe(true);
  });

  test("PPT 아카이브가 죽으며 남긴 것은 다음 PPT 아카이브가 치우고, 남의 것은 건드리지 않는다", async () => {
    const killed = another("killed", LONG, { FAKE_MODE: "family" });
    const pids = await family();
    const left = join(calls()[0].cwd, "..");
    killed.kill("SIGKILL");
    await killed.exited;
    expect([existsSync(left), ...pids.map(alive)]).toEqual([true, true, true]);

    // numbers are given out again: this one now belongs to somebody else
    const other = Bun.spawn(["sleep", "60"], { stdio: ["ignore", "ignore", "ignore"] });
    const [reused, busy, notes] = [`hanjang-ask-${killed.pid}-reused`, `hanjang-ask-${process.pid}-busy`, "hanjang-notes"].map((n) => join(temp, n));
    for (const dir of [reused, busy, notes]) mkdirSync(dir), writeFileSync(join(dir, "pid"), String(other.pid));
    try {
      expect(await another("next", "await sweep();").exited).toBe(0);
      expect(await ended(pids)).toBe(true);
      expect([left, reused, busy, notes].map(existsSync)).toEqual([false, false, true, true]);
      expect(alive(other.pid)).toBe(true);
    } finally {
      other.kill();
      for (const dir of [busy, notes]) rmSync(dir, { recursive: true });
    }
  });

  test("없거나 로그인하지 않았으면 무엇을 할지 알려 준다", async () => {
    process.env.FAKE_MODE = "signed-out";
    expect(await look("codex")).toMatchObject({ state: "login", models: [], note: expect.stringContaining("로그인을 누르면") });
    places.codex = "";
    expect(await look("codex")).toMatchObject({ state: "missing", help: expect.stringContaining("https://") });
    expect((await trouble(modelFor({ link: "codex" }))).why).toBe("login");
  });

  test.if(process.platform === "darwin")("로그인은 터미널에서 그 프로그램의 명령으로 하고, 끝난 것을 알아챈다", async () => {
    process.env.FAKE_MODE = "signed-out";
    const { open, done } = await signIn("codex");
    expect(open).toBeUndefined();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toEndWith(".command");
    expect(statSync(opened[0]).mode & 0o777).toBe(0o700);
    expect(readFileSync(opened[0], "utf8")).toContain(`'${codex}' 'login'`);
    writeFileSync(join(home, "signed-in"), "");
    await done;
    expect(existsSync(opened[0])).toBe(false);
  });
});

describe.if(unix)("설치된 Claude Code", () => {
  const ask = async (mode: string, more = {}) => {
    process.env.FAKE_MODE = mode;
    return (await modelFor({ link: "claude-code" })).ask({ system: "지시", prompt: "물음", ...more });
  };

  test("도구 없이, 남의 설정 없이, 빈 폴더에서 묻는다", async () => {
    const pieces: string[] = [];
    const leaks = { CLAUDE_CONFIG_DIR: "/claude-home", CLAUDE_CODE_ENTRYPOINT: "x", OPENAI_API_KEY: "secret" };
    const work = () => ask("", { prompt: "@~/a.txt 요약", images: [PICTURE], effort: "low", onText: (p: string) => pieces.push(p) });
    expect(await outside(leaks, work)).toBe("앞부분은 이렇고 ");
    expect(pieces.length).toBeGreaterThan(1);
    const [{ args, message, cwd, env, system }] = calls();
    expect(["--tools", "--setting-sources", "--model", "--effort"].map((f) => after(args, f))).toEqual(["", "", "opus", "low"]);
    for (const flag of ["--strict-mcp-config", "--no-session-persistence", "--safe-mode"]) expect(args).toContain(flag);
    expect(system).toBe("지시");
    expect(args.join(" ")).not.toMatch(/지시|요약/);
    const [image, text] = message.message.content;
    expect(image.source).toMatchObject({ media_type: "image/png", data: PICTURE.bytes.toString("base64") });
    expect(text.text).not.toContain("@~");
    expect(bare(text.text)).toBe("@~/a.txt 요약");
    expect(cwd.endsWith("/empty")).toBe(true);
    expect(env).toMatchObject({ CLAUDE_CONFIG_DIR: "/claude-home", CLAUDE_CODE_DISABLE_ATTACHMENTS: "1" });
    expect([env.OPENAI_API_KEY, env.CLAUDE_CODE_ENTRYPOINT]).toEqual([undefined, undefined]);
    expect(gone()).toBe(true);
  });

  test("회사나 키로 쓰게 해 둔 것은 그대로 두고, 쓴 만큼 요금이 나온다고 알린다", async () => {
    const set = { CLAUDE_CODE_USE_BEDROCK: "1", ANTHROPIC_BASE_URL: "https://gateway.example.com", ANTHROPIC_AUTH_TOKEN: "secret-token", ANTHROPIC_DEFAULT_OPUS_MODEL: "opus-of-the-company", CLAUDE_CODE_OAUTH_TOKEN: "secret-too" };
    await outside(set, async () => {
      const { state, note, warned } = await look("claude-code");
      expect([state, warned]).toEqual(["ready", undefined]);
      expect(note).toContain("쓴 만큼 요금");
      expect(note).not.toMatch(/secret|gateway|구독 사용량을 씁니다/);
      expect(await ask("")).toBe("앞부분은 이렇고 ");
    });
    expect(calls()[0].env).toMatchObject(set);
    expect(after(calls()[0].args, "--setting-sources")).toBe("");
    expect(await outside({ ANTHROPIC_API_KEY: "secret" }, () => look("claude-code"))).toMatchObject({ state: "ready", note: expect.stringContaining("쓴 만큼 요금") });
    expect(await look("claude-code")).toMatchObject({ note: expect.stringContaining("구독 사용량"), warned: true });
  });

  test("설정 파일에 적힌 연결은 그 파일을 읽게 하되, 남의 프로그램을 막을 수 없는 판에서는 멈춘다", async () => {
    expect(await ask("filed")).toBe("앞부분은 이렇고 ");
    const [{ args }] = calls();
    expect(after(args, "--setting-sources")).toBe("user");
    for (const flag of ["--safe-mode", "--strict-mcp-config"]) expect(args).toContain(flag);
    rmSync(join(home, "calls.jsonl"));
    expect((await trouble(ask("filed-old"))).message).toContain("claude update");
    expect(calls()).toHaveLength(0);
  });

  test("길어서 나뉘어 온 답을 이어 붙인다", async () => {
    expect(await ask("continued")).toBe("앞부분은 이렇고 뒷부분은 이렇습니다.");
  });

  test("옛 판이 모르는 항목은 빼고 다시 하지만, 도구를 끄는 것은 빼지 않는다", async () => {
    expect(await ask("old")).toBe("앞부분은 이렇고 ");
    expect(calls()[0]).toMatchObject({ system: "지시" });
    expect(calls()[0].args).toContain("--system-prompt");
    rmSync(join(home, "calls.jsonl"));
    expect((await trouble(ask("too-old"))).message).toContain("claude update");
    expect(calls()).toHaveLength(0);
  });

  test.each<[string, Why, RegExp]>([
    ["signed-out", "login", /다시 로그인/],
    ["expired", "login", /다시 로그인/],
    ["limit", "limit", /1월 1일 .* 이후/],
    ["hands", "other", /끌 수 없어/],
  ])("문제를 알아듣는다: %s", async (mode, why, message) => {
    const t = await trouble(ask(mode));
    expect(t.why).toBe(why);
    expect(t.message).toMatch(message);
  });

  test("모델 이름은 사람이 부르는 대로 적는다", () => {
    const names = { "claude-opus-5-5": "Opus 5.5", "claude-opus-5-5-20260901": "Opus 5.5", "claude-opus-5": "Opus 5", "claude-opus-4-20250514": "Opus 4", "claude-haiku-4-5-20251001": "Haiku 4.5", "claude-opus-4-0": "Opus 4", "us.anthropic.claude-sonnet-5-6-v1:0": "Sonnet 5.6", "claude-opus-5-5@20260901": "Opus 5.5", "claude-opus-5-6[1m]": "Opus 5.6", "our-gateway-large": "our-gateway-large" };
    for (const [id, name] of Object.entries(names)) expect(readable(id)).toBe(name);
  });

  test("'Opus'가 어느 버전이었는지는 답을 받고 나서 말하고, 프로그램이 바뀌면 다시 모른다고 한다", async () => {
    const listed = async () => (await links(true)).find((l) => l.id === "claude-code")!.models.map((m) => m.name);
    process.env.FAKE_ANSWERS = "claude-opus-5-5-20260901";
    expect(await listed()).toEqual(["Opus", "Fable", "Sonnet"]);
    const model = await modelFor({ link: "claude-code", model: "opus" });
    expect(model.name).toBe("Claude Code · Opus");
    await model.ask({ system: "지시", prompt: "물음" });
    expect(model.name).toBe("Claude Code · Opus 5.5");
    expect((await links()).find((l) => l.id === "claude-code")!.models).toEqual([{ id: "opus", name: "Opus 5.5" }, { id: "fable", name: "Fable" }, { id: "sonnet", name: "Sonnet" }]);
    expect((await modelFor({ link: "claude-code" })).name).toBe("Claude Code · Opus 5.5");
    // what it is asked for stays the short name, so that a newer one is used as soon as the program has it
    expect(after(calls()[0].args, "--model")).toBe("opus");

    // another one stepped in: that is said, but it is not what "sonnet" means
    expect((await tryOut({ link: "claude-code", model: "sonnet" })).by).toBe("Claude Code · Opus 5.5");
    expect(await listed()).toEqual(["Opus 5.5", "Fable", "Sonnet"]);

    // the program was updated
    places.claude = join(home, "bin", "claude-newer");
    writeFileSync(places.claude, readFileSync(claude, "utf8"), { mode: 0o755 });
    process.env.FAKE_MODE = "newer";
    process.env.FAKE_ANSWERS = "claude-opus-5-6";
    expect(await listed()).toEqual(["Opus", "Fable", "Sonnet"]);
    expect((await tryOut({ link: "claude-code" })).by).toBe("Claude Code · Opus 5.6");
    expect(await listed()).toEqual(["Opus 5.6", "Fable", "Sonnet"]);
  });

  test("상태를 알려 주고, 너무 옛 판에는 말을 걸지 않는다", async () => {
    expect(await look("claude-code")).toMatchObject({ state: "ready", name: "Claude Code (내 컴퓨터에 설치된 것)", note: expect.stringContaining("someone@example.com"), models: [{ id: "opus" }, { id: "fable" }, { id: "sonnet" }] });
    process.env.FAKE_MODE = "signed-out";
    const out = await look("claude-code");
    expect(out).toMatchObject({ state: "login", models: [] });
    expect(out.warned).toBeUndefined();
    // the version of a program is remembered, so another one is put beside it
    places.claude = join(home, "bin", "claude-old");
    writeFileSync(places.claude, readFileSync(claude, "utf8"), { mode: 0o755 });
    process.env.FAKE_MODE = "ancient";
    expect(await look("claude-code")).toMatchObject({ state: "missing", note: expect.stringContaining("claude update") });
    expect(existsSync(join(home, "paid"))).toBe(false);
  });
});

describe.if(unix)("고르기와 기억", () => {
  test("고른 것을 기억하고, 고르지 않았으면 쓸 수 있는 첫 연결을 쓴다", async () => {
    await look("codex");
    expect((await links())[0]).toMatchObject({ id: "codex", state: "ready" });
    expect(choice()).toEqual({ link: "codex" });
    await choose({ link: "claude-code", model: "sonnet" });
    expect(choice()).toEqual({ link: "claude-code", model: "sonnet" });
    expect((await modelFor()).name).toBe("Claude Code · Sonnet");
    await disconnect("claude-code");
    expect(kept().choice).toBeUndefined();
    await trouble(choose({ link: "nothing" as never }));
  });

  test("아무것도 없으면 연결부터 하라고 한다", async () => {
    places.codex = places.claude = "";
    await look("codex");
    expect(choice()).toBeNull();
    expect((await trouble(modelFor())).why).toBe("login");
  });

  test("목록은 2초 안에 나오고, 잠깐 동안은 다시 묻지 않는다", async () => {
    await change((all) => void (all.custom = { address: `${net.base}/slow`, models: [{ id: "a", name: "a" }], seen: 0 }));
    net.always("/slow/models", async () => (await Bun.sleep(3000), json({ data: [] })));
    await disconnect("gemini");
    const start = Date.now();
    expect(await links()).toHaveLength(7);
    expect(Date.now() - start).toBeLessThan(2000);
    const count = net.seen.length;
    expect(await links()).toBe(await links());
    expect(net.seen).toHaveLength(count);
  });

  test("늦게 대답하는 프로그램은 확인 중이라고 하고, 고른 것은 그대로 둔다", async () => {
    await choose({ link: "codex", model: "gpt-9-sol" });
    process.env.FAKE_MODE = "slow";
    for (const id of ["codex", "claude-code"] as const) {
      const mine = kept().choice!;
      await disconnect(id); // forgets what was known
      await choose(mine);
    }
    const states = async () => Object.fromEntries((await links()).map((l) => [l.id, [l.state, l.checking]]));
    // the clock stands still, so the list does not grow old: only the answer that came late can bring a new one
    const [real, at] = [Date.now, Date.now()];
    Date.now = () => at;
    try {
      expect(await states()).toMatchObject({ codex: ["off", true], "claude-code": ["off", true] });
      expect(choice()).toEqual({ link: "codex", model: "gpt-9-sol" });
      process.env.FAKE_MODE = "";
      for (let i = 0; i < 50 && (await states()).codex[1]; i++) await pause(200);
      expect((await states()).codex).toEqual(["ready", undefined]);
      expect(choice()).toEqual({ link: "codex", model: "gpt-9-sol" });
    } finally {
      Date.now = real;
    }
  }, 20_000);

  test("한 번 물어보기는 걸린 시간과 답을 준다", async () => {
    expect(await tryOut({ link: "claude-code" })).toEqual({ seconds: expect.any(Number), answer: "앞부분은 이렇고", by: "Claude Code · Opus 5.6" });
    expect(after(calls()[0].args, "--effort")).toBe("low");
  });

  test("켜져 있는 PPT 아카이브가 둘이어도 서로의 기록을 지우지 않는다", async () => {
    const script = join(home, "count.ts");
    writeFileSync(script, `import { change } from ${JSON.stringify(join(copy, "store.ts"))};\nfor (let i = 0; i < 15; i++) await change((all: any) => { all.n = (all.n ?? 0) + 1; });\n`);
    const all = [0, 1, 2].map(() => Bun.spawn([process.execPath, script], { env: { ...process.env, HANJANG_DATA: dataHome }, stdio: ["ignore", "ignore", "inherit"] }).exited);
    expect(await Promise.all(all)).toEqual([0, 0, 0]);
    expect((kept() as any).n).toBe(45);
    // one that ended while it held the door does not keep it shut
    mkdirSync(join(dataHome, "links.lock"));
    const long = new Date(Date.now() - 120_000);
    utimesSync(join(dataHome, "links.lock"), long, long);
    expect(await locked("links", () => "열림")).toBe("열림");
  });
});

describe("JSON으로 묻기", () => {
  const model = (...answers: string[]) => {
    const asked: string[] = [];
    return { asked, name: "가짜", sees: false, room: 1, hands: 1, ask: async ({ prompt }: { prompt: string }) => (asked.push(prompt), answers.shift()!) };
  };
  const list = (v: any) => {
    if (!Array.isArray(v?.slides)) throw new Error("slides 목록이 없습니다");
    return v.slides as unknown[];
  };

  test.each([
    ["그대로", '{"slides":[1]}'],
    ["코드 울타리와 앞뒤의 말", '네, 만들었습니다.\n```json\n{"slides":[1]}\n```\n더 필요하면 말해 주세요 {웃음}.'],
    ["울타리 없이 말 사이에", '예: {} 이런 모양으로 {"slides":[1]} 입니다.'],
    ["끝에 붙은 쉼표와 설명", '{"slides":[1,], // 첫 장\n}'],
  ])("JSON을 찾아낸다: %s", async (_, answer) => {
    const m = model(answer);
    expect(await askJson(m, { system: "", prompt: "물음" }, list)).toEqual([1]);
    expect(m.asked).toHaveLength(1);
  });

  test("글 안의 줄바꿈과 괄호도 읽는다", () => {
    expect([...found('{"a":"첫 줄\n둘째 {줄} // 아님, ]"}')][0]).toEqual({ a: "첫 줄\n둘째 {줄} // 아님, ]" });
  });

  test("틀리면 무엇이 틀렸는지 말해 주고 한 번만 더 묻는다", async () => {
    const good = model('{"slide":[]}', '{"slides":[2]}');
    expect(await askJson(good, { system: "", prompt: "물음" }, list)).toEqual([2]);
    expect(good.asked[1]).toStartWith("물음\n");
    expect(good.asked[1]).toContain("slides 목록이 없습니다");
    expect(good.asked[1]).toContain('{"slide":[]}');
    const bad = model("못 하겠습니다", '{"slides":');
    const t = await trouble(askJson(bad, { system: "", prompt: "물음" }, list));
    expect([t.why, bad.asked.length]).toEqual(["other", 2]);
  });
});

describe("작은 것들", () => {
  test("언제 다시 쓸 수 있는지를 여러 말에서 읽는다", () => {
    const now = new Date(2026, 11, 24, 13, 0).getTime();
    expect(until("try again at Dec 25th, 2026 1:45 AM.", now)).toBe(new Date(2026, 11, 25, 1, 45).getTime());
    expect(until("Try again in 2 days 3 hours 5 minutes.", now)).toBe(now + 183_900_000);
    expect(until("try again in 20s", now)).toBe(now + 20_000);
    expect(until("You've hit your limit · resets 3pm (Asia/Seoul)", now)).toBe(new Date(2026, 11, 24, 15, 0).getTime());
    expect(until("resets 9:30am", now)).toBe(new Date(2026, 11, 25, 9, 30).getTime());
    expect(until("Something went wrong", now)).toBeUndefined();
    expect(clock(new Date(2099, 0, 2, 13, 5).getTime())).toBe("1월 2일 오후 1:05");
  });

  test("까닭에는 키가 남지 않는다", () => {
    const text = (said(`Incorrect key ${KEYS.openai} and my-own-word`, "my-own-word").cause as Error).message;
    expect(text).toBe("Incorrect key (지움) and (지움)");
  });

  test("물음 속의 명령 표시만 떼어 놓고, 되돌리면 그대로다", () => {
    const text = '@media (print) {} a@b.co $100 ${x} @font-face "@/etc/passwd" @"../a" @~/b $skill';
    const guarded = guard(text);
    expect(bare(guarded)).toBe(text);
    expect(guarded.match(/\u2060/g)).toHaveLength(4);
    expect(guarded).toContain("@media (print) {} a@b.co $100 ${x} @font-face");
  });

  test.if(unix)("Finder에서 연 앱처럼 길을 모를 때도 프로그램을 찾는다", async () => {
    places.codex = undefined;
    process.env.PATH = join(home, "bin");
    try {
      expect(await find("codex")).toMatchObject({ path: codex, version: "0.180.0" });
      const path = clean(codex).PATH.split(":");
      expect(path[0]).toBe(join(home, "bin"));
      for (const p of ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) expect(path).toContain(p);
    } finally {
      process.env.PATH = envBefore.PATH;
    }
    expect([older("2.1.9", "2.1.41"), older("2.1.300", "2.1.41")]).toEqual([true, false]);
  });
});
