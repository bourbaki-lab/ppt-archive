import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { parseChart, formatNumber, formatOf } from "../../src/chart/spec.ts";
import { drawChart, layoutChart } from "../../src/chart/svg.ts";
import { officeBox, keyOf } from "../../src/chart/legend.ts";
import { sampleWords } from "../../src/check.ts";
import { drawDiagram } from "../../src/diagram/index.ts";
import { parseDiagram } from "../../src/diagram/spec.ts";
import { timeOf } from "../../src/diagram/order.ts";
import { getText } from "../../src/llm/http.ts";
import { found } from "../../src/llm/json.ts";
import { reader } from "../../src/llm/responses.ts";
import { until } from "../../src/llm/trouble.ts";
import * as claude from "../../src/llm/claude.ts";
import * as custom from "../../src/llm/custom.ts";
import { readScans } from "../../src/make/material.ts";
import { knownNumbers, strangers } from "../../src/make/numbers.ts";
import { checkPlan } from "../../src/make/plan.ts";
import { unpaged } from "../../src/material/table.ts";
import { outline } from "../../src/outline.ts";
import { parsePath } from "../../src/page/path.ts";
import { putSlides } from "../../src/put.ts";
import { parseXml } from "../../src/read/xml.ts";
import { seal } from "../../src/seal.ts";
import { unzip, zip } from "../../src/zip.ts";

describe("보안과 HTML 경계", () => {
  test("seal은 주석 안 <head>가 아니라 실제 <head>에 CSP를 넣고 .deck 안 스크립트는 허용하지 않는다", () => {
    const html = `<!doctype html><html><!-- <head> --><head><meta charset="utf-8"><script>ok()</script></head><body><main class="deck"><section class="scene"><script>evil()</script></section><section class="scene" /></main></body></html>`;
    const sealed = seal(html);
    expect(sealed).toMatch(/<head>[\s\S]*?<meta http-equiv="Content-Security-Policy"[\s\S]*?<\/head>/i);
    expect(sealed.indexOf("Content-Security-Policy")).toBeGreaterThan(sealed.indexOf("<!-- <head> -->"));
    // only one script hash (head script), not the deck script
    const hashes = sealed.match(/'sha256-[^']+'/g) ?? [];
    expect(hashes).toHaveLength(1);
  });

  test("putSlides는 대문자 </SECTION>과 </main> 경계를 지키고 is-active를 scene 바로 뒤에 둔다", () => {
    const deck = `<!doctype html><html><head><meta charset="utf-8"></head><body><main class="deck"><SECTION class="scene">old</SECTION></main><div class="hud">hud</div></body></html>`;
    const written = `<section class="scene c1"><h1>1</h1></section><section class="scene c2"><h1>2</h1></section>`;
    const { html, slides } = putSlides(deck, written);
    expect(slides).toBe(2);
    expect(html).toContain('<section class="scene is-active c1">');
    expect(html).toContain('<div class="hud">hud</div>');
  });

  test("sampleWords는 대문자 <BODY>를 읽고 outline은 스스로 닫힌 <svg/> 뒤 내용을 삼키지 않는다", () => {
    expect(sampleWords("<BODY><p>견본 슬라이드 문장입니다</p></BODY>").size).toBeGreaterThan(0);
    const out = outline('<svg class="icon"/>\n<h1>중요한 제목</h1>\n<svg><rect/></svg>');
    expect(out).toContain("중요한 제목");
  });
});

describe("ZIP과 XML 경계", () => {
  test("코멘트에 EOCD 서명이 들어 있어도 ZIP을 정상 복원한다", () => {
    const base = zip({ "a.txt": "hello" });
    const comment = Buffer.from("trailing PK\x05\x06 noise");
    const withComment = Buffer.concat([base.subarray(0, base.length - 2), Buffer.from([comment.length, 0]), comment]);
    const files = unzip(withComment);
    expect(files.get("a.txt")?.toString("utf8")).toBe("hello");
  });

  test("대용량 ZIP 폭탄은 누적 상한에서 거부한다", () => {
    const payload = deflateRawSync(Buffer.alloc(1024));
    const base = zip({ "bomb.bin": Buffer.alloc(1024) });
    const tampered = Buffer.from(base);
    tampered.writeUInt32LE(0xf0000000, 22);
    const cd = tampered.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    tampered.writeUInt32LE(0xf0000000, cd + 24);
    expect(() => unzip(tampered)).toThrow();
    expect(payload.length).toBeGreaterThan(0);
  });

  test("XML 대문자 엔티티와 범위 밖 코드포인트, 남는 닫힘 태그를 안전하게 처리한다", () => {
    const doc = parseXml('<root><a v="&AMP;&#X41;&#99999999;">ok</a></stray></root>');
    expect(doc.kids[0].attr.v).toContain("&A");
  });
});

