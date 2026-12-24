const SCENE = /<section\b[^>]*\sclass="(?:[^"]*\s)?scene(?:\s[^"]*)?"[^>]*>/gi;

function lastSectionEnd(html: string, after: number, before = html.length): number {
  const re = /<\/section>/gi;
  let found = -1;
  for (const m of html.slice(0, before).matchAll(re)) if (m.index! >= after) found = m.index! + m[0].length;
  return found;
}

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
  const pagesEnd = lastSectionEnd(pages, first.index!);
  if (pagesEnd < 0) throw new Error("닫히지 않은 <section>이 있습니다.");
  const mainEnd = deck.slice(old.index!).search(/<\/main>/i);
  const deckLimit = mainEnd >= 0 ? old.index! + mainEnd : deck.length;
  const deckEnd = lastSectionEnd(deck, old.index!, deckLimit);
  if (deckEnd < 0) throw new Error("덱에서 닫히는 </section>을 찾지 못했습니다.");
  const head = pages.slice(0, first.index);
  let slides = 0;
  const body = pages.slice(first.index, pagesEnd).replace(SCENE, (tag) => {
    const n = slides++;
    return tag.replace(/\sclass="([^"]*)"/i, (_, cls: string) => {
      const parts = cls.split(/\s+/).filter((c) => c && c !== "is-active");
      if (!n) {
        const at = parts.indexOf("scene");
        if (at >= 0) parts.splice(at + 1, 0, "is-active");
        else parts.push("is-active");
      }
      return ` class="${parts.join(" ")}"`;
    });
  });
  let html = deck.slice(0, old.index) + body + deck.slice(deckEnd);
  const title = head.match(/<title>[\s\S]*?<\/title>/i)?.[0];
  if (title) html = html.replace(/<title>[\s\S]*?<\/title>/i, () => title);
  const rules = [...head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1].trim()).filter(Boolean);
  // Rules put in earlier went with the slides that are gone now.
  html = html.replace(/<style data-put>[\s\S]*?<\/style>\n?/i, "");
  if (rules.length) html = html.replace(/<\/head>/i, () => `<style data-put>\n${rules.join("\n")}\n</style>\n</head>`);
  const lost = /<meta http-equiv="Content-Security-Policy"/i.test(deck) ? body.split(SCENE).slice(1).flatMap((s, i) => [...s.matchAll(/<(?:img|image)\b[^>]*?\s(?:src|href|xlink:href)="(?!data:|#)([^"]+)"/gi)].map((m) => ({ no: i + 1, file: m[1] }))) : [];
  return { html, slides, lost };
}
