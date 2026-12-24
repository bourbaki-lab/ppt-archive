/**
 * A deck's source without the insides of its drawings and scripts, each line with its number in the file.
 * Big decks are mostly drawings; this is what has to be read to rewrite the words and the layout.
 */
export function outline(html: string, width = 1200): string {
  const out: string[] = [];
  const skip = /(<svg\b[^>]*>)([\s\S]*?)(<\/svg>)|(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g;
  let line = 1;
  let text = "";
  const flush = () => {
    if (text.trim()) out.push(`${String(line).padStart(5)}  ${text.length > width ? text.slice(0, width) + ` …(+${text.length - width}자)` : text}`);
    text = "";
  };
  const add = (s: string) => {
    for (const [i, part] of s.split("\n").entries()) {
      if (i) {
        flush();
        line++;
      }
      text += part;
    }
  };
  let at = 0;
  for (const m of html.matchAll(skip)) {
    add(html.slice(at, m.index));
    const [open, inside, close] = m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]];
    text += `${open.replace(/\s+/g, " ")}…${inside.length}자…${close}`;
    const rows = m[0].split("\n").length - 1;
    if (rows) {
      flush();
      line += rows;
    }
    at = m.index + m[0].length;
  }
  add(html.slice(at));
  flush();
  return out.join("\n");
}