describe("자료·숫자·기획 검증", () => {
  test("table unpaged는 반복 공백 입력에서 ReDoS 없이 끝난다", () => {
    const t0 = performance.now();
    const evil = "1 / 2" + "\n ".repeat(600) + "끝";
    unpaged(evil);
    expect(performance.now() - t0).toBeLessThan(500);
  });

  test("numbers는 소수 앞 숫자, 제15조, 소문자 m, 전면 10배수 우회를 정확히 구분한다", () => {
    const known = knownNumbers("매출 1,234억 원, 면적 100m, 제15조, 2026.03 보고");
    expect(strangers("매출 12억 원", "", known)).toContain("12억");
    expect(strangers("면적 100m 제15조", "", known)).toEqual([]);
  });

  test("checkPlan은 소수 telling을 정수로 보정하고 readScans는 단독 쪽 표시줄에만 삽입한다", async () => {
    const emptyMaterial = { sources: [], pictures: new Map(), missed: [] };
    const plan = checkPlan(
      {
        title: "제목",
        audience: "대상",
        minutes: 5,
        aim: "목표",
        telling: 2.5,
        designs: [{ id: "consulting", why: "이유" }],
        slides: [
          { title: "표지", say: "소개", facts: [], shows: "words" },
          { title: "둘째", say: "내용", facts: [], shows: "column" },
          { title: "셋째", say: "마무리", facts: [], shows: "words" },
        ],
      },
      emptyMaterial,
    );
    expect(Number.isInteger(plan.telling)).toBe(true);

    const src = {
      name: "doc.pdf",
      kind: "pdf",
      size: "2쪽",
      text: "[1쪽]\n자세한 내용은 [2쪽] 참고\n\n[2쪽]",
      pictures: [],
      scans: [{ at: "2쪽", ext: "png" as const, bytes: Buffer.from([1, 2, 3]) }],
      missed: [],
    };
    const model = { name: "m", sees: true, room: 100_000, hands: 1, ask: async () => "[2쪽]\n스캔본문" };
    const out = await readScans(src, model);
    expect(out.text).toContain("자세한 내용은 [2쪽] 참고\n\n[2쪽]\n스캔본문");
  });
});

describe("LLM 스트리밍·오류·파싱 경계", () => {
  test("responses reader는 빈 delta 뒤에 오는 completed 본문을 삼키지 않는다", () => {
    const take = reader("OpenAI");
    let got = "";
    take({ type: "response.output_text.delta", output_index: 0, delta: "" }, (p) => (got += p));
    const done = take({ type: "response.completed", response: { output: [{ type: "message", content: [{ type: "output_text", text: "actual" }] }] } }, (p) => (got += p));
    expect(done).toBe(true);
    expect(got).toBe("actual");
  });

  test("trouble until은 ISO 밀리초 UTC, (UTC) 시각, 비기간 단어를 정확히 구분한다", () => {
    const now = Date.UTC(2026, 11, 24, 10, 0, 0);
    expect(until("Try again at 2026-12-24T13:45:00.123Z", now)).toBe(Date.UTC(2026, 11, 24, 13, 45, 0, 123));
    expect(until("You've hit your limit · resets 3pm (UTC)", now)).toBe(Date.UTC(2026, 11, 24, 15, 0, 0));
    expect(until("Limit reached in 2 months across 10 models in 5 steps", now)).toBeUndefined();
  });

  test("json found는 CRLF 울타리, 주석 안 닫는 괄호, 문자열 안 백틱을 파싱한다", () => {
    const j1 = [...found('Answer:\r\n```json\r\n{"a": 1, // note }\r\n"code": "```js\\nx\\n```"}\r\n```')];
    expect(j1[0]).toEqual({ a: 1, code: "```js\nx\n```" });
    const j2 = [...found('Here:\n{"a": 1, // close }\n"b": 2}')];
    expect(j2[0]).toEqual({ a: 1, b: 2 });
  });

  test("claude args는 --system-prompt-file 제외 시 선행 대시 프롬프트를 --system-prompt= 형태로 넘긴다", () => {
    const a = claude.args({ dir: "/tmp", system: "- Rule 1", model: "sonnet", effort: "low", filed: false, without: new Set(["--system-prompt-file"]) });
    expect(a).toContain("--system-prompt=- Rule 1");
    expect(a).not.toContain("- Rule 1");
  });

  test("getText 본문 스트림 중 사용자 중단은 why='stopped'를 던지고, custom 문자열 오류 코드는 login으로 분류된다", async () => {
    const srvAbort = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode("part1"));
              setTimeout(() => {
                try {
                  c.close();
                } catch {}
              }, 3000);
            },
          }),
        );
      },
    });
    const srvCustom = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        return new Response(`data: {"error":{"code":"invalid_api_key","message":"Bad key"}}\n\n`, { headers: { "content-type": "text/event-stream" } });
      },
    });
    try {
      const ctl = new AbortController();
      setTimeout(() => ctl.abort(), 30);
      let stopWhy = "";
      try {
        await getText("T", `http://127.0.0.1:${srvAbort.port}`, { signal: ctl.signal, patience: 10_000 });
      } catch (e: any) {
        stopWhy = e?.why ?? "";
      }
      expect(stopWhy).toBe("stopped");

      let loginWhy = "";
      try {
        await custom.ask({ address: `http://127.0.0.1:${srvCustom.port}/v1`, key: "k", models: [], seen: 0 }, { id: "m", name: "m", most: 4096 }, { system: "s", prompt: "p" });
      } catch (e: any) {
        loginWhy = e?.why ?? "";
      }
      expect(loginWhy).toBe("login");
    } finally {
      srvAbort.stop(true);
      srvCustom.stop(true);
    }
  });
});

