import { chroma, contrast, hslOf, hueGap, labOf, rgbFromHsl, rgbOf } from "../color.ts";

export const isPlain = (hex: string) => chroma(labOf(hex)) < 0.055;

/**
 * A colour written the way PowerPoint writes "accent 1, lighter 60%", so that it follows when the theme changes.
 * Only the same hue makes a shade. A grey keeps its own strength, or it would turn lilac under a purple ink.
 * One that stands out from the ground is a shade of the ink, a fainter one of the ground: neither vanishes on a dark theme.
 */
export function shadeOf(hex: string, slots: Iterable<readonly [hex: string, slot: string]>, ground: string, ink: string): { slot: string; mods: string } | null {
  const rgb = rgbOf(hex);
  const lab = labOf(hex);
  const [h, s, l] = hslOf(rgb);
  if (l < 0.005 || l > 0.995) return null;
  const plain = isPlain(hex);
  const side = contrast(rgb, rgbOf(ground)) >= 1.25 ? ink : ground;
  let best: { slot: string; mods: string; cost: number } | null = null;
  for (const [base, slot] of slots) {
    const from = labOf(base);
    const [h0, s0, l0] = hslOf(rgbOf(base));
    const strength = s0 ? s / s0 : s ? Infinity : 1;
    // A vivid colour is no shade of a grey, and a grey without any hue lends none.
    if (plain ? chroma(from) < 0.004 && s > 0.02 : isPlain(base) || strength > 2.5) continue;
    const apart = 2 * chroma(lab) * Math.sin(hueGap(lab, from) / 2);
    if (apart > 0.02) continue;
    const cost = Math.abs(lab.L - from.L) / 2 + apart * 20 + (plain && base !== side ? 0.4 : 0);
    if (best && best.cost <= cost) continue;
    const share = (v: number) => Math.round(v * 1e5);
    const lighter = l > l0;
    const keep = share(lighter ? (1 - l) / (1 - l0) : l / l0);
    const turn = s && s0 ? Math.round((((h - h0 + 1.5) % 1) - 0.5) * 21600000) : 0;
    const sat = plain ? `<a:sat val="${share(s)}"/>` : Math.abs(strength - 1) > 0.02 ? `<a:satMod val="${share(strength)}"/>` : "";
    for (const turned of turn ? [0, turn] : [0]) {
      const got = rgbFromHsl((h0 + turned / 21600000 + 1) % 1, sat ? s : s0, (l0 * keep) / 1e5 + (lighter ? 1 - keep / 1e5 : 0));
      if (got.some((v, i) => Math.abs(v - rgb[i]) > 1)) continue;
      best = { slot, cost, mods: (turned ? `<a:hueOff val="${turned}"/>` : "") + sat + `<a:lumMod val="${keep}"/>` + (lighter ? `<a:lumOff val="${1e5 - keep}"/>` : "") };
      break;
    }
  }
  return best;
}
