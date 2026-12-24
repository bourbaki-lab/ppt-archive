import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { places } from "./places.ts";
import { clean, type Found } from "./program.ts";
import { dataHome, pause } from "./store.ts";
import { Trouble } from "./types.ts";

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

/** Sign in with the program's own command, in a Terminal window where the person sees who is asking. */
export async function signInThere(name: string, found: Found, args: string[], ready: () => Promise<boolean>): Promise<{ done: Promise<void> }> {
  const typed = [basename(found.path).replace(/\.(exe|cmd)$/, ""), ...args].join(" ");
  if (process.platform !== "darwin")
    throw new Trouble("login", `터미널을 열고 "${typed}"을 입력해 로그인해 주세요. 끝나면 이 화면에서 다시 확인해 주세요.`);
  mkdirSync(dataHome, { recursive: true, mode: 0o700 });
  const file = join(dataHome, `${name} 로그인-${randomBytes(4).toString("hex")}.command`);
  const lines = [
    "#!/bin/sh",
    `export PATH=${quote(clean(found.path).PATH)}`,
    "clear",
    `echo ${quote(`${name}에 로그인합니다. 아래 안내를 따라 주세요.`)}`,
    "echo",
    [found.path, ...args].map(quote).join(" "),
    "echo",
    `echo ${quote("로그인을 마쳤으면 이 창을 닫고 PPT 아카이브로 돌아가 주세요.")}`,
    "",
  ];
  writeFileSync(file, lines.join("\n"), { mode: 0o700 });
  chmodSync(file, 0o700);
  places.open(file);
  const wait = async () => {
    try {
      for (const end = Date.now() + places.signIn; Date.now() < end; await pause(Math.min(2000, places.signIn / 5))) if (await ready()) return;
      throw new Trouble("login", "5분 안에 로그인이 끝나지 않았습니다. 다시 시도해 주세요.");
    } finally {
      rmSync(file, { force: true });
    }
  };
  return { done: wait() };
}
