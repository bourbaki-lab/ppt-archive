import { STOPPED } from "./trouble.ts";
import { Trouble, type Ask, type Model } from "./types.ts";

/** Commas before a closing bracket, comments, and line breaks inside of words: what models get wrong and is still clear. */
function mend(text: string): string {
  let out = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") out += c + (text[++i] ?? "");
      else if (c === "\n") out += "\\n";
      else if (c === "\t") out += "\\t";
      else if (c !== "\r") out += c;
      if (c === '"') quoted = false;
    } else if (c === '"') (quoted = true), (out += c);
    else if (c === "," && /^(\s|\/\/.*\n)*[}\]]/.test(text.slice(i + 1, i + 500))) continue;
    else if (c === "/" && text[i + 1] === "/") while (i + 1 < text.length && text[i + 1] !== "\n") i++;
    else out += c;
  }
  return out;
}

const read = (text: string): { value: unknown } | undefined => {
  for (const t of [text, mend(text)])
    try {
      return { value: JSON.parse(t) };
    } catch {}
};

/** From an opening bracket to the one that closes it. */
function piece(text: string, from: number): string | undefined {
  let deep = 0;
  let quoted = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) c === "\\" ? i++ : c === '"' && (quoted = false);
    else if (c === '"') quoted = true;
    else if (c === "/" && text[i + 1] === "/") while (i + 1 < text.length && text[i + 1] !== "\n") i++;
    else if (c === "{" || c === "[") deep++;
    else if ((c === "}" || c === "]") && !--deep) return text.slice(from, i + 1);
  }
}

/** Every value that the answer may have meant: the whole of it, what is fenced, then whatever stands between brackets. */
export function* found(answer: string): Generator<unknown> {
  const text = answer.replace(/^\uFEFF/, "").trim();
  const fenced = [
    ...[...text.matchAll(/```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```(?=[ \t]*(?:\r?\n|$))/gi)].map((m) => m[1]),
    ...[...text.matchAll(/```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n?[ \t]*```/gi)].map((m) => m[1]),
  ];
  for (const t of [text, ...fenced]) {
    const v = /^\s*[{[]/.test(t) ? read(t) : undefined;
    if (v) yield v.value;
  }
  for (let i = 0, tries = 0; i < text.length && tries < 40; i++) {
    if (text[i] !== "{" && text[i] !== "[") continue;
    tries++;
    const part = piece(text, i);
    const v = part && read(part);
    if (v) yield v.value, (i += part.length - 1);
  }
}

/** Ask for JSON and get it checked. What is wrong with the first answer is told once, and then it has to be right. `last` is the time after that: what can be lived with is let through. */
export async function askJson<T>(model: Model, ask: Ask, check: (value: unknown, last: boolean) => T): Promise<T> {
  let problem = "";
  let prompt = ask.prompt;
  for (let round = 0; round < 2; round++) {
    if (ask.signal?.aborted) throw STOPPED();
    const answer = await model.ask({ ...ask, prompt });
    if (ask.signal?.aborted) throw STOPPED();
    problem = "";
    for (const value of found(answer))
      try {
        return check(value, round > 0);
      } catch (e) {
        problem ||= (e as Error).message; // the first one found is most likely the one that was meant
      }
    problem ||= "답에서 읽을 수 있는 JSON을 찾지 못했습니다.";
    const before = answer.length > 20_000 ? `${answer.slice(0, 20_000)}\n(뒤는 줄임)` : answer;
    prompt = `${ask.prompt}\n\n---\n앞서 이렇게 답했습니다.\n\n${before}\n\n---\n이 답에는 문제가 있습니다: ${problem}\n문제를 고쳐 처음부터 끝까지 온전한 JSON 하나만 답하세요. 설명이나 다른 말은 쓰지 마세요.`;
  }
  throw new Trouble("other", "모델의 답이 약속한 모양과 달라 쓸 수 없습니다. 다시 시도하거나 다른 모델을 골라 주세요.", { cause: new Error(problem) });
}
