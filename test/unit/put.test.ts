import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { deckOf, designs } from "../../src/designs.ts";
import { putSlides } from "../../src/put.ts";
import { seal } from "../../src/seal.ts";

const deck = `<!doctype html>
<html><head>
<title>견본의 제목</title>
<style>.scene{color:#111}</style>
</head><body>
<main class="deck">
<section class="scene is-active" aria-label="옛 장"><h2>옛 첫 장</h2></section>
<section class="scene c2"><h2>옛 둘째 장</h2></section>
  <div class="hud"></div>
</main>
<script>next()</script>
</body></html>`;
const pages = `<section class="scene c1" aria-label="새 첫 장"><h2>하나</h2></section>
<section class="scene is-active"><h2>둘</h2></section>
<section class="scene" data-hidden><h2>셋</h2></section>`;
const count = (html: string, what: RegExp) => html.match(what)?.length ?? 0;

describe("장 갈아 끼우기", () => {
  test("옛 장은 모두 빠지고 스타일, 쪽 번호, 스크립트는 남는다", () => {
    const { html, slides } = putSlides(deck, pages);
    expect(slides).toBe(3);
    expect(html).not.toContain("옛 ");
    for (const kept of ["<title>견본의 제목</title>", "<style>.scene{color:#111}</style>", '<div class="hud"></div>', "<script>next()</script>", "</main>"]) expect(html).toContain(kept);
    expect(html.indexOf("<h2>셋")).toBeLessThan(html.indexOf('class="hud"'));
  });
  test("밖의 파일을 읽지 않는 덱에 넣은 그림은 이름을 댄다", () => {
    const more = pages + '\n<section class="scene"><img alt="" src="photo.png"><img src="data:image/png,x"><svg><image href="map.svg"/><use href="#a"/></svg></section>';
    expect(putSlides(seal(deck), more).lost).toEqual([{ no: 4, file: "photo.png" }, { no: 4, file: "map.svg" }]);
    expect(putSlides(deck, more).lost).toEqual([]);
  });
  test("처음 보이는 장은 언제나 첫 장 하나다", () => {
    const { html } = putSlides(deck, pages);
    expect(html).toContain('<section class="scene is-active c1" aria-label="새 첫 장">');
    expect(count(html, /is-active/g)).toBe(1);
  });
  test("앞에 적은 제목과 스타일이 함께 들어가고, 다시 넣으면 새것만 남는다", () => {
    const once = putSlides(deck, `<title>빵집의 저녁</title>\n<style>.big{font-size:90px}</style>\n${pages}`).html;
    expect(once).toContain("<title>빵집의 저녁</title>");
    expect(once).toContain(".big{font-size:90px}");
    const twice = putSlides(once, `<style>.wide{width:900px}</style>${pages}`).html;
    expect(twice).toContain(".wide{width:900px}");
    expect(twice).not.toContain(".big{");
    expect(count(twice, /<style\b/g)).toBe(2);
    expect(putSlides(twice, pages).html).not.toContain(".wide{");
  });
  test("글에 든 $&도 그대로 남는다", () => expect(putSlides(deck, `<title>$& 하나에 $1</title><section class="scene"><p>$&</p></section>`).html).toContain("<title>$& 하나에 $1</title>"));
  test("파일 전체를 주거나 장이 없으면 까닭을 말한다", () => {
    expect(() => putSlides(deck, deck)).toThrow("장만 적은 파일이어야 합니다");
    expect(() => putSlides(deck, "<h2>제목뿐</h2>")).toThrow("장이 없습니다");
    expect(() => putSlides("<p>덱이 아니다</p>", pages)).toThrow("덱에서");
  });
  test("모든 견본에 넣을 수 있다", () => {
    for (const { id } of designs()) {
      const { html, slides } = putSlides(readFileSync(deckOf(id), "utf8"), pages);
      expect([id, slides, count(html, /<section\b/g), count(html, /class="hud"/g), /<script>/.test(html)]).toEqual([id, 3, 3, 1, true]);
    }
  });
});
