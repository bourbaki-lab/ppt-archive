import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { lastChild } from "./hold.ts"; // before playwright
import { chromium, type Browser, type Page } from "playwright-core";
import { SLIDE } from "./types.ts";

const ON_A_MAC = ["Google Chrome", "Chromium", "Microsoft Edge"].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);
const PLACES = [
  process.env.HANJANG_CHROME,
  ...ON_A_MAC,
  // Without an administrator's password a Mac program goes into the person's own folder.
  ...ON_A_MAC.map((path) => join(homedir(), path)),
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

export const findChrome = () => PLACES.find((p) => p && existsSync(p));

// Bun now and then misses what Chrome says, on a busy Mac about once in some hundred times: that it is ready, or that
// it has shut. So neither is waited for without end, and a Chrome that stays silent is replaced by a new one.
export async function openBrowser(chrome = findChrome(), patience = 30_000): Promise<Browser> {
  if (!chrome) throw new Error("크롬을 찾지 못했습니다. 설치하거나 HANJANG_CHROME에 실행 파일 경로를 넣어 주세요.");
  // Chrome also calls home on its own, whatever page it shows. With no address to be found, it cannot.
  // Files that somebody sent are opened in it with their scripts running, so it keeps the walls round every page that
  // playwright would take down. Some Linux machines cannot put them up, and only there it goes on without.
  const launch = (chromiumSandbox = true) => chromium.launch({ executablePath: chrome, timeout: patience, chromiumSandbox, args: ["--host-resolver-rules=MAP * ~NOTFOUND"] });
  const browser = await launch().catch((e: Error) => launch(!(process.platform === "linux" && /no usable sandbox|without --no-sandbox|sandboxing failed/i.test(e.message))));
  const child = (browser as unknown as { process?: () => { kill(sig?: NodeJS.Signals): unknown } | null }).process?.() ?? lastChild();
  const close = browser.close.bind(browser);
  browser.close = () =>
    new Promise<void>((done, fail) => {
      const late = setTimeout(() => (child?.kill("SIGKILL"), done()), 3000);
      close().then(done, fail).finally(() => clearTimeout(late));
    });
  return browser;
}

/** Call this last. Whatever is still being waited for, the command ends once its words are out. */
export const leave = () => process.stdout.end(() => process.exit());

/** Code that has to run inside the page, bundled once. */
let bundled: Promise<string> | null = null;
export function pageScript(): Promise<string> {
  return (bundled ??= (async () => {
    const built = await Bun.build({
      entrypoints: [join(dirname(import.meta.path), "page/index.ts")],
      target: "browser",
      format: "iife",
    });
    if (!built.success) throw new Error("화면 코드 묶기 실패: " + built.logs.join("\n"));
    return built.outputs[0].text();
  })().catch((e) => {
    bundled = null;
    throw e;
  }));
}

export type Deck = {
  page: Page;
  count: number;
  size: { w: number; h: number };
  problems: string[];
  /** Put one slide on the screen, counted from 0. False when it cannot be seen, which is then one of the problems. */
  show(index: number): Promise<boolean>;
  close(): Promise<void>;
};

/** Open a deck with the network shut off: a deck must be one self-contained file. */
export async function openDeck(browser: Browser, file: string, scale = 1): Promise<Deck> {
  const page = await browser.newPage({
    viewport: { width: SLIDE.w, height: SLIDE.h },
    deviceScaleFactor: scale,
    reducedMotion: "reduce",
  });
  const safeDecode = (s: string) => {
    try {
      return decodeURI(s);
    } catch {
      return s;
    }
  };
  try {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push("스크립트 오류: " + e.message));
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const [, src] = m.text().match(/'([^']+)'[^']*violates the following Content Security Policy directive: "(?:img|font|media)-src/) ?? [];
      problems.push(src ? `밖의 파일을 읽지 않는 덱이라 ${safeDecode(src).split("/").pop()} 파일이 보이지 않음: data: 주소로 넣기` : "콘솔 오류: " + m.text());
    });
    await page.route(/^https?:/, (route) => {
      problems.push("외부 요청: " + route.request().url());
      return route.abort();
    });
    await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.addStyleTag({ content: ".hud{display:none!important}" }).catch(() => page.evaluate(() => document.querySelectorAll(".hud").forEach((e) => e.setAttribute("hidden", ""))));
    const count = await page.evaluate(() => document.querySelectorAll(".deck > .scene").length);
    if (!count) throw new Error(`${file}: 슬라이드가 없습니다(.deck > section.scene).`);
    const [w, h] = await page.evaluate(() => (document.querySelector<HTMLElement>(".deck")?.dataset.size ?? "").split("x").map(Number));
    const okDim = (n: number) => Number.isInteger(n) && n >= 100 && n <= 4096;
    const size = okDim(w) && okDim(h) ? { w, h } : SLIDE;
    await page.setViewportSize({ width: size.w, height: size.h });
    // Not as a <script>: a sealed deck lets in none but its own.
    await page.evaluate(await pageScript());
    const show = async (index: number) => {
      if (!Number.isInteger(index) || index < 0 || index >= count) return false;
      await page.evaluate((n) => {
        location.hash = "#" + (n + 1);
      }, index);
      await page.waitForTimeout(60);
      const faced = await page.evaluate(faceSlide, index);
      if (!faced) problems.push(`${index + 1}장을 화면에 띄우지 못함: 덱의 틀(넘기기 스크립트와 그 CSS)이 빠졌는지 보기`);
      return faced;
    };
    return { page, count, size, problems, show, close: () => page.close() };
  } catch (e) {
    await page.close().catch(() => {});
    throw e;
  }
}

/** Runs in the page. A deck that lost its paging script is turned by hand, and one laid out as a long page is rolled. */
function faceSlide(index: number): boolean {
  const scenes = [...document.querySelectorAll<HTMLElement>(".deck > .scene")];
  const scene = scenes[index];
  if (!scene) return false;
  const faced = () => {
    const { left, top, width } = scene.getBoundingClientRect();
    return width > 0 && Math.abs(left) + Math.abs(top) < 1 && getComputedStyle(scene).visibility !== "hidden";
  };
  if (faced() && scene.classList.contains("is-active")) return true;
  document.documentElement.classList.add("is-deck");
  scenes.forEach((s, i) => s.classList.toggle("is-active", i === index));
  if (!faced()) scene.scrollIntoView();
  return faced();
}
