import { all, get, num, on, type El, type Maybe } from "../read/xml.ts";
import { bounded } from "./html.ts";
import { Album, altText, attr, BLANK, cellIn, crossed, guarded, lifted, openOffice, pacer, PAGE, pixels, settled, tableText, toTable, unpaged, type Cell, type Table } from "./table.ts";
import type { Picture, Reader } from "./types.ts";
import { chartOf, wordsIn } from "./xlsx.ts";

/** One paragraph, heading, line of a list, or something already written out, such as a table. */
type Block = {
  as: "words" | "heading" | "item" | "made";
  text: string;
  /** depth of a heading (1 is the top) or of a list (0 is the top) */
  level: number;
  /** what the numbering puts before it: "1.2", "가.", "-" */
  label: string;
  /** size of the smallest letters, in half points: big ones are headings where nobody used heading styles */
  size: number;
  caption?: boolean;
  /** a table, as in a cell of another one */
  table?: boolean;
  pictures: { picture: Picture; alt: string }[];
};
type Level = { start: number; format: string; text: string; style: string; restart: number; legal: boolean };
type Style = { name: string; base: string; outline: number | null; list: El | undefined; size: number };

const val = (el: Maybe) => attr(el, "val");
/** A switch such as <w:vanish/>: present means on, unless it says otherwise. */
const flag = (el: Maybe) => !!el && !/^(0|false|off)$/.test(val(el) ?? "1");
const inside = (el: Maybe, names: RegExp): El[] => el?.kids.flatMap((k) => (names.test(k.name) ? [k] : inside(k, names))) ?? [];
/** The same thing in a new and an old form: only one of them is read. */
const chosen = (el: El): El[] => (all(el, "Choice").find((c) => c.kids.length) ?? get(el, "Fallback"))?.kids ?? [];

/** Codes that print the number of the page, or how many there are. */
const PAGES = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/i;
const PLACES = /^(그림|사진|도표|표|차트|figure|fig\.?|table|chart)\s*[<\d]/i;

