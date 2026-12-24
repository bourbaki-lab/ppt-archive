// Builds app/build/PPT 아카이브.app: the program, its icon, bun, and hanjang with what it needs, so that it runs on a Mac with
// nothing installed but a Chrome.
//   bun app/build.ts            build it
//   bun app/build.ts --install  build it and put it into /Applications
import { $ } from "bun";
import { constants, copyFileSync, cpSync, existsSync, mkdirSync, realpathSync, renameSync, rmSync } from "node:fs";
import { arch } from "node:os";
import { basename, join, relative } from "node:path";
import { version } from "../package.json";

const NAME = "PPT 아카이브";
const ID = "com.hanjang.app";
const OLDEST = "13.3"; // the oldest macOS it runs on
const here = import.meta.dir;
const root = join(here, "..");
const made = join(here, "build");
const app = join(made, `${NAME}.app`);
const inside = (...path: string[]) => join(app, "Contents", ...path);

const OURS = ["src", "designs", "guide", "docs/gallery.html", "docs/previews", "SKILL.md", "README.md", "NOTICE.md", "LICENSE", "package.json", "tsconfig.json"];
const PACKAGES = ["playwright-core", "pdfjs-dist"];
/** Left at home: source maps, types, the build of pdf.js that is not used, and what shows or records pages for a developer. */
const IDLE = /\.map$|\.d\.m?ts$|\.DS_Store$|pdf\.sandbox|^playwright-core\/(types|bin|lib\/vite)$|^pdfjs-dist\/(types|build|web|image_decoders|legacy\/(web|image_decoders))$/;

async function build(): Promise<void> {
  rmSync(made, { recursive: true, force: true });
  for (const folder of ["MacOS", "Helpers", "Resources/hanjang/docs"]) mkdirSync(inside(folder), { recursive: true });
  const swift = ["main", "App", "Page", "Cover", "Server"].map((name) => join(here, `${name}.swift`));
  await Promise.all([$`swiftc -O -target arm64-apple-macos${OLDEST} -o ${inside("MacOS/Hanjang")} ${swift}`, icon(), plist(inside("Info.plist"))]);

  const bun = inside("Helpers/bun");
  copyFileSync(realpathSync(Bun.which("bun") ?? process.execPath), bun, constants.COPYFILE_FICLONE);
  const home = inside("Resources/hanjang");
  for (const part of OURS) if (existsSync(join(root, part))) cpSync(join(root, part), join(home, part), { recursive: true, dereference: true, filter: (from) => basename(from) !== ".DS_Store" });
  const packages = join(root, "node_modules");
  for (const name of PACKAGES) cpSync(join(packages, name), join(home, "node_modules", name), { recursive: true, dereference: true, filter: (from) => !IDLE.test(relative(packages, from)) });

  await $`xattr -cr ${app} && chmod -R u=rwX,go=rX ${app}`;
  // Bun keeps the rights it was signed with; without them it may not make code while it runs.
  await $`codesign --force --sign - --identifier ${ID}.bun --preserve-metadata=entitlements,flags ${bun}`.quiet();
  await $`codesign --force --sign - ${app}`.quiet();
  await $`codesign --verify --deep --strict ${app}`;
  await answers(bun, home);
  const size = Number((await $`du -sk ${app}`.text()).split("\t")[0]) / 1000;
  console.log(`만듦: ${app}\n크기 ${size.toFixed(0)}MB. 애플 실리콘 맥, macOS ${OLDEST} 이상에서 돈다.`);
}

/** The server in the app has to say its address and to end when its input does, with nothing but what lies in the app. */
async function answers(bun: string, home: string): Promise<void> {
  const desk = join(made, "desk");
  mkdirSync(desk);
  const server = Bun.spawn([bun, "--no-install", "--no-env-file", "src/cli.ts", "app", "--under-parent"], {
    cwd: home, env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: desk, HANJANG_DATA: desk, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 60_000,
  });
  const [said, wrong, code] = await Promise.all([new Response(server.stdout).text(), new Response(server.stderr).text(), server.exited]);
  rmSync(desk, { recursive: true });
  if (code !== 0 || !said.includes('{"url":"http://127.0.0.1:')) throw new Error(`앱에 담은 서버가 켜지지 않습니다(${code}).\n${said}${wrong}`);
}

