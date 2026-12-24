// Word and Excel files made from nothing, for the tests and for trials from end to end. Every company, city and number in them is invented.
import { crc32, deflateSync } from "node:zlib";
import { zip } from "../../src/zip.ts";
import { dice } from "./dice.ts";

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.";
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const comma = (n: number) => n.toLocaleString("en-US");

type Rel = { id: string; type: string; to: string; outside?: boolean };
export const relsXml = (list: Rel[]) =>
  `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type.includes("/") ? r.type : `${OFFICE}/${r.type}`}" Target="${esc(r.to)}"${r.outside ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
const typesXml = (parts: [string, string][], extensions: [string, string][] = []) =>
  `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${extensions.map(([e, t]) => `<Default Extension="${e}" ContentType="${t}"/>`).join("")}${parts.map(([p, t]) => `<Override PartName="/${p}" ContentType="${t}"/>`).join("")}</Types>`;
const rootRels = (main: string) => relsXml([{ id: "rId1", type: "officeDocument", to: main }, { id: "rId2", type: `${PACKAGE}/relationships/metadata/core-properties`, to: "docProps/core.xml" }, { id: "rId3", type: "extended-properties", to: "docProps/app.xml" }]);
const coreXml = (title: string) =>
  `${HEAD}<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>가상 자료</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-10-12T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-10-12T00:00:00Z</dcterms:modified></cp:coreProperties>`;

// ---- a picture -------------------------------------------------------------------------------

/** A .png painted pixel by pixel. */
export function png(w: number, h: number, paint: (x: number, y: number) => [number, number, number]): Buffer {
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.set(paint(x, y), y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "latin1");
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** A lit bus at a stop under a night sky. */
const nightBus = () =>
  png(720, 400, (x, y) => {
    const box = (l: number, t: number, r: number, b: number) => x >= l && x < r && y >= t && y < b;
    const disc = (cx: number, cy: number, r: number) => (x - cx) ** 2 + (y - cy) ** 2 < r * r;
    if (disc(230, 318, 30) || disc(500, 318, 30)) return disc(230, 318, 12) || disc(500, 318, 12) ? [150, 156, 168] : [18, 20, 28];
    if (box(150, 150, 580, 318)) {
      if (box(170, 172, 560, 236) && (x - 170) % 78 < 66) return [255, 226, 140];
      return y > 262 && y < 274 ? [240, 244, 250] : [38, 110, 190];
    }
    if (box(640, 120, 648, 330)) return [120, 128, 142];
    if (disc(644, 112, 30)) return disc(644, 112, 22) ? [250, 250, 250] : [214, 60, 60];
    if (y >= 330) return y > 362 && y < 368 && x % 90 < 50 ? [220, 210, 150] : [44, 48, 58];
    if (disc(90, 70, 26)) return [246, 240, 210];
    const star = (x * 7919 + y * 104729) % 4801 === 0;
    return star ? [230, 235, 255] : [12 + Math.floor(y / 14), 18 + Math.floor(y / 11), 48 + Math.floor(y / 5)];
  });

// ---- Word ------------------------------------------------------------------------------------

const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${OFFICE}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"`;

