import { hslOf, rgbFromHsl } from "../color.ts";
import { share, type El, type Maybe } from "./xml.ts";

export type RGBA = { r: number; g: number; b: number; a: number };
const NAMED: Record<string, string> = { white: "FFFFFF", black: "000000", red: "FF0000", green: "008000", blue: "0000FF", yellow: "FFFF00", gray: "808080", grey: "808080", orange: "FFA500", navy: "000080", ltGray: "D3D3D3", dkGray: "A9A9A9" };

export const fromHex = (h: string): RGBA => ({ r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 });
export const toHex = (c: RGBA) => [c.r, c.g, c.b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
export const css = (c: RGBA) => (c.a >= 0.999 ? "#" + toHex(c) : `rgba(${[c.r, c.g, c.b].map(Math.round).join(",")},${+c.a.toFixed(3)})`);

/** `look` answers scheme names such as accent1 or tx1; `holder` stands in for phClr inside theme styles. */
export function readColor(el: Maybe, look: (name: string) => string, holder?: RGBA): RGBA | null {
  if (!el) return null;
  let c: RGBA;
  if (el.name === "srgbClr") c = fromHex(el.attr.val);
  else if (el.name === "schemeClr") c = el.attr.val === "phClr" ? { ...(holder ?? fromHex("000000")) } : fromHex(look(el.attr.val));
  else if (el.name === "sysClr") c = fromHex(el.attr.lastClr ?? (el.attr.val === "window" ? "FFFFFF" : "000000"));
  else if (el.name === "prstClr") c = fromHex(NAMED[el.attr.val] ?? "808080");
  else if (el.name === "scrgbClr") {
    const gamma = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    c = { r: gamma(share(el.attr.r)), g: gamma(share(el.attr.g)), b: gamma(share(el.attr.b)), a: 1 };
  } else if (el.name === "hslClr") c = fromHsl(+el.attr.hue / 21600000, share(el.attr.sat), share(el.attr.lum), 1);
  else return null;
  for (const m of el.kids) c = adjust(c, m);
  return c;
}

function adjust(c: RGBA, m: El): RGBA {
  const v = share(m.attr.val, 1);
  switch (m.name) {
    case "alpha":
      return { ...c, a: v };
    case "alphaMod":
      return { ...c, a: c.a * v };
    case "alphaOff":
      return { ...c, a: Math.min(1, Math.max(0, c.a + v)) };
    // Office mixes tint and shade in linear light, not in sRGB.
    case "tint":
      return each(c, (x) => delinear(linear(x) * v + 1 - v));
    case "shade":
      return each(c, (x) => delinear(linear(x) * v));
    case "lumMod":
    case "lumOff":
    case "sat":
    case "satMod":
    case "satOff":
    case "hueOff": {
      const [h, s, l] = hslOf([c.r, c.g, c.b]);
      const clamp = (x: number) => Math.min(1, Math.max(0, x));
      if (m.name === "hueOff") return fromHsl((h + num60(m.attr.val) + 1) % 1, s, l, c.a);
      if (m.name === "lumMod") return fromHsl(h, s, clamp(l * v), c.a);
      if (m.name === "lumOff") return fromHsl(h, s, clamp(l + v), c.a);
      return fromHsl(h, clamp(m.name === "sat" ? v : m.name === "satMod" ? s * v : s + v), l, c.a);
    }
    case "gray": {
      const y = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
      return { r: y, g: y, b: y, a: c.a };
    }
    case "inv":
      return each(c, (x) => 255 - x);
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
