import { places } from "./places.ts";
import { pause } from "./store.ts";
import { Passing, said, STOPPED, words } from "./trouble.ts";
import { Trouble } from "./types.ts";

const WAITS = 60_000; // told to wait longer than this, the person is asked to come back instead
// A server that never stops would fill the memory. No honest answer comes near these.
const WHOLE = 20_000_000; // bytes of an answer that is read at once
const EVENT = 8_000_000; // letters of one event, or of a line without an end
export const MOST = 2_000_000; // letters of text

/** A request that sends a key goes to the address it was meant for and nowhere else, so no redirect is followed. */
async function reach(service: string, url: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "manual", timeout: false } as RequestInit);
  } catch (e) {
    if (init.signal?.aborted) throw init.signal.reason instanceof Trouble ? init.signal.reason : STOPPED();
    throw new Passing("network", words.net(service), undefined, { cause: new Error((e as { code?: string }).code ?? (e as Error).name) });
  }
  if (response.status >= 300 && response.status < 400)
    throw new Trouble("network", `${service}의 주소가 다른 곳으로 이어집니다. 옮겨 간 주소를 직접 넣어 주세요.`);
  return response;
}

export type Refusal = { status: number; text: string; headers: Headers };

/** Services like to repeat what they refuse. What was sent as a secret is taken out before anything reads the text. */
export function hide(text: string, headers: object = {}, body?: unknown): string {
  const sent = Object.entries(headers).filter(([name]) => /authorization|key/i.test(name));
  if (body && typeof body === "string" && !body.startsWith("{")) sent.push(...[...new URLSearchParams(body)].filter(([name]) => /token|code/.test(name)));
  for (const [, value] of sent) {
    const secret = String(value).replace(/^Bearer /, "");
    if (secret.length > 5) text = text.replaceAll(secret, "(지움)");
  }
  return text;
}

async function read(service: string, response: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    if ((size += part.length) > WHOLE) throw new Trouble("other", words.odd(service));
    parts.push(part);
  }
  return new TextDecoder().decode(Buffer.concat(parts));
}

type Short = RequestInit & { patience?: number };

/** A short question, with whatever comes back. */
export async function getText(service: string, url: string, init: Short): Promise<Refusal & { ok: boolean }> {
  const late = AbortSignal.timeout(init.patience ?? 20_000);
  const signal = init.signal ? AbortSignal.any([init.signal, late]) : late;
  try {
    const response = await reach(service, url, { ...init, signal });
    return { ok: response.ok, status: response.status, text: await read(service, response), headers: response.headers };
  } catch (e) {
    if (init.signal?.aborted) throw STOPPED();
    if (late.aborted || !(e instanceof Trouble)) throw new Passing("network", words.net(service));
    throw e;
  }
}

/** A short question with a JSON answer: lists of models, tokens. */
export async function getJson(service: string, url: string, init: Short, refused: (r: Refusal) => Trouble): Promise<any> {
  const { ok, status, text, headers } = await getText(service, url, init);
  if (!ok) throw refused({ status, text: hide(text, init.headers as object, init.body), headers });
  try {
    return JSON.parse(text);
  } catch {
    throw new Trouble("other", words.odd(service));
  }
}

/** Server-sent events, or the one JSON object a server gives that does not stream. Undefined is a comment: only a sign of life. */
export async function* events(service: string, response: Response): AsyncGenerator<any> {
  const decoder = new TextDecoder();
  const parse = (data: string) => {
    try {
      return data === "[DONE]" ? { done: true } : JSON.parse(data);
    } catch {
      return undefined;
    }
  };
  if (/\bapplication\/json\b/i.test(response.headers.get("content-type") ?? "")) {
    const whole = parse(await read(service, response));
    if (whole) yield whole;
    return;
  }
  if (!response.body) return;
  let rest: string[] = []; // of a line that has not ended. A long one comes in thousands of pieces, and only the new one is searched
  let data: string[] = [];
  let held = 0;
  const take = function* (end: string): Generator<any> {
    const line = [...rest, end].join("").replace(/\r$/, "");
    rest = [];
    held += end.length + 1;
    if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    if (line) return void (yield undefined);
    yield data.length ? (parse(data.join("\n")) ?? {}) : undefined;
    data = [];
    held = 0;
  };
  let afterCR = false;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    let decoded = decoder.decode(chunk, { stream: true });
    if (!decoded) continue;
    if (afterCR && decoded.startsWith("\n")) decoded = decoded.slice(1);
    afterCR = decoded.endsWith("\r");
    const lines = decoded.split(/\r\n?|\n/);
    const last = lines.pop()!;
    for (const line of lines) yield* take(line);
    rest.push(last);
    if ((held += last.length) > EVENT) throw new Trouble("length", words.cut());
  }
  const flushed = decoder.decode();
  if (flushed) rest.push(flushed);
  yield* take(""); // the last line may have no end
  yield* take(""); // and the last event no empty line after it
}

