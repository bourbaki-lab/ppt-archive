// Running somebody else's program that the person installed: finding it, and keeping what surrounds it out.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { accessSync, constants, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { places } from "./places.ts";
import { lives } from "./store.ts";
import { STOPPED } from "./trouble.ts";
import { Trouble } from "./types.ts";

export type Name = "codex" | "claude";
const WINDOWS = process.platform === "win32";
const home = (...p: string[]) => join(homedir(), ...p);

/** Folders with one folder a version inside, newest first. */
const versions = (root: string, bin: string) => {
  try {
    return readdirSync(root)
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
      .map((v) => join(root, v, bin));
  } catch {
    return [];
  }
};

/** Where programs usually are. An app started from the Finder is told of none of these. */
const usual = () =>
  WINDOWS
    ? [home(".local/bin"), join(process.env.APPDATA ?? "", "npm"), join(process.env.LOCALAPPDATA ?? "", "Programs/codex"), home(".bun/bin"), home(".volta/bin"), home("scoop/shims")]
    : [
        ...[".local/bin", ".claude/local", ".claude/bin"].map((p) => home(p)),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        ...[".bun/bin", ".npm-global/bin", ".npm/bin", ".volta/bin", ".yarn/bin", "Library/pnpm", ".local/share/pnpm", ".asdf/shims", ".local/share/mise/shims", ".cargo/bin", "bin"].map((p) => home(p)),
        ...versions(home(".nvm/versions/node"), "bin"),
        ...versions(home(".local/share/fnm/node-versions"), "installation/bin"),
        ...versions(home("Library/Application Support/fnm/node-versions"), "installation/bin"),
        "/opt/local/bin",
        // people who only have the desktop app have the program inside it
        "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin",
        "/Applications/Codex.app/Contents/Resources",
      ];

const paths = () => (Object.entries(process.env).find(([k]) => /^path$/i.test(k))?.[1] ?? "").split(delimiter).filter(Boolean);

