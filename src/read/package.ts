import { posix } from "node:path";
import { unzip } from "../zip.ts";
import { all, parseXml, type El } from "./xml.ts";

export type Link = { type: string; path: string; external: boolean };
export type Links = Map<string, Link>;

const norm = (path: string) => path.replace(/\\/g, "/").replace(/^\/+/, "");
const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The parts inside a .pptx and the links between them. */
export class Package {
  private readonly parts = new Map<string, Buffer>();
  private readonly lower = new Map<string, Buffer>();
  private readonly parsed = new Map<string, El>();
  private readonly linked = new Map<string, Links>();

  constructor(bytes: Buffer) {
    for (const [rawName, data] of unzip(bytes)) {
      const name = norm(rawName);
      this.parts.set(name, data);
      const low = name.toLowerCase();
      if (!this.lower.has(low)) this.lower.set(low, data);
    }
  }
  names() {
    return [...this.parts.keys()];
  }
  bytes(path: string) {
    const key = norm(path);
    return this.parts.get(key) ?? this.lower.get(key.toLowerCase());
  }
  xml(path: string): El | undefined {
    const key = norm(path).toLowerCase();
    if (!this.parsed.has(key)) {
      const raw = this.bytes(path);
      if (!raw) return undefined;
      const text = raw[0] === 0xff && raw[1] === 0xfe ? raw.toString("utf16le") : raw.toString("utf8");
      this.parsed.set(key, parseXml(text.replace(/^\uFEFF/, "")));
    }
    return this.parsed.get(key);
  }
  links(path: string): Links {
    const key = norm(path).toLowerCase();
    let known = this.linked.get(key);
    if (!known) {
      const cleanPath = norm(path);
      const dir = posix.dirname(cleanPath);
      const list = this.xml(posix.join(dir, "_rels", posix.basename(cleanPath) + ".rels"));
      known = new Map();
      for (const r of all(list, "Relationship")) {
        const { Id, Type, Target, TargetMode } = r.attr;
        if (!Id || !Type || !Target) continue;
        const external = TargetMode === "External";
        const target = external ? Target : safeDecode(Target.replace(/\\/g, "/"));
        known.set(Id, {
          type: Type.split("/").pop()!,
          external,
          path: external ? target : target.startsWith("/") ? norm(target) : norm(posix.join(dir, target)),
        });
      }
      this.linked.set(key, known);
    }
    return known;
  }
  linkOf(path: string, type: string): string | undefined {
    return [...this.links(path).values()].find((l) => l.type === type)?.path;
  }
}