export const run = (text: string, look = "") => `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
/** A paragraph. `inside` is runs, or plain words. */
export const para = (inside: string, look = "") => `<w:p>${look && `<w:pPr>${look}</w:pPr>`}${inside.startsWith("<") ? inside : run(inside)}</w:p>`;
export const styled = (style: string, inside: string) => para(inside, `<w:pStyle w:val="${style}"/>`);

const paragraphStyle = (id: string, name: string, look: string, more = "", based = "Normal") =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${based}"/><w:next w:val="Normal"/>${more}<w:qFormat/>${look}</w:style>`;
/** Korean Word gives its styles short ids (1, 2, a3) and keeps the English name inside. */
const STYLES = `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Malgun Gothic" w:eastAsia="맑은 고딕" w:hAnsi="Malgun Gothic" w:cs="Times New Roman"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="a0"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>
<w:style w:type="table" w:default="1" w:styleId="a1"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
${paragraphStyle("a3", "Title", '<w:pPr><w:spacing w:before="240" w:after="120"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr>')}
${paragraphStyle("a4", "Subtitle", '<w:pPr><w:spacing w:after="360"/><w:jc w:val="center"/></w:pPr><w:rPr><w:color w:val="595959"/></w:rPr>')}
${paragraphStyle("1", "heading 1", '<w:pPr><w:keepNext/><w:numPr><w:numId w:val="1"/></w:numPr><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr>')}
${paragraphStyle("2", "heading 2", '<w:pPr><w:keepNext/><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr><w:spacing w:before="240" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="25"/><w:szCs w:val="25"/></w:rPr>')}
${paragraphStyle("a5", "caption", '<w:pPr><w:spacing w:before="120" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr>')}
${paragraphStyle("a6", "List Paragraph", '<w:pPr><w:ind w:left="800"/></w:pPr>')}
${paragraphStyle("a7", "footnote text", '<w:pPr><w:snapToGrid w:val="0"/><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>')}
<w:style w:type="character" w:styleId="a8"><w:name w:val="footnote reference"/><w:basedOn w:val="a0"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="a9"><w:name w:val="Table Grid"/><w:basedOn w:val="a1"/><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="7F7F7F"/>`).join("")}</w:tblBorders></w:tblPr></w:style>
</w:styles>`;

const level = (i: number, format: string, text: string, style = "", left = 400 * (i + 1)) =>
  `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${style && `<w:pStyle w:val="${style}"/>`}<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="400"/></w:pPr></w:lvl>`;
/** 1: numbers of headings. 2: a numbered list with 가, 나 under it. 3: bullets. 4: the list of 2, started again. */
const NUMBERING = `${HEAD}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>${level(0, "decimal", "%1.", "1")}${level(1, "decimal", "%1.%2", "2", 500)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${level(0, "decimal", "%1)")}${level(1, "ganada", "%2.")}${level(2, "decimalEnclosedCircle", "%3")}</w:abstractNum><w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="multilevel"/>${level(0, "bullet", "•")}${level(1, "bullet", "–")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>`;
export const item = (list: number, depth: number, inside: string) => para(inside, `<w:pStyle w:val="a6"/><w:numPr><w:ilvl w:val="${depth}"/><w:numId w:val="${list}"/></w:numPr>`);

type Extra = { path: string; body: string | Buffer; type?: string; rel?: Rel };
/** A whole .docx around a body. `notes` are footnotes 1, 2, … as paragraphs. `bare`: without the header and the footer. */
export function wordFile(body: string, o: { title?: string; notes?: string[]; pages?: number; words?: number; styles?: string; numbering?: string; extra?: Extra[]; bare?: boolean } = {}): Buffer {
  const { title = "가상 문서", notes = [], extra = [], pages, words = 1 } = o;
  const separators = `<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>`;
  const footnotes = notes.map((n, i) => `<w:footnote w:id="${i + 1}">${n}</w:footnote>`).join("");
  const parts: Record<string, [string, string]> = {
    "word/document.xml": [`${TYPE}wordprocessingml.document.main+xml`, `${HEAD}<w:document ${W} mc:Ignorable="">${`<w:body>${body}<w:sectPr>${o.bare ? "" : '<w:headerReference w:type="default" r:id="rId5"/><w:footerReference w:type="default" r:id="rId6"/>'}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/><w:cols w:space="425"/></w:sectPr></w:body>`}</w:document>`.replace(' mc:Ignorable=""', "")],
    "word/styles.xml": [`${TYPE}wordprocessingml.styles+xml`, o.styles ?? STYLES],
    "word/numbering.xml": [`${TYPE}wordprocessingml.numbering+xml`, o.numbering ?? NUMBERING],
    "word/settings.xml": [`${TYPE}wordprocessingml.settings+xml`, `${HEAD}<w:settings ${W}><w:zoom w:percent="100"/><w:defaultTabStop w:val="800"/><w:characterSpacingControl w:val="doNotCompress"/><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><w:themeFontLang w:val="en-US" w:eastAsia="ko-KR"/><w:decimalSymbol w:val="."/><w:listSeparator w:val=","/></w:settings>`],
    "word/footnotes.xml": [`${TYPE}wordprocessingml.footnotes+xml`, `${HEAD}<w:footnotes ${W}>${separators}${footnotes}</w:footnotes>`],
    "word/header1.xml": [`${TYPE}wordprocessingml.header+xml`, `${HEAD}<w:hdr ${W}>${para("머리글: 가상 자료", '<w:jc w:val="right"/>')}</w:hdr>`],
    "word/footer1.xml": [`${TYPE}wordprocessingml.footer+xml`, `${HEAD}<w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run("바닥글 ")}<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run("1")}<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`],
    "docProps/core.xml": ["application/vnd.openxmlformats-package.core-properties+xml", coreXml(title)],
    "docProps/app.xml": [`${TYPE}extended-properties+xml`, `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">${pages ? `<Pages>${pages}</Pages><Words>${words}</Words>` : ""}<Application>Microsoft Office Word</Application></Properties>`],
  };
  const links: Rel[] = ["styles", "numbering", "settings", "footnotes"].map((type, i) => ({ id: `rId${i + 1}`, type, to: `${type}.xml` }));
  links.push({ id: "rId5", type: "header", to: "header1.xml" }, { id: "rId6", type: "footer", to: "footer1.xml" }, ...extra.flatMap((e) => e.rel ?? []));
  const pictures = [...new Set(extra.filter((e) => !e.type).map((e) => e.path.split(".").pop()!))];
  return zip({
    "[Content_Types].xml": typesXml([...Object.entries(parts).map(([p, [t]]): [string, string] => [p, t]), ...extra.filter((e) => e.type).map((e): [string, string] => [e.path, e.type!])], pictures.map((e) => [e, `image/${e === "jpg" ? "jpeg" : e}`])),
    "_rels/.rels": rootRels("word/document.xml"),
    ...Object.fromEntries(Object.entries(parts).map(([p, [, body]]) => [p, body])),
    "word/_rels/document.xml.rels": relsXml(links),
    ...Object.fromEntries(extra.map((e) => [e.path, e.body])),
  });
}

