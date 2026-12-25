import { RAISED } from "../habits.ts";
import { luminance, rgbOf } from "../color.ts";
import type { Color, Line, Paint, Run, ShapeNode } from "../types.ts";
import type { Palette } from "./palette.ts";
import { isPlain, shadeOf } from "./shade.ts";
import { emu, esc, within } from "./xml.ts";

/** The deck's own colours become PowerPoint theme colours and the rest shades of them, so changing the theme recolours the slides. */
export class Theme {
  /** What the file calls them. A dark deck keeps its ground in dk1 and says so in `map`. */
  readonly scheme: Record<string, string>;
  readonly map: Record<"bg1" | "tx1" | "bg2" | "tx2", string>;
  private readonly slots = new Map<string, string>();
  private readonly shades = new Map<string, string>();

  /** `direct`: for charts, which other programs draw without looking at the slide's colour map. */
  constructor(private readonly palette: Palette, direct = false) {
    const { ground, ink, soft, quiet, accents } = palette;
    const [paper, pen] = luminance(rgbOf(ground)) < luminance(rgbOf(ink)) ? ["dk", "lt"] : ["lt", "dk"];
    this.map = { bg1: paper + "1", tx1: pen + "1", bg2: paper + "2", tx2: pen + "2" };
    const own = { [this.map.bg1]: ground, [this.map.tx1]: ink, [this.map.bg2]: soft, [this.map.tx2]: quiet };
    this.scheme = { dk1: own.dk1, lt1: own.lt1, dk2: own.dk2, lt2: own.lt2 };
    accents.forEach((c, i) => (this.scheme[`accent${i + 1}`] = c));
    this.scheme.hlink = accents[0];
    this.scheme.folHlink = accents[1];
    for (const [slot, hex] of [["bg1", ground], ["tx1", ink], ["bg2", soft], ["tx2", quiet], ...accents.map((c, i) => [`accent${i + 1}`, c])]) if (!this.slots.has(hex)) this.slots.set(hex, direct ? (this.map[slot as "bg1"] ?? slot) : slot);
  }

  color(c: Color): string {
    const alpha = c.a < 0.996 ? `<a:alpha val="${within(0, 100_000, c.a * 1e5)}"/>` : "";
    const slot = this.slots.get(c.hex);
    if (slot) return `<a:schemeClr val="${slot}">${alpha}</a:schemeClr>`;
    let open = this.shades.get(c.hex);
    if (!open) {
      const { ground, ink, accents, used, painted } = this.palette;
      const bases = [...this.slots].filter(([hex]) => !accents.slice(used).includes(hex));
      const shade = painted && !isPlain(c.hex) ? null : shadeOf(c.hex, bases, ground, ink);
      this.shades.set(c.hex, (open = shade ? `<a:schemeClr val="${shade.slot}">${shade.mods}` : `<a:srgbClr val="${c.hex}">`));
    }
    return `${open}${alpha}</${open.slice(1, open.indexOf(" "))}>`;
  }

  fill(p: Paint | null): string {
    if (!p) return "<a:noFill/>";
    if ("solid" in p) return `<a:solidFill>${this.color(p.solid)}</a:solidFill>`;
    if (!p.stops.length) return "<a:noFill/>";
    if (p.stops.length === 1) return `<a:solidFill>${this.color(p.stops[0].c)}</a:solidFill>`;
    const stops = [...p.stops]
      .sort((a, b) => a.at - b.at)
      .map((s) => `<a:gs pos="${within(0, 100_000, s.at * 1e5)}">${this.color(s.c)}</a:gs>`)
      .join("");
    const pc = (v: number) => (Number.isFinite(v) ? Math.round(v * 1e5) : 0);
    const shape =
      "center" in p
        ? `<a:path path="circle"><a:fillToRect l="${pc(p.center.x)}" t="${pc(p.center.y)}" r="${pc(1 - p.center.x)}" b="${pc(1 - p.center.y)}"/></a:path>`
        : `<a:lin ang="${angle(p.angle)}" scaled="0"/>`;
    return `<a:gradFill rotWithShape="1"><a:gsLst>${stops}</a:gsLst>${shape}</a:gradFill>`;
  }