export const patient = (error: unknown, tries: number, signal?: AbortSignal) => {
  if (!(error instanceof Passing) || tries >= 2 || signal?.aborted) return undefined;
  const wait = error.after ?? places.wait * 2 ** tries * (1 + Math.random() / 2);
  return wait > WAITS ? undefined : wait;
};

export type Stream = {
  service: string;
  url: string;
  headers: () => Promise<Record<string, string>> | Record<string, string>;
  body: Record<string, unknown>;
  /** fields (optionally dotted paths) and paired headers that not every model takes: the question goes again without */
  spare?: { field: string; header?: string; hint: RegExp }[];
  signal?: AbortSignal;
  onText?: (piece: string) => void;
  /** a reader for one try. It gets each event, and gives true when the answer is complete, a Trouble when it went wrong */
  take: () => (event: any, say: (piece: string) => void) => boolean | void;
  refused: (r: Refusal) => Trouble;
};

/** Ask, and read the answer as it comes. Tried twice more when the service is busy, but never after words were passed on. */
export async function stream(q: Stream): Promise<string> {
  const over = new AbortController(); // given up on, and why
  const endless = setTimeout(() => over.abort(new Trouble("network", words.endless(q.service))), places.whole);
  try {
    return await answer(q, over);
  } finally {
    clearTimeout(endless);
  }
}

function hasField(obj: Record<string, unknown>, path: string): boolean {
  let cur: unknown = obj;
  for (const key of path.split(".")) {
    if (!cur || typeof cur !== "object" || !(key in cur)) return false;
    cur = (cur as Record<string, unknown>)[key];
  }
  return true;
}

function dropField(obj: Record<string, unknown>, path: string): void {
  const keys = path.split(".");
  if (keys.length === 1) return void delete obj[keys[0]];
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const next = cur[keys[i]];
    if (!next || typeof next !== "object") return;
    cur = cur[keys[i]] = { ...(next as Record<string, unknown>) };
  }
  delete cur[keys.at(-1)!];
}

async function answer(q: Stream, over: AbortController): Promise<string> {
  const body = { ...q.body };
  const droppedHeaders = new Set<string>();
  const signal = q.signal ? AbortSignal.any([q.signal, over.signal]) : over.signal;
  const hush = () => over.abort(new Trouble("network", words.silent(q.service)));
  let spare = q.spare ?? [];
  let passed = false;
  let timer: Timer | undefined;
  for (let tries = 0; ; ) {
    if (q.signal?.aborted) throw STOPPED();
    timer = setTimeout(hush, places.silence);
    try {
      const extra = Object.fromEntries(Object.entries(await q.headers()).filter(([k]) => !droppedHeaders.has(k.toLowerCase())));
      const headers = { "content-type": "application/json", accept: "text/event-stream", ...extra };
      const response = await reach(q.service, q.url, { method: "POST", headers, body: JSON.stringify(body), signal });
      if (!response.ok) {
        const text = hide(await read(q.service, response), headers);
        const left = spare.filter((s) => hasField(body, s.field) && s.hint.test(text));
        if ((response.status === 400 || response.status === 422) && left.length) {
          for (const s of left) {
            dropField(body, s.field);
            if (s.header) droppedHeaders.add(s.header.toLowerCase());
          }
          spare = spare.filter((s) => !left.includes(s));
          continue;
        }
        throw q.refused({ status: response.status, text, headers: response.headers });
      }
      let text = "";
      const take = q.take();
      const say = (piece: string) => {
        if (!piece) return;
        if ((text += piece).length > MOST) throw new Trouble("length", words.cut());
        if (q.onText) (passed = true), q.onText(piece);
      };
      for await (const event of events(q.service, response)) {
        // once the answer has begun, a comment alone does not say that it goes on
        if (event || !text) {
          clearTimeout(timer);
          timer = setTimeout(hush, places.silence);
        }
        if (event && take(event, say)) return text;
      }
      throw new Passing("network", `${q.service}에서 답이 오다가 끊겼습니다. 다시 시도해 주세요.`);
    } catch (e) {
      if (q.signal?.aborted) throw STOPPED();
      const error = over.signal.aborted
        ? (over.signal.reason as Trouble)
        : e instanceof Trouble
          ? e
          : new Passing("network", `${q.service}에서 답이 오다가 끊겼습니다. 다시 시도해 주세요.`, undefined, said(String((e as Error)?.message)));
      const wait = passed ? undefined : patient(error, tries++, q.signal);
      if (wait === undefined) throw error;
      clearTimeout(timer);
      await pause(wait, signal);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** How long a service asks to be left alone, in ms. */
export function waitOf(headers: Headers): number | undefined {
  const ms = Number(headers.get("retry-after-ms") || NaN);
  if (ms >= 0) return ms;
  const after = headers.get("retry-after");
  if (!after) return undefined;
  const seconds = Number(after);
  return seconds >= 0 ? seconds * 1000 : Math.max(0, Date.parse(after) - Date.now()) || undefined;
}