/** A picture in the line, `w` by `h` pixels on the page. */
export const drawing = (rel: string, alt: string, w: number, h: number, n = 1) =>
  `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w * 9525}" cy="${h * 9525}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${n}" name="그림 ${n}" descr="${esc(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="picture${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w * 9525}" cy="${h * 9525}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

type TableCell = string | { text: string; span?: number; merge?: "restart" | "continue"; inside?: string };
export function wordTable(rows: TableCell[][], widths: number[], numbersFrom = 1): string {
  const cell = (c: TableCell, x: number, y: number) => {
    const { text, span = 1, merge, inside } = typeof c === "string" ? { text: c } : c;
    const w = widths.slice(x, x + span).reduce((a, b) => a + b, 0);
    const props = `<w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}${merge ? (merge === "restart" ? '<w:vMerge w:val="restart"/>' : "<w:vMerge/>") : ""}${y ? "" : '<w:shd w:val="clear" w:color="auto" w:fill="E7ECF4"/>'}<w:vAlign w:val="center"/></w:tcPr>`;
    const look = `<w:spacing w:after="0"/><w:jc w:val="${x >= numbersFrom && y ? "right" : y ? "left" : "center"}"/>`;
    return `<w:tc>${props}${inside ?? para(run(text, y ? "" : "<w:b/>"), look)}</w:tc>`;
  };
  const line = (r: TableCell[], y: number) => {
    let x = 0;
    return `<w:tr>${y ? "" : "<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>"}${r.map((c) => {
      const out = cell(c, x, y);
      x += typeof c === "string" ? 1 : (c.span ?? 1);
      return out;
    }).join("")}</w:tr>`;
  };
  return `<w:tbl><w:tblPr><w:tblStyle w:val="a9"/><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows.map(line).join("")}</w:tbl>`;
}

/** Riders of three night lines, month by month. */
export const RIDERS: [string, number, number, number][] = [["4월", 8420, 5130, 3260], ["5월", 9150, 5870, 3540], ["6월", 9780, 6420, 3910], ["7월", 10340, 6980, 4250], ["8월", 10120, 7310, 4480], ["9월", 11060, 7940, 4870]];

/** 새벽시, a city that does not exist, tells how six months of night buses went. About four pages. */
export function nightBusReport(): Buffer {
  const sum = (i: 1 | 2 | 3) => RIDERS.reduce((n, r) => n + r[i], 0);
  const whole = sum(1) + sum(2) + sum(3); // 122,830
  const noted = (before: string, after: string) => run(before) + '<w:r><w:rPr><w:rStyle w:val="a8"/></w:rPr><w:footnoteReference w:id="1"/></w:r>' + run(after);
  const riders = wordTable(
    [["월", "N1 도심", "N2 산업단지", "N3 신도시", "합계"], ...RIDERS.map(([m, a, b, c]) => [m, comma(a), comma(b), comma(c), comma(a + b + c)]), ["합계", comma(sum(1)), comma(sum(2)), comma(sum(3)), comma(whole)]],
    [1400, 1900, 1900, 1900, 1900],
  );
  const results = wordTable(
    [
      ["구분", "항목", "계획", "실제"],
      [{ text: "운행", merge: "restart" }, "운행 횟수", "4,392회", "4,318회"],
      [{ text: "", merge: "continue" }, "평균 배차 간격", "30분", "32분"],
      [{ text: "", merge: "continue" }, "정시 도착률", "90.0%", "87.4%"],
      [{ text: "돈", merge: "restart" }, "운행비", "6억 4,000만 원", "6억 1,700만 원"],
      [{ text: "", merge: "continue" }, "운임 수입", "2억 원", "2억 2,109만 원"],
    ],
    [1300, 2600, 2550, 2550],
    2,
  );
  const body = [
    styled("a3", "새벽시 심야버스 시범 운행 결과"),
    styled("a4", "2026년 10월 12일, 새벽시 교통과(가상 자료)"),
    styled("1", "한눈에 보기"),
    para(noted(`새벽시는 2026년 4월 1일부터 9월 30일까지 183일 동안 심야버스 세 노선을 시범 운행했다. 여섯 달 동안 ${comma(whole)}명이 탔고, 하루 평균은 671명이다.`, " 4월에 16,810명이던 승객은 9월에 23,870명으로 42.0% 늘었다.")),
    para("운행비는 6억 1,700만 원이 들었고 운임으로 35.8%를 메웠다. 승객 한 명을 태우는 데 5,023원이 든 셈이다. 이용자 조사에서는 82.6%가 만족한다고 답했다. 이 결과를 바탕으로 2027년부터 정식으로 운행할 것을 제안한다."),
    styled("1", "왜 시작했나"),
    para("새벽시의 마지막 버스는 밤 11시 40분에 끊긴다. 산업단지에서 밤 근무를 마치는 사람은 하루 2,300명쯤이고, 그 가운데 차가 없는 사람이 31%다. 택시로 산업단지에서 신도시까지 가면 14,500원이 나온다. 교통과는 2025년 11월에 주민 설명회를 세 번 열었고, 가장 많이 나온 요구가 심야버스였다."),
    para("시범 운행의 목표는 세 가지였다."),
    item(3, 0, "밤 근무자가 버스로 집에 갈 수 있게 한다."),
    item(3, 0, "하루 600명 이상이 타는지 확인한다."),
    item(3, 0, "정식 운행에 드는 돈을 실제 값으로 계산한다."),
    styled("1", "어떻게 운행했나"),
    para("밤 12시부터 새벽 4시까지 노선마다 하루 8번, 세 노선을 합쳐 24번 다녔다. 버스 6대와 운전원 14명을 썼고, 요금은 낮 버스보다 300원 비싼 1,800원을 받았다. 정류장은 모두 47곳이며 이 가운데 12곳은 밤에 어두워 임시 조명을 세웠다."),
    para(drawing("rId10", "밤 정류장에 불을 켜고 서 있는 파란 심야버스", 504, 280), '<w:keepNext/><w:jc w:val="center"/>'),
    styled("a5", "그림 1. 중앙역 정류장에 선 N1 버스(그린 그림)"),
    styled("1", "누가 얼마나 탔나"),
    styled("2", "노선별 승객"),
    para("세 노선 모두 여섯 달 내내 승객이 늘거나 비슷했다. 도심을 지나는 N1이 전체의 47.9%를 차지했다. 늘어난 폭은 산업단지로 가는 N2가 가장 커서 4월 5,130명에서 9월 7,940명으로 54.8% 늘었다. N1은 8월에 대학이 방학을 하면서 잠깐 줄었다가 9월에 다시 늘었다."),
    styled("a5", "표 1. 월별 심야버스 승객(명)"),
    riders,
    styled("2", "시간대와 까닭"),
    para("승객이 가장 몰린 때는 밤 12시대로 38.2%였다. 새벽 1시대는 27.5%, 2시대는 14.6%, 3시대는 19.7%다. 2시대가 비고 3시대에 다시 느는 까닭은 산업단지의 새벽 교대가 3시 20분에 끝나기 때문이다."),
    para("9월에 승객 1,240명에게 버스를 탄 까닭을 물었다. 일을 마치고 집에 간다는 답이 46.1%로 가장 많았고, 모임을 마치고 돌아간다가 31.5%, 새벽 출근이 14.3%, 나머지가 8.1%였다. 만족한다고 답한 사람은 1,024명이다."),
    styled("1", "계획과 실제"),
    para("계획한 운행 횟수의 98.3%를 채웠다. 빠진 74번 가운데 51번은 7월 집중호우 때문이다. 정시 도착률은 목표보다 2.6%포인트 낮았는데, N3가 지나는 신도시 도로 공사가 6월부터 이어진 탓이 크다."),
    styled("a5", "표 2. 운행과 돈의 계획과 실제"),
    results,
    para("민원은 모두 63건이 들어왔다. 배차 간격이 길다는 민원이 29건으로 가장 많았고, 정류장이 멀다 18건, 버스 소음 9건, 그 밖의 것이 7건이었다. 안전사고는 없었다.", '<w:spacing w:before="200"/>'),
    styled("1", "앞으로 할 일"),
    para("시범 운행에서 드러난 문제를 고쳐 2027년 1월부터 정식으로 운행하자고 제안한다. 시의회에 다음 네 가지를 올린다."),
    item(2, 0, "N1의 배차 간격을 30분에서 20분으로 줄인다."),
    item(2, 1, "버스 2대와 운전원 5명을 더 둔다."),
    item(2, 1, "한 해에 1억 8,600만 원이 더 든다."),
    item(2, 0, "N3 노선을 도로 공사 구간을 피해 1.8km 돌아가게 바꾼다."),
    item(2, 0, "임시 조명 12곳을 태양광 조명으로 바꾸고 정류장 6곳을 새로 만든다."),
    item(2, 0, "요금 1,800원은 2027년 말까지 올리지 않는다."),
    para("정식 운행에는 한 해 14억 2,000만 원이 든다. 승객이 하루 900명을 넘으면 운임으로 메우는 몫이 41%까지 오를 것으로 본다. 이 숫자는 올해 9월의 승객 수가 이어진다고 보고 계산한 전망이며, 실제와 다를 수 있다."),
  ].join("\n");
  return wordFile(body, {
    title: "새벽시 심야버스 시범 운행 결과",
    notes: [styled("a7", `<w:r><w:rPr><w:rStyle w:val="a8"/></w:rPr><w:footnoteRef/></w:r>${run(" 승객 수는 교통카드 기록을 센 것이다. 현금으로 탄 승객 1.2%는 들어 있지 않다.")}`)],
    pages: 4,
    words: 640,
    extra: [{ path: "word/media/image1.png", body: nightBus(), rel: { id: "rId10", type: "image", to: "media/image1.png" } }],
  });
}

// ---- Excel -----------------------------------------------------------------------------------

const S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
export const colName = (i: number): string => (i > 25 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
/** Days as Excel counts them, for dates after February 1900. */
export const serial = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 864e5 + 25569;

/** Styles by their place in the list: `s` of a cell. */
export type CellStyle = { format?: string; bold?: boolean; head?: boolean };
type Value = string | number | boolean | null | { v?: string | number; f?: string; s?: number; t?: string };
export type SheetIn = { name: string; rows?: Value[][]; /** style of each column */ styles?: number[]; widths?: number[]; state?: string; frozen?: number; merges?: string[]; before?: string; after?: string; xml?: string; rels?: Rel[] };

/** A whole .xlsx. Strings are shared, as Excel does it. */
export function excelFile(sheets: SheetIn[], o: { styles?: CellStyle[]; date1904?: boolean; title?: string; strings?: string[]; extra?: Extra[] } = {}): Buffer {
  const { styles = [], extra = [] } = o;
  const strings = new Map<string, number>();
  const raw = o.strings ?? [];
  const share = (s: string) => strings.get(s) ?? strings.set(s, raw.length + strings.size).get(s)!;
  const formats = [...new Set(styles.flatMap((s) => (s.format && s.format !== "General" ? [s.format] : [])))];
  const cell = (value: Value, ref: string, style: number) => {
    if (value === null) return "";
    const o = typeof value === "object" ? value : { v: value as string | number };
    const at = `<c r="${ref}"${(o.s ?? style) ? ` s="${o.s ?? style}"` : ""}`;
    const f = o.f === undefined ? "" : `<f>${esc(o.f)}</f>`;
    if (typeof value === "boolean") return `${at} t="b"><v>${+value}</v></c>`;
    if (o.t) return `${at} t="${o.t}">${f}<v>${o.v}</v></c>`;
    if (o.v === undefined) return `${at}>${f}</c>`;
    if (typeof o.v === "number") return `${at}>${f}<v>${o.v}</v></c>`;
    return f ? `${at} t="str">${f}<v>${esc(o.v)}</v></c>` : `${at} t="s"><v>${share(o.v)}</v></c>`;
  };
  const sheetXml = (s: SheetIn) => {
    if (s.xml) return s.xml;
    const rows = s.rows ?? [];
    const width = Math.max(1, ...rows.map((r) => r.length));
    const data = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, colName(x) + (y + 1), s.styles?.[x] ?? 0)).join("")}</row>`).join("");
    return `${HEAD}<worksheet xmlns="${S}" xmlns:r="${OFFICE}"><dimension ref="A1:${colName(width - 1)}${Math.max(1, rows.length)}"/><sheetViews><sheetView workbookViewId="0">${s.frozen ? `<pane ySplit="${s.frozen}" topLeftCell="A${s.frozen + 1}" activePane="bottomLeft" state="frozen"/>` : ""}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="16.5"/>${s.before ?? ""}${s.widths ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : ""}<sheetData>${data}</sheetData>${s.merges?.length ? `<mergeCells count="${s.merges.length}">${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>${s.after ?? ""}</worksheet>`;
  };
  const bodies = sheets.map(sheetXml);
  const xfs = [{}, ...styles] as CellStyle[];
  const stylesXml = `${HEAD}<styleSheet xmlns="${S}">${formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join("")}</numFmts>` : ""}<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7ECF4"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.map((x) => {
    const id = x.format && x.format !== "General" ? 164 + formats.indexOf(x.format) : 0;
    return `<xf numFmtId="${id}" fontId="${x.bold || x.head ? 1 : 0}" fillId="${x.head ? 2 : 0}" borderId="0" xfId="0"${id ? ' applyNumberFormat="1"' : ""}${x.bold || x.head ? ' applyFont="1"' : ""}${x.head ? ' applyFill="1"' : ""}/>`;
  }).join("")}</cellXfs><cellStyles count="1"><cellStyle name="표준" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const all = [...raw, ...[...strings.keys()].map((s) => `<si><t${/^\s|\s$/.test(s) ? ' xml:space="preserve"' : ""}>${esc(s)}</t></si>`)];
  const names = sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ""} r:id="rId${i + 1}"/>`).join("");
  const n = sheets.length;
  return zip({
    "[Content_Types].xml": typesXml(
      [
        ["xl/workbook.xml", `${TYPE}spreadsheetml.sheet.main+xml`],
        ...sheets.map((_, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, `${TYPE}spreadsheetml.worksheet+xml`]),
        ["xl/styles.xml", `${TYPE}spreadsheetml.styles+xml`],
        ["xl/sharedStrings.xml", `${TYPE}spreadsheetml.sharedStrings+xml`],
        ["docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml"],
        ["docProps/app.xml", `${TYPE}extended-properties+xml`],
        ...extra.filter((e) => e.type).map((e): [string, string] => [e.path, e.type!]),
      ],
      extra.some((e) => e.path.endsWith(".png")) ? [["png", "image/png"]] : [],
    ),
    "_rels/.rels": rootRels("xl/workbook.xml"),
    "docProps/core.xml": coreXml(o.title ?? "가상 자료"),
    "docProps/app.xml": `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${S}" xmlns:r="${OFFICE}"><workbookPr${o.date1904 ? ' date1904="1"' : ""}/><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000"/></bookViews><sheets>${names}</sheets><calcPr calcId="191029"/></workbook>`,
    "xl/_rels/workbook.xml.rels": relsXml([...sheets.map((_, i) => ({ id: `rId${i + 1}`, type: "worksheet", to: `worksheets/sheet${i + 1}.xml` })), { id: `rId${n + 1}`, type: "styles", to: "styles.xml" }, { id: `rId${n + 2}`, type: "sharedStrings", to: "sharedStrings.xml" }]),
    "xl/styles.xml": stylesXml,
    "xl/sharedStrings.xml": `${HEAD}<sst xmlns="${S}" uniqueCount="${all.length}">${all.join("")}</sst>`,
    ...Object.fromEntries(bodies.map((b, i) => [`xl/worksheets/sheet${i + 1}.xml`, b])),
    ...Object.fromEntries(sheets.flatMap((s, i) => (s.rels ? [[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, relsXml(s.rels)]] : []))),
    ...Object.fromEntries(extra.map((e) => [e.path, e.body])),
  });
}

