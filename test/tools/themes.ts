// A real-world test for the reader: one PowerPoint file with slides on every theme (.thmx) of a folder.
//   bun test/tools/themes.ts <folder with .thmx> <out.pptx> [part of a name]
// PowerPoint ships such a folder. Its themes belong to Microsoft: keep the result on this computer.
import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { unzip, zip } from "../../src/zip.ts";

const [folder, out, only = ""] = process.argv.slice(2);
const files = readdirSync(folder).filter((f) => f.endsWith(".thmx") && f.includes(only)).sort();
const parts = new Map<string, Buffer | string>([["[Content_Types].xml", ""]]);
const types = new Map<string, string>();
const extensions = new Set<string>();
const masters: string[] = [];
const slides: string[] = [];
const names: string[] = [];
let id = 2147483648;
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const P = "application/vnd.openxmlformats-officedocument.presentationml.";
const rels = (list: [string, string][]) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([type, to], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${to}"/>`).join("")}</Relationships>`;
const relsOf = (path: string) => posix.join(posix.dirname(path), "_rels", posix.basename(path) + ".rels");

const run = (text: string) => `<a:r><a:rPr lang="ko-KR"/><a:t>${text}</a:t></a:r>`;
const LINES: [number, string][] = [[0, "온라인 주문이 매장을 처음 앞질렀다"], [1, "평일 저녁 주문이 절반을 넘었다"], [2, "앱 주문 62%, 전화 주문 9%"], [0, "Repeat customers grew to 4,200"], [1, "배송 불만은 한 달 41건에서 12건으로 줄었다"]];
const WORDS: Record<string, string> = {
  title: `<a:p>${run("세 분기 만에 매출이 18% 늘었다")}</a:p>`,
  subTitle: `<a:p>${run("2026년 12월, 운영팀 보고")}</a:p>`,
  dt: `<a:p>${run("2026. 12. 23.")}</a:p>`,
  ftr: `<a:p>${run("분기 보고")}</a:p>`,
  sldNum: `<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ko-KR"/><a:t>1</a:t></a:fld></a:p>`,
};
const body = LINES.map(([lvl, t]) => `<a:p><a:pPr lvl="${lvl}"/>${run(t)}</a:p>`).join("");
const short = `<a:p>${run("온라인과 매장")}</a:p>`;

files.forEach((file, t) => {
  const z = unzip(readFileSync(join(folder, file)));
  // theme/slideLayouts/slideLayout3.xml -> ppt/slideLayouts/t07-slideLayout3.xml
  const name = (path: string) => path.replace(/^theme\/(.*\/)?([^/]+)$/, (_, dir = "", base) => `ppt/${dir}t${String(t).padStart(2, "0")}-${base}`);
  const content = z.get("[Content_Types].xml")!.toString();
  const typeOf = new Map([...content.matchAll(/PartName="\/([^"]+)" ContentType="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const main = z.get("theme/_rels/presentation.xml.rels")!.toString();
  const master = posix.normalize("theme/" + main.match(/Target="(slideMasters\/[^"]+)"/)![1]);
  const taken = new Set<string>();
  const take = (path: string) => {
    if (taken.has(path) || !z.has(path)) return;
    taken.add(path);
    const link = z.get(relsOf(path))?.toString();
    if (link)
      parts.set(relsOf(name(path)), link.replace(/Target="([^"]+)"([^>]*)>/g, (all, to: string, rest: string) => {
        if (/TargetMode="External"/.test(rest) || /TargetMode="External"/.test(all)) return all;
        const target = to.startsWith("/") ? to.slice(1) : posix.normalize(posix.join(posix.dirname(path), to));
        take(target);
        return `Target="${posix.relative(posix.dirname(name(path)), name(target))}"${rest}>`;
      }));
    let data: Buffer | string = z.get(path)!;
    if (path === master) data = data.toString().replace(/(<p:sldLayoutId [^>]*?id=")\d+"/g, (_, a) => `${a}${++id}"`);
    parts.set(name(path), data);
    if (typeOf.has(path)) types.set(name(path), typeOf.get(path)!);
    else extensions.add(posix.extname(path).slice(1).toLowerCase());
  };
  id++;
  masters.push(`<p:sldMasterId id="${id}" r:id="rId${1000 + t}"/>`);
  take(master);
  const layouts = [...taken].filter((p) => /slideLayouts\/[^/]+\.xml$/.test(p));
  for (const kind of ["title", "obj", "twoObj"]) {
    const layout = layouts.find((p) => new RegExp(`<p:sldLayout [^>]*type="${kind}"`).test(z.get(p)!.toString()));
    if (!layout) continue;
    const holes = [...z.get(layout)!.toString().matchAll(/<p:ph\b[^>]*>/g)].map((m) => m[0].replace(/\/?>$/, "/>"));
    const shapes = holes.map((ph, i) => {
      const type = ph.match(/type="(\w+)"/)?.[1] ?? "obj";
      const words = WORDS[type.replace("ctrTitle", "title")] ?? (type === "pic" ? "" : type === "body" && kind !== "obj" ? short : body);
      return words && `<p:sp><p:nvSpPr><p:cNvPr id="${i + 2}" name="${type} ${i}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${words}</p:txBody></p:sp>`;
    });
    const path = `ppt/slides/slide${slides.length + 1}.xml`;
    parts.set(path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    parts.set(relsOf(path), rels([["slideLayout", posix.relative("ppt/slides", name(layout))]]));
    types.set(path, P + "slide+xml");
    slides.push(path);
    names.push(`${slides.length} ${file.replace(".thmx", "")} ${kind}`);
  }
});

const links = [...masters.map((_, t) => [1000 + t, "slideMaster", [...types].find(([k, v]) => k.includes(`/t${String(t).padStart(2, "0")}-`) && v.endsWith("slideMaster+xml"))![0].slice(4)]), ...slides.map((s, i) => [i + 1, "slide", s.slice(4)]), [999, "theme", "theme/t00-theme1.xml"]];
parts.set("ppt/_rels/presentation.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(([n, type, to]) => `<Relationship Id="rId${n}" Type="${REL}/${type}" Target="${to}"/>`).join("")}</Relationships>`);
parts.set("ppt/presentation.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentation ${NS}><p:sldMasterIdLst>${masters.join("")}</p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
types.set("ppt/presentation.xml", P + "presentation.main+xml");
parts.set("_rels/.rels", rels([["officeDocument", "ppt/presentation.xml"]]));
const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", emf: "image/x-emf", wmf: "image/x-wmf", svg: "image/svg+xml", tiff: "image/tiff" };
parts.set("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...extensions].filter((e) => MIME[e]).map((e) => `<Default Extension="${e}" ContentType="${MIME[e]}"/>`).join("")}${[...types].map(([k, v]) => `<Override PartName="/${k}" ContentType="${v}"/>`).join("")}</Types>`);
await Bun.write(out, zip(Object.fromEntries(parts)));
await Bun.write(out.replace(/\.pptx$/, ".txt"), names.join("\n"));
console.log(`테마 ${files.length} · 장 ${slides.length} · 처음 보는 확장자 ${[...extensions].filter((e) => !MIME[e] && e !== "xml").join(" ") || "없음"}`);