export const readDocx: Reader = (bytes, _browser, signal) =>
  guarded("word", async () => {
    const pace = pacer(signal);
    const { pkg, main } = openOffice(bytes, "word");
    const linked = (type: string) => {
      const path = pkg.linkOf(main, type);
      return path ? pkg.xml(path) : undefined;
    };
    const styles = stylesOf(linked("styles"));
    const label = numbering(linked("numbering"), styles);
    const album = new Album();
    const lost = { objects: 0, equations: 0, chunks: 0, outside: 0, hidden: 0, rows: 0, controls: 0 };
    const unsure: string[] = [];
    const usual = num(val(inside(get(linked("styles"), "docDefaults"), /^sz$/)[0]), 20);

    /** The part being read, for its links: notes have their own. */
    let links = pkg.links(main);
    /** Fields open at this place. What is typed as their code is not text; a table of contents only repeats the headings. */
    let fields: { code: boolean; said: string; contents: boolean }[] = [];
    let pictures: Block["pictures"] = [];
    let boxes: Block[] = [];
    let notes: string[] = [];
    let innerTables = 0;
    let inCell = false;
    /** Reading a header or footer, where numbers of pages are left out. */
    let running = false;
    let carried = "";
    const asTable = (table: Table) => {
      const { text, whole, unsure: columns = [] } = tableText(table);
      if (!whole) lost.rows++;
      unsure.push(...columns);
      return text;
    };
    const say = (s: string) => (fields.some((f) => f.code || f.contents) ? "" : s);

    const block = (as: Block["as"], text: string, more: Partial<Block> = {}): Block => ({ as, text, level: 0, label: "", size: 0, pictures: [], ...more });

    // ---- inside a paragraph ----

    const inline = (el: Maybe, font = ""): string => el?.kids.map((k) => piece(k, font)).join("") ?? "";
    function piece(k: El, font: string): string {
      switch (k.name) {
        case "r": {
          const look = get(k, "rPr");
          if (flag(get(look, "vanish")) && !get(k, "fldChar")) {
            // Looking for hidden text must not publish the run's text boxes or notes.
            if (inside(k, /^t$/).some((t) => t.text.trim())) lost.hidden++;
            return "";
          }
          const said = inline(k, attr(get(look, "rFonts"), "ascii") ?? "");
          if (!said.trim()) return said;
          const placed = lifted(said, val(get(look, "vertAlign")) ?? styles.lift(val(get(look, "rStyle")) ?? ""));
          return flag(get(look, "strike")) || flag(get(look, "dstrike")) ? crossed(placed) : placed;
        }
        case "t":
          return say(k.text.replace(/[\uf020-\uf0ff]/g, (c) => symbol(font, c.charCodeAt(0))));
        case "sym":
          return say(symbol(attr(k, "font") ?? font, parseInt(attr(k, "char") ?? "0", 16)));
        case "tab":
        case "ptab":
          return say("\t");
        case "br":
        case "cr":
          return say("\n");
        case "noBreakHyphen":
          return say("-");
        case "fldChar":
          return field(k);
        case "instrText":
          if (fields.length) fields.at(-1)!.said += k.text;
          return "";
        case "fldSimple":
          if (running && PAGES.test(attr(k, "instr") ?? "")) return say(PAGE);
          return /^\s*TOC\b/i.test(attr(k, "instr") ?? "") ? "" : inline(k, font);
        case "pgNum":
          return running ? say(PAGE) : "";
        case "hyperlink":
        case "ins":
        case "moveTo":
        case "smartTag":
        case "customXml":
        case "dir":
        case "bdo":
          return inline(k, font);
        case "sdt":
          return filledIn(k) ? inline(get(k, "sdtContent"), font) : "";
        case "ruby":
          return inline(get(k, "rubyBase"), font);
        case "AlternateContent":
          return chosen(k).map((c) => piece(c, font)).join("");
        case "oMath":
        case "oMathPara":
          return say(math(k).trim());
        case "footnoteReference":
          return say(note(k, "footnotes", "각주"));
        case "endnoteReference":
          return say(note(k, "endnotes", "미주"));
        case "drawing":
        case "pict":
        case "object":
          return say(art(k));
        case "del":
        case "moveFrom":
          for (const fc of inside(k, /^fldChar$/)) if (attr(fc, "fldCharType") === "end") fields.pop();
          return "";
        default:
          return "";
      }
    }

    function field(k: El): string {
      const type = attr(k, "fldCharType");
      const top = fields.at(-1);
      if (type === "begin") {
        const form = get(k, "ffData");
        const box = get(form, "checkBox");
        const list = get(form, "ddList");
        const shown = box ? (flag(get(box, "checked") ?? get(box, "default")) ? "☑" : "☐") : list ? (val(all(list, "listEntry")[num(val(get(list, "result")))]) ?? "") : "";
        const out = say(shown);
        fields.push({ code: true, said: "", contents: false });
        return out;
      }
      // Outside headers a field keeps the number Word last worked out.
      const page = running && !!top?.code && PAGES.test(top.said);
      if (type === "separate" && top) [top.code, top.contents] = [false, /^\s*TOC\b/i.test(top.said) || page];
      if (type === "end") fields.pop();
      if (!page || (type !== "separate" && type !== "end")) return "";
      return fields.some((f) => f !== top && (f.code || f.contents)) ? "" : PAGE;
    }

    const counts = { footnotes: 0, endnotes: 0 };
    function note(k: El, part: "footnotes" | "endnotes", name: string): string {
      const path = pkg.linkOf(main, part);
      const body = all(path ? pkg.xml(path) : undefined, part.slice(0, -1)).find((n) => attr(n, "id") === attr(k, "id"));
      if (!path || !body) return "";
      const mark = `[${name} ${++counts[part]}]`;
      const outerLinks = links;
      links = pkg.links(path);
      const words = apart(() => blocks(body.kids)).map(flat).join(" ").trim();
      links = outerLinks;
      notes.push(`${mark} ${words}`);
      return mark;
    }

    /** Pictures leave a mark where they stood. Text boxes, charts and diagrams follow the paragraph they hang on. */
    function art(root: El): string {
      const alt = altText(attr(inside(root, /^docPr$/)[0], "descr") ?? attr(inside(root, /^cNvPr$/)[0], "descr") ?? attr(inside(root, /^shape$/)[0], "alt"));
      let marks = "";
      const picture = (id: string | undefined, about: string) => {
        const link = links.get(id ?? "");
        if (!link) return;
        if (link.external) return void lost.outside++;
        const data = pkg.bytes(link.path);
        // The preview of an embedded object is a drawing for the screen. The object itself is told below.
        if (root.name === "object" && data && !pixels(data)) return;
        const kept = album.add(link.path, data, about);
        if (!kept) return;
        pictures.push({ picture: kept, alt: about });
        marks += about ? `[그림: ${about}]` : "[그림]";
      };
      const walk = (el: El): void => {
        switch (el.name) {
          case "AlternateContent":
            return chosen(el).forEach(walk);
          case "txbxContent":
            return void boxes.push(...apart(() => blocks(el.kids)));
          case "textpath":
            return void (attr(el, "string") && boxes.push(block("words", attr(el, "string")!)));
          case "pic": {
            const own = altText(attr(get(el, "nvPicPr", "cNvPr"), "descr"));
            const blip = inside(el, /^blip$/)[0];
            return picture(attr(blip, "embed") ?? attr(blip, "link"), own || alt);
          }
          case "imagedata":
            return picture(attr(el, "id") ?? attr(el, "pict"), alt);
          case "control":
            return void lost.controls++;
          case "OLEObject":
            return void (/equation|DSMT/i.test(attr(el, "ProgID") ?? "") ? lost.equations++ : lost.objects++);
          case "relIds":
            return void boxes.push(...smartArt(pkg.xml(links.get(attr(el, "dm") ?? "")?.path ?? "")));
          case "chart": {
            const space = pkg.xml(links.get(attr(el, "id") ?? "")?.path ?? "");
            if (!space) return;
            const { title, kind, table } = chartOf(space);
            const head = `[차트: ${[title.replace(/\s+/g, " ").trim() || alt, kind].filter(Boolean).join(", ")}]`;
            return void boxes.push(block("made", table ? `${head}\n\n${asTable(table)}` : head));
          }
          default:
            el.kids.forEach(walk);
        }
      };
      root.kids.forEach(walk);
      return marks;
    }

    /** Reads something that stands apart from the running text, and leaves the running text as it was. */
    function apart<T>(work: () => T): T {
      const kept = { boxes, carried, fields };
      [boxes, carried, fields] = [[], "", []];
      const out = work();
      ({ boxes, carried, fields } = kept);
      return out;
    }

    // ---- paragraphs and tables ----

    function paragraph(el: El): Block[] {
      const look = get(el, "pPr");
      const style = val(get(look, "pStyle")) ?? styles.usual;
      const listed = label(look, style);
      const outer = pictures;
      pictures = [];
      const text = unpaged(settled(carried + inline(el))).replace(/^[ \t\n]+|[ \t\n]+$/g, "");
      carried = "";
      // A code that never came to its result ends with the paragraph: better some odd words than a lost document.
      fields = fields.filter((f) => !f.code);
      const own = pictures;
      pictures = outer;
      const after = boxes;
      boxes = [];
      // Someone deleted the end of this paragraph with changes tracked: it goes on in the next one.
      if (get(look, "rPr", "del") && text) {
        carried = text + " ";
        return after;
      }
      // Rules and dividers typed as text say nothing. A dash in a cell says that there is none.
      const says = /[^\s|·•*=_~\-–—]/.test(text) || (inCell && /^[-–—]$/.test(text));
      if (!says || styles.contents(style)) return after;
      const level = styles.heading(look, style);
      const size = Math.min(...inside(el, /^r$/).filter((r) => inside(r, /^t$/).some((t) => t.text.trim())).map((r) => num(val(get(r, "rPr", "sz")), 0) || styles.size(style) || usual), 999);
      const caption = styles.caption(style) || (text.length < 120 && PLACES.test(text));
      const typed = level || listed ? null : typedItem(text, num(attr(get(look, "ind"), "left")));
      if (typed) return [{ ...block("item", typed.text, typed), pictures: own }, ...after];
      const made = level ? block("heading", text, { level, label: listed?.text === "-" ? "" : (listed?.text ?? "") }) : listed ? block("item", text, { level: listed.level, label: listed.text }) : block("words", text, { caption, size });
      made.pictures = own;
      return [made, ...after];
    }

    /** Notes follow the paragraph or table that refers to them. */
    function toldNotes(): Block[] {
      const out = notes.map((n) => block("words", n));
      notes = [];
      return out;
    }

    function blocks(kids: El[], top = false): Block[] {
      const out: Block[] = [];
      for (const el of kids) {
        if (el.name === "p") out.push(...paragraph(el));
        else if (el.name === "tbl") out.push(...tableOf(el));
        else if (el.name === "sdt") out.push(...(filledIn(el) ? blocks(get(el, "sdtContent")?.kids ?? [], top) : []));
        else if (/^(ins|moveTo|customXml|smartTag)$/.test(el.name)) out.push(...blocks(el.kids, top));
        else if (el.name === "AlternateContent") out.push(...blocks(chosen(el), top));
        else if (/^oMath(Para)?$/.test(el.name)) out.push(block("words", math(el).trim()));
        else if (el.name === "altChunk" || el.name === "subDoc") lost.chunks++;
        if (top) out.push(...toldNotes());
      }
      if (carried && !top) {
        out.push(block("words", carried.trim()));
        carried = "";
      }
      return out;
    }

    function tableOf(el: El): Block[] {
      const { rows, read, end } = openTable(el);
      rows.forEach(read);
      return end();
    }
    /** A table read row by row, so that a very long one can be left for a moment. */
    function openTable(el: El): { rows: El[]; read(tr: El): void; end(): Block[] } {
      const deep = (kids: El[], name: string): El[] => kids.flatMap((k) => (k.name === name ? [k] : /^(ins|sdt|sdtContent|customXml|smartTag|moveTo)$/.test(k.name) ? deep(k.kids, name) : []));
      const rows = deep(el.kids, "tr").filter((tr) => !get(tr, "trPr", "del"));
      const held: Block[][] = [];
      const inner: Block[] = [];
      const inTable: Block["pictures"] = [];
      const grid: Cell[][] = [];
      /** the merged cell each column is under */
      const open = new Map<number, Cell>();
      const read = (tr: El) => {
        const line: Cell[] = [];
        let at = num(val(get(tr, "trPr", "gridBefore")));
        for (const tc of deep(tr.kids, "tc")) {
          const look = get(tc, "tcPr");
          const span = Math.min(Math.max(1, num(val(get(look, "gridSpan")), 1)), 200);
          const merge = get(look, "vMerge");
          const above = merge && val(merge) !== "restart" ? open.get(at) : undefined;
          if (above) for (let i = 0; i < span; i++) line[at + i] = { ...BLANK, under: { cell: above, down: true, right: i > 0 } };
          else if (get(look, "hMerge") && val(get(look, "hMerge")) !== "restart" && line[at - 1]) {
            const left = line[at - 1].under?.cell ?? line[at - 1];
            left.wide = (left.wide ?? 1) + 1;
            line[at] = { ...BLANK, under: { cell: left, down: false, right: true } };
            for (let i = 0; i < span; i++) open.delete(at + i);
          } else {
            const outer = inCell;
            inCell = true;
            const found = apart(() => blocks(tc.kids));
            inCell = outer;
            held.push(found);
            inTable.push(...found.flatMap((b) => b.pictures));
            const words = found.map((b) => {
              if (!b.table) return flat(b);
              const mark = `[안쪽 표 ${++innerTables}]`;
              inner.push(block("words", mark), b);
              return mark;
            });
            const cell: Cell = { ...cellIn(words.join("\n")), wide: span };
            line[at] = cell;
            for (let i = 1; i < span; i++) line[at + i] = { ...BLANK, under: { cell, down: false, right: true } };
            for (let i = 0; i < span; i++) {
              if (merge) open.set(at + i, cell);
              else open.delete(at + i);
            }
          }
          at += span;
        }
        grid.push(line);
      };
      const end = (): Block[] => {
        const width = grid.reduce((w, r) => Math.max(w, r.length), 0);
        const cells = grid.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? BLANK));
        // A table used as a frame around text is no table.
        if (cells.every((r) => r.filter((c) => c.as !== "blank").length < 2)) return held.flat().filter((b) => !/^[-–—]$/.test(b.text));
        const { before, table, after } = toTable(cells, Array.from({ length: width }, (_, i) => `${i + 1}번째 열`));
        const made = [...before.map((s) => block("words", s)), ...(table ? [block("made", asTable(table), { table: true })] : []), ...after.map((s) => block("words", s))];
        if (made.length) made[0].pictures = inTable;
        return [...made, ...inner];
      };
      return { rows, read, end };
    }

    // ---- what stands on every page ----

    /** Headers or footers, each once. The one of the first page and that of even pages are only used where they are switched on. */
    function everyPage(kind: "header" | "footer", body: El | undefined, said: Set<string>): string {
      const even = flag(get(linked("settings"), "evenAndOddHeaders"));
      const sections = (body?.kids ?? []).flatMap((k) => (k.name === "sectPr" ? [k] : all(get(k, "pPr"), "sectPr")));
      const used = sections.flatMap((s) => all(s, `${kind}Reference`).filter((r) => ({ first: flag(get(s, "titlePg")), even })[attr(r, "type") ?? ""] ?? true));
      const lines: string[] = [];
      const outer = links;
      running = true;
      for (const path of new Set(used.map((r) => pkg.links(main).get(attr(r, "id") ?? "")?.path ?? ""))) {
        links = pkg.links(path);
        // The title of the document or of a chapter, said again, is nothing new.
        for (const b of apart(() => blocks(pkg.xml(path)?.kids ?? []))) if (!said.has(bare(flat(b))) && said.add(bare(flat(b)))) lines.push(b.table ? `\n${b.text}\n` : flat(b));
      }
      [links, running] = [outer, false];
      return lines.join("\n").trim();
    }

    // ---- the document ----

    const body = get(pkg.xml(main), "body");
    const list: Block[] = [];
    for (const el of body?.kids ?? []) {
      if (el.name === "tbl") {
        if (carried) (list.push(block("words", carried.trim())), (carried = ""));
        const { rows, read, end } = openTable(el);
        for (const tr of rows) {
          read(tr);
          if (pace.due()) await pace.rest();
        }
        list.push(...end(), ...toldNotes());
      } else list.push(...blocks([el], true));
      if (pace.due()) await pace.rest();
    }
    if (carried) list.push(block("words", carried.trim()));
    if (!list.some((b) => b.as === "heading")) guessHeadings(list);
    describe(list);
    const said = new Set(list.map((b) => bare(flat(b))));
    const own = album.pictures.length;
    const [top, bottom] = [everyPage("header", body, said), everyPage("footer", body, said)];
    for (const p of album.pictures.slice(own)) p.about = ["머리글이나 바닥글", p.about].filter(Boolean).join(". ");
    const words = written(list);
    const whole = words && [top && `[머리글]\n${top}`, words, bottom && `[바닥글]\n${bottom}`].filter(Boolean).join("\n\n");
    const { text, missed: over } = bounded(whole);

    const missed = [...over, ...album.missed];
    if (lost.rows) missed.push(`아주 긴 표 ${lost.rows}개는 앞뒤 몇 줄과 모든 줄을 셈한 값만 넣었습니다. 가운데 줄이 필요하면 그 부분만 따로 저장해 올려 주세요.`);
    if (unsure.length) missed.push(`긴 표의 ${[...new Set(unsure)].slice(0, 5).map((c) => `'${c}'`).join(", ")} 열은 읽지 못한 숫자나 뜻이 갈리는 표시(괄호, ▲, ▼), 서로 다른 단위가 있어 합계를 내지 않았습니다. 합계가 필요하면 표에 합계 줄을 넣어 다시 올려 주세요.`);
    if (lost.outside) missed.push(`그림 ${lost.outside}개는 문서 밖에 연결된 것이라 읽지 못했습니다. 워드에서 그림을 문서 안에 넣고 저장해 다시 올려 주세요.`);
    if (lost.objects) missed.push(`문서에 끼워 넣은 엑셀 표나 다른 파일 ${lost.objects}개는 읽지 못했습니다. 그 파일을 따로 저장해 함께 올려 주세요.`);
    if (lost.controls) missed.push(`문서에 넣은 양식 단추 ${lost.controls}개는 무엇이 골라졌는지 읽지 못했습니다.`);
    if (lost.equations) missed.push(`옛 방식으로 넣은 수식 ${lost.equations}개는 읽지 못했습니다.`);
    if (lost.chunks) missed.push(`통째로 끼워 넣은 글 ${lost.chunks}개를 읽지 못했습니다. 워드에서 열어 다시 저장한 뒤 올려 주세요.`);
    if (lost.hidden) missed.push(`숨긴 글 ${lost.hidden}곳은 뺐습니다.`);
    const comments = all(linked("comments"), "comment").length;
    if (comments) missed.push(`검토 메모 ${comments}개는 뺐습니다.`);
    return { size: sizeOf(pkg.xml(pkg.linkOf("", "extended-properties") ?? "docProps/app.xml"), whole, list.length), text, pictures: album.pictures, scans: [], missed };
  }, signal);

