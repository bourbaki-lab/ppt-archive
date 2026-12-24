export type Image = { bytes: Buffer; ext: "png" | "jpeg" | "gif" };

/** One question to a model: words in, words out. No tools, no memory of earlier questions. */
export type Ask = {
  system: string;
  prompt: string;
  images?: Image[];
  effort?: "low" | "medium" | "high";
  signal?: AbortSignal;
  /** called with each new piece of the answer, where the model gives it piece by piece */
  onText?: (piece: string) => void;
};

export interface Model {
  /** for the person: "ChatGPT · GPT-6.2 Sol". It may say more once the model has answered, and which one that was is known */
  readonly name: string;
  /** can look at pictures */
  sees: boolean;
  /** how many characters of material one question may hold */
  room: number;
  /** how many questions it takes at the same time */
  hands: number;
  ask(a: Ask): Promise<string>;
}

/** login: sign in again. limit: the plan or the key is used up for now. model: no such model. length: the question is too long. */
export type Why = "login" | "limit" | "model" | "network" | "length" | "stopped" | "other";

/** Something went wrong on the way to a model. The message is shown to the person as it is: plain Korean, and what to do next. */
export class Trouble extends Error {
  constructor(readonly why: Why, message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

export type LinkId = "chatgpt" | "codex" | "claude-code" | "anthropic" | "openai" | "gemini" | "custom";

/** One way to reach a model, as the settings screen shows it. */
export type Link = {
  id: LinkId;
  name: string;
  /** plan: a subscription the person already pays for. key: an API key, billed by use. local: a server of one's own */
  by: "plan" | "key" | "local";
  /** ready: can be used now. login: has to sign in. missing: the program is not installed. off: nothing entered yet */
  state: "ready" | "login" | "missing" | "off";
  /** one line for the person: whose account, or what to do next */
  note: string;
  /** where a server of one's own is, whatever became of it */
  address?: string;
  /** signed in with a Claude subscription, which Anthropic does not let other apps ask with: said below the line, where it is chosen */
  warned?: true;
  /** nobody knows yet: the program has not answered in time. The state says nothing then, and it is worth asking again */
  checking?: true;
  /** what can be picked, best first. Empty when it is not known yet */
  models: { id: string; name: string }[];
  /** where to get the program or the key */
  help?: string;
};

/** What the person chose. */
export type Choice = { link: LinkId; model?: string };
