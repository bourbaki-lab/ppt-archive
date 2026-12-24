import { hslOf, rgbFromHsl } from "../color.ts";
import { share, type El, type Maybe } from "./xml.ts";

export type RGBA = { r: number; g: number; b: number; a: number };
const NAMED: Record<string, string> = {
  white: "FFFFFF", black: "000000", red: "FF0000", green: "008000", blue: "0000FF", yellow: "FFFF00",
  gray: "808080", grey: "808080", orange: "FFA500", navy: "000080", ltGray: "D3D3D3", dkGray: "A9A9A9",
  lightGray: "D3D3D3", lightGrey: "D3D3D3", darkGray: "A9A9A9", darkGrey: "A9A9A9", dimGray: "696969",
  silver: "C0C0C0", purple: "800080", teal: "008080", aqua: "00FFFF", cyan: "00FFFF", magenta: "FF00FF",
  fuchsia: "FF00FF", lime: "00FF00", maroon: "800000", olive: "808000", pink: "FFC0CB", brown: "A52A2A",
  gold: "FFD700", crimson: "DC143C", indigo: "4B0082", violet: "EE82EE", coral: "FF7F50", salmon: "FA8072",
  tan: "D2B48C", beige: "F5F5DC", ivory: "FFFFF0", khaki: "F0E68C", lavender: "E6E6FA", plum: "DDA0DD",
  turquoise: "40E0D0", skyBlue: "87CEEB", steelBlue: "4682B4", royalBlue: "4169E1", midnightBlue: "191970",
  darkBlue: "00008B", dkBlue: "00008B", darkRed: "8B0000", dkRed: "8B0000", darkGreen: "006400", dkGreen: "006400",
  darkCyan: "008B8B", dkCyan: "008B8B", darkMagenta: "8B008B", dkMagenta: "8B008B", darkViolet: "9400D3",
  darkOrange: "FF8C00", forestGreen: "228B22", seaGreen: "2E8B57", dodgerBlue: "1E90FF", slateGray: "708090",
  chocolate: "D2691E", firebrick: "B22222", orangeRed: "FF4500", tomato: "FF6347", hotPink: "FF69B4",
  deepPink: "FF1493", wheat: "F5DEB3", snow: "FFFAFA", whiteSmoke: "F5F5F5", gainsboro: "DCDCDC",
};
const SYS: Record<string, string> = {
  window: "FFFFFF", windowText: "000000", btnFace: "F0F0F0", btnText: "000000",
  highlight: "0078D7", highlightText: "FFFFFF", grayText: "808080", infoBk: "FFFFE1", infoText: "000000",
};

export const fromHex = (h: string): RGBA => {
  const s = (h ?? "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(s)) return { r: 0, g: 0, b: 0, a: 1 };
  return { r: parseInt(s.slice(0, 2), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(4, 6), 16), a: 1 };
};
export const toHex = (c: RGBA) => [c.r, c.g, c.b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
export const css = (c: RGBA) => (c.a >= 0.999 ? "#" + toHex(c) : `rgba(${[c.r, c.g, c.b].map(Math.round).join(",")},${+c.a.toFixed(3)})`);

const HSL_MODS = new Set(["lum", "lumMod", "lumOff", "sat", "satMod", "satOff", "hue", "hueMod", "hueOff"]);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const wrap01 = (x: number) => ((x % 1) + 1) % 1;

/** `look` answers scheme names such as accent1 or tx1; `holder` stands in for phClr inside theme styles. */
export function readColor(el: Maybe, look: (name: string) => string, holder?: RGBA): RGBA | null {
  if (!el) return null;
  let c: RGBA;
  let hsl: [number, number, number] | null = null;
  if (el.name === "srgbClr") c = fromHex(el.attr.val ?? "000000");
  else if (el.name === "schemeClr") c = el.attr.val === "phClr" ? { ...(holder ?? fromHex("000000")) } : fromHex(look(el.attr.val ?? ""));
  else if (el.name === "sysClr") c = fromHex(el.attr.lastClr ?? SYS[el.attr.val ?? ""] ?? "000000");
  else if (el.name === "prstClr") c = fromHex(NAMED[el.attr.val ?? ""] ?? "808080");
  else if (el.name === "scrgbClr") {
    const gamma = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    c = { r: gamma(share(el.attr.r)), g: gamma(share(el.attr.g)), b: gamma(share(el.attr.b)), a: 1 };
  } else if (el.name === "hslClr") {
    hsl = [wrap01(+(el.attr.hue ?? 0) / 21600000), share(el.attr.sat), share(el.attr.lum)];
    c = fromHsl(hsl[0], clamp01(hsl[1]), clamp01(hsl[2]), 1);
  } else return null;

  const flush = () => {
    if (hsl) (c = fromHsl(wrap01(hsl[0]), clamp01(hsl[1]), clamp01(hsl[2]), c.a)), (hsl = null);
  };
  for (const m of el.kids) {
    if (HSL_MODS.has(m.name)) {
      if (!hsl) hsl = hslOf([c.r, c.g, c.b]);
      const v = share(m.attr.val, 1);
      if (m.name === "hue") hsl[0] = wrap01(num60(m.attr.val));
      else if (m.name === "hueMod") hsl[0] = wrap01(hsl[0] * v);
      else if (m.name === "hueOff") hsl[0] = wrap01(hsl[0] + num60(m.attr.val));
      else if (m.name === "sat") hsl[1] = v;
      else if (m.name === "satMod") hsl[1] *= v;
      else if (m.name === "satOff") hsl[1] += v;
      else if (m.name === "lum") hsl[2] = v;
      else if (m.name === "lumMod") hsl[2] *= v;
      else if (m.name === "lumOff") hsl[2] += v;
    } else {
      flush();
      c = adjust(c, m);
    }
  }
  flush();
  return c;
}

function adjust(c: RGBA, m: El): RGBA {
  const v = share(m.attr.val, 1);
  switch (m.name) {
    case "alpha":
      return { ...c, a: clamp01(v) };
    case "alphaMod":
      return { ...c, a: clamp01(c.a * v) };
    case "alphaOff":
      return { ...c, a: clamp01(c.a + v) };
    // Office mixes tint and shade in linear light, not in sRGB.
    case "tint":
      return each(c, (x) => delinear(linear(x) * v + 1 - v));
    case "shade":
      return each(c, (x) => delinear(linear(x) * v));
    case "gray": {
      const y = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
      return { r: y, g: y, b: y, a: c.a };
    }
    case "inv":
      return each(c, (x) => 255 - x);
    case "comp": {
      const [h, s, l] = hslOf([c.r, c.g, c.b]);
      return fromHsl(wrap01(h + 0.5), s, l, c.a);
    }
    default:
      return c;
  }
}
const num60 = (v: string | undefined) => +(v ?? 0) / 21600000;
const each = (c: RGBA, f: (v: number) => number): RGBA => ({ r: f(c.r), g: f(c.g), b: f(c.b), a: c.a });
const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const delinear = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function fromHsl(h: number, s: number, l: number, a: number): RGBA {
  const [r, g, b] = rgbFromHsl(h, s, l);
  return { r, g, b, a };
}