/** Some programs, macOS among them, write lists as plain text: a mark, a tab and the words, set in from the margin. */
function typedItem(text: string, left: number): { text: string; level: number; label: string } | null {
  const m = left > 0 ? text.match(/^([•◦▪■●○·‣⁃–-]|\d{1,2}[.)]?)\t([^\t]+)$/) : null;
  return m && { text: m[2].trim(), level: Math.min(8, Math.max(0, Math.round(left / 720) - 1)), label: /\d$/.test(m[1]) ? m[1] + "." : /\d/.test(m[1]) ? m[1] : "-" };
}

/** Word notes the number of pages when it saves. Other programs copy a 1 from somewhere, so the number has to be likely. */
function sizeOf(app: Maybe, text: string, paragraphs: number): string {
  const pages = num(get(app, "Pages")?.text);
  const words = num(get(app, "Words")?.text) || num(get(app, "Characters")?.text);
  return pages > 0 && words > 0 && text.length < pages * 5000 ? `${pages}쪽` : `문단 ${paragraphs.toLocaleString("en-US")}개`;
}

/** Fields to fill in still show their request, such as "[제목 입력]". That is no content. */
const filledIn = (sdt: El) => !flag(get(sdt, "sdtPr", "showingPlcHdr")) && !/table of contents|목차/i.test(val(get(sdt, "sdtPr", "docPartObj", "docPartGallery")) ?? "");

