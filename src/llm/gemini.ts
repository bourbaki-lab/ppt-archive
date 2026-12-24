// Only with a key from Google AI Studio. A Gemini subscription may not be used from outside of Google's own programs.
import { getJson, stream, waitOf, type Refusal } from "./http.ts";
import { places } from "./places.ts";
import type { Known } from "./store.ts";
import { again, Passing, said, words } from "./trouble.ts";
import { Trouble, type Ask } from "./types.ts";

const SERVICE = "Gemini";
export const HELP = "https://aistudio.google.com/apikey";
const headers = (key: string) => ({ "x-goog-api-key": key });

function refused({ status, text, headers }: Refusal): Trouble {
  let e: any = {};
  try {
    const j = JSON.parse(text);
    e = (Array.isArray(j) ? j[0] : j).error ?? {};
  } catch {}
  const message = String(e.message ?? "");
  const why = said(`${status} ${e.status ?? ""} ${message}`);
  if (/API_KEY_INVALID|API key not valid|API key expired|reported as leaked/i.test(text) || status === 401) return new Trouble("login", words.key(SERVICE), why);
  if (status === 403) return new Trouble("login", "Gemini에서 이 키로는 쓸 수 없다고 합니다. Google AI Studio에서 키의 상태를 확인하거나 새 키를 넣어 주세요.", why);
  if (status === 402 || /prepay|billing account/i.test(message)) return new Trouble("limit", "Gemini에 남은 금액이 없습니다. Google AI Studio에서 결제 정보를 확인해 주세요.", why);
  if (/spend(ing)? cap/i.test(message)) return new Trouble("limit", "Gemini에 정해진 이번 달 사용 한도를 다 썼습니다. Google AI Studio에서 한도를 올리거나 다른 연결을 골라 주세요.", why);
  if (status === 404) return new Trouble("model", words.model(SERVICE), why);
  if (status === 429) {
    if (/limit: 0\b/.test(message)) return new Trouble("model", "이 모델은 무료 키로 쓸 수 없습니다. 설정에서 다른 모델을 골라 주세요.", why);
    const delay = (e.details ?? []).find((d: any) => d.retryDelay)?.retryDelay;
    const daily = /per ?day/i.test(text);
    const wait = daily ? undefined : (delay ? parseFloat(delay) * 1000 : waitOf(headers));
    const words = `Gemini에서 지금 쓸 수 있는 양을 넘었습니다.`;
    if (daily) return new Trouble("limit", `${words} 하루 사용량을 다 썼으니 내일 다시 시도하거나 다른 모델을 골라 주세요.`, why);
    return new Passing("limit", words + again(wait && wait > 60_000 ? Date.now() + wait : undefined), wait, why);
  }
  if (/token count|exceeds the maximum number of tokens|too long|payload size/i.test(message)) return new Trouble("length", words.long(), why);
  if (status >= 500 || status === 408) return new Passing("network", words.busy(SERVICE), waitOf(headers), why);
  return new Trouble("other", words.odd(SERVICE), why);
}

const NOT = /image|tts|audio|live|embed|robotics|computer|transcri|translat|veo|imagen|lyria|aqa|research|banana|gemma|learnlm|music|video|speech|agent|customtools/i;
const TIERS = ["carbon", "pro", "neon", "helium", "", "flash", "hydrogen", "argon", "flash-lite", "lite"];

/** Newest and strongest first. A name without a number belongs to the newest there is. */
export function writing(list: any[]): Known[] {
  const all = list
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => ({ ...m, id: String(m.name).replace(/^models\//, "") }))
    .filter((m) => /^gemini-/.test(m.id) && !NOT.test(m.id) && !/latest|-\d{3,}$|-\d\d-\d{2,4}$/.test(m.id))
    .map((m) => {
      const [, version, tier] = m.id.replace(/-preview$/, "").match(/^gemini-(\d+(?:\.\d+)?)?-?(.*)$/)!;
      return { ...m, version: Number(version ?? NaN), tier };
    });
  const newest = Math.max(0, ...all.map((m) => m.version || 0));
  const rank = (m: any) => (TIERS.includes(m.tier) ? TIERS.indexOf(m.tier) : 5);
  return all
    .sort((a, b) => (b.version || newest) - (a.version || newest) || rank(a) - rank(b))
    .slice(0, 12)
    .map((m) => ({ id: m.id, name: m.displayName ?? m.id, room: m.inputTokenLimit, most: m.outputTokenLimit }));
}

export async function models(key: string, patience?: number): Promise<Known[]> {
  const all: any[] = [];
  for (let page = "", n = 0; n < 5; n++) {
    const list = await getJson(SERVICE, `${places.gemini}/models?pageSize=1000${page && `&pageToken=${encodeURIComponent(page)}`}`, { headers: headers(key), patience }, refused);
    all.push(...(list.models ?? []));
    if (!(page = list.nextPageToken ?? "")) break;
  }
  return writing(all);
}

const MOST = 65_536; // no single question gets more than this, whatever the list of models says
const BUDGET = { low: 2048, medium: 8192, high: 24_576 };

export function ask(key: string, model: Known, a: Ask) {
  const effort = a.effort ?? "medium";
  return stream({
    service: SERVICE,
    url: `${places.gemini}/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`,
    headers: () => headers(key),
    body: {
      ...(a.system ? { systemInstruction: { parts: [{ text: a.system }] } } : {}),
      contents: [
        {
          role: "user",
          parts: [...(a.images ?? []).map(({ bytes, ext }) => ({ inlineData: { mimeType: `image/${ext}`, data: bytes.toString("base64") } })), { text: a.prompt }],
        },
      ],
      generationConfig: {
        maxOutputTokens: Math.min(model.most ?? MOST, MOST),
        // models before the third count their thoughts instead of weighing them
        thinkingConfig: /^gemini-2\./.test(model.id) ? { thinkingBudget: BUDGET[effort] } : { thinkingLevel: effort.toUpperCase() },
      },
    },
    spare: [{ field: "generationConfig.thinkingConfig", hint: /thinking/i }],
    signal: a.signal,
    onText: a.onText,
    take: (last = "") => (event, say) => {
      if (event.error) throw refused({ status: Number(event.error.code) || 0, text: JSON.stringify(event), headers: new Headers() });
      if (event.promptFeedback?.blockReason) throw new Trouble("other", words.refused(SERVICE));
      const candidate = event.candidates?.[0];
      for (const part of candidate?.content?.parts ?? []) if (part.text && !part.thought) say((last = part.text));
      const why = candidate?.finishReason;
      if (!why || why === "FINISH_REASON_UNSPECIFIED") return false;
      if (why === "MAX_TOKENS" || why === "CONTINUATION") throw new Trouble("length", words.cut());
      if (why !== "STOP" || !last) throw new Trouble("other", words.refused(SERVICE), said(why));
      return true;
    },
    refused,
  });
}