export type Sale = { day: number; branch: string; menu: string; cups: number; price: number; sales: number };
const BRANCHES = ["시청점", "해변점", "대학점"];
const MENUS: [string, number][] = [["커피", 4500], ["에이드", 5800], ["차", 4200], ["스무디", 6500]];

/** 2,500 lines of a year of three branches of a café that does not exist. The beach fills up in summer, the campus empties in the holidays. */
export function sales(): Sale[] {
  const roll = dice(20251);
  const first = serial(2025, 1, 1);
  const days = Array.from({ length: 2500 }, () => Math.floor(roll() * 365)).sort((a, b) => a - b);
  return days.map((d) => {
    const month = new Date((first + d - 25569) * 864e5).getUTCMonth();
    const at = Math.floor(roll() * 3);
    const [menu, base] = MENUS[Math.floor(roll() * 4)];
    const summer = [0.7, 0.7, 0.8, 0.9, 1, 1.2, 1.6, 1.7, 1.1, 0.9, 0.8, 0.8][month];
    const holiday = [0.5, 0.6, 1.2, 1.2, 1.2, 1, 0.5, 0.5, 1.2, 1.2, 1.1, 0.9][month];
    const season = [1, summer ** 1.4, holiday][at] * (menu === "에이드" || menu === "스무디" ? summer : menu === "차" ? 2 - summer * 0.8 : 1);
    const cups = Math.max(3, Math.round((18 + roll() * 30) * season));
    const price = base + (at === 1 ? 500 : 0) + (month >= 6 ? 200 : 0);
    return { day: first + d, branch: BRANCHES[at], menu, cups, price, sales: cups * price };
  });
}

