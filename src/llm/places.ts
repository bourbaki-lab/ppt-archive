/**
 * Where things are and how long they are waited for. The tests put their own in here.
 * On purpose not taken from the environment: whoever could set that would be handed the keys.
 */
export const places = {
  openai: "https://api.openai.com/v1",
  auth: "https://auth.openai.com",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  /** programs, when they are not to be searched for */
  codex: undefined as string | undefined,
  claude: undefined as string | undefined,
  /** opens a file or an address the way this computer does */
  open: (what: string) => void Bun.spawn(["open", what], { stdio: ["ignore", "ignore", "ignore"] }).unref(),
  /** no sign of life for this long is a hang */
  silence: 4 * 60_000,
  /** a program that shows no signs of life at all while it works gets longer */
  blind: 12 * 60_000,
  /** one question, from the first try to the last word. A small computer needs many minutes, a model that repeats itself needs forever */
  whole: 60 * 60_000,
  /** the first wait before asking again, doubled the next time */
  wait: 1500,
  signIn: 5 * 60_000,
};
