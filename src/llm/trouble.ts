import { Trouble, type Why } from "./types.ts";

/** A trouble that may be over after a while, so asking again is worth it. */
export class Passing extends Trouble {
  constructor(why: Why, message: string, readonly after?: number, options?: ErrorOptions) {
    super(why, message, options);
  }
}

export const STOPPED = () => new Trouble("stopped", "만들기를 멈췄습니다.");

/** What a service said, for whoever looks for the cause. Never with a key in it. */
export function said(text: string, ...secrets: (string | undefined)[]): ErrorOptions {
  for (const s of secrets) if (s) text = text.replaceAll(s, "(지움)");
  text = text.replace(/\b(sk|key|sess|eyJ|AIza|AQ\.|oaiapp|rt)[-_.\w]{10,}/g, "(지움)").replace(/\s+/g, " ");
  return { cause: new Error(text.slice(0, 400)) };
}

/** "12월 24일 오전 1:45" */
export function clock(at: number): string {
  const near = new Date(at).toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat("ko-KR", { ...(near ? {} : { month: "long", day: "numeric" }), hour: "numeric", minute: "2-digit" }).format(at);
}

/** When a limit is over, out of words like "try again at Dec 24th, 2026 1:45 AM", "in 3 hours 20 minutes", "resets 3pm" or "regain access on 2026-09-01 at 00:00 UTC". */
export function until(text: string, now = Date.now()): number | undefined {
  const span = text.match(/\bin ((?:\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|hr|h|minutes?|mins?|min|m|seconds?|secs?|sec|s|ms)\b[\s,]*(?:and\s+)?)+)/i)?.[1];
  if (span) {
    const unit = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 } as Record<string, number>;
    return now + [...span.matchAll(/(\d+(?:\.\d+)?)\s*(ms|[dhms])/gi)].reduce((sum, [, n, u]) => sum + Number(n) * (u.toLowerCase() === "ms" ? 1 : unit[u.toLowerCase()]), 0);
  }
  const hit = text.match(/(?:again at|regain access on|resets?(?: at| on)?)\s+((?:[^.()·|]|\.(?=\d))+)(?:\s*\((UTC|GMT)\))?/i);
  const at = hit?.[1].trim();
  if (!hit || !at) return undefined;
  const tz = hit[2] || (/\b(?:UTC|GMT)\b/i.test(at) ? "UTC" : "");
  const cleaned = at.replace(/(\d)(st|nd|rd|th)\b/, "$1").replace(/\bat\b/, "").replace(/(\d)\s*([ap]m)/i, "$1 $2");
  const day = Date.parse(tz && !/\b(?:UTC|GMT)\b|Z$/i.test(cleaned) ? `${cleaned} ${tz}` : cleaned);
  if (day > now) return day;
  const hour = at.match(/^(\d{1,2})(?::(\d\d))?\s*([ap])m(?:\s*(?:UTC|GMT))?$/i);
  if (!hour) return undefined;
  const next = new Date(now);
  const h = (Number(hour[1]) % 12) + (hour[3].toLowerCase() === "p" ? 12 : 0);
  const m = Number(hour[2] ?? 0);
  if (tz) next.setUTCHours(h, m, 0, 0);
  else next.setHours(h, m, 0, 0);
  return next.getTime() > now ? next.getTime() : next.getTime() + 86_400_000;
}

export const again = (at?: number) => (at ? ` ${clock(at)} 이후에 다시 쓸 수 있습니다.` : " 잠시 뒤에 다시 시도해 주세요.");

/** The same few things go wrong everywhere. The service is named, so that the person knows where to look. */
export const words = {
  key: (service: string) => `${service}에서 키를 받아들이지 않았습니다. 설정에서 키를 다시 넣어 주세요.`,
  model: (service: string) => `${service}에서 고른 모델을 쓸 수 없습니다. 설정에서 다른 모델을 골라 주세요.`,
  spent: (service: string) => `${service}에 남은 금액이 없습니다. 결제 정보를 확인하거나 다른 연결을 골라 주세요.`,
  capped: (service: string, at?: number) => `${service}에 정해진 사용 한도를 다 썼습니다.${at ? again(at) : ""} ${service}의 결제 설정에서 한도를 확인하거나 다른 연결을 골라 주세요.`,
  long: () => "자료가 이 모델이 한 번에 읽을 수 있는 길이를 넘었습니다. 자료를 나누거나 더 큰 모델을 골라 주세요.",
  cut: () => "답이 너무 길어 중간에 끊겼습니다. 장 수를 줄이거나 다른 모델을 골라 주세요.",
  busy: (service: string) => `${service}에 요청이 몰려 답을 받지 못했습니다. 잠시 뒤에 다시 시도해 주세요.`,
  refused: (service: string) => `${service} 모델이 이 자료로는 답하지 않겠다고 했습니다. 자료의 내용을 확인하거나 다른 모델을 골라 주세요.`,
  silent: (service: string) => `${service}에서 오랫동안 대답이 없어 멈췄습니다. 다시 시도해 주세요.`,
  endless: (service: string) => `${service}의 답이 한 시간이 지나도 끝나지 않아 멈췄습니다. 장 수를 줄이거나 다른 모델을 골라 주세요.`,
  net: (service: string) => `${service}에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.`,
  odd: (service: string) => `${service}에서 알 수 없는 답이 왔습니다. 다시 시도하거나 다른 모델을 골라 주세요.`,
};
