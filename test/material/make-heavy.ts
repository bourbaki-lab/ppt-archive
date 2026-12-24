// Files as heavy as company brochures: a large photograph of noise, which nothing can press together, on every page.
import { randomFillSync } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { unzip, zip } from "../../src/zip.ts";
import { relsXml, slideBox, slidesFile } from "./make-office.ts";

const MB = 1 << 20;
const words = (i: number) => `Store ${i + 1} grew by ${i + 10} percent`;
const noise = (bytes: number) => randomFillSync(Buffer.allocUnsafe(bytes));
const sideOf = (mb: number, pages: number) => Math.floor(Math.sqrt((mb * MB) / pages / 3));

function photo(side: number): Buffer {
  const line = side * 3 + 1;
  const raw = noise(line * side);
  for (let y = 0; y < side; y++) raw[y * line] = 0;
  const part = (name: string, data: Buffer) => {
    const all = Buffer.alloc(data.length + 12);
    all.writeUInt32BE(data.length);
    all.write(name, 4);
    all.set(data, 8);
    all.writeUInt32BE(crc32(all.subarray(4, -4)), data.length + 8);
    return all;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side);
  head.writeUInt32BE(side, 4);
  head.set([8, 2], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", deflateSync(raw, { level: 0 })), part("IEND", Buffer.alloc(0))]);
}

export function heavyPdf(mb: number, pages: number): Buffer {
  const side = sideOf(mb, pages);
  const parts: Buffer[] = [];
  const at: number[] = [];
  let size = 0;
  const add = (part: Buffer | string) => (parts.push(Buffer.from(part as string)), (size += parts.at(-1)!.length));
  const object = (n: number, head: string, data?: Buffer) => {
    at[n] = size;
    add(`${n} 0 obj\n${head}\n`);
    if (data) add("stream\n"), add(data), add("\nendstream\n");
    add("endobj\n");
  };
  add("%PDF-1.7\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 3} 0 R`).join(" ")}] >>`);
  object(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let i = 0; i < pages; i++) {
    const n = 4 + i * 3;
    const drawn = Buffer.from(`BT /F 20 Tf 60 760 Td (${words(i)}) Tj ET q 300 0 0 300 60 300 cm /I Do Q`);
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 3 0 R >> /XObject << /I ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    object(n + 1, `<< /Length ${drawn.length} >>`, drawn);
    object(n + 2, `<< /Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${side * side * 3} >>`, noise(side * side * 3));
  }
  const table = size;
  add(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${at.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** `rule`: what the page itself says about where pictures may come from. */
export function heavyHtml(mb: number, pages: number, rule = ""): Buffer {
  const side = sideOf(mb, pages);
  const parts = [Buffer.from(`<!doctype html><html lang="ko"><meta charset="utf-8">${rule}<title>매장</title>`)];
  for (let i = 0; i < pages; i++) parts.push(Buffer.from(`<h2>${words(i)}</h2><img alt="Shop ${i + 1}" width="400" height="300" src="data:image/png;base64,`), Buffer.from(photo(side).toString("base64")), Buffer.from('">'));
  return Buffer.concat(parts);
}

export function heavySlides(mb: number, pages: number): Buffer {
  const side = sideOf(mb, pages);
  const frame = `<p:pic><p:nvPicPr><p:cNvPr id="9" name="사진"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId9"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="600000" y="1500000"/><a:ext cx="5000000" cy="5000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  const files = unzip(slidesFile(Array.from({ length: pages }, (_, i) => slideBox(2, [50, 40, 800, 60], [[[words(i)]]]) + frame)));
  for (let i = 0; i < pages; i++) {
    files.set(`ppt/slides/_rels/slide${i + 1}.xml.rels`, Buffer.from(relsXml([{ id: "rId9", type: "image", to: `../media/image${i + 1}.png` }])));
    files.set(`ppt/media/image${i + 1}.png`, photo(side));
  }
  return zip(Object.fromEntries(files));
}
