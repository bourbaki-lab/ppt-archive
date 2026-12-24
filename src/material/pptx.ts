import { pptxToDeck, type Converted } from "../read/index.ts";
import { Package } from "../read/package.ts";
import { all, get, rel, type El, type Maybe } from "../read/xml.ts";
import { hold, readPage, ROOM, sayCut, type Held, shorten, table, underLock } from "./html.ts";
import { Unreadable, type Reader } from "./types.ts";

/** A PowerPoint file becomes a deck first, and the deck is read like any other. */
export const readPptx: Reader = async (bytes, browser, signal) => {
  const held: Held[] = [];
  const deck = convert(bytes, held);
  const seen = await readPage(browser, deck.html, signal, held, true);
  const { texts, still } = unseen(bytes, deck);
  const slides = seen.text.split(/\n\n(?=\[\d+장\])/).map((s, i) => [s, ...(texts.get(i + 1) ?? [])].join("\n\n"));
  const short = shorten(slides, ROOM, (n) => `(여기서 끊었습니다. ${n + 1}장부터는 글이 길어 넣지 않았습니다.)`);
  const missed = [...still, ...seen.missed, ...sayCut(short, (at) => `${at + 1}장의`)];
  if (short.kept < slides.length) missed.push(`글이 길어 ${short.kept}장까지만 읽었습니다. 뒤쪽 ${slides.length - short.kept}장은 빠졌습니다.`);
  return { size: `${deck.slides}장`, text: short.text, pictures: seen.pictures, scans: [], ...(seen.leaves ? { leaves: seen.leaves } : {}), missed };
};

function convert(bytes: Buffer, held: Held[]): Converted {
  if (bytes.subarray(0, 4).toString("hex") === "d0cf11e0") {
    // Both an old file and a locked new one are this kind of box. The names of the drawers tell which.
    const has = (name: string) => bytes.includes(Buffer.from(name, "utf16le"));
    throw new Unreadable(has("EncryptedPackage") ? "암호가 걸린 파일입니다. 파워포인트에서 암호를 없애고 다시 저장해 올려 주세요." : "옛 파워포인트(.ppt) 형식입니다. 파워포인트에서 열어 .pptx로 다시 저장해 올려 주세요.");
  }
  const lock = underLock(bytes);
  if (lock) throw new Unreadable(lock);
  try {
    const deck = pptxToDeck(bytes, "발표", undefined, hold(held));
    if (!deck.slides) throw new Unreadable("이 파워포인트 파일에는 장이 하나도 없습니다.");
    return deck;
  } catch (e) {
    if (e instanceof Unreadable) throw e;
    throw new Unreadable("파워포인트 파일을 열지 못했습니다. 파일이 망가졌거나 다른 형식입니다. 파워포인트에서 열어 .pptx로 다시 저장해 올려 주세요.", { cause: e });
  }
}

/** What the deck leaves out that a person would want to know about. Looks and movement do not matter here. */
const MATTERS: [RegExp, (n: number, what: string) => string][] = [
  [/^영상/, (n) => `영상과 소리 ${n}개는 내용을 읽지 못했습니다.`],
  [/^(EMF|WMF|TIFF?|.+) 그림$/, (n, what) => (/^빠진/.test(what) ? `그림 ${n}개가 파일 안에 없습니다.` : /밖에/.test(what) ? `파일 밖에 따로 둔 그림 ${n}개는 가져오지 못했습니다.` : `${what.replace(" 그림", "")} 형식의 그림 ${n}개는 읽지 못했습니다. 그 안의 글과 숫자도 빠졌습니다.`)],
  [/그림$/, (n) => `그림 ${n}개는 가져오지 못했습니다.`],
  [/개체/, (n) => `끼워 넣은 문서나 개체 ${n}개는 읽지 못했습니다.`],
  [/^검토 메모/, (n) => `검토 메모가 있는 장이 ${n}장 있습니다. 메모는 읽지 않았습니다.`],
];

