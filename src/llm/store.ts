// What is remembered between runs: the choice, keys and sign-ins. One small file that only the person can read.
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { STOPPED } from "./trouble.ts";
import type { Choice } from "./types.ts";

export type Entry = { id: string; name: string };
export type Known = Entry & { room?: number; sees?: boolean; /** the most tokens it may answer with */ most?: number; efforts?: boolean };

export type KeyLink = { key: string; models: Known[]; seen: number; /** the service turned the key down since */ bad?: boolean };
export type CustomLink = { address: string; key?: string; model?: string; models: Known[]; seen: number; bad?: boolean };
export type ChatGpt = {
  /** the name this computer goes by at OpenAI, made once and kept */
  host: string;
  /** the registration OpenAI issued, with whose it is */
  client?: string;
  sub?: string;
  email?: string;
  access?: string;
  refresh?: string;
  id?: string;
  until?: number;
  /** false when the person did not let the plan be used */
  plan?: boolean;
  /** why OpenAI turned this account down, for the person, until the next sign-in */
  bad?: string;
  /** this account is not the one that is wanted, so the next sign-in asks for a registration of its own */
  other?: boolean;
  models?: Known[];
  seen?: number;
};
/** Which model answered when Claude Code was asked for "opus", by the version of the program: another version may mean another one. */
export type Claude = { version: string; ran: Record<string, string> };
export type Kept = { choice?: Choice; anthropic?: KeyLink; openai?: KeyLink; gemini?: KeyLink; custom?: CustomLink; chatgpt?: ChatGpt; claude?: Claude };

const place = () =>
  process.platform === "darwin"
    ? join(homedir(), "Library/Application Support/hanjang")
    : process.platform === "win32"
      ? join(process.env.APPDATA || join(homedir(), "AppData/Roaming"), "hanjang")
      : join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "hanjang");

export const dataHome = process.env.HANJANG_DATA || place();
const FILE = join(dataHome, "links.json");

export const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done) => {
    if (signal?.aborted) return done();
    const end = () => (clearTimeout(timer), signal?.removeEventListener("abort", end), done());
    const timer = setTimeout(end, ms);
    signal?.addEventListener("abort", end);
  });

/** Whoever stops does not wait any longer. What is under way goes on by itself, so that nothing is lost that comes only once. */
export function orStop<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((done, fail) => {
    const stop = () => fail(STOPPED());
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop);
    work.then(done, fail).finally(() => signal.removeEventListener("abort", stop));
  });
}

export function kept(): Kept {
  try {
    return JSON.parse(readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
}

function readKept(): Kept {
  let raw: string;
  try {
    raw = readFileSync(FILE, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new SyntaxError("invalid links.json");
  return parsed as Kept;
}

const home = () => {
  mkdirSync(dataHome, { recursive: true, mode: 0o700 });
  chmodSync(dataHome, 0o700); // the folder may have been there already, and wider open
};

function write(all: Kept) {
  home();
  const fresh = `${FILE}.${process.pid}.new`;
  rmSync(fresh, { force: true });
  writeFileSync(fresh, JSON.stringify(all, null, 1), { mode: 0o600 });
  renameSync(fresh, FILE);
}

const lines = new Map<string, Promise<unknown>>();
const STALE = 60_000;

const inside = (dir: string) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Is there a program of this person with that number? */
export const lives = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/**
 * One at a time, in this program and between two running hanjangs. The lock is a folder that holds the number of whose it is.
 * It is moved into its place as a whole, which works only while nothing or an empty folder is there.
 */
export function locked<T>(name: string, work: () => Promise<T> | T): Promise<T> {
  const mine = (lines.get(name) ?? Promise.resolve()).then(async () => {
    home();
    const [me, door] = [String(process.pid), join(dataHome, `${name}.lock`)];
    const ready = join(dataHome, `${name}.${me}`);
    mkdirSync(ready, { recursive: true, mode: 0o700 });
    writeFileSync(join(ready, me), "");
    const open = (who: string) => {
      rmSync(join(door, who), { force: true });
      try {
        rmdirSync(door);
      } catch {} // somebody else has it by now
    };
    for (;;) {
      try {
        utimesSync(ready, new Date(), new Date());
        renameSync(ready, door);
        break;
      } catch (e) {
        if (!/ENOTEMPTY|EEXIST|EPERM|EACCES/.test(String((e as NodeJS.ErrnoException).code))) throw e;
        const age = Date.now() - (statSync(door, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        const [who] = inside(door);
        // killed while it held it, or asleep for so long that nobody waits
        if (who && (!lives(Number(who)) || age > STALE)) open(who);
        else if (!who && age > STALE) {
          try {
            rmdirSync(door);
          } catch {}
        } else await pause(40);
      }
    }
    try {
      return await work();
    } finally {
      open(me);
    }
  });
  lines.set(name, mine.catch(() => {}));
  return mine;
}

/** Change what is kept. The file is read again first, so what another hanjang wrote meanwhile stays. */
export const change = (edit: (all: Kept) => void) =>
  locked("links", () => {
    const all = readKept();
    edit(all);
    write(all);
  });