  /** A hard shadow in one of the deck's colours follows the theme. A grey one is no shade of the ink: on a dark theme it would glow. */
  shadow(s: ShapeNode["shadow"]): string {
    if (!s) return "";
    return `<a:effectLst><a:outerShdw blurRad="${emu(s.blur)}" dist="${emu(Math.hypot(s.x, s.y))}" dir="${angle((Math.atan2(s.y, s.x) * 180) / Math.PI)}" algn="ctr" rotWithShape="0">${this.slots.has(s.c.hex) ? this.color(s.c) : `<a:srgbClr val="${s.c.hex}"><a:alpha val="${Math.round(s.c.a * 1e5)}"/></a:srgbClr>`}</a:outerShdw></a:effectLst>`;
  }

  line(l: Line | null, tag = "a:ln"): string {
    if (!l || !l.w) return `<${tag}><a:noFill/></${tag}>`;
    const cap = { round: "rnd", square: "sq" }[l.cap ?? ""] ?? "flat";
    let dash = "";
    if (l.dash?.some((d) => d > 0)) {
      const d = l.dash.length % 2 ? [...l.dash, ...l.dash] : l.dash;
      const part = (v: number) => Math.max(1000, Math.round((v / l.w) * 1e5));
      dash = "<a:custDash>";
      for (let i = 0; i < d.length; i += 2) dash += `<a:ds d="${part(d[i])}" sp="${part(d[i + 1])}"/>`;
      dash += "</a:custDash>";
    }
    const join = l.join === "bevel" ? "<a:bevel/>" : (l.join ?? l.cap) === "round" ? "<a:round/>" : '<a:miter lim="800000"/>';
    const end = (name: string, a: Line["head"]) => (a ? `<a:${name} type="${a.shape}" w="${a.size}" len="${a.size}"/>` : "");
    const ends = end("headEnd", l.head) + end("tailEnd", l.tail);
    return `<${tag} w="${within(1, 20_116_800, emu(l.w))}" cap="${cap}">${this.fill(l)}${dash}${join}${ends}</${tag}>`;
  }
}

export const angle = (deg: number) => (Number.isFinite(deg) ? Math.round((((deg % 360) + 360) % 360) * 60000) % 21_600_000 : 0);

export type RunStyle = Omit<Run, "t" | "w">;
/** `link`: the relationship id of a hyperlink. */
export function runProps(r: RunStyle, theme: Theme, tag = "a:rPr", link = ""): string {
  const extra = (r.underline ? ' u="sng"' : "") + (r.strike ? ' strike="sngStrike"' : "") + (r.spacing ? ` spc="${within(-400_000, 400_000, r.spacing * 75)}"` : "") + (r.baseline ? ` baseline="${Math.round(r.baseline * 1000 * RAISED)}"` : "");
  const face = (script: string, name: string) => `<a:${script} typeface="${esc(name)}"/>`;
  // Without this extension PowerPoint paints every link in the theme's link colour.
  const click = link ? `<a:hlinkClick r:id="${link}"><a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst></a:hlinkClick>` : "";
  return (
    `<${tag} lang="ko-KR" altLang="en-US" sz="${within(100, 400_000, (r.size * 75) / (r.baseline ? RAISED : 1))}" b="${r.bold ? 1 : 0}" i="${r.italic ? 1 : 0}"${extra} dirty="0">` +
    (r.outline ? theme.line({ solid: r.outline.c, w: r.outline.w }) : "") +
    `${r.color.a ? theme.fill({ solid: r.color }) : "<a:noFill/>"}${theme.shadow(r.shadow)}${face("latin", r.latin)}${face("ea", r.ea)}${face("cs", r.latin)}${click}</${tag}>`
  );
}
