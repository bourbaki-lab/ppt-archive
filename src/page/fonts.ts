import { WIDE, type Stand, type Stands, type Voice } from "../habits.ts";
import type { Paragraph } from "../types.ts";

const canvas = document.createElement("canvas");
canvas.width = 420;
canvas.height = 70;
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

/** A fingerprint of how some words look in a font. Two fonts with one fingerprint are the same face. */
const prints = new Map<string, number>();
function print(font: string, words: string, stretch = "normal"): number {
  const key = `${font}|${words}|${stretch}`;
  let hash = prints.get(key);
  if (hash !== undefined) return hash;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = font;
  (ctx as unknown as { fontStretch: string }).fontStretch = stretch; // setting the font resets it
  ctx.fillText(words, 4, 52);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  hash = 5381;
  for (let i = 3; i < data.length; i += 4) hash = ((hash * 33) ^ data[i]) >>> 0;
  prints.set(key, hash);
  return hash;
}
const LATIN = "Rg3 mW0 Qa7";
const HANGUL = "가뷁한글";

export function hasFont(name: string): boolean {
  return ["monospace", "serif"].some((g) => print(`48px "${name}", ${g}`, LATIN) !== print(`48px ${g}`, LATIN));
}
const NAMED_KOREAN = /Gothic|Myeongjo|Myungjo|명조|고딕|바탕|돋움|굴림|Nanum|나눔|^BM |Malgun|KR$|Pretendard|Batang|Gulim|Dotum|HeadLine|PilGi|Gungsuh|SUIT/i;
const hasHangul = (name: string) => NAMED_KOREAN.test(name) || print(`48px "${name}", monospace`, HANGUL) !== print("48px monospace", HANGUL);

