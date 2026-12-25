import { extname } from "node:path";
import type { Browser } from "playwright-core";
import { readDocx } from "./docx.ts";
import { readXlsx } from "./xlsx.ts";
import { bounded, readHtml } from "./html.ts";
import { readPdf } from "./pdf.ts";
import { readPptx } from "./pptx.ts";
import { Unreadable, type Picture, type Read, type Reader } from "./types.ts";

export type Attached = { name: string; bytes: Buffer };
export type Source = Read & { name: string; /** the words as the file gave them, once somebody has written them anew */ heard?: string };
/** Everything the person attached. Pictures are known by a short name a model can write down: 그림1. */
export type Material = { sources: Source[]; pictures: Map<string, Picture> };

const plain: Reader = async (bytes) => {
  const all = decode(bytes).trim();
  return { size: `글자 ${all.length.toLocaleString()}자`, ...bounded(all), pictures: [], scans: [] };
};
const READERS: Record<string, Reader> = { ".docx": readDocx, ".docm": readDocx, ".xlsx": readXlsx, ".xlsm": readXlsx, ".pptx": readPptx, ".pptm": readPptx, ".pdf": readPdf, ".html": readHtml, ".htm": readHtml, ".txt": plain, ".md": plain, ".csv": plain, ".tsv": plain };
export const KINDS = Object.keys(READERS);

const OLD: Record<string, string> = { ".doc": "워드에서 연 뒤 .docx로", ".xls": "엑셀에서 연 뒤 .xlsx로", ".ppt": "파워포인트에서 연 뒤 .pptx로", ".hwp": "한글에서 연 뒤 PDF로", ".hwpx": "한글에서 연 뒤 PDF로", ".pages": "페이지스에서 연 뒤 워드나 PDF로", ".numbers": "넘버스에서 연 뒤 엑셀로", ".key": "키노트에서 연 뒤 파워포인트나 PDF로" };

/** Old Korean files are in CP949. */
function decode(bytes: Buffer): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

export async function readFile({ name, bytes }: Attached, browser: Browser, signal?: AbortSignal): Promise<Source> {
  const ext = extname(name).toLowerCase();
  const reader = READERS[ext];
  if (OLD[ext]) throw new Unreadable(`이 형식은 읽지 못합니다. ${OLD[ext]} 저장해서 다시 올려 주세요.`);
  if (!reader) throw new Unreadable("워드(.docx), 파워포인트(.pptx), 엑셀(.xlsx), PDF, HTML 파일을 올려 주세요.");
  if (!bytes.length) throw new Unreadable("빈 파일입니다.");
  signal?.throwIfAborted();
  const read = await untilStopped(reader(bytes, browser, signal), signal);
  if (!read.text.trim() && !read.scans.length) throw new Unreadable(read.missed[0] ?? "읽을 글이 없는 파일입니다.");
  return { name, ...read };
}

/** Whoever stops the reading need not wait for it: the reader shuts its page on its own. */
function untilStopped<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((done, fail) => {
    const stop = () => fail(signal.reason);
    signal.addEventListener("abort", stop);
    work.then(done, fail).finally(() => signal.removeEventListener("abort", stop));
  });
}

export function gather(sources: Source[]): Material {
  const pictures = sources.flatMap((s) => s.pictures.map((p) => ({ ...p, about: sources.length > 1 ? `${s.name}, ${p.about}` : p.about })));
  return { sources, pictures: new Map(pictures.map((p, i) => [`그림${i + 1}`, p])) };
}

/** All words there are, to look a number up in. */
export const everyWord = (m: Material) => m.sources.map((s) => `${s.text}\n${s.heard ?? ""}`).join("\n");

/** The material as one text, each file under its own name. */
export const wholeText = (m: Material) => m.sources.map((s) => (m.sources.length > 1 ? `[파일: ${s.name}]\n${s.text}` : s.text)).join("\n\n");
