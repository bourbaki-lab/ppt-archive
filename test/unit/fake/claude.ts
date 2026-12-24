// Stands in for the Claude Code program: takes only what the real one takes, and tells what it was given.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const mode = process.env.FAKE_MODE ?? "";
const home = process.env.FAKE_HOME!;
const out = (e: unknown) => console.log(JSON.stringify(e));
const die = (text: string, code = 1): never => (console.error(text), process.exit(code));

if (args[0] === "--version") console.log(mode === "ancient" ? "2.0.11 (Claude Code)" : mode === "newer" ? "2.1.400 (Claude Code)" : "2.1.300 (Claude Code)"), process.exit(0);
if (args[0] === "--help") console.log("Options:\n  --model <model>   Model for the session. Provide an alias (e.g. 'fable', 'opus' or 'sonnet')\n                    or a full name.\n  -n, --name <name>  'haiku' is not named here"), process.exit(0);
if (args.join(" ") === "auth status") {
  if (mode === "ancient") appendFileSync(join(home, "paid"), "x");
  if (mode === "slow") await Bun.sleep(2600);
  const signed = mode !== "signed-out" || existsSync(join(home, "signed-in"));
  // where it is told whom to ask: outside, or in the settings file of the person
  const cloud = process.env.CLAUDE_CODE_USE_BEDROCK || mode.startsWith("filed");
  if (cloud || process.env.ANTHROPIC_API_KEY) out({ loggedIn: true, authMethod: cloud ? "third_party" : "api_key" }), process.exit(0);
  out(signed ? { loggedIn: true, authMethod: "claude.ai", email: "someone@example.com", subscriptionType: "max" } : { loggedIn: false, authMethod: "none" });
  process.exit(signed ? 0 : 1);
}

const BARE = ["-p", "--verbose", "--include-partial-messages", "--strict-mcp-config", "--safe-mode", "--disable-slash-commands", "--no-session-persistence"];
const PAIRED = ["--input-format", "--output-format", "--tools", "--setting-sources", "--permission-mode", "--system-prompt", "--system-prompt-file", "--model", "--effort"];
const unknown = mode === "old" || mode === "filed-old" ? ["--safe-mode", "--system-prompt-file"] : mode === "too-old" ? ["--tools"] : [];
const given: Record<string, string> = {};
for (let i = 0; i < args.length; i++) {
  if (unknown.includes(args[i]) || (!BARE.includes(args[i]) && !PAIRED.includes(args[i]))) die(`error: unknown option '${args[i]}'`);
  given[args[i]] = PAIRED.includes(args[i]) ? args[++i] : "";
}
const message = JSON.parse(await Bun.stdin.text());
appendFileSync(join(home, "calls.jsonl"), JSON.stringify({
  args, message, cwd: process.cwd(), env: process.env,
  system: given["--system-prompt"] ?? readFileSync(given["--system-prompt-file"], "utf8"),
}) + "\n");

const result = (text: string, more = {}) => out({ type: "result", subtype: "success", is_error: false, result: text, ...more });
const failed = (error: string, text: string) => {
  out({ type: "assistant", error, message: { model: "<synthetic>", content: [{ type: "text", text }] } });
  result(text, { is_error: true });
  process.exit(1);
};
out({ type: "system", subtype: "init", tools: mode === "hands" ? ["Bash"] : [], mcp_servers: [] });
if (mode === "hands" || mode === "hang") await Bun.sleep(60_000);
if (mode === "signed-out") failed("authentication_failed", "Not logged in · Please run /login");
if (mode === "limit") {
  out({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 4070908800, rateLimitType: "five_hour" } });
  failed("rate_limit", "You've hit your limit · resets 3pm");
}
if (mode === "expired") {
  out({ type: "system", subtype: "api_retry", attempt: 1, max_retries: 10, error_status: 401, error: "authentication_failed" });
  await Bun.sleep(60_000);
}
const say = (text: string) => {
  for (const piece of text.match(/.{1,4}/gsu)!) out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: piece } } });
  out({ type: "assistant", message: { model: process.env.FAKE_ANSWERS || "claude-opus-5-6", content: [{ type: "text", text }] } });
};
say("앞부분은 이렇고 ");
if (mode === "continued") {
  out({ type: "user", isSynthetic: true, message: { role: "user", content: "Output token limit hit." } });
  say("뒷부분은 이렇습니다.");
  result("뒷부분은 이렇습니다.");
} else result("앞부분은 이렇고 ");
process.exit(0);
