// All test files run in one program and share one folder. A file that looks at what is in it starts with nothing there.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

export function emptyHome(): void {
  const home = process.env.HANJANG_DATA;
  if (!home || !home.startsWith(join(tmpdir(), "hanjang-test-")) || home.includes(sep + "..")) throw new Error("저장소 폴더에서 bun test로 돌려 주세요. 그래야 사람이 쓰는 폴더를 건드리지 않습니다.");
  mkdirSync(home, { recursive: true });
  for (const name of readdirSync(home)) rmSync(join(home, name), { recursive: true, force: true });
}
