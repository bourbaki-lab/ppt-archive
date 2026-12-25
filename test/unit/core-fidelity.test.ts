import { expect, test } from "bun:test";

test("분리형 한글로 입력한 디자인 이름도 같은 완성형 이름을 찾는다", async () => {
  const matches = await (async () => {
    const { pick } = await import("../../src/designs.ts");
    const item = { id: "work", name: "작업 계획서", nameEn: "Work" };
    return pick([item], "작업 계획서".normalize("NFD")) === item;
  })();
  expect(matches).toBe(true);
});

test("SVG가 이동 없이 그리기 명령부터 시작하면 가짜 선분을 만들지 않는다", async () => {
  const matches = await (async () => {
    const { parsePath } = await import("../../src/page/path.ts");
    return !parsePath("L20 5H60").length && parsePath("m10 20h4").length === 2;
  })();
  expect(matches).toBe(true);
});

test("좌표가 모자란 SVG 명령 이후의 선이 앞 도형에 잘못 붙지 않도록 유효한 경로까지만 읽는다", async () => {
  const matches = await (async () => {
    const { parsePath } = await import("../../src/page/path.ts");
    return (
      JSON.stringify(parsePath("M0 0L5 5 7H33")) ===
      JSON.stringify([
        ["M", 0, 0],
        ["L", 5, 5],
      ])
    );
  })();
  expect(matches).toBe(true);
});

test("표현 범위를 벗어난 SVG 좌표가 무한대로 변환되면 유효한 구간까지만 보존한다", async () => {
  const matches = await (async () => {
    const { parsePath } = await import("../../src/page/path.ts");
    const s = parsePath("M3 4L1e999 0H6");
    return s.length === 1 && s[0][0] === "M";
  })();
  expect(matches).toBe(true);
});

test("모델 호출 전이나 응답 직전 중단 요청을 받으면 작업을 멈춘다", async () => {
  const matches = await (async () => {
    return (
      (await (async () => {
        const { askJson } = await import("../../src/llm/json.ts");
        let calls = 0;
        const ask = async () => {
          calls++;
          return "{}";
        };
        try {
          await askJson({ name: "demo", room: 40, hands: 1, sees: false, ask }, { system: "", prompt: "", signal: AbortSignal.abort() }, () => true);
        } catch (e) {
          return (e as { why?: string }).why === "stopped" && calls === 0;
        }
        return false;
      })()) &&
      (await (async () => {
        const { askJson } = await import("../../src/llm/json.ts");
        const c = new AbortController();
        const ask = async () => {
          c.abort();
          return "{}";
        };
        try {
          await askJson({ name: "demo", room: 40, hands: 1, sees: false, ask }, { system: "", prompt: "", signal: c.signal }, () => true);
        } catch (e) {
          return (e as { why?: string }).why === "stopped";
        }
        return false;
      })())
    );
  })();
  expect(matches).toBe(true);
});

test("이벤트 스트림의 CR 단독 개행과 청크 경계에 걸친 CRLF를 구분한다", async () => {
  const matches = await (async () => {
    const { events } = await import("../../src/llm/http.ts");
    const chunks = ['data: {"a":1}\r\rdata: {"b":2}\r', "\n\r\ndata: [DONE]\r\r"];
    const r = new Response(
      new ReadableStream({
        start(c) {
          for (const v of chunks) c.enqueue(new TextEncoder().encode(v));
          c.close();
        },
      }),
    );
    const got = [];
    for await (const e of events("demo", r)) if (e) got.push(e);
    return got.length === 3 && got[0].a === 1 && got[1].b === 2 && got[2].done === true;
  })();
  expect(matches).toBe(true);
});

test("압축을 푼 문서의 크기가 목록에 적힌 값과 다르면 손상된 파일로 안내한다", async () => {
  const matches = await (async () => {
    const { zip, unzip } = await import("../../src/zip.ts");
    const buf = zip({ "doc.xml": "text" });
    const cd = buf.readUInt32LE(buf.length - 6);
    buf.writeUInt32LE(5, cd + 24);
    try {
      unzip(buf);
    } catch (e) {
      return (e as Error).message.includes("손상");
    }
    return false;
  })();
  expect(matches).toBe(true);
});

test("ZIP 항목의 CRC가 다르면 손상된 본문을 사용하지 않는다", async () => {
  const matches = await (async () => {
    const { zip, unzip } = await import("../../src/zip.ts");
    const buf = zip({ "ppt/presentation.xml": "<p/>" });
    const cd = buf.readUInt32LE(buf.length - 6);
    buf[cd + 16] ^= 1;
    try {
      unzip(buf);
    } catch (e) {
      return (e as Error).message.includes("손상");
    }
    return false;
  })();
  expect(matches).toBe(true);
});
