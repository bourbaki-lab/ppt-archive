// The screen of hanjang: a small server that only this computer can reach, and only with the word it was started with.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { findChrome } from "../browser.ts";
import { designs, HOME } from "../designs.ts";
import { choice, choose, connect, dataHome, disconnect, links, signIn, tryOut } from "../llm/index.ts";
import { Trouble, type LinkId } from "../llm/types.ts";
import { FEWEST, MANIEST } from "../make/types.ts";
import { KINDS, type Attached } from "../material/index.ts";
import { catalogue, deckFile, decks, dropDeck, Job, shut, stockShot, underWay } from "./jobs.ts";

const UI = join(import.meta.dir, "ui");
const LINKS: LinkId[] = ["chatgpt", "codex", "claude-code", "anthropic", "openai", "gemini", "custom"];
/** Brochures full of photographs are heavy. All of it is held in memory while a job lasts. */
const MOST = 1024 ** 3;
/** As many slides as can be made of the number that was asked for, 0 when there is none. */
const countOf = (v: unknown) => (Number(v) > 0 ? Math.min(MANIEST, Math.max(FEWEST, Math.round(Number(v)))) : 0);

/** Open a file or an address with whatever this computer uses for it. */
export function openOutside(what: string) {
  const command = process.platform === "darwin" ? ["open", what] : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", what] : ["xdg-open", what];
  Bun.spawn(command, { stdio: ["ignore", "ignore", "ignore"] }).unref();
}

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "cache-control": "no-store" } });
const refuse = (message: string, status = 400, more: object = {}) => json({ error: message, ...more }, status);
const attachment = (name: string) => ({ "content-disposition": `attachment; filename="hanjang${name.slice(name.lastIndexOf("."))}"; filename*=UTF-8''${encodeURIComponent(name)}` });

