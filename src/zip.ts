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

const MAX_UNPACKED = 2 * 1024 * 1024 * 1024; // 2 GiB cumulative decompression cap

export function unzip(b: Buffer, maxTotal = MAX_UNPACKED): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const minEnd = Math.max(0, b.length - 22 - 65535);
  let end = b.length - 22;
  while (end >= minEnd && !(b.readUInt32LE(end) === 0x06054b50 && b.readUInt16LE(end + 20) === b.length - (end + 22))) end--;
  if (end < minEnd) {
    const locked = b.length > 8 && b.readUInt32BE(0) === 0xd0cf11e0;
    throw new Error(
      locked
        ? "암호가 걸렸거나 옛 .ppt 형식입니다. 파워포인트에서 암호 없이 .pptx로 다시 저장해 주세요."
        : "PPTX 파일이 아닙니다(zip 구조를 찾지 못했습니다).",
    );
  }
  let count = b.readUInt16LE(end + 10);
  let p = b.readUInt32LE(end + 16);
  if ((count === 0xffff || p === 0xffffffff) && end >= 20 && b.readUInt32LE(end - 20) === 0x07064b50) {
    const z64 = Number(b.readBigUInt64LE(end - 12));
    if (z64 < 0 || z64 + 56 > b.length || b.readUInt32LE(z64) !== 0x06064b50) throw new Error("손상된 Zip64 파일입니다.");
    count = Number(b.readBigUInt64LE(z64 + 32));
    p = Number(b.readBigUInt64LE(z64 + 48));
  }
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(p) || count < 0 || p < 0 || p > b.length) throw new Error("손상된 zip 파일입니다.");

  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) throw new Error("손상된 zip 목록입니다.");
    const flags = b.readUInt16LE(p + 8);
    if (flags & 1) throw new Error("암호가 걸린 파일입니다. 암호를 풀고 다시 저장해 주세요.");
    const method = b.readUInt16LE(p + 10);
    if (method !== 0 && method !== 8) throw new Error("지원하지 않는 압축 방식의 파일입니다.");
    let size = b.readUInt32LE(p + 20);
    let rawSize = b.readUInt32LE(p + 24);
    const nameLength = b.readUInt16LE(p + 28);
    const extra = b.readUInt16LE(p + 30);
    const comment = b.readUInt16LE(p + 32);
    let at = b.readUInt32LE(p + 42);
    if (p + 46 + nameLength + extra + comment > b.length) throw new Error("손상된 zip 항목입니다.");
    const name = b.toString("utf8", p + 46, p + 46 + nameLength);
    if (rawSize === 0xffffffff || size === 0xffffffff || at === 0xffffffff) {
      let ex = p + 46 + nameLength;
      const exEnd = ex + extra;
      while (ex + 4 <= exEnd) {
        const id = b.readUInt16LE(ex);
        const len = b.readUInt16LE(ex + 2);
        ex += 4;
        if (id === 0x0001 && ex + len <= exEnd) {
          let q = ex;
          if (rawSize === 0xffffffff && q + 8 <= ex + len) (rawSize = Number(b.readBigUInt64LE(q))), (q += 8);
          if (size === 0xffffffff && q + 8 <= ex + len) (size = Number(b.readBigUInt64LE(q))), (q += 8);
          if (at === 0xffffffff && q + 8 <= ex + len) (at = Number(b.readBigUInt64LE(q))), (q += 8);
          break;
        }
        ex += len;
      }
    }
    if (!Number.isSafeInteger(rawSize) || !Number.isSafeInteger(size) || !Number.isSafeInteger(at) || rawSize < 0 || size < 0 || at < 0) throw new Error("손상된 zip 크기 정보입니다.");
    if (rawSize > maxTotal || total + rawSize > maxTotal) throw new Error("압축을 푼 크기가 너무 큰 파일입니다.");
    if (at + 30 > b.length || b.readUInt32LE(at) !== 0x04034b50) throw new Error("손상된 zip 항목 헤더입니다.");
    const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    if (start < 0 || start + size > b.length) throw new Error("손상된 zip 데이터입니다.");
    const data = b.subarray(start, start + size);
    if (!name.endsWith("/")) {
      const cap = Math.min(maxTotal - total, Math.max(1, rawSize));
      const unpacked = method ? inflateRawSync(data, { maxOutputLength: cap }) : Buffer.from(data);
      if (unpacked.length !== rawSize) throw new Error("손상된 zip 파일입니다(크기 불일치).");
      if ((crc32(unpacked) >>> 0) !== b.readUInt32LE(p + 16)) throw new Error("손상된 zip 파일입니다(CRC 불일치).");
      total += unpacked.length;
      if (total > maxTotal) throw new Error("압축을 푼 크기가 너무 큰 파일입니다.");
      out.set(name, unpacked);
    }
    p += 46 + nameLength + extra + comment;
  }
  return out;
}
