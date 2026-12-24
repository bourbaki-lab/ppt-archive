// Checks the app with a server that stands in for hanjang and real mouse and key events. Nothing shows on the screen.
//   bun app/test.ts              everything, about half a minute
//   bun app/test.ts --shots DIR  also leaves pictures of the opening and the failing window
// Run by the app instead of src/cli.ts, this same file is the stand-in server.
import { $ } from "bun";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const ID = "com.hanjang.trial";
const SOURCES = ["App.swift", "Page.swift", "Cover.swift", "Server.swift"];
if (process.argv[2] === "app") await standIn();
else await check();

async function standIn(): Promise<void> {
  const mode = process.env.TRIAL_MODE ?? "";
  console.error("\u001b[33m가상 서버가 켜짐\u001b[0m");
  const ends = async () => {
    for await (const _ of Bun.stdin.stream());
    process.exit();
  };
  if (mode === "stubborn") process.on("SIGTERM", () => {});
  else void ends();
  if (mode === "dies") {
    console.error("설정 파일을 읽지 못함");
    process.exit(3);
  }
  if (mode === "silent") return void setInterval(() => {}, 1000);

  const key = crypto.randomUUID();
  const file = (type: string, more = {}) => ({ headers: { "content-type": type, ...more } });
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    fetch(ask) {
      const url = new URL(ask.url);
      if (mode === "mute") return new Promise<Response>(() => {});
      if (url.pathname === "/facts") return Response.json({ args: process.argv.slice(2), cwd: process.cwd(), pid: process.pid, quiet: process.env.BUN_ENABLE_CRASH_REPORTING, seen: ask.headers.get("user-agent") });
      if (url.pathname === "/die") return setTimeout(() => (console.error("엔진이 뜻밖에 멈춤"), process.exit(7)), 50), new Response("bye");
      if (url.pathname === "/deck.pptx") return new Response("PK deck", file("application/octet-stream"));
      if (url.pathname === "/report") return new Response("PK report", file("application/pdf", { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent("가상 보고.pdf")}` }));
      if (url.pathname === "/none.pptx") return new Response("없음", { status: 404 });
      if (url.pathname === "/slow.png") return new Promise<Response>(() => {});
      if (url.pathname === "/frame") return new Response(`<meta charset=utf-8><a id=in href="https://example.com/frame">틀 안의 링크</a><script>setTimeout(() => { window.open("https://example.com/pushy"); }, 100)</script>`, file("text/html"));
      if (url.searchParams.get("k") !== key) return new Response("열쇠가 없음", { status: 403 });
      // as strict as the real one: what the app calls in the page has to get through
      return new Response(PAGE, file("text/html; charset=utf-8", { "content-security-policy": "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-src 'self' https:" }));
    },
  });
  const url = mode === "deaf" ? `http://127.0.0.1:${server.port}/?k=${key}` : `${server.url}?k=${key}`;
  if (mode === "deaf") await server.stop(true);
  await Bun.sleep(300);
  console.log("시작하는 말. 이 줄은 주소가 아니다");
  console.log(JSON.stringify({ url }));
  // More than a pipe holds: an app that stops reading would stop the server here.
  for (let n = 0; n < 2000; n++) console.log("덧붙는 말 ".repeat(10));
}

const PAGE = `<!doctype html><meta charset="utf-8"><title>PPT 아카이브 시험</title>
<style>body{font:16px sans-serif;margin:20px} a,button,label,input{display:block;margin:6px 0;width:260px;height:22px} #zone{width:400px;height:120px;background:#eee} iframe{width:300px;height:60px}</style>
<h1>가상 자료 시험 화면</h1>
<input id="files" type="file" multiple accept=".docx,.pptx,.xlsx,.pdf,.html">
<input id="one" type="file" accept="image/*">
<input id="odd" type="file" accept=".docx,모르는것">
<div id="zone">여기에 놓기</div>
<a id="out" href="https://example.com/link">바깥 링크</a>
<a id="blank" href="https://example.com/blank" target="_blank">새 창 링크</a>
<button id="open" onclick="window.open('https://example.com/open')">새 창</button>
<button id="own" onclick="window.open('/facts?own')">우리 주소의 새 창</button>
<button id="go" onclick="location.href='https://example.com/go'">옮겨 가기</button>
<a id="settings-app" href="x-apple.systempreferences:com.apple.preference">다른 앱 주소</a>
<a id="save" href="/deck.pptx" download="가상 발표.pptx">저장</a>
<a id="report" href="/report">보고서</a>
<a id="none" href="/none.pptx" download="없는 발표.pptx">없는 파일</a>
<button id="blob" onclick="const a=document.createElement('a');a.href=window.URL.createObjectURL(new Blob(['PK blob']));a.download='조각.pptx';a.click()">조각 저장</button>
<iframe src="/frame"></iframe>
<img src="/slow.png" width="1" height="1">
<script>
  const seen = window.seen = { files: [], drops: [], taken: [], settings: 0, picked: 0, born: Date.now() };
  const read = async (list) => Promise.all([...list].map(async (f) => ({ name: f.name.normalize("NFC"), type: f.type, text: await f.text() })));
  for (const id of ["files", "one", "odd"]) document.getElementById(id).onchange = async (e) => { seen.files = await read(e.target.files); };
  const zone = document.getElementById("zone");
  zone.ondragover = (e) => e.preventDefault();
  zone.ondrop = async (e) => { e.preventDefault(); seen.drops = await read(e.dataTransfer.files); };
  window.hanjangPick = () => { seen.picked++; document.getElementById("files").click(); };
  window.hanjangSettings = () => { seen.settings++; };
  window.hanjangBusy = async () => window.working === true;
  setTimeout(() => { window.hanjangTake = (files) => { seen.taken.push(...files.map((f) => ({ ...f, text: new TextDecoder().decode(Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))) }))); }; }, 400);
</script>`;

async function check(): Promise<void> {
  const here = import.meta.dir;
  const work = mkdtempSync(join(tmpdir(), "hanjang-app-"));
  const inside = join(work, "trial.app/Contents");
  const shots = process.argv[2] === "--shots" ? process.argv[3] : "";
  const run = join(inside, "MacOS/trial");
  const env = { ...process.env, HANJANG_SERVER: join(here, "test.ts"), HANJANG_BUN: process.execPath, TRIAL_DESK: join(work, "desk"), TRIAL_SHOTS: shots };
  let wrong = 0;
  const say = (what: string, good: boolean, seen: unknown = "") => {
    if (!good) wrong++;
    console.log(good ? `좋음  ${what}` : `틀림  ${what}  →  ${seen}`);
  };
  const alive = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  const gone = async (pid: number, seconds: number) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end && alive(pid); ) await Bun.sleep(50);
    return !alive(pid);
  };

  try {
    for (const folder of [join(inside, "MacOS"), join(inside, "Resources/hanjang"), join(work, "main"), join(work, "desk")]) mkdirSync(folder, { recursive: true });
    if (shots) mkdirSync(shots, { recursive: true });
    copyFileSync(join(here, "test.swift"), join(work, "main/main.swift")); // Swift reads top-level code only from a main.swift
    const { plist } = await import("./build.ts");
    await plist(join(inside, "Info.plist"), { CFBundleIdentifier: ID, CFBundleExecutable: "trial", LSUIElement: true, CFBundleDocumentTypes: [] });
    const made = await $`swiftc -D TRIAL -suppress-warnings -target arm64-apple-macos13.3 ${join(work, "main/main.swift")} ${SOURCES.map((s) => join(here, s))} -o ${run}`.quiet().nothrow();
    if (made.exitCode !== 0) throw new Error(made.stderr.toString());

    const main = Bun.spawn([run], { env, stdout: "pipe", stderr: "pipe", timeout: 180_000 });
    const [said, grumbled, code] = await Promise.all([new Response(main.stdout).text(), new Response(main.stderr).text(), main.exited]);
    console.log(said.trim());
    wrong += said.match(/^틀림/gm)?.length ?? 0;
    const last = Number(said.match(/^서버 (\d+)$/m)?.[1]);
    say("'끝내기'를 고르면 앱이 꺼진다", code === 0 && last > 0, `${code} ${grumbled.slice(-600)}`);
    say("앱이 꺼지면 서버도 없다", last > 0 && (await gone(last, 1)), last);

    for (const [mode, what, sure] of [["", "앱을 강제로 끄면 서버도 끝난다", 5], ["SIGSEGV", "앱이 고장 나 꺼져도 서버가 끝난다", 5]] as const) {
      const held = Bun.spawn([run, "hold"], { env, stdout: "pipe", stderr: "ignore", timeout: 60_000 });
      let words = "";
      for await (const part of held.stdout) if (/^서버 \d+\n/m.test((words += new TextDecoder().decode(part)))) break;
      const pid = Number(words.match(/^서버 (\d+)$/m)?.[1]);
      const was = alive(pid);
      held.kill(mode || "SIGKILL");
      await held.exited;
      say(what, was && (await gone(pid, sure)), `${pid} ${was}`);
    }

    const stubborn = Bun.spawn([run, "leave"], { env: { ...env, TRIAL_MODE: "stubborn" }, stdout: "pipe", stderr: "ignore", timeout: 60_000 });
    const pid = Number((await new Response(stubborn.stdout).text()).match(/^서버 (\d+)$/m)?.[1]);
    say("끝나지 않으려는 서버도 앱과 함께 없어진다", (await stubborn.exited) === 0 && pid > 0 && (await gone(pid, 1)), pid);
  } finally {
    const kept = ["WebKit", "Caches", "HTTPStorages", "Saved Application State", "Preferences"].flatMap((place) => [ID, `${ID}.savedState`, `${ID}.plist`].map((name) => join(homedir(), "Library", place, name)));
    await $`defaults delete ${ID}`.quiet().nothrow();
    await $`/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u ${join(work, "trial.app")}`.quiet().nothrow();
    for (const path of [work, ...kept]) rmSync(path, { recursive: true, force: true });
  }
  console.log(wrong ? `틀린 것 ${wrong}개` : "모두 좋음");
  process.exit(wrong ? 1 : 0);
}
