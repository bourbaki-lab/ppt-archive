// The Responses form of OpenAI, which a key and a ChatGPT plan have in common.
import { stream, waitOf, type Refusal } from "./http.ts";
import { again, Passing, said, until, words } from "./trouble.ts";
import { Trouble, type Ask } from "./types.ts";

/** What an error code of OpenAI means to the person. */
export function meaning(service: string, code: string, message: string, status: number, headers?: Headers): Trouble {
  const why = said(`${status} ${code} ${message}`);
  // these come as "too many requests" too, but no waiting helps: somebody has to pay, or to raise a limit
  if (/insufficient_quota|billing|credit_balance/.test(code)) return new Trouble("limit", words.spent(service), why);
  if (/spend_limit|organization_usage_limit/.test(code)) return new Trouble("limit", words.capped(service), why);
  if (/context_length|string_above_max_length|too_large/.test(code) || /context (window|length)|maximum context/i.test(message)) return new Trouble("length", words.long(), why);
  if (/model_not_found/.test(code) || (status === 404 && /model/i.test(message)) || /model.{0,60}does not exist/i.test(message)) return new Trouble("model", words.model(service), why);
  if (status === 401 || /invalid_api_key/.test(code)) return new Trouble("login", words.key(service), why);
  if (status === 429 || /rate_limit/.test(code)) {
    const wait = headers && waitOf(headers);
    const at = wait ? Date.now() + wait : until(message);
    return new Passing("limit", `${service}에서 지금 쓸 수 있는 양을 넘었습니다.${again(at && at > Date.now() + 60_000 ? at : undefined)}`, at && Math.max(0, at - Date.now()), why);
  }
  if (status === 403) return new Trouble("login", `${service}에서 이 키로는 쓸 수 없다고 합니다. 키의 권한을 확인하거나 다른 키를 넣어 주세요.`, why);
  if (status >= 500 || status === 408 || /server_error|overloaded|unavailable/.test(code)) return new Passing("network", words.busy(service), headers && waitOf(headers), why);
  if (/content_filter|invalid_prompt|policy/.test(code)) return new Trouble("other", words.refused(service), why);
  return new Trouble("other", words.odd(service), why);
}

export const failure = (text: string): { code: string; message: string } => {
  try {
    const j = JSON.parse(text);
    // the sign-in, and some small servers, give only a word or a sentence
    if (typeof j.error === "string") return { code: /^\w+$/.test(j.error) ? j.error : "", message: String(j.error_description ?? j.error) };
    const e = j.error ?? j;
    return { code: String(e.code ?? e.type ?? ""), message: String(e.message ?? j.detail ?? "") };
  } catch {
    return { code: "", message: text.slice(0, 300) };
  }
};

type Mean = (code: string, message: string, status: number) => Trouble;

/** Reads the events of one answer. Remarks made on the way to it are left out. */
export function reader(service: string, mean: Mean = (c, m, s) => meaning(service, c, m, s)) {
  const remarks = new Set<number>();
  let said = false;
  return (event: any, say: (piece: string) => void): boolean => {
    switch (event.type) {
      case "response.output_item.added":
        if (event.item?.phase === "commentary") remarks.add(event.output_index);
        break;
      case "response.output_text.delta":
        if (!remarks.has(event.output_index) && event.delta) (said = true), say(event.delta);
        break;
      case "response.completed":
        if (!said)
          for (const item of event.response?.output ?? [])
            if (item.type === "message" && item.phase !== "commentary") for (const part of item.content ?? []) if (part.type === "output_text" && part.text) (said = true), say(part.text);
        if (!said) throw new Trouble("other", words.refused(service));
        return true;
      case "response.incomplete":
        if (event.response?.incomplete_details?.reason === "content_filter") throw new Trouble("other", words.refused(service));
        throw new Trouble("length", words.cut());
      case "response.failed":
        throw mean(String(event.response?.error?.code ?? ""), String(event.response?.error?.message ?? ""), 0);
      case "error":
        throw mean(String(event.error?.code ?? event.code ?? ""), String(event.error?.message ?? event.message ?? ""), Number(event.status) || 0);
    }
    return false;
  };
}

/** One question. Only fields that the plan of a person takes too; what else there is (length, warmth) is left to the model. */
export const respond = (service: string, base: string, headers: () => Promise<Record<string, string>>, model: string, a: Ask, mean?: (code: string, message: string, status: number, headers?: Headers) => Trouble) =>
  stream({
    service,
    url: `${base}/responses`,
    headers,
    body: {
      model,
      instructions: a.system,
      input: [
        {
          type: "message",
          role: "user",
          content: [
            ...(a.images ?? []).map(({ bytes, ext }) => ({ type: "input_image", image_url: `data:image/${ext};base64,${bytes.toString("base64")}` })),
            { type: "input_text", text: a.prompt },
          ],
        },
      ],
      reasoning: { effort: a.effort ?? "medium" },
      store: false,
      stream: true,
    },
    spare: [{ field: "reasoning", hint: /reasoning|effort/i }],
    signal: a.signal,
    onText: a.onText,
    take: () => reader(service, mean),
    refused: ({ status, text, headers }: Refusal) => {
      const { code, message } = failure(text);
      return (mean ?? ((c, m, s, h) => meaning(service, c, m, s, h)))(code, message, status, headers);
    },
  });
