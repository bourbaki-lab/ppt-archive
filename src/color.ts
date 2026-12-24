/** Colour arithmetic in OKLab, where equal steps look equally big. */
export type Lab = { L: number; a: number; b: number };

export const rgbOf = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
};
export const hexOf = (rgb: number[]) => "#" + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");

const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function labOf(hex: string): Lab {
  const [r, g, b] = rgbOf(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** Back to a screen colour. One the screen cannot show loses chroma until it can, keeping its lightness and hue. */
export function hexFromLab({ L, a, b }: Lab): string {
  const rgb = (k: number) => {
    const l = (L + 0.3963377774 * a * k + 0.2158037573 * b * k) ** 3;
    const m = (L - 0.1055613458 * a * k - 0.0638541728 * b * k) ** 3;
    const s = (L - 0.0894841775 * a * k - 1.291485548 * b * k) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  };
  const fits = (v: number[]) => v.every((x) => x > -0.0005 && x < 1.0005);
  let k = 1;
  if (!fits(rgb(1))) {
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 16; i++) fits(rgb((lo + hi) / 2)) ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
    k = lo;
  }
  return hexOf(rgb(k).map((v) => gamma(Math.max(0, v))));
}

/** How different two colours look: 0.02 can just be told apart, black and white are 1. */
export function apart(a: string, b: string): number {
  const [p, q] = [labOf(a), labOf(b)];
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
}

export const chroma = (c: Lab) => Math.hypot(c.a, c.b);
export const hue = (c: Lab) => Math.atan2(c.b, c.a);
/** Angle between two hues, 0 to pi. */
export const hueGap = (a: Lab, b: Lab) => Math.abs(Math.atan2(Math.sin(hue(a) - hue(b)), Math.cos(hue(a) - hue(b))));

/** Hue, strength and lightness the way Office counts them, each 0 to 1. */
export function hslOf(rgb: number[]): [number, number, number] {
  const [r, g, b] = rgb.map((v) => v / 255);
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const l = (hi + lo) / 2;
  const d = hi - lo;
  if (!d) return [0, 0, l];
  const h = hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
export function rgbFromHsl(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => {
    const q = (((n + h * 12) % 12) + 12) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(q - 3, 9 - q, 1)));
  };
  return [f(0), f(8), f(4)];
}

export const luminance = (rgb: number[]) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
export function contrast(a: number[], b: number[]): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
