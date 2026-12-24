import { posix } from "node:path";
import { unzip } from "../zip.ts";
import { all, parseXml, type El } from "./xml.ts";

export type Link = { type: string; path: string; external: boolean };
export type Links = Map<string, Link>;

/** The parts inside a .pptx and the links between them. */
export class Package {
  private readonly parts: Map<string, Buffer>;
  private readonly parsed = new Map<string, El>();
  private readonly linked = new Map<string, Links>();

  constructor(bytes: Buffer) {
    this.parts = unzip(bytes);
  }
  names() {
    return [...this.parts.keys()];
  }
  bytes(path: string) {
    return this.parts.get(path);
  }
  xml(path: string): El | undefined {
    if (!this.parsed.has(path)) {
      const raw = this.parts.get(path);
      if (!raw) return undefined;
      const text = raw[0] === 0xff && raw[1] === 0xfe ? raw.toString("utf16le") : raw.toString("utf8");
      this.parsed.set(path, parseXml(text.replace(/^\uFEFF/, "")));
    }
    return this.parsed.get(path);
  }
  links(path: string): Links {
    let known = this.linked.get(path);
    if (!known) {
      const dir = posix.dirname(path);
      const list = this.xml(posix.join(dir, "_rels", posix.basename(path) + ".rels"));
      known = new Map(
        all(list, "Relationship").map((r) => {
          const external = r.attr.TargetMode === "External";
          const target = r.attr.Target;
          return [r.attr.Id, { type: r.attr.Type.split("/").pop()!, external, path: external ? target : target.startsWith("/") ? target.slice(1) : posix.join(dir, target) }];
        }),
      );
      this.linked.set(path, known);
    }
    return known;
  }
  linkOf(path: string, type: string): string | undefined {
    return [...this.links(path).values()].find((l) => l.type === type)?.path;
  }
}