const runs = (file: string) => {
  try {
    accessSync(file, WINDOWS ? constants.F_OK : constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

const LEAKS = /^(CLAUDECODE|CLAUDE_|ANTHROPIC_|CODEX_|OPENAI_|MCP_|AI_AGENT|RUST_LOG)/i;
const KEPT = /^(CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH|CODEX_HOME)$/i;

/**
 * What the child is told of the world. Left out is everything that another agent hands down when hanjang was started
 * from inside of it, and keys: they are not for every program. One that may have them is given them in `more`.
 */
export function clean(program: string, more: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^path$/i.test(k) && (KEPT.test(k) || !LEAKS.test(k))) env[k] = v;
  let real = program;
  try {
    real = realpathSync(program);
  } catch {}
  // the program may be a script that looks for node next to itself, or where the person has it
  const path = [dirname(program), dirname(real), ...paths(), ...usual(), ...(WINDOWS ? [] : ["/usr/bin", "/bin", "/usr/sbin", "/sbin"])];
  return { ...env, PATH: [...new Set(path)].join(delimiter), ...more };
}

/** A short question to a program: its version, whether it is signed in. `late`: it gave no answer in time, so nothing is known. */
export function short(program: string, args: string[], patience = 5000, env?: Record<string, string>): Promise<{ code: number | null; out: string; err: string; late: boolean }> {
  return new Promise((done) => {
    const child = spawn(program, args, { env: clean(program, env), cwd: tmpdir(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    alive.add(child);
    const said = { out: "", err: "" };
    let settled = false;
    const end = (code: number | null, late = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      alive.delete(child);
      done({ code, ...said, late });
    };
    const timer = setTimeout(() => (void kill(child), end(null, true)), patience);
    child.stdout.setEncoding("utf8").on("data", (b) => (said.out += b));
    child.stderr.setEncoding("utf8").on("data", (b) => (said.err += b));
    child.on("error", () => end(null));
    child.on("close", (code) => end(code));
  });
}
/** For answers that must not be guessed: a busy computer is no reason to call somebody signed out. */
export const LATE = (name: string) => new Trouble("other", `${name}가 대답하지 않습니다. 컴퓨터가 바쁘면 잠시 뒤에 다시 확인해 주세요.`);

/** The login shell knows folders that are nowhere written down. It may be slow, and it may greet first. */
const asked = new Map<Name, Promise<string | undefined>>();
const shell = (name: Name) => {
  if (WINDOWS || !process.env.SHELL) return Promise.resolve(undefined);
  if (!asked.has(name))
    asked.set(
      name,
      short(process.env.SHELL, ["-ilc", `command -v ${name}`], 6000).then(({ out }) => out.split("\n").map((l) => l.trim().replace(/^.*?(?=\/)/, "").replace(/['"]$/, "")).findLast((l) => l.endsWith(`/${name}`) && runs(l))),
    );
  return asked.get(name)!;
};

export type Found = { path: string; version: string };
const known = new Map<string, Found | null>();

/** The program itself, or null when it is not on this computer. The first one that starts counts. */
export async function find(name: Name): Promise<Found | null> {
  const names = WINDOWS ? [`${name}.exe`, `${name}.cmd`] : [name];
  let hung = false;
  const tryOne = async (path: string) => {
    if (!runs(path)) return null;
    const tag = `${path} ${statSync(path).mtimeMs}`;
    if (!known.has(tag)) {
      const { code, out, late } = await short(path, ["--version"], 10_000);
      if (late) return (hung = true), null; // it may do better the next time
      const version = out.match(/\d+\.\d+\.\d+[-\w.]*/)?.[0];
      known.set(tag, code === 0 && version ? { path, version } : null);
    }
    return known.get(tag)!;
  };
  const all = async () => {
    const given = places[name];
    if (given !== undefined) return given ? tryOne(given) : null;
    for (const dir of new Set([...paths(), ...usual()]))
      for (const n of names) {
        const found = await tryOne(join(dir, n));
        if (found) return found;
      }
    const last = await shell(name);
    return last ? tryOne(last) : null;
  };
  const found = await all();
  if (!found && hung) throw LATE(name === "codex" ? "Codex" : "Claude Code");
  return found;
}

/** 2.1.41 is older than 2.1.100 */
export const older = (version: string, than: string) => version.localeCompare(than, "en", { numeric: true }) < 0;

type Process = { pid: number; parent: number; command: string };
const PS = ["-axww", "-o", "pid=,ppid=,command="];
const listed = (text: string): Process[] => [...text.matchAll(/^\s*(\d+)\s+(\d+)\s+(.*)$/gm)].map(([, pid, parent, command]) => ({ pid: Number(pid), parent: Number(parent), command }));
const running = () =>
  new Promise<Process[]>((done) => {
    const ps = spawn("/bin/ps", PS, { stdio: ["ignore", "pipe", "ignore"] });
    let text = "";
    ps.stdout.setEncoding("utf8").on("data", (b) => (text += b));
    ps.on("error", () => done([]));
    ps.on("close", () => done(listed(text)));
  });

/** Everything a process started, found before it is ended: afterwards nobody knows any more whose they were. */
function family(pid: number, all: Process[]): number[] {
  const mine = [pid];
  for (const one of mine) mine.push(...all.filter((p) => p.parent === one).map((p) => p.pid));
  return mine;
}
const send = (pids: number[], signal: NodeJS.Signals) => {
  for (const pid of pids)
    try {
      process.kill(pid, signal);
    } catch {}
};
async function end(pids: number[], gone: Promise<unknown>) {
  send(pids, "SIGTERM");
  let exited = false;
  let timer: Timer | undefined;
  await Promise.race([
    gone.then(() => {
      exited = true;
    }),
    new Promise<void>((done) => {
      timer = setTimeout(done, 1500);
    }),
  ]);
  clearTimeout(timer);
  if (!exited) send(pids, "SIGKILL");
}

const alive = new Set<ChildProcess>();
// too late for anything that takes time, so this one waits for ps
process.on("exit", () => {
  if (!alive.size) return;
  if (WINDOWS) return alive.forEach((c) => void spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }));
  const all = listed(String(spawnSync("/bin/ps", PS, { maxBuffer: 64e6 }).stdout));
  alive.forEach((c) => c.pid && send(family(c.pid, all), "SIGTERM"));
});

/** End a program with everything it started, and be sure of it. */
export async function kill(child: ChildProcess): Promise<void> {
  const { pid } = child;
  if (!pid || child.exitCode !== null || child.signalCode !== null) return;
  if (WINDOWS) return void spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  const all = await running();
  if (child.exitCode !== null || child.signalCode !== null) return;
  await end(family(pid, all), new Promise((done) => child.once("close", done)));
}

export type Run = {
  program: string;
  args: string[];
  env?: Record<string, string>;
  /** the place of this question. It runs in the empty folder in there */
  dir: string;
  input: string;
  signal?: AbortSignal;
  /** each line; a Trouble thrown here ends the program */
  line: (text: string, from: "out" | "err") => void;
  /** how long it may be silent, asked anew each time */
  silence: () => number;
  silent: () => Error;
};

/** Run to the end. Whatever ends it early, a stop, a hang or something it must not do, also ends all it started. */
export function run(r: Run): Promise<number | null> {
  return new Promise((done, fail) => {
    if (r.signal?.aborted) return fail(STOPPED());
    const child = spawn(r.program, r.args, { env: clean(r.program, r.env), cwd: join(r.dir, "empty"), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    alive.add(child);
    writeFileSync(join(r.dir, PID), String(child.pid ?? "")); // for the next hanjang, in case this one is killed
    let over: Error | undefined;
    let last = Date.now();
    const end = (why: Error) => {
      if (over) return;
      over = why;
      void kill(child).then(() => finish(null));
    };
    const stop = () => end(STOPPED());
    const watch = setInterval(() => Date.now() - last > r.silence() && end(r.silent()), Math.min(1000, places.silence / 4));
    const endless = setTimeout(() => end(r.silent()), places.whole);
    let finished = false;
    const finish = (code: number | null) => {
      if (finished) return;
      finished = true;
      clearInterval(watch);
      clearTimeout(endless);
      alive.delete(child);
      r.signal?.removeEventListener("abort", stop);
      if (over) fail(over);
      else done(code);
    };
    r.signal?.addEventListener("abort", stop);
    for (const from of ["out", "err"] as const) {
      const pipe = from === "out" ? child.stdout : child.stderr;
      pipe.setEncoding("utf8");
      let rest = "";
      const hand = (line: string) => {
        if (over || !line.trim()) return;
        try {
          r.line(line, from);
        } catch (e) {
          end(e as Error);
        }
      };
      pipe.on("data", (text: string) => {
        last = Date.now();
        if (rest.length + text.length > 8_000_000) return end(new Trouble("length", "답이 너무 길어 중간에 끊겼습니다. 장 수를 줄이거나 다른 모델을 골라 주세요."));
        const lines = (rest + text).split("\n");
        rest = lines.pop()!;
        lines.forEach(hand);
      });
      pipe.on("end", () => hand(rest));
    }
    child.on("error", (e) => ((over ??= e), finish(null)));
    child.on("close", finish);
    child.stdin.on("error", () => {}); // it may have ended before it read everything
    child.stdin.end(r.input);
  });
}

/** The program is older or newer than what it was asked in, and does not know a word. */
export class NoSuchFlag extends Error {
  constructor(readonly flag: string) {
    super(flag);
  }
}
export const noFlag = (text: string) => text.match(/(?:unexpected argument|unknown option|unrecognized (?:option|argument)s?):? ['"`]?(--?[a-z][-\w]*)/i)?.[1];

const ASK = /^hanjang-ask-(?:(\d+)-)?/;
const PID = "pid";
const HOUR = 3_600_000;

/** An own empty place for one question, gone again afterwards. Its name says which hanjang it belongs to. */
export async function aside<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `hanjang-ask-${process.pid}-`)));
  try {
    return await work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Ends what a killed hanjang left running. Numbers are given out again, so only what still names the folder counts. */
async function endLeft(dir: string) {
  if (WINDOWS) return;
  let pid = 0;
  try {
    pid = Number(readFileSync(join(dir, PID), "utf8"));
  } catch {}
  if (!pid || !lives(pid)) return;
  const all = await running();
  if (!all.find((p) => p.pid === pid)?.command.includes(`${dir}/`)) return;
  const gone = async () => {
    for (let i = 0; i < 40 && lives(pid); i++) await new Promise((done) => setTimeout(done, 50));
  };
  await end(family(pid, all), gone());
}

let swept: Promise<void> | undefined;
/** Once in a run: a hanjang that was killed could not clear up. Its question goes on, and the pictures of the person stay. */
export const sweep = () => (swept ??= clear().catch(() => {}));
async function clear() {
  const home = realpathSync(tmpdir());
  for (const name of readdirSync(home)) {
    const owner = name.match(ASK);
    if (!owner) continue;
    const dir = join(home, name);
    try {
      // no question takes a day, so by then the number belongs to some other program
      const wait = !owner[1] ? HOUR : lives(Number(owner[1])) ? 24 * HOUR : 0;
      if (Date.now() - statSync(dir).mtimeMs < wait) continue;
      await endLeft(dir);
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {} // not ours to clear
  }
}

/**
 * Both programs read marks in a question as orders: an "@/a/file" is replaced by what is in the file, a first "/word" and a
 * "$word" start something of the program. The material may hold such marks. A sign that is not seen takes them apart, and
 * `bare` takes it out of the answer again.
 */
const APART = "\u2060";
export const guard = (text: string) =>
  text
    .replace(/@(?=["'“]?(?:[~/.\\]|[a-z]:))/gi, `@${APART}`)
    .replace(/\$(?=[a-z_])/gi, `$${APART}`)
    .replace(/^(\s*)(?=[/!#])/, `$1${APART}`);
export const bare = (text: string) => text.replaceAll(APART, "");