// ---- writing it down -------------------------------------------------------------------------

const bare = (s: string) => s.replace(/\s+/g, "");
/** One block without the marks of Markdown, for a cell or a note. */
const flat = (b: Block) => (b.label && b.as !== "words" ? `${b.label} ${b.text}` : b.text);

function written(list: Block[]): string {
  let out = "";
  list.forEach((b, i) => {
    const tight = b.as === "item" && list[i - 1]?.as === "item";
    const words = b.as === "heading" ? `${"#".repeat(Math.min(b.level, 6))} ${flat(b).replace(/\s*\n\s*/g, " ")}` : b.as === "item" ? "  ".repeat(b.level) + flat(b).replace(/\n/g, "\n" + "  ".repeat(b.level + 1)) : b.text;
    out += (i ? (tight ? "\n" : "\n\n") : "") + words;
  });
  return out.trim();
}

/** Many people never use heading styles and only make the letters bigger. */
function guessHeadings(list: Block[]) {
  const letters = new Map<number, number>();
  for (const b of list) if (b.as === "words" && b.size && b.size < 999) letters.set(b.size, (letters.get(b.size) ?? 0) + b.text.length);
  const usual = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!usual) return;
  const isBig = (b: Block) => b.as === "words" && b.size < 999 && b.size >= usual + 2 && b.text.length <= 80;
  const sizes = [...new Set(list.filter(isBig).map((b) => b.size))].sort((a, b) => b - a);
  for (const b of list) if (isBig(b)) [b.as, b.level] = ["heading", Math.min(sizes.indexOf(b.size) + 1, 3)];
}

