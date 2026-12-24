/** The frame every deck shares: paging, printing, and stacking the slides when scripts are off. */
export type Shell = { title: string; size?: { w: number; h: number }; css: string; body: string };

export function deckHtml({ title, size = { w: 1280, h: 720 }, css, body }: Shell): string {
  const { w, h } = size;
  const own = w === 1280 && h === 720 ? "" : ` data-size="${w}x${h}"`;
  const safeTitle = title.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const safeCss = css.replace(/<\/style/gi, "<\\/style");
  return `<!doctype html>
<html lang="ko" data-editable-document="v1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{min-height:100%}
body{background:#1b1c1f;-webkit-font-smoothing:antialiased;word-break:keep-all;overflow-wrap:break-word}
/* 스크립트가 없으면 장을 위아래로 쌓는다 */
.deck{display:grid;gap:24px;justify-content:center;padding:24px 0}
.scene{position:relative;width:${w}px;height:${h}px;overflow:hidden}
.notes,.hud{display:none}
/* 발표 모드 */
.is-deck,.is-deck body{height:100%;overflow:hidden}
.is-deck .deck{display:block;position:absolute;left:50%;top:50%;width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px;padding:0;transform-origin:center}
.is-deck .scene{position:absolute;inset:0;visibility:hidden}
.is-deck .scene.is-active{visibility:visible;animation:slide-in .28s ease-out both}
@keyframes slide-in{from{opacity:0}}
.is-deck .hud{display:block;position:absolute;right:18px;bottom:14px;z-index:20;padding:6px 11px;border-radius:99px;background:rgba(0,0,0,.66);color:#fff;font:600 15px/1 -apple-system,"Malgun Gothic",sans-serif;font-variant-numeric:tabular-nums;pointer-events:none;opacity:0}
.is-deck .hud.show{animation:hud 2.2s ease both}
@keyframes hud{0%,70%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important}}
@media print{@page{size:${w}px ${h}px;margin:0}body{background:none}.is-deck,.is-deck body{height:auto;overflow:visible}
  .deck,.is-deck .deck{display:block;position:static;margin:0;padding:0;height:auto;transform:none!important}
  .scene,.is-deck .scene{position:relative;visibility:visible;break-after:page;print-color-adjust:exact;-webkit-print-color-adjust:exact}.hud,.is-deck .hud{display:none}}

/* ↓ 여기부터 이 덱의 디자인 */
${safeCss}
</style>
</head>
<body>
<main class="deck"${own} aria-roledescription="발표" data-edit-id="deck" data-edit-kind="page">
${body}
  <div class="hud" aria-hidden="true"></div>
</main>
<script>
/* 넘기기: 방향키·스페이스·클릭(왼쪽 1/3은 뒤로)·주소 끝 #번호. 인쇄하면 한 장에 한 쪽씩 나온다. */
(function () {
  var root = document.documentElement, deck = document.querySelector(".deck"), hud = document.querySelector(".hud");
  var scenes = [].slice.call(document.querySelectorAll(".scene")), cur = -1;
  if (!deck || !scenes.length) return;
  root.classList.add("is-deck");
  function fit() { deck.style.transform = "scale(" + Math.min(innerWidth / ${w}, innerHeight / ${h}) + ")"; }
  function step(d) { var n = cur + d; while (scenes[n] && scenes[n].hasAttribute("data-hidden")) n += d; if (scenes[n]) go(n); }
  function go(n, quiet) {
    n = Math.max(0, Math.min(scenes.length - 1, n));
    if (n === cur) return;
    if (scenes[cur]) scenes[cur].classList.remove("is-active");
    scenes[n].classList.add("is-active");
    cur = n;
    root.setAttribute("data-slide", n + 1);
    if (hud) { hud.textContent = n + 1 + " / " + scenes.length; hud.classList.remove("show"); void hud.offsetWidth; hud.classList.add("show"); }
    if (!quiet) history.replaceState(null, "", "#" + (n + 1));
  }
  function fromHash() { var h = parseInt(location.hash.slice(1), 10); go(h > 0 ? h - 1 : 0, true); }
  addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].indexOf(e.key) > -1) { e.preventDefault(); step(1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].indexOf(e.key) > -1) { e.preventDefault(); step(-1); }
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(scenes.length - 1);
  });
  deck.addEventListener("click", function (e) {
    if (e.target.closest("a")) return;
    var r = deck.getBoundingClientRect();
    step(e.clientX < r.left + r.width / 3 ? -1 : 1);
  });
  addEventListener("hashchange", fromHash);
  addEventListener("resize", fit);
  scenes.forEach(function (s) { s.classList.remove("is-active"); });
  fit(); fromHash();
})();
</script>
</body>
</html>
`;
}
