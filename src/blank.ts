import { hexFromLab, labOf } from "./color.ts";
import type { Palette } from "./designs.ts";
import { deckHtml } from "./shell.ts";

/** A deck with no design of its own: the colours and sizes to start from, and one of each thing that stays editable. */
export function blankDeck(colors: Palette["colors"], fonts = { head: '"Apple SD Gothic Neo","Malgun Gothic",sans-serif', body: '"Apple SD Gothic Neo","Malgun Gothic",sans-serif' }): string {
  const vars = Object.entries(colors).map(([k, v]) => `--${k}:${v}`);
  const css = `:root{${vars.join(";")};--head:${fonts.head};--body:${fonts.body}}
.deck{--fig-main:var(--primary);--fig-point:var(--accent)}
.scene{background:var(--bg);color:var(--ink);font:400 26px/1.5 var(--body);padding:60px 72px}
h1{font:800 84px/1.12 var(--head);letter-spacing:-.03em}
h2{font:700 46px/1.25 var(--head);letter-spacing:-.02em}
.eyebrow{font:600 20px/1.4 var(--body);color:var(--muted);margin-bottom:14px}
.source{position:absolute;left:72px;bottom:36px;font-size:18px;color:var(--muted)}
.chart,.diagram{position:absolute;left:72px;top:200px;width:1136px;height:430px;margin:0;font-size:20px}
.diagram{font-size:26px}
table{width:100%;border-collapse:collapse;margin-top:40px;font-size:24px;line-height:1.35}
th,td{padding:16px 12px;text-align:left;border-bottom:1px solid var(--muted)}
th{font-weight:700;border-bottom:2px solid var(--ink)}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}`;
  const chart = { type: "column", categories: ["1월", "2월", "3월", "4월"], series: [{ name: "값", values: [12, 18, 24, 41], color: halfway(colors.muted, colors.bg), colors: [null, null, null, colors.primary] }], labels: true, legend: "none", axis: { hide: true } };
  const steps = { type: "steps", items: [{ name: "정한다", note: "누가 듣고 무엇을 할까" }, { name: "순서를 쓴다", note: "제목만 이어 읽는다", on: true }, { name: "보여 준다", note: "제목마다 그림 하나" }] };
  const body = `<section class="scene is-active" aria-label="1장 · 표지" data-edit-id="s1" data-edit-kind="section">
  <p class="eyebrow" style="margin-top:170px" data-edit-id="s1-eyebrow" data-edit-kind="text">모임 이름 · 날짜</p>
  <h1 data-edit-id="s1-title" data-edit-kind="heading">여기에<br>제목을 쓴다</h1>
  <aside class="notes">이 장에서 할 말을 여기에 쓴다. 파워포인트의 발표자 노트가 된다.</aside>
</section>
<section class="scene" aria-label="2장 · 차트" data-edit-id="s2" data-edit-kind="section">
  <h2 data-edit-id="s2-title" data-edit-kind="heading">제목은 이 차트가 말하는 결론 한 문장이다</h2>
  <figure class="chart" aria-label="차트를 말로 풀어 쓴 설명" data-chart='${JSON.stringify(chart)}' data-edit-id="s2-chart" data-edit-kind="chart"></figure>
  <p class="source" data-edit-id="s2-source" data-edit-kind="source">출처와 조사 기간</p>
</section>
<section class="scene" aria-label="3장 · 표" data-edit-id="s3" data-edit-kind="section">
  <h2 data-edit-id="s3-title" data-edit-kind="heading">표는 견줄 것이 셋 넘을 때 쓴다</h2>
  <table data-edit-id="s3-table" data-edit-kind="table">
    <tr><th>고를 것</th><th class="n">비용</th><th class="n">걸리는 날</th></tr>
    <tr><td>첫째 안</td><td class="n">120만 원</td><td class="n">14일</td></tr>
    <tr><td>둘째 안</td><td class="n">90만 원</td><td class="n">30일</td></tr>
  </table>
</section>
<section class="scene" aria-label="4장 · 인포그래픽" data-edit-id="s4" data-edit-kind="section">
  <h2 data-edit-id="s4-title" data-edit-kind="heading">순서와 이어짐은 말보다 그림이 빠르다</h2>
  <figure class="diagram" aria-label="그림이 말하는 것을 한 문장으로" data-diagram='${JSON.stringify(steps)}' data-edit-id="s4-diagram" data-edit-kind="diagram"></figure>
</section>`;
  return deckHtml({ title: "새 발표", css, body });
}

function halfway(a: string, b: string): string {
  const [p, q] = [labOf(a), labOf(b)];
  return hexFromLab({ L: (p.L + q.L) / 2, a: (p.a + q.a) / 2, b: (p.b + q.b) / 2 });
}
