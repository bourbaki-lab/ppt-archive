import { getJson } from "./http.ts";
import { places } from "./places.ts";
import { failure, meaning, respond } from "./responses.ts";
import type { Known } from "./store.ts";
import type { Ask } from "./types.ts";

const SERVICE = "OpenAI";
export const HELP = "https://platform.openai.com/api-keys";

const TIERS = ["astra", "", "sol", "terra", "mini", "luna", "nano", "pro"]; // pro thinks for many minutes, too long to wait for a deck

/** The list has everything OpenAI ever made: voices, pictures, old and dated ones. Left are those that write, newest and strongest first. */
export function chatting(ids: string[]): Known[] {
  const all = ids
    .map((id) => ({ id, m: id.match(/^gpt-(\d+(?:\.\d+)?)(?:-([a-z]+))?$/) }))
    .filter(({ m }) => m && TIERS.includes(m[2] ?? ""))
    .map(({ id, m }) => ({ id, version: Number(m![1]), tier: TIERS.indexOf(m![2] ?? "") }));
  const recent = all.filter((m) => m.version >= 5);
  return (recent.length ? recent : all.filter((m) => m.version >= 4))
    .sort((a, b) => b.version - a.version || a.tier - b.tier)
    .slice(0, 12)
    .map(({ id }) => ({ id, name: id.replace(/^gpt/, "GPT").replace(/-([a-z])([a-z]*)/g, (_, a, rest) => ` ${a.toUpperCase()}${rest}`) }));
}

const headers = (key: string) => ({ authorization: `Bearer ${key}` });

export async function models(key: string, patience?: number): Promise<Known[]> {
  const list = await getJson(SERVICE, `${places.openai}/models`, { headers: headers(key), patience }, ({ status, text, headers }) => {
    const { code, message } = failure(text);
    return meaning(SERVICE, code, message, status, headers);
  });
  return chatting((list.data ?? []).map((m: { id: string }) => m.id));
}

export const ask = (key: string, model: Known, a: Ask) => respond(SERVICE, places.openai, async () => headers(key), model.id, a);
