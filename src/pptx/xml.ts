/** Slide pixels -> EMU, PowerPoint's unit (9,525 per pixel). */
export const emu = (px: number) => (Number.isFinite(px) ? Math.round(px * 9525) : 0);
/** A number where the format sets bounds. Beyond them PowerPoint says the file is damaged. */
export const within = (lo: number, hi: number, n: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? Math.round(n) : 0));
export const esc = (s: string) =>
  s.toWellFormed().replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[\t\n\r]/g, (c) => `&#${c.charCodeAt(0)};`);

export const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const O = "http://schemas.openxmlformats.org";
export const REL = `${O}/officeDocument/2006/relationships`;
export const NS_A = `xmlns:a="${O}/drawingml/2006/main"`;
export const NS_R = `xmlns:r="${REL}"`;
export const NS = `${NS_A} ${NS_R} xmlns:p="${O}/presentationml/2006/main"`;
export const NS_C = `xmlns:c="${O}/drawingml/2006/chart" ${NS_A} ${NS_R}`;

export type Rel = { id: string; type: string; target: string; external?: boolean };
export const rels = (list: Rel[]) =>
  `${HEAD}<Relationships xmlns="${O}/package/2006/relationships">${list
    .map((r) => `<Relationship Id="${r.id}" Type="${r.type.startsWith("http") ? r.type : `${REL}/${r.type}`}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`)
    .join("")}</Relationships>`;
export const contentTypes = (overrides: [string, string][]) =>
  `${HEAD}<Types xmlns="${O}/package/2006/content-types">` +
  Object.entries({
    rels: "application/vnd.openxmlformats-package.relationships+xml",
    xml: "application/xml",
    png: "image/png",
    jpeg: "image/jpeg",
    gif: "image/gif",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  })
    .map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`)
    .join("") +
  overrides.map(([part, type]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-${type}+xml"/>`).join("") +
  "</Types>";
