import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

/** Write a .zip. A .pptx is a .zip of XML files. */
export function zip(files: Record<string, string | Uint8Array>): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [path, body] of Object.entries(files)) {
    const raw = Buffer.from(body as Uint8Array);
    const name = Buffer.from(path);
    const packed = deflateRawSync(raw);
    const crc = crc32(raw) >>> 0;

    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x800, 6); // names are UTF-8
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0x5a21, 12); // fixed date keeps the output reproducible
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(name.length, 26);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(0x5a21, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);

    local.push(head, name, packed);
    central.push(entry, name);
    offset += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const count = Object.keys(files).length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

export function unzip(b: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) {
    const locked = b.length > 8 && b.readUInt32BE(0) === 0xd0cf11e0;
    throw new Error(
      locked
        ? "암호가 걸렸거나 옛 .ppt 형식입니다. 파워포인트에서 암호 없이 .pptx로 다시 저장해 주세요."
        : "PPTX 파일이 아닙니다(zip 구조를 찾지 못했습니다).",
    );
  }
  let p = b.readUInt32LE(end + 16);
  for (let i = b.readUInt16LE(end + 10); i > 0; i--) {
    const method = b.readUInt16LE(p + 10);
    const size = b.readUInt32LE(p + 20);
    const nameLength = b.readUInt16LE(p + 28);
    const extra = b.readUInt16LE(p + 30);
    const comment = b.readUInt16LE(p + 32);
    const at = b.readUInt32LE(p + 42);
    const name = b.toString("utf8", p + 46, p + 46 + nameLength);
    const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    const data = b.subarray(start, start + size);
    if (!name.endsWith("/")) out.set(name, method ? inflateRawSync(data, { maxOutputLength: Math.max(1, b.readUInt32LE(p + 24)) }) : Buffer.from(data));
    p += 46 + nameLength + extra + comment;
  }
  return out;
}
