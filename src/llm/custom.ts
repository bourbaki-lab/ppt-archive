// Any server that speaks the chat form that OpenAI once made and everybody took over.
import { getJson, getText, hide, MOST, stream, waitOf, type Refusal } from "./http.ts";
import { failure } from "./responses.ts";
import type { CustomLink, Known } from "./store.ts";
import { again, Passing, said, words } from "./trouble.ts";
import { Trouble, type Ask } from "./types.ts";

const SERVICE = "연결한 서버";
/** This computer, and those in the same house or office. The whole name counts: "10.example.com" only begins like one of them. */
const LOCAL = /^([^.:]+|.+\.(local|localhost)|0\.0\.0\.0|(127|10)(\.\d+){3}|(192\.168|169\.254|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))(\.\d+){2}|\[(::1|f[cd][0-9a-f]{2}:[0-9a-f:]*)\])$/i;

/** What people paste: with or without http, with the path of a single call at the end, or only a name and a port. */
export function tidy(address: string, key?: string): string {
  const text = address.trim().replace(/(?<![:/])\/+$/, "").replace(/\/(chat\/completions|completions|models|responses)$/, "");
  const bare = !/^[a-z]+:\/\//i.test(text);
  let url: URL;
  try {
    url = new URL(bare ? `http://${text}` : text);
    // nobody asked for a line that others can read, so only near ones get it
    if (bare && !LOCAL.test(url.hostname)) url = new URL(`https://${text}`);
  } catch {
    throw new Trouble("other", "주소를 읽지 못했습니다. http://127.0.0.1:11434/v1 같은 모양으로 넣어 주세요.");
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Trouble("other", "주소는 http:// 나 https:// 로 시작해야 하고, 그 안에 비밀번호를 넣을 수 없습니다.");
  if (key && url.protocol === "http:" && !LOCAL.test(url.hostname)) throw new Trouble("other", "암호화되지 않은 주소로는 키를 보낼 수 없습니다. https:// 로 시작하는 주소를 넣어 주세요.");
  if (url.pathname === "/") url.pathname = "/v1";
  return url.origin + url.pathname.replace(/\/+$/, "");
}

const headers = (key?: string): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {});

function refused({ status, text, headers }: Refusal): Trouble {
  const { code, message } = failure(text);
  const why = said(`${status} ${code} ${message}`);
  if (status === 401 || status === 403 || /invalid_api_key|authentication_error/i.test(code)) return new Trouble("login", words.key(SERVICE), why);
  if (status === 402 || /insufficient_quota|credit|spend.?limit/i.test(code + message)) return new Trouble("limit", "연결한 서버에 남은 금액이 없습니다. 결제 정보를 확인하거나 다른 연결을 골라 주세요.", why);
  if (/context|too long|exceeds.{0,40}(size|length|tokens)|maximum.{0,20}tokens/i.test(message)) return new Trouble("length", words.long(), why);
  if (status === 404 || /model_not_found/i.test(code)) return new Trouble("model", "연결한 서버에 그 모델이나 주소가 없습니다. 설정에서 주소와 모델을 확인해 주세요.", why);
  if (status === 429 || /rate_limit/i.test(code)) {
    const wait = waitOf(headers);
    return new Passing("limit", `연결한 서버에서 지금 쓸 수 있는 양을 넘었습니다.${again(wait && wait > 60_000 ? Date.now() + wait : undefined)}`, wait, why);
  }
  if (status >= 500) return new Passing("network", words.busy(SERVICE), waitOf(headers), why);
  return new Trouble("other", words.odd(SERVICE), why);
}

const NOT = /embed|rerank|whisper|tts|moderation|image|imagine|diffusion|video|audio|realtime/i;

