// Every number on a slide has to come from the material. A model is asked for that, and this looks after it:
// a number is known when the material holds it (also rounded, as a share, or counted in 만 and 억), or when the
// speaker notes show the sum that gives it and that sum is right.

const TOKEN = /\d+(?:,\d{3}(?!\d))*(?:\.\d+)?/g;
const value = (s: string) => +s.replace(/,/g, "");
/** 12,300 and 1.23 are written with the same digits. */
const digits = (n: number) => n.toExponential(9).replace(/e.*/, "").replace(".", "").replace(/0+$/, "");

/** 2억 8천만 -> 280000000, so that a number written in words of size meets the same number in figures. */
const SIZES: Record<string, number> = { 조: 1e12, 억: 1e8, 만: 1e4, 천: 1e3, 백: 1e2, 십: 10 };
const size = (unit: string) => [...unit].reduce((k, u) => k * SIZES[u], 1);
/** 52 만족 and 12 조치 완료 are no amounts: there the letter begins a word. Written close to the number, as in 3만점, it seldom does. */
const CLOSE = "(?:조(?![사치각직건정])|억(?!제)|만(?!족)|천(?!막)|백(?![신분업]))";
const UNIT = "(?:조(?![사치각직건정합회리율언항명선업끼카금례세절작립상화류용])|억(?![제지울새류])|만(?![족큼날남들료기약점성화두끽찬류])|천(?![막장연안국재체사])|백(?![신분업화색서미]))";
const SIZED = new RegExp(String.raw`(?:${TOKEN.source}(?:(?:[천백십](?=[조억만]))?${CLOSE}|\s+(?:[천백십](?=[조억만]))?${UNIT})\s*)+(?:\d+(?:,\d{3}(?!\d))*(?![\d]|\.\d))?`, "g");
const PART = /(\d[\d,]*(?:\.\d+)?)\s*([천백십]?)([조억만]?)\s*/g;
/** 2억 8천만 is one amount and 12만 15만 are two: within one, every part is counted in something smaller than the part before. */
function amounts(run: string): string[] {
  const out: string[] = [];
  let [one, group, big, small] = ["", "", Infinity, Infinity];
  const cut = () => {
    if (one) out.push(one);
    [one, big] = ["", Infinity];
  };
  for (const [part, n, hundreds, unit] of run.matchAll(PART)) {
    const bare = !hundreds && !unit;
    if (group && (bare ? value(n) : size(hundreds)) >= small) (one += group), (group = ""), cut();
    // A bare trailing number belongs to 만/천/백 (e.g. 1만 2,300), never directly after 억/조 (e.g. 1억 500명).
    if (bare && (value(n) >= big || big >= 1e8)) cut();
    group += part;
    small = hundreds ? size(hundreds) : small;
    if (!unit) continue;
    if (size(unit) >= big) cut();
    (one += group), (group = ""), (big = size(unit)), (small = Infinity);
  }
  one += group;
  cut();
  return out;
}
function total(words: string): number {
  let sum = 0;
  let part = 0; // 3천5백만: both the 3천 and the 5백 are counted in 만
  for (const [, n, small, big] of words.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([천백십]?)([조억만]?)/g)) {
    part += value(n) * size(small);
    if (big) (sum += part * size(big)), (part = 0);
  }
  return +(sum + part).toPrecision(12);
}
const ENGLISH: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, trillion: 1e12 };
const isArticle = (text: string, idx: number, match: string) => /조/.test(match) && /(?:^|[^\p{L}])제\s*$/u.test(text.slice(Math.max(0, idx - 4), idx));
const sized = (text: string): number[] => [
  ...[...text.matchAll(SIZED)].filter((m) => !isArticle(text, m.index!, m[0])).flatMap((m) => amounts(m[0])).map(total),
  ...[...text.matchAll(/([$€£₩]\s*)?(\d+(?:,\d{3}(?!\d))*(?:\.\d+)?)\s*(thousand|million|billion|trillion|mn|bn|[KMB]|[kmb])\b/gi)]
    .filter(([, cur, , unit]) => cur || unit.length > 1 || unit === unit.toUpperCase())
    .map(([, , n, unit]) => +(value(n) * (ENGLISH[unit.toLowerCase()] ?? 1)).toPrecision(12)),
];
/** What a table or an axis counts in: "(단위: 백만 원)", "매출(억원)", a chart with "만 명" behind its numbers. */
const unitsOf = (text: string): number[] => [
  ...new Set([
    ...[...text.matchAll(/(?:단위\s*[:：]?\s*|[(["':,/|]\s?)([십백천]?[만억조]|천)(?=\s*(?:원|명|달러|엔|유로|위안|개|건|대|톤|["')\]|,]))/g)].map((m) => size(m[1])),
    ...[...text.matchAll(/[가-힣)]\s([십백천]?[만억조])\s?(?:원|명|달러|엔|유로|위안|개|건|대|톤)(?=\s*(?:\||$))/gm)].map((m) => size(m[1])), // | 매출 억원 |
    ...[...text.matchAll(/(?:\bin|[($€£])\s*(thousands?|millions?|billions?|trillions?|mn|bn|[km])\b/gi)].map((m) => ENGLISH[m[1].toLowerCase().replace(/(?<=..)s$/, "")]),
  ]),
];
/** The same words with 1억 9,600만 written as 196000000. */
const plain = (text: string): string => text.replace(SIZED, (m, idx: number) => (isArticle(text, idx, m) ? m : amounts(m).map((a) => `${total(a)} `).join("")));
/** 2021.11.25 holds both a year (2021) and a month (11), which TOKEN reads as 2021.11. */
const dates = (text: string) => [...text.matchAll(/(?<![\d.,])((?:19|20)\d\d)\.\s?(0?[1-9]|1[0-2])(?!\d)/g)].flatMap((m) => [+m[1], +m[2]]);
export const numbersIn = (text: string): number[] => [...new Set([...[...text.matchAll(TOKEN)].map((m) => value(m[0])), ...sized(text), ...dates(text)])].filter(Number.isFinite);

export type Known = { values: number[]; digits: Set<string>; units: number[]; /** in the afternoon, as 24 hours */ hours: number[] };
export function knownNumbers(material: string): Known {
  const values = numbersIn(material);
  return { values, digits: new Set(values.map(digits)), units: unitsOf(material), hours: hoursOf(material) };
}
const hoursOf = (text: string) => [...[...text.matchAll(/오후\s*(0?[1-9]|1[0-2])\s*시/g)].map((m) => (+m[1] % 12) + 12), ...[...text.matchAll(/(1[3-9]|2[0-3])\s*(?:시|:[0-5]\d)/g)].map((m) => +m[1])];

const SCALES = [1, 100, 0.01, 1e3, 1e-3, 1e4, 1e-4, 1e6, 1e-6, 1e8, 1e-8];
/** Is it the same number, perhaps rounded to as many figures as the slide shows? `units` are what the slide counts in. */
function fits(written: string, n: number, known: Known, units: number[] = []): boolean {
  const shown = digits(n);
  const writtenDigits = written.replace(/[,.\s]/g, "").replace(/^0+/, "").length;
  const places = written.split(".")[1]?.length ?? 0;
  const whole = places ? 0 : (written.replace(/,/g, "").match(/0+$/)?.[0].length ?? 0);
  // 6,400 may stand for 6,382, and 48 for 47.6; but 40 does not stand for 36.
  const half = 0.5 * 10 ** (places ? -places : Math.min(whole, Math.max(0, String(Math.trunc(n)).length - 2)));
  // Two figures meet some number of the material by chance, so for them the size has to be right as well.
  const unitScales = units.length ? units.flatMap((u) => [1, ...known.units].map((k) => k / u)) : known.units;
  const scales = shown.length > 2 ? [...SCALES, ...unitScales] : [1, 100, ...(n < 1 ? [0.01] : []), ...unitScales];
  return known.values.some((v) => scales.some((k) => Math.abs(v * k - n) <= half * 1.0001 && (Math.abs(v * k - n) < 1e-9 * Math.max(1, n) || writtenDigits >= 2)));
}

/** The same for 2억 8천만: the size is part of the number here, so 4,812명 does not vouch for 4,812억. */
function fitsSized(n: number, known: Known, shown: number[]): boolean {
  if (n === 0) return true;
  const figures = digits(n).length;
  const near = figures < 2 ? n * 0.005 : Math.max(n * 0.005, 0.5001 * 10 ** (Math.floor(Math.log10(n) + 1e-9) - figures + 1));
  return known.values.some((v) => [1, ...known.units].some((k) => Math.abs(v * k - n) <= near)) || shown.some((s) => [1, 1e4, 1e8, ...known.units].some((k) => Math.abs(s * k - n) <= near));
}

/** Small counts, years on their own and the numbers of slides and steps say nothing that could be wrong. */
const harmless = (n: number) => n <= 10 && Number.isInteger(n);

/** `셈: 48 − 31 = 17` in the notes: the operands are numbers of the material and the sum is right. */
export function sums(notes: string, known: Known): number[] {
  const found: number[] = []; // a sum may go on with what an earlier one gave
  for (const line of [...notes.matchAll(/셈\s*[:：]\s*([^\n]+)/g)].flatMap(([, line]) => line.split(/[;,]\s+/))) found.push(...reckoned(line, known, found));
  return found;
}
function reckoned(written: string, known: Known, found: number[]): number[] {
  const [left, right] = plain(written).split(/[=≈]/);
  if (!right) return [];
  // 84,000 − 6,200 = 77,800만 원 is counted in 만 from its beginning.
  const units = [...new Set([...unitsOf(written), ...[...written.slice(written.search(/[=≈]/)).matchAll(/\d\s?([천백십]?[조억만]|천)/g)].map((m) => size(m[1]))])];
  // Only remove commas that the operand tokenizer recognized as thousands separators.
  const ungroup = (s: string) => s.replace(TOKEN, (n) => n.replaceAll(",", ""));
  const numeric = ungroup(left);
  if (/\d\s*,\s*\d/.test(numeric) || /\d\s*,\s*\d/.test(ungroup(right))) return [];
  const expression = numeric.replace(/[−–]/g, "-").replace(/[×xX]/g, "*").replace(/÷/g, "/").replace(/[^\d.+\-*/()]/g, "");
  const result = reckon(expression);
  const said = right.match(TOKEN)?.[0];
  if (result === null || !said) return [];
  const negative = /[−–-]\s*[$€£₩]?\s*$/.test(right.slice(0, right.indexOf(said)));
  if (value(said) !== 0 && negative !== (result < 0)) return [];
  const operands = left.match(TOKEN) ?? [];
  if (!operands.every((o) => harmless(value(o)) || value(o) === 100 || value(o) === 12 || found.includes(value(o)) || fits(o, value(o), known, units))) return [];
  const places = said.split(".")[1]?.length ?? 0;
  const factors = [1, ...(/%/.test(right) ? [100] : []), ...units, ...units.map((u) => 1 / u)];
  const near = factors.some((k) => Math.abs(Math.abs(result) * k - value(said)) <= Math.max(0.51 * 10 ** -places, value(said) * 0.006));
  return near ? [value(said)] : [];
}

/** + − × ÷ and brackets, nothing else. */
export function reckon(source: string): number | null {
  let at = 0;
  const atom = (): number => {
    if (source[at] === "-") return at++, -atom();
    if (source[at] === "(") {
      at++;
      const inside = sum();
      if (source[at++] !== ")") return NaN;
      return inside;
    }
    const m = source.slice(at).match(/^\d+(?:\.\d+)?/);
    if (!m) return NaN;
    at += m[0].length;
    return +m[0];
  };
  const product = (): number => {
    let left = atom();
    while (source[at] === "*" || source[at] === "/") left = source[at++] === "*" ? left * atom() : left / atom();
    return left;
  };
  const sum = (): number => {
    let left = product();
    while (source[at] === "+" || source[at] === "-") left = source[at++] === "+" ? left + product() : left - product();
    return left;
  };
  const result = sum();
  return at === source.length && Number.isFinite(result) ? result : null;
}

/** The numbers of a slide that nothing vouches for, as they are written there. */
export function strangers(words: string, notes: string, known: Known): string[] {
  const shown = sums(notes, known);
  const units = unitsOf(words);
  const passed: string[] = [];
  // Numbers with a word of size first: 2억 8천만 is one number, not two. What follows may belong to it (1만 2,300) or not (5만 3단계).
  const rest = words.replace(SIZED, (run, idx: number) => (isArticle(words, idx, run) ? run : amounts(run).map(look).join(" ")));
  function look(all: string): string {
    if (/^[\d,.\s]+$/.test(all)) return all;
    const alone = all.replace(/\d[\d,]*$/, "");
    if (fitsSized(total(all), known, shown)) return " ";
    const after = all.slice(alone.length);
    if (fitsSized(total(alone), known, shown)) return ` ${after}`;
    passed.push((after.length > 2 ? all : alone).trim());
    return after.length > 2 ? " " : ` ${after}`;
  }
  for (const m of rest.matchAll(TOKEN)) {
    const n = value(m[0]);
    const next = rest.slice(m.index + m[0].length, m.index + m[0].length + 8).trimStart();
    const places = m[0].split(".")[1]?.length ?? 0;
    if (harmless(n) || n === 100 || fits(m[0], n, known, units)) continue;
    if (shown.some((s) => Math.abs(s - n) <= (n < 10 ? 1e-9 : 0.5001 * 10 ** -places))) continue;
    // '25년 is 2025년, and 19시 is 오후 7시.
    if (next.startsWith("년") && known.values.includes(n < 100 ? n + 2000 : n - 2000)) continue;
    if (/^(시|:[0-5]\d)/.test(next) && known.hours.includes(n > 12 ? n : n + 12)) continue;
    if (/^(12개월|24시간|365일|60분)/.test(n + next)) continue;
    // 2019.3 is 2019년 3월.
    const [, year, month] = m[0].match(/^((?:19|20)\d\d)\.(0?[1-9]|1[0-2])$/) ?? [];
    if (year && known.values.includes(+year) && (harmless(+month) || known.values.includes(+month))) continue;
    passed.push(m[0]);
  }
  return [...new Set(passed)];
}
