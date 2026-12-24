import { getJson, stream, waitOf, type Refusal } from "./http.ts";
import { places } from "./places.ts";
import { failure } from "./responses.ts";
import type { Known } from "./store.ts";
import { again, Passing, said, until, words } from "./trouble.ts";
import { Trouble, type Ask } from "./types.ts";

const SERVICE = "Anthropic";
export const HELP = "https://platform.claude.com/settings/keys";
const headers = (key: string) => ({ "x-api-key": key, "anthropic-version": "2026-10-21" });

function meaning(code: string, message: string, status: number, headers?: Headers): Trouble {
  const why = said(`${status} ${code} ${message}`);
  if (/credit balance|billing/i.test(code + message)) return new Trouble("limit", words.spent(SERVICE), why);
  // the limit of a month, set by Anthropic or by the person: it comes as 429 or as 400, and asking again does not help
  if (/API usage limits|spend.?limit/i.test(message)) return new Trouble("limit", words.capped(SERVICE, until(message)), why);
  if (status === 401 || code === "authentication_error") return new Trouble("login", words.key(SERVICE), why);
  if (status === 403 || code === "permission_error") return new Trouble("login", "Anthropic에서 이 키로는 쓸 수 없다고 합니다. 키의 권한을 확인하거나 다른 키를 넣어 주세요.", why);
  if (status === 404 || code === "not_found_error") return new Trouble("model", words.model(SERVICE), why);
  if (status === 413 || /too long|too large|context (window|limit)|exceeds? .{0,40}(context|maximum)/i.test(message)) return new Trouble("length", words.long(), why);
  if (status === 429 || code === "rate_limit_error") {
    const wait = headers && waitOf(headers);
    return new Passing("limit", `Anthropic에서 지금 쓸 수 있는 양을 넘었습니다.${again(wait && wait > 60_000 ? Date.now() + wait : undefined)}`, wait, why);
  }
  if (status >= 500 || /overloaded_error|api_error|timeout_error/.test(code)) return new Passing("network", words.busy(SERVICE), headers && waitOf(headers), why);
  return new Trouble("other", words.odd(SERVICE), why);
}

const refused = ({ status, text, headers }: Refusal) => {
  let { code, message } = failure(text);
  if (code === "error") code = "";
  const more = text.match(/"error_code"\s*:\s*"(\w+)"/)?.[1]; // says more than the code itself
  return meaning(code, more ? `${message} ${more}` : message, status, headers);
};

const ORDER = ["opus", "fable", "sonnet", "haiku"];
const family = (id: string) => ORDER.findIndex((f) => id.includes(f));

/** The newest of each family first, then the older ones. */
export async function models(key: string, patience?: number): Promise<Known[]> {
  const list = await getJson(SERVICE, `${places.anthropic}/models?limit=100`, { headers: headers(key), patience }, refused);
  const all = (list.data ?? [])
    .filter((m: any) => family(m.id) >= 0)
    .sort((a: any, b: any) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id, "en", { numeric: true })) as any[];
  const heads = ORDER.map((f) => all.find((m) => m.id.includes(f))).filter(Boolean);
  return [...heads, ...all.filter((m) => !heads.includes(m))].slice(0, 12).map((m) => ({
    id: m.id,
    name: m.display_name ?? m.id,
    ...(m.max_input_tokens ? { room: m.max_input_tokens } : {}),
    ...(m.max_tokens ? { most: m.max_tokens } : {}),
    ...(typeof m.capabilities?.image_input?.supported === "boolean" ? { sees: m.capabilities.image_input.supported } : {}),
    ...(typeof m.capabilities?.effort?.supported === "boolean" ? { efforts: m.capabilities.effort.supported } : {}),
  }));
}

export const ask = (key: string, model: Known, a: Ask) =>
  stream({
    service: SERVICE,
    url: `${places.anthropic}/messages`,
    headers: () => ({ ...headers(key), "anthropic-beta": "server-side-fallback-2026-07-01" }),
    body: {
      model: model.id,
      max_tokens: Math.min(model.most ?? 64_000, 100_000),
      ...(a.system ? { system: a.system } : {}),
      messages: [
        {
          role: "user",
          content: [
            ...(a.images ?? []).map(({ bytes, ext }) => ({ type: "image", source: { type: "base64", media_type: `image/${ext}`, data: bytes.toString("base64") } })),
            { type: "text", text: a.prompt },
          ],
        },
      ],
      ...(model.efforts === false ? {} : { output_config: { effort: a.effort ?? "medium" } }),
      // a question that one model turns down for no good reason is given to another by Anthropic itself
      fallbacks: "default",
      stream: true,
    },
    spare: [
      { field: "output_config", hint: /output_config|effort/i },
      { field: "fallbacks", header: "anthropic-beta", hint: /fallback/i },
    ],
    signal: a.signal,
    onText: a.onText,
    take: () => {
      let said = false;
      return (event, say) => {
        if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
          said = true;
          say(event.delta.text);
        }
        if (event.type === "error") throw meaning(String(event.error?.type ?? ""), String(event.error?.message ?? ""), 0);
        if (event.type === "message_delta") {
          const why = event.delta?.stop_reason;
          if (why === "max_tokens") throw new Trouble("length", words.cut());
          if (why === "model_context_window_exceeded") throw new Trouble("length", words.long());
          if (why === "refusal") throw new Trouble("other", words.refused(SERVICE));
        }
        if (event.type === "message_stop") {
          if (!said) throw new Trouble("other", words.refused(SERVICE));
          return true;
        }
        return false;
      };
    },
    refused,
  });