/** Its models, with how much they hold and whether they see, as far as the server tells. Each kind of server tells it elsewhere. */
export async function models(address: string, key?: string, patience = 8000): Promise<Known[]> {
  const get = (url: string, init: RequestInit = {}) => getJson(SERVICE, url, { ...init, headers: { ...headers(key), ...(init.body ? { "content-type": "application/json" } : {}) }, patience }, refused);
  const quiet = (url: string, init?: RequestInit) => get(url, init).catch(() => null);
  const root = address.replace(/\/v\d+$/, "");
  const list = await get(`${address}/models`);
  const given = [list, list?.data, list?.models].find((l): l is any[] => Array.isArray(l));
  if (!given) throw new Trouble("other", words.odd(SERVICE));
  const all: Known[] = given
    .filter((m) => typeof (m?.id ?? m?.name) === "string" && !NOT.test(m.id ?? m.name))
    .map((m) => {
      const room = m.max_model_len ?? m.context_length ?? m.context_window ?? m.max_context_length;
      const inputs = m.architecture?.input_modalities ?? m.input_modalities ?? m.modalities?.input;
      return { id: m.id ?? m.name, name: m.name ?? m.id, ...(room ? { room: Number(room) } : {}), ...(Array.isArray(inputs) ? { sees: inputs.includes("image") } : {}) };
    });
  if (/(^|\.)(openrouter\.ai|x\.ai|openai\.com)$/.test(new URL(address).hostname)) return all; // these tell everything in the list
  const [llama, studio, ollama] = await Promise.all([quiet(`${root}/props`), quiet(`${root}/api/v0/models`), quiet(`${root}/api/version`)]);
  const context = Number(llama?.default_generation_settings?.n_ctx);
  // a server that holds one model says here how it was started, which counts more than what the model could do
  if (context > 0 && all.length === 1) Object.assign(all[0], { room: context, sees: !!llama.modalities?.vision });
  for (const m of studio?.data ?? []) {
    const mine = all.find((one) => one.id === m.id);
    if (mine) Object.assign(mine, { room: m.loaded_context_length ?? mine.room ?? m.max_context_length, sees: m.type === "vlm" });
  }
  if (ollama?.version) {
    const loaded = await quiet(`${root}/api/ps`);
    await Promise.all(
      all.slice(0, 20).map(async (mine) => {
        const show = await quiet(`${root}/api/show`, { method: "POST", body: JSON.stringify({ model: mine.id }) });
        const run = loaded?.models?.find((m: any) => m.name === mine.id || m.model === mine.id);
        const set = Number(String(show?.parameters ?? "").match(/num_ctx\s+(\d+)/)?.[1]);
        // what the model could hold is told too, but it cuts silently at what it was started with, so only that is believed
        const room = run?.context_length || set;
        Object.assign(mine, { ...(room ? { room } : {}), ...(show?.capabilities ? { sees: show.capabilities.includes("vision") } : {}) });
      }),
    );
  }
  return all;
}

/**
 * A server without a list of models is believed, but not a page of the web: a question would get HTML back. So one is asked
 * that says nothing, which a real server turns down before it costs anything.
 */
export async function notPage(address: string, key: string | undefined, model = ""): Promise<void> {
  const body = JSON.stringify({ model, messages: [], max_tokens: 1 });
  try {
    const { text, headers: had } = await getText(SERVICE, `${address}/chat/completions`, { method: "POST", headers: { ...headers(key), "content-type": "application/json" }, body, patience: 8000 });
    if (!/\bhtml\b/i.test(had.get("content-type") ?? "") && !/^\s*<(!doctype|html)/i.test(text)) return;
  } catch (e) {
    if (e instanceof Passing) return; // it may only be slow
    throw e;
  }
  throw new Trouble("other", "이 주소에는 모델 서버가 아니라 웹 페이지가 있습니다. 서버의 API 주소를 넣어 주세요. http://127.0.0.1:11434/v1 같은 모양입니다.");
}

export const ask = ({ address, key }: CustomLink, model: Known, a: Ask) => {
  const picture = (bytes: Buffer, ext: string) => ({ type: "image_url", image_url: { url: `data:image/${ext};base64,${bytes.toString("base64")}` } });
  return stream({
    service: SERVICE,
    url: `${address}/chat/completions`,
    headers: () => headers(key),
    body: {
      model: model.id,
      messages: [
        { role: "system", content: a.system },
        { role: "user", content: a.images?.length ? [...a.images.map((i) => picture(i.bytes, i.ext)), { type: "text", text: a.prompt }] : a.prompt },
      ],
      reasoning_effort: a.effort ?? "medium",
      stream: true,
    },
    spare: [{ field: "reasoning_effort", hint: /./ }], // servers differ in how they turn this down
    signal: a.signal,
    onText: a.onText,
    take: () => {
      let any = false;
      let head: string | undefined = ""; // small models may think aloud before they answer
      const aloud = (piece: string, say: (piece: string) => void) => {
        if (head === undefined) return say(piece);
        if ((head += piece).length > MOST) throw new Trouble("length", words.cut());
        const text = head.trimStart();
        if (text.length < 7 ? "<think>".startsWith(text) : text.startsWith("<think>") && !text.includes("</think>")) return;
        head = undefined;
        say(text.replace(/^<think>[\s\S]*?<\/think>\s*/, ""));
      };
      return (event, say) => {
        if (event.error) throw refused({ status: Number(event.error.code) || 0, text: hide(JSON.stringify(event), headers(key)), headers: new Headers() });
        const choice = event.choices?.[0];
        const piece = choice?.delta?.content ?? choice?.message?.content;
        if (piece) aloud(piece, (p) => p && ((any = true), say(p)));
        if (choice?.finish_reason === "length") throw new Trouble("length", words.cut());
        if (choice?.finish_reason === "content_filter") throw new Trouble("other", words.refused(SERVICE));
        if (!event.done && !choice?.finish_reason) return false;
        if (head) (any = true), say(head), (head = undefined);
        if (!any) throw new Trouble("other", words.odd(SERVICE));
        return true;
      };
    },
    refused,
  });
};