async function icon(): Promise<void> {
  const work = join(made, "icon.iconset"), png = join(made, "icon.png");
  mkdirSync(work, { recursive: true });
  await $`swiftc ${here}/icon.swift -o ${made}/icon && ${made}/icon ${png}`;
  await Promise.all([16, 32, 128, 256, 512].flatMap((n) => [[n, `${n}x${n}`], [n * 2, `${n}x${n}@2x`]]).map(([n, name]) => $`sips -z ${n} ${n} ${png} --out ${work}/icon_${name}.png`.quiet()));
  await $`iconutil -c icns ${work} -o ${inside("Resources/AppIcon.icns")}`;
  for (const path of [work, png, join(made, "icon")]) rmSync(path, { recursive: true });
}

/** `other` takes the place of what is said here: the trial app is a different one. */
export async function plist(to: string, other: Record<string, unknown> = {}): Promise<void> {
  const documents = {
    "워드 문서": "org.openxmlformats.wordprocessingml.document", "파워포인트 문서": "org.openxmlformats.presentationml.presentation",
    "엑셀 문서": "org.openxmlformats.spreadsheetml.sheet", "PDF 문서": "com.adobe.pdf", "HTML 문서": "public.html",
  };
  await Bun.write(to, JSON.stringify({
    CFBundleName: NAME, CFBundleDisplayName: NAME, CFBundleIdentifier: ID, CFBundleExecutable: "Hanjang", CFBundleIconFile: "AppIcon",
    CFBundlePackageType: "APPL", CFBundleShortVersionString: version, CFBundleVersion: version, CFBundleDevelopmentRegion: "ko", CFBundleLocalizations: ["ko"],
    LSMinimumSystemVersion: OLDEST, LSApplicationCategoryType: "public.app-category.productivity", NSHighResolutionCapable: true,
    NSAppTransportSecurity: { NSAllowsLocalNetworking: true }, // the page comes from this Mac, without https
    // Alternate: offered under 다음으로 열기, and never put before a program the person already opens these with.
    CFBundleDocumentTypes: Object.entries(documents).map(([name, type]) => ({ CFBundleTypeName: name, LSItemContentTypes: [type], CFBundleTypeRole: "Viewer", LSHandlerRank: "Alternate" })),
    ...other,
  }));
  await $`plutil -convert xml1 ${to}`;
}

/** What building needs, said before anything is thrown away. */
async function lacking(): Promise<string | null> {
  if (process.platform !== "darwin") return "맥 앱은 맥에서만 만듭니다. 다른 컴퓨터에서는 bun src/cli.ts app으로 화면을 여세요.";
  if (arch() !== "arm64") return "맥 앱은 애플 실리콘 맥에서만 만들고 돌립니다. 인텔 맥에서는 bun src/cli.ts app으로 화면을 여세요.";
  if ((await $`xcrun --find swiftc`.quiet().nothrow()).exitCode !== 0) return "맥 앱을 만들려면 애플의 개발 도구가 있어야 합니다. 터미널에서 xcode-select --install 을 해서 깐 뒤 다시 해 주세요.";
  return null;
}

async function install(): Promise<void> {
  const place = `/Applications/${NAME}.app`;
  const next = "/Applications/.hanjang-next.app";
  // The folder may be on another disk than this one. The app that is there goes only once the new one is all there.
  rmSync(next, { recursive: true, force: true });
  await $`ditto ${app} ${next}`;
  rmSync(place, { recursive: true, force: true });
  renameSync(next, place);
  rmSync(app, { recursive: true, force: true }); // so that the Mac knows only one
  await $`/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f ${place}`;
  console.log(`설치함: ${place}`);
}

if (import.meta.main) {
  const installing = process.argv.includes("--install");
  const why = await lacking();
  if (why) {
    console.error(why);
    process.exit(1);
  }
  // Looked for by its English name: the Mac writes the Korean of a path in another form.
  if (installing && (await $`pgrep -x Hanjang`.quiet().nothrow()).exitCode === 0) {
    console.error(`${NAME} 앱이 켜져 있습니다. 끈 뒤에 다시 설치해 주세요.`);
    process.exit(1);
  }
  await build();
  if (installing) await install();
}