/** SmartArt and the newer charts come as an empty frame, but their words and numbers are in the file. */
function unseen(bytes: Buffer, deck: Converted): { texts: Map<number, string[]>; still: string[] } {
  const texts = new Map<number, string[]>();
  const lost = [...deck.missing].filter(([what]) => /스마트아트|새 형식 차트/.test(what)).reduce((sum, [, n]) => sum + n, 0);
  let found = 0;
  if (lost) {
    const pkg = new Package(bytes);
    const drawn = deck.html.split('<section class="scene"').slice(1);
    slidePaths(pkg).forEach((path, i) => {
      const said: string[] = [];
      for (const link of pkg.links(path).values()) {
        const part = link.external ? undefined : pkg.xml(link.path);
        if (link.type === "diagramData" && drawn[i]?.includes(">스마트아트</div>")) said.push(smartArt(part));
        else if (link.type === "chartEx") said.push(newChart(part));
      }
      const good = said.filter(Boolean);
      found += good.length;
      if (good.length) texts.set(i + 1, good);
    });
  }
  const still = [...deck.missing].flatMap(([what, n]) => {
    const say = MATTERS.find(([re]) => re.test(what))?.[1];
    return say ? [say(n, what)] : [];
  });
  if (lost > found) still.push(`스마트아트나 새 형식의 차트 ${lost - found}개는 읽지 못했습니다.`);
  return { texts, still };
}

function slidePaths(pkg: Package): string[] {
  const main = pkg.linkOf("", "officeDocument") ?? pkg.names().find((n) => /(^|\/)presentation\.xml$/.test(n))!;
  const links = pkg.links(main);
  return all(get(pkg.xml(main), "sldIdLst"), "sldId").map((s) => links.get(rel(s, "id") ?? "")?.path).filter((p): p is string => !!p && !!pkg.xml(p));
}

const inner = (el: Maybe): string => (el ? el.kids.map((k) => (k.name === "t" || k.name === "v" ? k.text : inner(k) + (k.name === "p" ? " " : ""))).join("") : "");

/** The points of a SmartArt drawing, each under the one it hangs on. */
function smartArt(data: Maybe): string {
  const points = new Map(all(get(data, "ptLst"), "pt").map((p) => [p.attr.modelId, { kind: p.attr.type ?? "node", text: inner(get(p, "t")).replace(/\s+/g, " ").trim() }]));
  const kids = Map.groupBy(all(get(data, "cxnLst"), "cxn").filter((c) => !c.attr.type || c.attr.type === "parOf").sort((a, b) => +(a.attr.srcOrd ?? 0) - +(b.attr.srcOrd ?? 0)), (c) => c.attr.srcId);
  const seen = new Set<string>();
  const lines = (id: string, deep: number): string[] => {
    if (seen.has(id)) return [];
    seen.add(id);
    return (kids.get(id) ?? []).flatMap((c) => {
      const p = points.get(c.attr.destId);
      if (!p || !/^(node|asst)$/.test(p.kind) || deep > 8 || seen.has(c.attr.destId)) return [];
      return [...(p.text ? [`${"  ".repeat(deep)}- ${p.text}`] : []), ...lines(c.attr.destId, p.text ? deep + 1 : deep)];
    });
  };
  const root = [...points].find(([, p]) => p.kind === "doc")?.[0];
  const said = root ? lines(root, 0) : [...points.values()].flatMap((p) => (p.text ? [`- ${p.text}`] : []));
  return said.length ? `[그림: 스마트아트]\n\n${said.join("\n")}` : "";
}

/** Waterfalls, funnels, treemaps and the like: names in one list, numbers in another. */
function newChart(space: Maybe): string {
  const points = (dim: El) => all(dim, "lvl").map((level) => {
    const list: string[] = [];
    for (const p of all(level, "pt")) list[+(p.attr.idx ?? list.length)] = p.text.trim();
    return list;
  });
  const name = inner(get(space, "chart", "title")).trim();
  const tables = all(get(space, "chartData"), "data").flatMap((d) => {
    const names = d.kids.filter((k) => k.name === "strDim").flatMap(points);
    const numbers = d.kids.filter((k) => k.name === "numDim").flatMap(points);
    if (!numbers.length) return [];
    const long = Math.max(...numbers.map((n) => n.length), ...names.map((n) => n.length));
    return [table([[...names.map(() => ""), ...numbers.map((_, i) => (numbers.length > 1 ? `값 ${i + 1}` : "값"))], ...Array.from({ length: long }, (_, i) => [...[...names].reverse(), ...numbers].map((l) => l[i] ?? ""))])];
  });
  return tables.length ? [`[차트${name ? `: ${name}` : ""}]`, ...tables].join("\n\n") : "";
}