export function cafeSales(): Buffer {
  const lines = sales();
  const [head, date, count, won, share, bold] = [1, 2, 3, 4, 5, 6];
  const styles: CellStyle[] = [{ head: true }, { format: "yyyy-mm-dd" }, { format: "#,##0" }, { format: '#,##0"원"' }, { format: "0.0%" }, { bold: true }];
  const titles = (names: string[]) => names.map((v) => ({ v, s: head }));
  const total = lines.reduce((n, l) => n + l.sales, 0);
  const cups = lines.reduce((n, l) => n + l.cups, 0);
  const of = (branch: string, key: "cups" | "sales") => lines.filter((l) => l.branch === branch).reduce((n, l) => n + l[key], 0);
  const end = lines.length + 1;
  const col = (c: string) => `'매출 내역'!$${c}$2:$${c}$${end}`;
  return excelFile(
    [
      {
        name: "매출 내역",
        frozen: 1,
        widths: [12, 10, 10, 9, 11, 14],
        styles: [date, 0, 0, count, won, won],
        rows: [titles(["날짜", "지점", "분류", "판매 잔 수", "단가", "매출"]), ...lines.map((l, i) => [l.day, l.branch, l.menu, l.cups, l.price, { v: l.sales, f: `D${i + 2}*E${i + 2}` }])],
      },
      {
        name: "요약",
        widths: [14, 14, 18, 12],
        styles: [0, count, won, share],
        merges: ["A1:D1"],
        rows: [
          [{ v: "2025년 지점별 매출(가상 자료)", s: bold }],
          [],
          titles(["지점", "판매 잔 수", "매출", "비중"]),
          ...BRANCHES.map((b, i) => [b, { v: of(b, "cups"), f: `SUMIFS(${col("D")},${col("B")},A${i + 4})` }, { v: of(b, "sales"), f: `SUMIFS(${col("F")},${col("B")},A${i + 4})` }, { v: of(b, "sales") / total, f: `C${i + 4}/C$7` }]),
          [{ v: "합계", s: bold }, { v: cups, f: "SUM(B4:B6)" }, { v: total, f: "SUM(C4:C6)" }, { v: 1, f: "SUM(D4:D6)" }],
        ],
      },
      {
        name: "고객 설문",
        widths: [34, 11, 11, 11],
        styles: [0, share, share, share],
        rows: [
          [{ v: "2025년 11월 고객 설문(가상 자료)", s: bold }],
          [{ v: "응답한 손님의 비율" }],
          [],
          titles(["물음", ...BRANCHES]),
          ["다시 오고 싶다", 0.812, 0.764, 0.698],
          ["기다리는 시간이 길었다", 0.236, 0.418, 0.305],
          ["값이 알맞다", 0.541, 0.387, 0.622],
          ["앱으로 주문해 봤다", 0.447, 0.192, 0.713],
          ["자리가 모자랐다", 0.158, 0.463, 0.529],
          [],
          [{ v: "응답한 사람 수" }, { v: 420, s: count }, { v: 385, s: count }, { v: 512, s: count }],
        ],
      },
    ],
    { styles, title: "카페 매출(가상 자료)" },
  );
}