/** The families that will really be used: the first installed one, and the first that holds Hangul. */
const chosen = new Map<string, { latin: string; ea: string }>();
export function families(list: string): { latin: string; ea: string } {
  const known = chosen.get(list);
  if (known) return known;
  const sans = ["Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", "Noto Sans KR"].find(hasFont) ?? "맑은 고딕";
  let latin = "";
  let ea = "";
  for (const f of list.split(",").map((n) => n.trim().replace(/^["']|["']$/g, ""))) {
    let real = f;
    if (/^(-apple-system|system-ui|BlinkMacSystemFont|sans-serif|ui-sans-serif)$/.test(f)) real = sans;
    else if (/^(ui-)?serif$/.test(f)) real = ["AppleMyungjo", "Batang", "Noto Serif CJK KR"].find(hasFont) ?? "바탕";
    else if (/^(ui-)?monospace$/.test(f)) real = ["Menlo", "Consolas"].find(hasFont) ?? "Courier New";
    else if (!hasFont(f)) continue;
    latin ||= real;
    if (hasHangul(real)) {
      ea = real;
      break;
    }
  }
  const found = { latin: latin || sans, ea: ea || sans };
  chosen.set(list, found);
  return found;
}

type Face = { name: string; bold: boolean };
const CUTS: [weight: number, names: string[]][] = [
  [100, ["Thin", "UltraLight", "Ultra Light", "Hairline"]],
  [200, ["ExtraLight", "Extra Light", "UltraLight", "Ultra Light", "Thin"]],
  [300, ["Light"]],
  [500, ["Medium"]],
  [600, ["SemiBold", "Semibold", "Semi Bold", "DemiBold", "Demi Bold"]],
  [700, ["Bold"]],
  [800, ["ExtraBold", "Extra Bold", "Heavy"]],
  [900, ["Black", "Heavy", "ExtraBold"]],
];
const faces = new Map<string, Face>();
const faceKey = (family: string, weight: number, stretch: string) => `${family}|${weight}|${stretch}`;

/**
 * PowerPoint knows "Avenir Next Heavy" but not "Avenir Next, weight 900". Load every candidate name with
 * local() and keep the one that draws exactly what the browser drew for the weight.
 */
export async function learnFaces(scenes: Iterable<Element>): Promise<void> {
  const wanted = new Map<string, [string, number, string]>();
  for (const scene of scenes)
    for (const el of [scene, ...scene.querySelectorAll("*")])
      for (const pseudo of [undefined, "::before", "::after"]) {
        const cs = getComputedStyle(el, pseudo);
        const { latin, ea } = families(cs.fontFamily);
        const stretch = stretchOf(cs);
        for (const family of [latin, ea]) wanted.set(faceKey(family, +cs.fontWeight, stretch), [family, +cs.fontWeight, stretch]);
      }
  await Promise.all([...wanted].filter(([key]) => !faces.has(key)).map(async ([key, args]) => void faces.set(key, await findFace(...args))));
}

let probes = 0;
async function findFace(family: string, weight: number, stretch: string): Promise<Face> {
  // Letters the font does not hold come from a fallback, which follows other rules.
  const scripts = [LATIN, HANGUL].filter((w) => print(`48px "${family}", monospace`, w) !== print("48px monospace", w));
  const same = (font: string, s = "normal") => scripts.every((w) => print(`${font}, monospace`, w, s) === print(`${weight} 48px "${family}", monospace`, w, stretch));
  if (same(`400 48px "${family}"`)) return { name: family, bold: false };
  if (same(`700 48px "${family}"`)) return { name: family, bold: true };
  const near = [...CUTS].sort((a, b) => Math.abs(a[0] - weight) - Math.abs(b[0] - weight)).flatMap(([, names]) => names);
  for (const cut of new Set(stretch === "condensed" ? [...near.map((n) => `Condensed ${n}`), "Condensed"] : near)) {
    const name = `${family} ${cut}`;
    const probe = new FontFace(`hanjang-probe-${++probes}`, `local("${name}")`);
    try {
      await probe.load();
    } catch {
      continue; // no such face on this machine
    }
    document.fonts.add(probe);
    const hit = same(`48px "${probe.family}"`);
    document.fonts.delete(probe);
    if (hit) return { name, bold: false };
  }
  return { name: family, bold: weight >= 600 };
}

/** Face names for one run of text. Only the scripts the text really contains decide about bold. */
export function facesFor(cs: CSSStyleDeclaration, text: string): { latin: string; ea: string; bold: boolean } {
  const { latin, ea } = families(cs.fontFamily);
  const weight = +cs.fontWeight;
  const stretch = stretchOf(cs);
  const find = (family: string): Face => faces.get(faceKey(family, weight, stretch)) ?? { name: family, bold: weight >= 600 };
  const [l, e] = [find(latin), find(ea)];
  const hangul = WIDE.test(text);
  const roman = /[A-Za-z0-9]/.test(text);
  if (!hangul) return { latin: l.name, ea: e.bold === l.bold ? e.name : ea, bold: l.bold };
  if (!roman) return { latin: l.bold === e.bold ? l.name : latin, ea: e.name, bold: e.bold };
  // One bold switch serves both scripts. When only one of them needs it, both go by plain family plus bold.
  return l.bold === e.bold ? { latin: l.name, ea: e.name, bold: l.bold } : { latin, ea, bold: weight >= 600 };
}

/** `rise`: from the top of a line box to the baseline, as a share of the box. */
type Build = Stand & { rise: number };
const builds = new Map<string, Build>();
const stretchOf = (cs: CSSStyleDeclaration) => (parseFloat(cs.fontStretch) < 100 ? "condensed" : "normal");
export const buildOf = (cs: CSSStyleDeclaration): Build => measure(cs.fontFamily, +cs.fontWeight, stretchOf(cs));
function measure(family: string, weight: number, stretch: string): Build {
  const font = `${weight} 100px ${family}`;
  let build = builds.get(font + stretch);
  if (!build) {
    ctx.font = font;
    (ctx as unknown as { fontStretch: string }).fontStretch = stretch;
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText("가A");
    const middle = (letter: string) => {
      const m = ctx.measureText(letter);
      return (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 200;
    };
    build = { rise: up / (up + down), foot: (1.2 * down) / (up + down), hangul: middle("가"), latin: middle("H"), middle: (up - down) / 200 };
    builds.set(font + stretch, build);
  }
  return build;
}

/** Where some words stand in their line. */
export function seatOf(cs: CSSStyleDeclaration, words: string, size: number): NonNullable<Paragraph["seat"]> {
  const wide = WIDE.test(words);
  const { hangul, latin, middle } = buildOf(cs);
  const mid = wide ? hangul : latin;
  // A browser goes by the first font in the list, PowerPoint by the one that holds the letters.
  const own = families(cs.fontFamily)[wide ? "ea" : "latin"];
  return { level: (middle - mid) * size, foot: measure(`"${own}"`, +cs.fontWeight, stretchOf(cs)).foot, mid };
}

/** The fonts of a PowerPoint file as this browser shows them, and by themselves if this machine has them. */
export const standsOf = (asked: Voice[]): Stands[] =>
  asked.map(({ family, weight, condensed, own }) => {
    const stretch = condensed ? "condensed" : "normal";
    const name = own.find(hasFont);
    return { page: measure(family, weight, stretch), office: name ? measure(`"${name}"`, weight, stretch) : null };
  });