/** Says of every picture where it stood: the heading above it, its caption, and what the file says it shows. */
function describe(list: Block[]) {
  let heading = "";
  const done = new Set<Picture>();
  list.forEach((b, i) => {
    if (b.as === "heading") heading = flat(b).replace(/\s+/g, " ");
    for (const { picture, alt } of b.pictures) {
      if (done.has(picture)) continue;
      done.add(picture);
      const caption = [b, list[i + 1], list[i - 1]].find((n) => n?.caption)?.text.replace(/\[그림[^\]]*\]/g, "").trim() ?? "";
      picture.about = [heading && `「${heading}」 부분`, caption, alt !== caption && alt].filter(Boolean).join(". ");
      const near = [list[i - 1], list[i + 1]].find((n) => n?.as === "words")?.text.replace(/\[그림[^\]]*\]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
      if (!caption && !alt && near) picture.about = [picture.about, `가까이 있는 글: ${near}`].filter(Boolean).join(". ");
    }
  });
}

// ---- styles and numbering --------------------------------------------------------------------

function stylesOf(root: Maybe) {
  const known = new Map<string, Style>();
  const letters = new Map(all(root, "style").filter((s) => attr(s, "type") === "character").map((s) => [attr(s, "styleId") ?? "", s]));
  /** superscript or subscript, where a style for letters says so */
  const lift = (id: string, deep = 0): string | undefined => {
    const s = letters.get(id);
    return s && deep < 12 ? (val(get(s, "rPr", "vertAlign")) ?? lift(val(get(s, "basedOn")) ?? "", deep + 1)) : undefined;
  };
  let usual = "";
  for (const s of all(root, "style")) {
    const kind = attr(s, "type") ?? "paragraph";
    if (kind !== "paragraph" && kind !== "numbering") continue;
    const id = attr(s, "styleId") ?? "";
    const outline = val(get(s, "pPr", "outlineLvl"));
    if (kind === "paragraph" && on(attr(s, "default"))) usual = id;
    known.set(id, { name: val(get(s, "name")) ?? "", base: val(get(s, "basedOn")) ?? "", outline: outline === undefined ? null : +outline, list: get(s, "pPr", "numPr"), size: num(val(get(s, "rPr", "sz"))) });
  }
  /** a style and those it builds on, nearest first */
  const chain = (id: string): (Style & { id: string })[] => {
    const out: (Style & { id: string })[] = [];
    for (let s = known.get(id), at = id; s && out.length < 12; at = s.base, s = known.get(s.base)) out.push({ ...s, id: at });
    return out;
  };
  const named = (name: string) => (/^(title|제목)$/i.test(name) ? 1 : +(name.match(/^(?:heading|제목|개요)\s*([1-9])$/i)?.[1] ?? 0));
  return {
    usual,
    chain,
    lift: (id: string) => lift(id),
    size: (id: string) => chain(id).find((s) => s.size)?.size ?? 0,
    contents: (id: string) => chain(id).some((s) => /^(toc|목차)\s*(\d|heading|제목)$/i.test(s.name)),
    caption: (id: string) => chain(id).some((s) => /^(caption|캡션)$/i.test(s.name)),
    /** 1 for the top heading, 0 for text. The nearest style that says something decides; level 9 means text. */
    heading(look: Maybe, id: string): number {
      const own = val(get(look, "outlineLvl"));
      if (own !== undefined) return +own < 9 ? +own + 1 : 0;
      for (const s of chain(id)) {
        if (s.outline !== null) return s.outline < 9 ? s.outline + 1 : 0;
        if (named(s.name)) return named(s.name);
      }
      return 0;
    },
  };
}

