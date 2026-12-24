import { posix } from "node:path";
import { get, parseXml, type El } from "../../src/read/xml.ts";
import { unzip } from "../../src/zip.ts";

/** What PowerPoint would trip over: broken XML, links to nowhere, parts without a type, ids used twice. */
export function packageProblems(bytes: Buffer): string[] {
  const files = unzip(bytes);
  const out: string[] = [];
  const typed = new Map<string, string>();
  const byExt = new Set<string>();
  const types = parseXml(files.get("[Content_Types].xml")?.toString() ?? "");
  for (const t of types.kids) t.name === "Override" ? typed.set(t.attr.PartName, t.attr.ContentType) : byExt.add(t.attr.Extension.toLowerCase());
  for (const name of typed.keys()) if (!files.has(name.slice(1))) out.push(`형식표에만 있는 파일 ${name}`);

  for (const [name, content] of files) {
    if (name === "[Content_Types].xml") continue;
    const ext = name.split(".").pop()!.toLowerCase();
    if (!typed.has("/" + name) && !byExt.has(ext)) out.push(`형식이 적히지 않은 파일 ${name}`);
    if (!/\.(xml|rels)$/.test(name)) continue;
    const source = content.toString();
    const broken = badXml(source);
    if (broken) out.push(`${name}: ${broken}`);
    if (name.endsWith(".rels")) {
      const home = posix.dirname(posix.dirname(name));
      const seen = new Set<string>();
      for (const r of parseXml(source).kids) {
        if (seen.has(r.attr.Id)) out.push(`${name}: ${r.attr.Id}가 두 번 나옴`);
        seen.add(r.attr.Id);
        if (r.attr.TargetMode === "External") continue;
        const target = r.attr.Target.startsWith("/") ? r.attr.Target.slice(1) : posix.normalize(posix.join(home, r.attr.Target));
        if (!files.has(target)) out.push(`${name}: 없는 파일을 가리킴 ${target}`);
      }
      continue;
    }
    const own = files.get(posix.join(posix.dirname(name), "_rels", posix.basename(name) + ".rels"));
    const ids = new Set(own ? parseXml(own.toString()).kids.map((r) => r.attr.Id) : []);
    for (const m of source.matchAll(/\sr:(?:id|embed|link|pict)="([^"]+)"/g)) if (!ids.has(m[1])) out.push(`${name}: 이어지지 않은 ${m[1]}`);
    if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) {
      const shapes = [...source.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
      if (new Set(shapes).size !== shapes.length) out.push(`${name}: 도형 번호가 겹침`);
      for (const m of source.matchAll(/<a:(?:st|end)Cxn id="(\d+)"/g)) if (!shapes.includes(m[1])) out.push(`${name}: 없는 도형에 묶인 선 ${m[1]}`);
      for (const m of source.matchAll(/<a:(?:off|ext|chOff|chExt) [^>]*>/g)) if (/NaN|Infinity|\d\.\d|c[xy]="-/.test(m[0])) out.push(`${name}: 이상한 자리 ${m[0]}`);
      if (!get(parseXml(source), "cSld", "spTree")) out.push(`${name}: 도형이 담길 곳이 없음`);
    }
  }
  return out;
}

/** Tags must close in order, and only the five known entities may appear. */
function badXml(source: string): string | null {
  const open: string[] = [];
  const bare = source.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, "");
  const stray = bare.match(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i);
  if (stray) return `풀지 않은 & (${bare.slice(stray.index!, stray.index! + 20)})`;
  // Characters XML 1.0 has no place for.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(bare)) return "쓸 수 없는 글자";
  let at = 0;
  for (const m of bare.matchAll(/<(\/)?([\w:.-]+)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/)?>/g)) {
    if (bare.slice(at, m.index).includes("<")) return `깨진 꼬리표 ${bare.slice(at, at + 60)}`;
    at = m.index + m[0].length;
    const names = [...m[3].matchAll(/([\w:.-]+)="/g)].map((a) => a[1]);
    if (new Set(names).size !== names.length) return `속성이 두 번 나옴 ${m[0].slice(0, 80)}`;
    if (m[1]) {
      if (open.pop() !== m[2]) return `닫는 차례가 어긋남 </${m[2]}>`;
    } else if (!m[4]) open.push(m[2]);
  }
  return open.length ? `닫지 않은 <${open.at(-1)}>` : null;
}

export const slidesOf = (bytes: Buffer): El[] =>
  [...unzip(bytes)]
    .filter(([n]) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => +a[0].match(/\d+/)![0] - +b[0].match(/\d+/)![0])
    .map(([, b]) => parseXml(b.toString()));