describe("차트·다이어그램·경로 수치 안정성", () => {
  const style = { font: "sans-serif", size: 12, ink: "#111111" };

  test("차트 따옴표 서식, 100% 누적 꺾은선 점 좌표, 소수 축, 원그래프 선택 라벨, 빈 officeBox를 처리한다", () => {
    expect(formatNumber(5, '"2026년 "0"건"')).toBe("2026년 5건");
    expect(formatNumber(5, '"Rank #"0')).toBe("Rank #5");
    expect(formatNumber(5, '0";"')).toBe("5;");

    expect(() => parseChart(JSON.stringify({ type: "column", categories: ["A", "B"], labels: "none", series: [{ name: "S", values: [10, 20] }] }))).toThrow("data-chart");

    const sLine = parseChart(JSON.stringify({ type: "line", stacked: "percent", dot: 8, labels: true, categories: ["A", "B"], series: [{ name: "S1", values: [30, 40] }, { name: "S2", values: [70, 60] }] }));
    const svgLine = drawChart(sLine, 400, 300, style);
    const circleCys = [...svgLine.matchAll(/<circle[^>]*cy="(-?[\d.]+)"/g)].map((m) => Number(m[1]));
    expect(circleCys).toHaveLength(4);
    expect(circleCys.every((y) => y >= 0 && y <= 300)).toBe(true);

    const sSmall = parseChart(JSON.stringify({ type: "column", categories: ["A", "B"], series: [{ name: "S", values: [0.001, 0.002] }] }));
    expect(formatOf(sSmall)).toBe("#,##0.000");
    expect(layoutChart(sSmall, 400, 300, 12, (t, sz) => t.length * sz * 0.6).value.max).toBeLessThan(0.01);

    const sPie = parseChart(JSON.stringify({ type: "pie", categories: ["A", "B"], format: "0.0%", labels: [0], series: [{ name: "S", values: [1, 2] }] }));
    const svgPie = drawChart(sPie, 400, 300, style);
    expect(svgPie).toContain("33.3%");
    expect(svgPie).not.toContain("66.7%");

    const box = officeBox("right", keyOf(sSmall, 12), [], { x: 0, y: 0, w: 0, h: 0 }, 12);
    expect(Number.isFinite(box.w)).toBe(true);
  });

  test("다이어그램 경계값(venn 중복, bullet 0/초과, treemap 1e17:1, timeline 분기 누락)에서 NaN/Infinity가 없다", () => {
    expect(() => parseDiagram(JSON.stringify({ type: "venn", sets: ["A", "B"], overlaps: [{ of: ["A", "A"], name: "X" }] }))).toThrow("data-diagram");
    expect(timeOf("2026년 분기")).toBeNull();
    const dStyle = { main: "#2f5da8", point: "#e07b39", ink: "#111111", paper: "#ffffff", look: "soft" as const, corner: 8, line: 2, size: 22 };
    const measure = (t: string, s: number) => t.length * s * 0.6;
    const tm = drawDiagram(parseDiagram(JSON.stringify({ type: "treemap", items: [{ name: "Big", value: 1e17 }, { name: "Tiny", value: 1 }] })), 600, 400, dStyle, "sans-serif", measure).svg;
    expect(tm).not.toMatch(/\b(NaN|Infinity)\b|width="-/);
    const b0 = drawDiagram(parseDiagram(JSON.stringify({ type: "bullet", items: [{ name: "A", value: 0, goal: 0 }] })), 500, 120, dStyle, "sans-serif", measure).svg;
    expect(b0).not.toMatch(/\b(NaN|Infinity)\b/);
  });

  test("parsePath는 극단 반지름(1e80, 1e-200) 호에서도 유한 좌표를 반환한다", () => {
    const big = parsePath("M 0 0 A 1e80 1e80 0 0 1 10 10");
    expect(big.flat().every((x) => typeof x !== "number" || Number.isFinite(x))).toBe(true);
    const tiny = parsePath("M 0 0 A 1e-200 1e-200 0 0 1 10 10");
    expect(tiny.length).toBeGreaterThanOrEqual(2);
    expect(tiny.flat().every((x) => typeof x !== "number" || Number.isFinite(x))).toBe(true);
  });
});