/** Works out what Word prints before each paragraph of a list. The file keeps only the rule, not the number. */
function numbering(root: Maybe, styles: ReturnType<typeof stylesOf>) {
  const levelOf = (l: El): Level => ({
    start: num(val(get(l, "start")), 1),
    format: val(get(l, "numFmt")) ?? "decimal",
    text: val(get(l, "lvlText")) ?? "",
    style: val(get(l, "pStyle")) ?? "",
    restart: num(val(get(l, "lvlRestart")), -1),
    legal: flag(get(l, "isLgl")),
  });
  const rules = new Map(all(root, "abstractNum").map((a) => [attr(a, "abstractNumId")!, a]));
  const lists = new Map(all(root, "num").map((n) => [attr(n, "numId")!, n]));
  const kept = new Map<string, { key: string; levels: Map<number, Level>; restarts: Map<number, number> } | null>();
  const list = (id: string, deep = 0): ReturnType<typeof kept.get> => {
    if (kept.has(id)) return kept.get(id)!;
    const n = lists.get(id);
    const key = val(get(n, "abstractNumId")) ?? "";
    const rule = rules.get(key);
    // The rule may only name a list style, which names the list that holds the levels.
    const other = val(get(rule, "numStyleLink"));
    const next = other && val(get(styles.chain(other)[0]?.list, "numId"));
    if (next && deep < 4) {
      const found = list(next, deep + 1) ?? null;
      kept.set(id, found);
      return found;
    }
    const levels = new Map(all(rule, "lvl").map((l) => [num(attr(l, "ilvl")), levelOf(l)]));
    const restarts = new Map<number, number>();
    for (const o of all(n, "lvlOverride")) {
      const at = num(attr(o, "ilvl"));
      const own = get(o, "lvl");
      if (own) levels.set(at, levelOf(own));
      const start = val(get(o, "startOverride"));
      if (start !== undefined) restarts.set(at, +start);
    }
    kept.set(id, rule ? { key, levels, restarts } : null);
    return kept.get(id);
  };

  const counts = new Map<string, (number | undefined)[]>();
  const begun = new Set<string>();
  return (look: Maybe, style: string): { text: string; level: number } | null => {
    const chain = styles.chain(style);
    const from = chain.find((s) => s.list);
    const own = get(look, "numPr");
    const id = val(get(own, "numId")) ?? val(get(from?.list, "numId"));
    if (!id || id === "0") return null;
    const l = list(id);
    if (!l) return null;
    const byStyle = [...l.levels].find(([, v]) => v.style && chain.some((s) => s.id === v.style))?.[0];
    const at = Math.min(8, num(val(get(own, "ilvl")) ?? val(get(from?.list, "ilvl")), byStyle ?? 0));
    const level = l.levels.get(at);
    if (!level) return null;
    const count = counts.get(l.key) ?? counts.set(l.key, []).get(l.key)!;
    if (!begun.has(id)) {
      begun.add(id);
      for (const [i, start] of l.restarts) count[i] = start - 1;
    }
    count[at] = (count[at] ?? level.start - 1) + 1;
    for (let i = at + 1; i < 9; i++) if (l.levels.get(i)?.restart !== 0) count[i] = undefined;
    for (let i = 0; i < at; i++) count[i] ??= l.levels.get(i)?.start ?? 1;
    if (level.format === "bullet") return { text: "-", level: at };
    const text = level.text.replace(/%([1-9])/g, (_, d: string) => {
      const i = +d - 1;
      return numeral(count[i] ?? 1, level.legal ? "decimal" : (l.levels.get(i)?.format ?? "decimal"));
    });
    return level.format === "none" && !text.trim() ? null : { text: text.replace(/[\uf000-\uf0ff]/g, "").trim() || "-", level: at };
  };
}

