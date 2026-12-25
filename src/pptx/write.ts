import type { Media, Slide } from "../types.ts";
import { zip } from "../zip.ts";
import { chartXml, workbook } from "./chart.ts";
import { drawNode, type Host } from "./draw.ts";
import { Theme } from "./paint.ts";
import { paletteOf } from "./palette.ts";
import { contentTypes, emu, esc, HEAD, NS, NS_A, rels, type Rel } from "./xml.ts";

export type Presentation = { title: string; size: { w: number; h: number }; slides: Slide[]; fonts: { head: string; body: string } };

/** Drawing instructions -> the bytes of a .pptx. Text, shapes, tables and charts are all native objects. */
export function writePptx(deck: Presentation): Buffer {
  const palette = paletteOf(deck.slides, deck.size);
  const theme = new Theme(palette);
  const chartTheme = new Theme(palette, true);
  const files: Record<string, string | Uint8Array> = {};
  const parts: [string, string][] = [
    ["/ppt/presentation.xml", "officedocument.presentationml.presentation.main"],
    ["/ppt/slideMasters/slideMaster1.xml", "officedocument.presentationml.slideMaster"],
    ["/ppt/slideLayouts/slideLayout1.xml", "officedocument.presentationml.slideLayout"],
    ["/ppt/theme/theme1.xml", "officedocument.theme"],
    ["/docProps/core.xml", "package.core-properties"],
    ["/docProps/app.xml", "officedocument.extended-properties"],
  ];
  const stored = new Map<Media, string>();
  let charts = 0;
  const noted = deck.slides.some((s) => s.notes);

  deck.slides.forEach((slide, i) => {
    const no = i + 1;
    const links: Rel[] = [{ id: "rId1", type: "slideLayout", target: "../slideLayouts/slideLayout1.xml" }];
    const link = (type: string, target: string, external = false) => {
      const known = links.find((l) => l.type === type && l.target === target && !!l.external === !!external);
      if (known) return known.id;
      links.push({ id: `rId${links.length + 1}`, type, target, external });
      return links.at(-1)!.id;
    };
    let id = 1;
    let titled = false;
    const host: Host = {
      theme,
      nextId: () => ++id,
      takeTitle: () => !titled && (titled = true),
      link: (url) => link("hyperlink", url, true),
      picture(key) {
        const media = Object.hasOwn(slide.media, key) ? slide.media[key] : null;
        if (!media) return null;
        let name = stored.get(media);
        if (!name) {
          name = `image${stored.size + 1}.${media.ext}`;
          stored.set(media, name);
          files[`ppt/media/${name}`] = media.bytes;
        }
        return link("image", `../media/${name}`);
      },
      chart(node) {
        const n = ++charts;
        files[`ppt/charts/chart${n}.xml`] = chartXml(node, chartTheme);
        files[`ppt/embeddings/Microsoft_Excel_Sheet${n}.xlsx`] = workbook(node.spec);
        files[`ppt/charts/_rels/chart${n}.xml.rels`] = rels([{ id: "rId1", type: "package", target: `../embeddings/Microsoft_Excel_Sheet${n}.xlsx` }]);
        parts.push([`/ppt/charts/chart${n}.xml`, "officedocument.drawingml.chart"]);
        return link("chart", `../charts/chart${n}.xml`);
      },
    };
    let body = slide.nodes.map((n) => drawNode(n, host)).join("");
    if (!titled && slide.title) body = unseenTitle(slide.title, ++id, deck.size.w) + body;
    if (slide.notes) {
      link("notesSlide", `../notesSlides/notesSlide${no}.xml`);
      files[`ppt/notesSlides/notesSlide${no}.xml`] = notesSlide(slide.notes);
      files[`ppt/notesSlides/_rels/notesSlide${no}.xml.rels`] = rels([
        { id: "rId1", type: "notesMaster", target: "../notesMasters/notesMaster1.xml" },
        { id: "rId2", type: "slide", target: `../slides/slide${no}.xml` },
      ]);
      parts.push([`/ppt/notesSlides/notesSlide${no}.xml`, "officedocument.presentationml.notesSlide"]);
    }
    files[`ppt/slides/slide${no}.xml`] =
      `${HEAD}<p:sld ${NS}${slide.hidden ? ' show="0"' : ""}><p:cSld name="${esc(slide.label)}"><p:bg><p:bgPr>${theme.fill(slide.bg)}<a:effectLst/></p:bgPr></p:bg>` +
      `<p:spTree>${ROOT}${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    files[`ppt/slides/_rels/slide${no}.xml.rels`] = rels(links);
    parts.push([`/ppt/slides/slide${no}.xml`, "officedocument.presentationml.slide"]);
  });

  const top: Rel[] = [
    { id: "rId1", type: "slideMaster", target: "slideMasters/slideMaster1.xml" },
    { id: "rId2", type: "theme", target: "theme/theme1.xml" },
    ...deck.slides.map((_, i) => ({ id: `rId${i + 3}`, type: "slide", target: `slides/slide${i + 1}.xml` })),
  ];
  let notesList = "";
  if (noted) {
    const id = `rId${top.length + 1}`;
    top.push({ id, type: "notesMaster", target: "notesMasters/notesMaster1.xml" });
    notesList = `<p:notesMasterIdLst><p:notesMasterId r:id="${id}"/></p:notesMasterIdLst>`;
    files["ppt/notesMasters/notesMaster1.xml"] = NOTES_MASTER;
    files["ppt/notesMasters/_rels/notesMaster1.xml.rels"] = rels([{ id: "rId1", type: "theme", target: "../theme/theme2.xml" }]);
    files["ppt/theme/theme2.xml"] = themeXml(deck, theme);
    parts.push(["/ppt/notesMasters/notesMaster1.xml", "officedocument.presentationml.notesMaster"], ["/ppt/theme/theme2.xml", "officedocument.theme"]);
  }
  const ids = deck.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("");
  Object.assign(files, {
    "_rels/.rels": rels([
      { id: "rId1", type: "officeDocument", target: "ppt/presentation.xml" },
      { id: "rId2", type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", target: "docProps/core.xml" },
      { id: "rId3", type: "extended-properties", target: "docProps/app.xml" },
    ]),
    "docProps/core.xml": `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(deck.title)}</dc:title></cp:coreProperties>`,
    "docProps/app.xml": `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office PowerPoint</Application><Slides>${deck.slides.length}</Slides><Notes>${deck.slides.filter((s) => s.notes).length}</Notes><HiddenSlides>${deck.slides.filter((s) => s.hidden).length}</HiddenSlides></Properties>`,
    "ppt/presentation.xml": `${HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${notesList}<p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="${emu(deck.size.w)}" cy="${emu(deck.size.h)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": rels(top),
    "ppt/slideMasters/slideMaster1.xml":
      `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${ROOT}${TITLE}</p:spTree></p:cSld>${colorMap(theme.map)}` +
      `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${level(3300)}</p:titleStyle><p:bodyStyle>${level(1800)}</p:bodyStyle><p:otherStyle>${level(1800)}</p:otherStyle></p:txStyles></p:sldMaster>`,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels([
      { id: "rId1", type: "slideLayout", target: "../slideLayouts/slideLayout1.xml" },
      { id: "rId2", type: "theme", target: "../theme/theme1.xml" },
    ]),
    "ppt/slideLayouts/slideLayout1.xml": `${HEAD}<p:sldLayout ${NS} type="titleOnly"><p:cSld name="제목만"><p:spTree>${ROOT}${TITLE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels([{ id: "rId1", type: "slideMaster", target: "../slideMasters/slideMaster1.xml" }]),
    "ppt/theme/theme1.xml": themeXml(deck, theme),
  });
  return zip({ "[Content_Types].xml": contentTypes(parts), ...files });
}

const ROOT = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const TITLE =
  '<p:sp><p:nvSpPr><p:cNvPr id="2" name="제목"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>' +
  `<p:spPr><a:xfrm><a:off x="${emu(64)}" y="${emu(56)}"/><a:ext cx="${emu(1152)}" cy="${emu(110)}"/></a:xfrm></p:spPr>` +
  '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR"/><a:t>제목</a:t></a:r></a:p></p:txBody></p:sp>';
/** Just above the slide, where PowerPoint itself puts a "hidden slide title": outlines and screen readers find it, the show does not. */
const unseenTitle = (title: string, id: number, w: number) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="숨긴 제목"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>` +
  `<p:spPr><a:xfrm><a:off x="${emu(64)}" y="${emu(-72)}"/><a:ext cx="${emu(w - 128)}" cy="${emu(64)}"/></a:xfrm></p:spPr>` +
  `<p:txBody><a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR"/><a:t>${esc(title)}</a:t></a:r></a:p></p:txBody></p:sp>`;
const colorMap = (m: Theme["map"]) =>
  `<p:clrMap bg1="${m.bg1}" tx1="${m.tx1}" bg2="${m.bg2}" tx2="${m.tx2}" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`;
const level = (size: number) =>
  `<a:lvl1pPr><a:defRPr sz="${size}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/></a:defRPr></a:lvl1pPr>`;

function themeXml(deck: Presentation, theme: Theme): string {
  const color = (slot: string, hex: string) => `<a:${slot}><a:srgbClr val="${hex}"/></a:${slot}>`;
  const font = (slot: string, face: string) => `<a:${slot}><a:latin typeface="${esc(face)}"/><a:ea typeface="${esc(face)}"/><a:cs typeface=""/></a:${slot}>`;
  const plain = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3);
  return (
    `${HEAD}<a:theme ${NS_A} name="${esc(deck.title)}"><a:themeElements><a:clrScheme name="덱 색">` +
    Object.entries(theme.scheme).map(([slot, hex]) => color(slot, hex)).join("") +
    `</a:clrScheme><a:fontScheme name="덱 글꼴">${font("majorFont", deck.fonts.head)}${font("minorFont", deck.fonts.body)}</a:fontScheme>` +
    `<a:fmtScheme name="기본"><a:fillStyleLst>${plain}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst>` +
    `<a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${plain}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
  );
}

const holder = (id: number, name: string, type: string, idx: string, box: [number, number, number, number] | null, body: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"${type === "sldImg" ? ' noRot="1" noChangeAspect="1"' : ""}/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${idx}/></p:nvPr></p:nvSpPr>` +
  `<p:spPr>${box ? `<a:xfrm><a:off x="${box[0]}" y="${box[1]}"/><a:ext cx="${box[2]}" cy="${box[3]}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` : ""}</p:spPr>${body}</p:sp>`;
const NOTES_MASTER =
  `${HEAD}<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${ROOT}` +
  holder(2, "슬라이드 그림", "sldImg", ' idx="2"', [685800, 1143000, 5486400, 3086100], "") +
  holder(3, "노트", "body", ' sz="quarter" idx="3"', [685800, 4400550, 5486400, 3600450], '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR"/><a:t>노트</a:t></a:r></a:p></p:txBody>') +
  `</p:spTree></p:cSld>${colorMap({ bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" })}<p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`;
const notesSlide = (text: string) =>
  `${HEAD}<p:notes ${NS}><p:cSld><p:spTree>${ROOT}${holder(2, "슬라이드 그림", "sldImg", ' idx="2"', null, "")}` +
  holder(3, "노트", "body", ' idx="3"', null, `<p:txBody><a:bodyPr/><a:lstStyle/>${text.split(/\r\n?|\n/).map((l) => (l ? `<a:p><a:r><a:rPr lang="ko-KR"/><a:t>${esc(l)}</a:t></a:r></a:p>` : "<a:p/>")).join("")}</p:txBody>`) +
  "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>";
