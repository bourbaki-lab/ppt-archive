const SCENE = /<section\b[^>]*\sclass="(?:[^"]*\s)?scene(?:\s[^"]*)?"[^>]*>/g;
const END = "</section>";

/**
 * New slides for a deck in place of all the old ones. The deck keeps its style, its page counter and its script, so what
 * has to be written is the slides alone, with a <title> and a <style> before them where the deck needs its own.
 */
export function putSlides(deck: string, pages: string): { html: string; slides: number; /** pictures that will not be seen, because this deck reads no file but itself */ lost: { no: number; file: string }[] } {
  if (/<main\b/i.test(pages)) throw new Error('장만 적은 파일이어야 합니다. <main class="deck"> 안쪽의 <section class="scene">들만 남겨 주세요.');
  const [first] = pages.matchAll(SCENE);
  const [old] = deck.matchAll(SCENE);
  if (!old) throw new Error('덱에서 <section class="scene">을 찾지 못했습니다.');
  if (!first) throw new Error('장이 없습니다. 장마다 <section class="scene">으로 시작해야 합니다.');
  const head = pages.slice(0, first.index);
  let slides = 0;
  const body = pages.slice(first.index, pages.lastIndexOf(END) + END.length).replace(SCENE, (tag) => {
    const plain = tag.replace(/\s+is-active\b/, "");
    return slides++ ? plain : plain.replace(/\bscene\b/, "scene is-active");
  });
  let html = deck.slice(0, old.index) + body + deck.slice(deck.lastIndexOf(END) + END.length);
  const title = head.match(/<title>[\s\S]*?<\/title>/)?.[0];
  if (title) html = html.replace(/<title>[\s\S]*?<\/title>/, () => title);
  const rules = [...head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1].trim()).filter(Boolean);
  // Rules put in earlier went with the slides that are gone now.
  html = html.replace(/<style data-put>[\s\S]*?<\/style>\n?/, "");
  if (rules.length) html = html.replace("</head>", () => `<style data-put>\n${rules.join("\n")}\n</style>\n</head>`);
  const lost = /<meta http-equiv="Content-Security-Policy"/.test(deck) ? body.split(SCENE).slice(1).flatMap((s, i) => [...s.matchAll(/<(?:img|image)\b[^>]*?\s(?:src|href|xlink:href)="(?!data:|#)([^"]+)"/g)].map((m) => ({ no: i + 1, file: m[1] }))) : [];
  return { html, slides, lost };
}