const CIRCLED = (n: number) => (n <= 20 ? String.fromCharCode(0x245f + n) : n <= 35 ? String.fromCharCode(0x3251 + n - 21) : `(${n})`);
const ROMAN: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
const roman = (n: number) => ROMAN.reduce((out, [v, s]) => ((out += s.repeat(Math.floor(n / v))), (n %= v), out), "");
/** Counts with a row of letters: after the last comes the first again, doubled. */
const lettered = (n: number, row: string) => row[(n - 1) % row.length].repeat(Math.floor((n - 1) / row.length) + 1);
const tens = (n: number, ones: string, ten: string) => (n > 99 ? String(n) : (n >= 20 ? ones[Math.floor(n / 10) - 1] : "") + (n >= 10 ? ten : "") + (n % 10 ? ones[(n % 10) - 1] : ""));
const NATIVE = ["하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉"];
const NATIVE_TENS = ["", "열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"];

function numeral(n: number, format: string): string {
  if (n < 1) return String(n);
  switch (format) {
    case "decimalZero": return String(n).padStart(2, "0");
    case "lowerLetter": return lettered(n, "abcdefghijklmnopqrstuvwxyz");
    case "upperLetter": return lettered(n, "ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    case "lowerRoman": return roman(n);
    case "upperRoman": return roman(n).toUpperCase();
    case "ganada": return lettered(n, "가나다라마바사아자차카타파하");
    case "chosung": return lettered(n, "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ");
    case "decimalEnclosedCircle":
    case "decimalEnclosedCircleChinese": return CIRCLED(n);
    case "koreanCounting":
    case "koreanDigital": return tens(n, "일이삼사오육칠팔구", "십");
    case "koreanLegal": return n < 100 ? NATIVE_TENS[Math.floor(n / 10)] + (NATIVE[(n % 10) - 1] ?? "") : String(n);
    case "koreanDigital2":
    case "chineseCounting":
    case "ideographDigital":
    case "taiwaneseCounting": return tens(n, "一二三四五六七八九", "十");
    case "ideographTraditional": return lettered(n, "甲乙丙丁戊己庚辛壬癸");
    case "numberInDash": return `- ${n} -`;
    case "none": return "";
    default: return String(n);
  }
}

// ---- diagrams, equations, symbols ------------------------------------------------------------

/** SmartArt: the words of its boxes, each under the one it belongs to. */
function smartArt(model: Maybe): Block[] {
  const points = new Map(all(get(model, "ptLst"), "pt").map((p) => [p.attr.modelId, p]));
  const under = new Map<string, { to: string; at: number }[]>();
  for (const c of all(get(model, "cxnLst"), "cxn")) {
    if ((c.attr.type ?? "parOf") !== "parOf") continue;
    (under.get(c.attr.srcId) ?? under.set(c.attr.srcId, []).get(c.attr.srcId)!).push({ to: c.attr.destId, at: num(c.attr.srcOrd) });
  }
  const out: Block[] = [];
  const seen = new Set<string>();
  const tell = (id: string, level: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    const p = points.get(id);
    const words = all(get(p, "t"), "p").map(wordsIn).filter((s) => s.trim()).join("\n");
    if (words) out.push({ as: "item", text: words, level, label: "-", size: 0, pictures: [] });
    for (const c of (under.get(id) ?? []).sort((a, b) => a.at - b.at)) tell(c.to, level + (words ? 1 : 0));
  };
  for (const [id, p] of points) if (p.attr.type === "doc") tell(id, 0);
  return out;
}

/** In brackets, unless it is one thing already. */
const held = (s: string) => (/^([\w.α-ωΑ-Ω가-힣]+!?|.|\([^()]*\))$/u.test(s) ? s : `(${s})`);
/** An equation on one line: (-b±√(b^2-4ac))/(2a) */
function math(el: Maybe): string {
  if (!el) return "";
  const part = (name: string) => math(get(el, name));
  const look = (name: string, fallback: string) => {
    const found = get(el, el.name + "Pr", name);
    return found ? (val(found) ?? "") : fallback;
  };
  const parts = () => all(el, "e").map(math);
  switch (el.name) {
    case "r": return all(el, "t").map((t) => t.text).join("");
    case "f": if (look("type", "") === "noBar") return `${part("num")}; ${part("den")}`; // n over k
      return `${held(part("num"))}/${held(part("den"))}`;
    case "sSup": return `${held(part("e"))}^${held(part("sup"))}`;
    case "sSub": return `${held(part("e"))}_${held(part("sub"))}`;
    case "sSubSup": return `${held(part("e"))}_${held(part("sub"))}^${held(part("sup"))}`;
    case "sPre": return `_${held(part("sub"))}^${held(part("sup"))} ${part("e")}`;
    case "rad": return `${flag(get(el, "radPr", "degHide")) ? "" : part("deg")}√${held(part("e"))}`;
    case "nary": {
      const sub = flag(get(el, "naryPr", "subHide")) ? "" : part("sub");
      const sup = flag(get(el, "naryPr", "supHide")) ? "" : part("sup");
      return `${look("chr", "∫")}${sub && "_" + held(sub)}${sup && "^" + held(sup)} ${part("e")}`;
    }
    case "d": return look("begChr", "(") + parts().join(look("sepChr", "|")) + look("endChr", ")");
    case "func": return `${part("fName")} ${part("e")}`;
    case "limLow": return `${part("e")}_${held(part("lim"))}`;
    case "limUpp": return `${part("e")}^${held(part("lim"))}`;
    case "acc": return part("e") + look("chr", "\u0302");
    case "m": return `[${all(el, "mr").map((r) => all(r, "e").map(math).join(", ")).join("; ")}]`;
    case "del":
    case "moveFrom": return "";
    case "eqArr": return parts().join("; ").replace(/&/g, "");
    default: return el.name.endsWith("Pr") ? "" : el.kids.map(math).join("");
  }
}

const GREEK = "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ";
const greek = "αβχδεφγηιϕκλμνοπθρστυϖωξψζ";
const SYMBOL: Record<number, string> = { 0x22: "∀", 0x24: "∃", 0x5e: "⊥", 0xa2: "′", 0xa3: "≤", 0xa5: "∞", 0xab: "↔", 0xac: "←", 0xad: "↑", 0xae: "→", 0xaf: "↓", 0xb0: "°", 0xb1: "±", 0xb2: "″", 0xb3: "≥", 0xb4: "×", 0xb6: "∂", 0xb7: "•", 0xb8: "÷", 0xb9: "≠", 0xba: "≡", 0xbb: "≈", 0xbc: "…", 0xc7: "∩", 0xc8: "∪", 0xcc: "⊂", 0xce: "∈", 0xd0: "∠", 0xd1: "∇", 0xd5: "∏", 0xd6: "√", 0xd7: "⋅", 0xdb: "⇔", 0xdc: "⇐", 0xde: "⇒", 0xe5: "∑", 0xf2: "∫" };
const WINGDINGS: Record<number, string> = { 0x28: "☎", 0x2a: "✉", 0x45: "☜", 0x46: "☞", 0x4a: "☺", 0x4c: "☹", 0x6c: "●", 0x6d: "○", 0x6e: "■", 0x6f: "□", 0x71: "□", 0x75: "◆", 0x76: "❖", 0x77: "◆", 0x9e: "·", 0x9f: "•", 0xa1: "○", 0xa4: "◉", 0xa7: "▪", 0xa8: "☐", 0xab: "★", 0xd8: "➢", 0xdf: "←", 0xe0: "→", 0xe1: "↑", 0xe2: "↓", 0xe8: "➔", 0xef: "⇦", 0xf0: "⇨", 0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑" };
const WINGDINGS2: Record<number, string> = { 0x4f: "✗", 0x50: "✓", 0x51: "☒", 0x52: "☑", 0x53: "☒", 0xa3: "☐" };

/** Letters of picture fonts, as the letters everyone has. */
function symbol(font: string, code: number): string {
  const at = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
  if (/^symbol$/i.test(font)) return at >= 0x41 && at <= 0x5a ? GREEK[at - 0x41] : at >= 0x61 && at <= 0x7a ? greek[at - 0x61] : (SYMBOL[at] ?? (at < 0x7f ? String.fromCharCode(at) : ""));
  if (/^wingdings$/i.test(font)) return at >= 0x81 && at <= 0x8a ? CIRCLED(at - 0x80) : at >= 0x8c && at <= 0x95 ? CIRCLED(at - 0x8b) : (WINGDINGS[at] ?? "");
  if (/^wingdings 2$/i.test(font)) return WINGDINGS2[at] ?? "";
  return code >= 0xe000 && code <= 0xf8ff ? "" : String.fromCodePoint(code || 32);
}
