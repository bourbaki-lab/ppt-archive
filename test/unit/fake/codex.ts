// Stands in for the Codex program: takes only what the real one takes, and tells what it was given.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const mode = process.env.FAKE_MODE ?? "";
const home = process.env.FAKE_HOME!;
const out = (e: unknown) => console.log(JSON.stringify(e));
const die = (text: string, code = 2): never => (console.error(text), process.exit(code));

if (args[0] === "--version") out("codex-cli 0.180.0"), process.exit(0);
if (args.join(" ") === "login status" && mode === "slow") await Bun.sleep(2600);
if (args.join(" ") === "login status") die(mode === "signed-out" && !existsSync(join(home, "signed-in")) ? "Not logged in" : mode === "by-key" ? "Logged in using an API key - (masked)" : "Logged in using ChatGPT", mode === "signed-out" && !existsSync(join(home, "signed-in")) ? 1 : 0);
if (args.join(" ") === "debug models") {
  if (mode === "no-catalog") die("error: unrecognized subcommand 'models'");
  out({ models: [
    { slug: "gpt-9-sol", display_name: "GPT-9-Sol", visibility: "list", priority: 2, tool_mode: "code_mode_only" },
    { slug: "gpt-9-astra", display_name: "GPT-9-Astra", visibility: "list", priority: 1, tool_mode: "code_mode_only", multi_agent_version: "v2" },
    { slug: "gpt-hidden", display_name: "Hidden", visibility: "hide", priority: 3 },
    { slug: "other/model", display_name: "Other", visibility: "list", priority: 0 },
  ] });
  process.exit(0);
}
if (args[0] !== "exec") die(`error: unrecognized subcommand '${args[0]}'`);

const BARE = ["--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "--no-subagents", "--json", "-"];
const PAIRED = ["-s", "-C", "-c", "-m", "-o", "-i"];
const unknown = mode === "old" ? ["--ignore-rules"] : mode === "too-old" ? ["--ignore-user-config"] : [];
const given: Record<string, string[]> = {};
for (let i = 1; i < args.length; i++) {
  if (unknown.includes(args[i]) || (!BARE.includes(args[i]) && !PAIRED.includes(args[i]))) die(`error: unexpected argument '${args[i]}' found\n\nUsage: codex exec [OPTIONS] [PROMPT]`);
  if (PAIRED.includes(args[i])) (given[args[i]] ??= []).push(args[++i]);
}
const config = Object.fromEntries((given["-c"] ?? []).map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
const read = (path?: string) => (path ? readFileSync(JSON.parse(path), "utf8") : undefined);
const prompt = await Bun.stdin.text();
appendFileSync(join(home, "calls.jsonl"), JSON.stringify({
  args, prompt, cwd: process.cwd(), env: process.env,
  system: read(config.model_instructions_file), catalog: read(config.model_catalog_json),
  images: (given["-i"] ?? []).map((i) => readFileSync(i).toString("base64")),
}) + "\n");

const answer = (text: string) => {
  out({ type: "item.completed", item: { id: "item_0", type: "agent_message", text } });
  writeFileSync(given["-o"][0], text);
  out({ type: "turn.completed", usage: {} });
};
const log = (event: unknown) => console.error(`2026-12-24T00:00:00Z TRACE tungstenite::protocol: Received message ${JSON.stringify(event)}`);
const failed = (message: string) => (out({ type: "error", message }), out({ type: "turn.failed", error: { message } }), process.exit(1));

console.error("Warning: -c/--config for web_search is deprecated. Use --web-search <MODE>.");
out({ type: "thread.started", thread_id: "t" });
out({ type: "turn.started" });
if (mode === "hang" || mode === "family") {
  if (mode === "family") writeFileSync(join(home, "child"), String(Bun.spawn(["sleep", "60"], { stdio: ["ignore", "ignore", "ignore"] }).pid));
  writeFileSync(join(home, "pid"), String(process.pid));
  await Bun.sleep(60_000);
}
if (mode === "limit") failed("You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at Dec 24th, 2099 1:45 AM.");
if (mode === "model") failed("The model `x` does not exist or you do not have access to it.");
if (mode === "long") failed("Codex ran out of room in the model's context window. Start a new thread or clear earlier history before retrying.");
if (mode === "expired") {
  out({ type: "error", message: "Reconnecting... 1/5 (unexpected status 401 Unauthorized: token is expired.)" });
  await Bun.sleep(60_000);
}
if (mode === "hands") {
  out({ type: "item.started", item: { id: "item_0", type: "command_execution", command: "ls" } });
  await Bun.sleep(60_000);
}
if (mode === "quiet") answer("한 번에 온 답");
else {
  if (mode === "bumpy") out({ type: "error", message: "Reconnecting... 1/5 (stream disconnected before completion)" });
  out({ type: "item.completed", item: { id: "w", type: "error", message: "모델 정보를 찾지 못함", severity: "warning" } });
  log({ type: "response.created", response: { id: "r" } });
  log({ type: "response.output_item.added", output_index: 0, item: { type: "message", phase: "commentary" } });
  log({ type: "response.output_text.delta", output_index: 0, delta: "생각해 보겠습니다" });
  log({ type: "response.output_item.added", output_index: 1, item: { type: "message", phase: "final_answer" } });
  for (const delta of ["첫 조각, ", "@\u2060/둘째 조각"]) log({ type: "response.output_text.delta", output_index: 1, delta });
  answer("첫 조각, @\u2060/둘째 조각");
}
process.exit(0);