export async function serve(port = 0) {
  const token = randomBytes(24).toString("hex");
  const tokenBytes = Buffer.from(token);
  const jobs = new Map<string, Job>();
  const same = (given: string | null) => {
    if (!given) return false;
    const bytes = Buffer.from(given);
    return bytes.byteLength === tokenBytes.byteLength && timingSafeEqual(bytes, tokenBytes);
  };
  const readJson = async <T>(request: Request): Promise<T | null> => {
    try {
      const value = await request.json();
      return value && typeof value === "object" ? (value as T) : null;
    } catch {
      return null;
    }
  };
  const bundle = Bun.build({ entrypoints: [join(UI, "app.ts")], target: "browser", minify: false });

  const page = async (path: string): Promise<Response> => {
    const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
    if (path === "/") return new Response(Bun.file(join(UI, "index.html")), { headers: { ...headers, "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" } });
    if (path === "/app.css") return new Response(Bun.file(join(UI, "app.css")), { headers });
    if (path === "/app.js") {
      const built = await bundle;
      return new Response(built.outputs[0], { headers: { ...headers, "content-type": "text/javascript; charset=utf-8" } });
    }
    const preview = path.match(/^\/previews\/([a-z0-9-]+)\.webp$/)?.[1];
    if (preview && designs().some((d) => d.id === preview)) return new Response(Bun.file(join(HOME, "docs/previews", `${preview}.webp`)), { headers: { "cache-control": "max-age=3600" } });
    return refuse("없는 주소입니다.", 404);
  };

  const api = async (request: Request, path: string[]): Promise<Response> => {
    const [what, id, act, a, b] = path;
    const post = request.method === "POST";
    if (what === "state") return json({ links: await links(id === "fresh"), choice: choice(), chrome: !!findChrome(), decks: await decks(), kinds: KINDS, most: MOST });
    if (what === "links" && post && LINKS.includes(id as LinkId)) {
      const link = id as LinkId;
      let first = false;
      const given = (await request.json().catch(() => ({}))) as { key?: string; address?: string; model?: string; another?: boolean };
      if (act === "connect") await connect(link, given);
      else if (act === "disconnect") await disconnect(link);
      else if (act === "signin") {
        const { open, done } = await signIn(link, { another: !!given.another });
        if (open) openOutside(open);
        await done;
        // The first time, the person is told whose plan it uses.
        const told = Bun.file(join(dataHome, "chatgpt-told"));
        if (link === "chatgpt" && !(await told.exists())) (first = true), await Bun.write(told, "");
      } else return refuse("없는 일입니다.", 404);
      if (act !== "disconnect") await choose({ link }); // whoever connects something wants to use it
      const now = await links();
      for (const job of jobs.values()) job.relink(act === "disconnect" ? link : undefined);
      return json({ links: now, choice: choice(), first });
    }
    if (what === "choice" && post) {
      const body = await readJson<{ link: LinkId; model?: string }>(request);
      if (!body) return refuse("요청 형식이 올바르지 않습니다.", 400);
      const before = JSON.stringify(choice());
      await choose(body);
      const same = JSON.stringify(choice()) === before;
      for (const job of jobs.values()) if (!same || !job.linked) job.relink();
      return json({ links: await links(), choice: choice() });
    }
    if (what === "try" && post) {
      const body = await readJson<{ link: LinkId; model?: string }>(request);
      if (!body) return refuse("요청 형식이 올바르지 않습니다.", 400);
      return json(await tryOut(body));
    }
    if (what === "designs") return json(await catalogue());
    if (what === "stock" && Number.isInteger(Number(act)) && Number(act) > 0 && Number(act) <= (designs().find((d) => d.id === id)?.slides.length ?? 0)) return new Response(new Uint8Array(await stockShot(id, Number(act))), { headers: { "content-type": "image/jpeg", "cache-control": "max-age=3600" } });
    if (what === "decks") {
      if (request.method === "DELETE") return await dropDeck(id), json({ decks: await decks() });
      const file = await deckFile(id, act === "pptx" || act === "html" ? act : Number(a));
      if (!file || !(await Bun.file(file.path).exists())) return refuse("지워졌거나 없는 발표입니다.", 404);
      if (post) return openOutside(file.path), json({});
      return new Response(Bun.file(file.path), { headers: act === "slide" ? { "cache-control": "max-age=3600" } : { ...attachment(file.name), "cache-control": "no-store" } });
    }
    if (what === "jobs") {
      if (!id && post) {
        const form = await request.formData();
        const files: Attached[] = await Promise.all(form.getAll("file").filter((f): f is File => f instanceof File).map(async (f) => ({ name: f.name.normalize("NFC"), bytes: Buffer.from(await f.arrayBuffer()) })));
        if (!files.length) return refuse("파일을 하나 넘게 올려 주세요.");
        // The person agreed to give the material to the one on the screen, and to no other.
        const shown = form.get("link");
        if (shown && shown !== choice()?.link) return refuse("쓰는 LLM이 바뀌었습니다. 아래에 적힌 이름을 보고 다시 눌러 주세요.", 409, { why: "link", links: await links(), choice: choice() });
        if (form.get("instead") !== "1" && [...jobs.values()].some((j) => j.running)) return refuse("만들고 있는 발표가 있습니다.", 409, { why: "running" });
        for (const old of jobs.values()) old.replaced();
        jobs.clear(); // one person, one job at a time: the material of the last one is let go
        const job = new Job(files, { words: String(form.get("words") ?? "").slice(0, 2000), slides: countOf(form.get("slides")), anew: form.get("anew") === "1" });
        jobs.set(job.id, job);
        void job.start();
        return json({ id: job.id });
      }
      const job = jobs.get(id);
      if (!job) return refuse("끝났거나 없는 작업입니다. 자료를 다시 올려 주세요.", 404);
      if (act === "events") return events(job, request.signal);
      const shot = act === "sample" ? job.sampleShot(a, Number(b)) : act === "slide" ? job.slideShot(Number(a)) : undefined;
      if (shot) return new Response(new Uint8Array(shot), { headers: { "content-type": "image/png", "cache-control": "max-age=3600" } });
      if (!post) return refuse("아직 없는 그림입니다.", 404);
      if (act === "pick") void job.pick(a);
      else if (act === "own") job.convert(a);
      else if (act === "count") void job.rearrange({ slides: countOf(a) });
      else if (act === "anew") void job.rearrange({ anew: a === "1" });
      else if (act === "back") void job.back();
      else if (act === "retry") void job.retry();
      else if (act === "stop") job.stop(), jobs.delete(id);
      else return refuse("없는 일입니다.", 404);
      return json({});
    }
    return refuse("없는 주소입니다.", 404);
  };

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    maxRequestBodySize: MOST,
    idleTimeout: 0,
    async fetch(request) {
      const url = new URL(request.url);
      // Another page in the person's browser may call this address too, or give it a name of its own.
      if (request.headers.get("host") !== `127.0.0.1:${server.port}`) return refuse("이 주소로는 열 수 없습니다.", 403);
      const origin = request.headers.get("origin");
      if (origin && origin !== `http://127.0.0.1:${server.port}`) return refuse("다른 곳에서 온 요청입니다.", 403);
      try {
        if (!url.pathname.startsWith("/api/")) return await page(url.pathname);
        if (!same(request.headers.get("x-hanjang") ?? (request.method === "GET" ? url.searchParams.get("k") : null))) return refuse("PPT 아카이브를 다시 켜 주세요.", 401);
        let parts: string[];
        try {
          parts = url.pathname.slice(5).split("/").map(decodeURIComponent);
        } catch {
          return refuse("잘못된 주소입니다.", 400);
        }
        return await api(request, parts);
      } catch (e) {
        if (e instanceof Trouble) return refuse(e.message);
        console.error(e);
        return refuse("뜻밖의 문제가 생겼습니다. 다시 해 보세요.", 500);
      }
    },
  });
  return { url: `http://127.0.0.1:${server.port}/?k=${token}`, busy: underWay, stop: async () => (jobs.forEach((j) => j.stop()), await server.stop(true), await shut()) };
}

/** What the screen shows about a job, one line of JSON for every change, as long as the screen is open. */
function events(job: Job, signal: AbortSignal): Response {
  let off = () => {};
  let last = "";
  const words = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(to) {
      let done = false;
      let unwatch = () => {};
      const beat = setInterval(() => send(""), 15_000);
      off = () => {
        if (done) return;
        done = true;
        clearInterval(beat);
        unwatch();
        try {
          to.close();
        } catch {}
      };
      const send = (s: string) => {
        if (done) return;
        try {
          to.enqueue(words.encode(s + "\n"));
        } catch {
          off();
        }
      };
      if (signal.aborted) return void off();
      unwatch = job.watch((v) => {
        const now = JSON.stringify(v);
        if (now !== last) send((last = now));
      });
      if (done) unwatch();
      else signal.addEventListener("abort", () => off(), { once: true });
    },
    cancel: () => off(),
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}