// ---- PowerPoint -----------------------------------------------------------------------------------------------------

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
/** A box of a slide in thousandths of its width. Each line is a list of runs: words, and marks for how they look. */
export function slideBox(id: number, [x, y, w, h]: number[], lines: [string, string?][][]): string {
  const words = lines.map((l) => `<a:p>${l.map(([t, look = ""]) => `<a:r><a:rPr lang="ko-KR" sz="1400"${look}/><a:t>${esc(t)}</a:t></a:r>`).join("")}</a:p>`).join("");
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="글 ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${place("a", x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${words}</p:txBody></p:sp>`;
}
export function slideTable(id: number, [x, y, w]: number[], rows: string[][]): string {
  const wide = Math.round((w * 12192) / rows[0].length);
  const cells = (r: string[]) => r.map((c) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${c && `<a:r><a:rPr lang="ko-KR" sz="1000"/><a:t>${esc(c)}</a:t></a:r>`}</a:p></a:txBody><a:tcPr/></a:tc>`).join("");
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="표 ${id}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${place("p", x, y, w, rows.length * 40)}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${rows[0].map(() => `<a:gridCol w="${wide}"/>`).join("")}</a:tblGrid>${rows.map((r) => `<a:tr h="${40 * 6858}">${cells(r)}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
const place = (ns: string, x: number, y: number, w: number, h: number) => `<${ns}:xfrm><a:off x="${x * 12192}" y="${y * 6858}"/><a:ext cx="${w * 12192}" cy="${h * 6858}"/></${ns}:xfrm>`;

/** A .pptx with nothing but its slides: no layouts, no theme. */
export function slidesFile(slides: string[]): Buffer {
  const names = `xmlns:a="${A}" xmlns:r="${OFFICE}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
  return zip({
    "[Content_Types].xml": typesXml([["/ppt/presentation.xml", `${TYPE}presentationml.presentation.main+xml`], ...slides.map((_, i): [string, string] => [`/ppt/slides/slide${i + 1}.xml`, `${TYPE}presentationml.slide+xml`])]),
    "_rels/.rels": relsXml([{ id: "rId1", type: "officeDocument", to: "ppt/presentation.xml" }]),
    "ppt/presentation.xml": `${HEAD}<p:presentation ${names}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": relsXml(slides.map((_, i) => ({ id: `rId${i + 1}`, type: "slide", to: `slides/slide${i + 1}.xml` }))),
    ...Object.fromEntries(slides.map((s, i) => [`ppt/slides/slide${i + 1}.xml`, `${HEAD}<p:sld ${names}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${s}</p:spTree></p:cSld></p:sld>`])),
  });
}
