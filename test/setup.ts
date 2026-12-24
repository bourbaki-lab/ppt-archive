// The tests connect stand-in models and make decks. None of that may touch what the person has connected and made.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "hanjang-test-"));
process.env.HANJANG_DATA = home;
process.on("exit", () => rmSync(home, { recursive: true, force: true }));
