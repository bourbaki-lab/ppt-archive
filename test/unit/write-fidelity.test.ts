import { expect, test } from "bun:test";

test("누적 꺾은선을 PPTX로 저장할 때 일반 누적과 백분율 누적을 구별해 원래 높이를 유지한다", async () => {
  const matches = await (async () => {
    const { Theme } = await import("../../src/pptx/paint.ts");
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const theme = new Theme(paletteOf([], { w: 1280, h: 720 }));
    const { chartXml } = await import("../../src/pptx/chart.ts");
    const { parseChart } = await import("../../src/chart/spec.ts");
    const { roughWidth } = await import("../../src/chart/labels.ts");
    const { layoutChart } = await import("../../src/chart/svg.ts");
    const xml = (data: object) => {
      const spec = parseChart(JSON.stringify({ legend: "none", ...data }));
      const layout = layoutChart(spec, 800, 420, 18, roughWidth);
      return chartXml(
        {
          k: "chart",
          x: 0,
          y: 0,
          w: 800,
          h: 420,
          rot: 0,
          name: "차트",
          spec,
          layout,
          text: { size: 18, latin: "Arial", ea: "바탕", color: { hex: "111111", a: 1 } },
        },
        theme,
      );
    };

    const data = {
      type: "line",
      categories: ["월", "화"],
      series: [
        { name: "A", values: [3, 5] },
        { name: "B", values: [2, 5] },
      ],
    };
    return (
      xml({ ...data, stacked: true }).includes('<c:lineChart><c:grouping val="stacked"/>') &&
      xml({ ...data, stacked: "percent" }).includes('<c:lineChart><c:grouping val="percentStacked"/>') &&
      xml(data).includes('<c:lineChart><c:grouping val="standard"/>')
    );
  })();
  expect(matches).toBe(true);
});

test("원형 차트의 조각별 숫자 표시 설정과 계열 우선순위를 PPTX에도 반영한다", async () => {
  const matches = await (async () => {
    const { Theme } = await import("../../src/pptx/paint.ts");
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const theme = new Theme(paletteOf([], { w: 1280, h: 720 }));
    const { chartXml } = await import("../../src/pptx/chart.ts");
    const { parseChart } = await import("../../src/chart/spec.ts");
    const { roughWidth } = await import("../../src/chart/labels.ts");
    const { layoutChart } = await import("../../src/chart/svg.ts");
    const xml = (data: object) => {
      const spec = parseChart(JSON.stringify({ legend: "none", ...data }));
      const layout = layoutChart(spec, 800, 420, 18, roughWidth);
      return chartXml(
        {
          k: "chart",
          x: 0,
          y: 0,
          w: 800,
          h: 420,
          rot: 0,
          name: "차트",
          spec,
          layout,
          text: { size: 18, latin: "Arial", ea: "바탕", color: { hex: "111111", a: 1 } },
        },
        theme,
      );
    };

    const data = { type: "pie", categories: ["가", "나", "다"], series: [{ name: "분포", values: [25, 25, 50] }] };
    const shown = (over: object) =>
      Array.from(xml({ ...data, ...over }).matchAll(/<c:dLbl><c:idx val="(\d+)"\s*\/>([\s\S]*?)<\/c:dLbl>/g))
        .filter(([, , body]) => body.includes('<c:showPercent val="1"/>'))
        .map(([, idx]) => idx)
        .join(",");
    return (
      shown({ labels: [0, 2] }) === "0,2" &&
      shown({ type: "doughnut", labels: false, series: [{ ...data.series[0], labels: "last" }] }) === "2" &&
      shown({}) === "0,1,2" &&
      shown({ series: [{ ...data.series[0], labels: false }] }) === ""
    );
  })();
  expect(matches).toBe(true);
});

test("원형 차트에서 설정한 백분율 소수 자릿수를 PPTX 숫자 서식에도 보존한다", async () => {
  const matches = await (async () => {
    const { Theme } = await import("../../src/pptx/paint.ts");
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const theme = new Theme(paletteOf([], { w: 1280, h: 720 }));
    const { chartXml } = await import("../../src/pptx/chart.ts");
    const { parseChart } = await import("../../src/chart/spec.ts");
    const { roughWidth } = await import("../../src/chart/labels.ts");
    const { layoutChart } = await import("../../src/chart/svg.ts");
    const xml = (data: object) => {
      const spec = parseChart(JSON.stringify({ legend: "none", ...data }));
      const layout = layoutChart(spec, 800, 420, 18, roughWidth);
      return chartXml(
        {
          k: "chart",
          x: 0,
          y: 0,
          w: 800,
          h: 420,
          rot: 0,
          name: "차트",
          spec,
          layout,
          text: { size: 18, latin: "Arial", ea: "바탕", color: { hex: "111111", a: 1 } },
        },
        theme,
      );
    };

    const data = { type: "pie", categories: ["가", "나"], series: [{ name: "배분", values: [1, 2] }] };
    return (
      xml({ ...data, format: "0.00%" }).includes('<c:numFmt formatCode="0.00%"') &&
      xml({ ...data, type: "doughnut", series: [{ ...data.series[0], format: "0.0%" }] }).includes('<c:numFmt formatCode="0.0%"') &&
      xml(data).includes('<c:numFmt formatCode="0%"')
    );
  })();
  expect(matches).toBe(true);
});

test("분산형 차트의 가로축 눈금 글자와 축선을 독립적으로 숨길 수 있게 내보낸다", async () => {
  const matches = await (async () => {
    const { Theme } = await import("../../src/pptx/paint.ts");
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const theme = new Theme(paletteOf([], { w: 1280, h: 720 }));
    const { chartXml } = await import("../../src/pptx/chart.ts");
    const { parseChart } = await import("../../src/chart/spec.ts");
    const { roughWidth } = await import("../../src/chart/labels.ts");
    const { layoutChart } = await import("../../src/chart/svg.ts");
    const xml = (data: object) => {
      const spec = parseChart(JSON.stringify({ legend: "none", ...data }));
      const layout = layoutChart(spec, 800, 420, 18, roughWidth);
      return chartXml(
        {
          k: "chart",
          x: 0,
          y: 0,
          w: 800,
          h: 420,
          rot: 0,
          name: "차트",
          spec,
          layout,
          text: { size: 18, latin: "Arial", ea: "바탕", color: { hex: "111111", a: 1 } },
        },
        theme,
      );
    };

    const data = { type: "scatter", series: [{ name: "가격", x: [1, 2], values: [3, 4] }] };
    const first = (xAxis: object) => xml({ ...data, xAxis }).match(/<c:valAx>[\s\S]*?<\/c:valAx>/)?.[0] ?? "";
    return (
      first({ hide: true }).includes('<c:tickLblPos val="none"/>') &&
      !first({ hide: true }).includes("<a:noFill/>") &&
      first({ line: false }).includes('<c:tickLblPos val="low"/>') &&
      first({ line: false }).includes("<a:ln><a:noFill/></a:ln>")
    );
  })();
  expect(matches).toBe(true);
});

test("차트에 연결한 엑셀 파일에서 범주와 계열 이름의 앞뒤 공백을 보존한다", async () => {
  const matches = await (async () => {
    const { workbook } = await import("../../src/pptx/chart.ts");
    const { unzip } = await import("../../src/zip.ts");

    const xml = unzip(workbook({ type: "column", categories: [" 1주차", "2주차"], series: [{ name: "단위 ", values: [1, 2] }] }))
      .get("xl/worksheets/sheet1.xml")!
      .toString();
    return xml.includes('<t xml:space="preserve"> 1주차</t>') && xml.includes('<t xml:space="preserve">단위 </t>');
  })();
  expect(matches).toBe(true);
});

test("엑셀에서 이스케이프 문자로 해석되는 차트 이름의 밑줄을 보호해 원문을 보존한다", async () => {
  const matches = await (async () => {
    const { workbook } = await import("../../src/pptx/chart.ts");
    const { unzip } = await import("../../src/zip.ts");

    const xml = unzip(workbook({ type: "bar", categories: ["_x0041_", "x0041_"], series: [{ name: "코드_x000D_&", values: [1, 2] }] }))
      .get("xl/worksheets/sheet1.xml")!
      .toString();
    return xml.includes(">_x005F_x0041_</t>") && xml.includes(">x0041_</t>") && xml.includes(">코드_x005F_x000D_&amp;</t>");
  })();
  expect(matches).toBe(true);
});

test("발표자 노트에서 CRLF와 CR도 단락 경계로 처리해 원문 줄바꿈을 유지한다", async () => {
  const matches = await (async () => {
    const { writePptx } = await import("../../src/pptx/write.ts");
    const { unzip } = await import("../../src/zip.ts");
    const slide = { bg: { solid: { hex: "FFFFFF", a: 1 } }, label: "첫 장", notes: "", nodes: [], media: {} };
    const deck = { title: "시험", fonts: { head: "Arial", body: "Arial" }, size: { w: 1280, h: 720 } };

    const notes = "첫 줄\r\n둘째\r셋째\n\n마지막";
    const xml = unzip(writePptx({ ...deck, slides: [{ ...slide, notes }] }))
      .get("ppt/notesSlides/notesSlide1.xml")!
      .toString();
    return (
      !xml.includes("\r") &&
      xml.includes("<a:p/>") &&
      Array.from(xml.matchAll(/<a:t>(.*?)<\/a:t>/g), (m) => m[1]).join("|") === "첫 줄|둘째|셋째|마지막"
    );
  })();
  expect(matches).toBe(true);
});

test("노트 본문과 슬라이드 그림의 자리표시자 번호를 노트 마스터에 맞춰 서식을 상속한다", async () => {
  const matches = await (async () => {
    const { writePptx } = await import("../../src/pptx/write.ts");
    const { unzip } = await import("../../src/zip.ts");
    const slide = { bg: { solid: { hex: "FFFFFF", a: 1 } }, label: "첫 장", notes: "", nodes: [], media: {} };
    const deck = { title: "시험", fonts: { head: "Arial", body: "Arial" }, size: { w: 1280, h: 720 } };

    const files = unzip(writePptx({ ...deck, slides: [{ ...slide, notes: "해설" }] }));
    const ids = (part: string) =>
      Array.from(
        files
          .get(part)!
          .toString()
          .matchAll(/<p:ph type="(sldImg|body)"[^>]*? idx="(\d+)"/g),
        (m) => m[1] + m[2],
      );
    const child = ids("ppt/notesSlides/notesSlide1.xml");
    return child.length === 2 && child.join() === ids("ppt/notesMasters/notesMaster1.xml").join();
  })();
  expect(matches).toBe(true);
});

test("프레젠테이션 속성에 숨긴 장수와 발표자 노트가 있는 장수를 실제 값으로 기록한다", async () => {
  const matches = await (async () => {
    const { writePptx } = await import("../../src/pptx/write.ts");
    const { unzip } = await import("../../src/zip.ts");
    const slide = { bg: { solid: { hex: "FFFFFF", a: 1 } }, label: "첫 장", notes: "", nodes: [], media: {} };
    const deck = { title: "시험", fonts: { head: "Arial", body: "Arial" }, size: { w: 1280, h: 720 } };

    const slides = [slide, { ...slide, notes: "설명", hidden: true }, { ...slide, notes: "참고" }];
    const props = unzip(writePptx({ ...deck, slides }))
      .get("docProps/app.xml")!
      .toString();
    return props.includes("<Slides>3</Slides>") && props.includes("<HiddenSlides>1</HiddenSlides>") && props.includes("<Notes>2</Notes>");
  })();
  expect(matches).toBe(true);
});

test("실제 그림 목록에 없는 이름이 객체의 기본 속성과 같을 때도 다른 요소를 정상 저장한다", async () => {
  const matches = await (async () => {
    const { writePptx } = await import("../../src/pptx/write.ts");
    const { unzip } = await import("../../src/zip.ts");
    const slide = { bg: { solid: { hex: "FFFFFF", a: 1 } }, label: "첫 장", notes: "", nodes: [], media: {} };
    const deck = { title: "시험", fonts: { head: "Arial", body: "Arial" }, size: { w: 1280, h: 720 } };

    const nodes = [
      { k: "image" as const, src: "constructor", name: "사진", x: 0, y: 0, w: 30, h: 30, rot: 0, crop: { l: 0, t: 0, r: 0, b: 0 }, r: 0, alpha: 1 },
    ];
    try {
      const files = unzip(writePptx({ ...deck, slides: [{ ...slide, nodes, notes: "사진 없음" }] }));
      return (
        files.has("ppt/notesSlides/notesSlide1.xml") &&
        !files.get("ppt/slides/slide1.xml")!.toString().includes("<p:pic>") &&
        ![...files.keys()].some((k) => k.startsWith("ppt/media/"))
      );
    } catch {
      return false;
    }
  })();
  expect(matches).toBe(true);
});

test("슬라이드의 첫 제목을 제목 자리표시자로 내보내면서 대체 설명을 남긴다", async () => {
  const matches = await (async () => {
    const { Theme } = await import("../../src/pptx/paint.ts");
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const theme = new Theme(paletteOf([], { w: 1280, h: 720 }));
    const { drawNode } = await import("../../src/pptx/draw.ts");
    const host = { theme, nextId: () => 2, takeTitle: () => true, link: () => "", picture: () => "rId2", chart: () => "" };
    const box = { name: "시험", x: 1, y: 2, w: 200, h: 100, rot: 0 };

    const run = {
      t: "제목",
      latin: "Arial",
      ea: "바탕",
      bold: false,
      size: 18,
      weight: 400,
      italic: false,
      underline: false,
      strike: false,
      color: { hex: "111111", a: 1 },
      spacing: 0,
      baseline: 0,
    };
    const xml = drawNode(
      { ...box, k: "text", heading: true, alt: "연도 & 매출", paras: [{ lines: [[run]], before: 0, lineHeight: 20, align: "l" }] },
      host,
    );
    return xml.includes('<p:ph type="title"/>') && xml.includes('descr="연도 &amp; 매출"');
  })();
  expect(matches).toBe(true);
});

test("병합한 표 셀 내부는 빈 선으로 내보내고 바깥쪽에만 테두리를 유지한다", async () => {
  const matches = await (async () => {
    const { Theme } = await import("../../src/pptx/paint.ts");
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const theme = new Theme(paletteOf([], { w: 1280, h: 720 }));
    const { drawNode } = await import("../../src/pptx/draw.ts");
    const host = { theme, nextId: () => 2, takeTitle: () => true, link: () => "", picture: () => "rId2", chart: () => "" };
    const box = { name: "시험", x: 1, y: 2, w: 200, h: 100, rot: 0 };

    const edge = { w: 2, c: { hex: "111111", a: 1 } };
    const cell = {
      row: 0,
      col: 0,
      rows: 2,
      cols: 2,
      borders: { l: edge, r: edge, t: edge, b: edge },
      pad: { l: 0, r: 0, t: 0, b: 0 },
      anchor: "t" as const,
      para: null,
      fill: null,
    };
    const xml = drawNode({ ...box, k: "table", cells: [cell], colW: [100, 100], rowH: [50, 50] }, host);
    const visible = Array.from(xml.matchAll(/<a:tcPr[^>]*>(.*?)<\/a:tcPr>/g), (m) =>
      Array.from(m[1].matchAll(/<a:ln([LRTB]) w=/g), (e) => e[1]).join(""),
    );
    return visible.join(",") === "LT,RT,LB,RB";
  })();
  expect(matches).toBe(true);
});

test("같은 굵기의 셀 테두리가 맞닿으면 왼쪽이나 위쪽 셀 기준으로 양쪽에 같은 선을 기록한다", async () => {
  const matches = await (async () => {
    const { Theme } = await import("../../src/pptx/paint.ts");
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const theme = new Theme(paletteOf([], { w: 1280, h: 720 }));
    const { drawNode } = await import("../../src/pptx/draw.ts");
    const host = { theme, nextId: () => 2, takeTitle: () => true, link: () => "", picture: () => "rId2", chart: () => "" };
    const box = { name: "시험", x: 1, y: 2, w: 200, h: 100, rot: 0 };

    const edge = (w: number) => ({ w, c: { hex: "111111", a: 1 } });
    const cell = { row: 0, col: 0, rows: 1, cols: 1, pad: { l: 0, r: 0, t: 0, b: 0 }, anchor: "t" as const, para: null, fill: null };
    const cells = [
      { ...cell, borders: { l: null, r: edge(2), t: null, b: null } },
      { ...cell, col: 1, borders: { l: { ...edge(2), dash: true }, r: null, t: null, b: null } },
    ];
    const xml = drawNode({ ...box, k: "table", cells, colW: [100, 100], rowH: [100] }, host);
    const sides = Array.from(xml.matchAll(/<a:ln[RL] w="19050"[^>]*>(.*?)<\/a:ln[RL]>/g), (m) => m[1]);
    return sides.length === 2 && sides[0] === sides[1];
  })();
  expect(matches).toBe(true);
});

test("SVG의 선 끝 모양과 모서리 연결 방식을 독립적으로 변환해 사선과 각진 모서리를 유지한다", async () => {
  const matches = await (async () => {
    const { Theme } = await import("../../src/pptx/paint.ts");
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const theme = new Theme(paletteOf([], { w: 1280, h: 720 }));

    const l = { w: 3, solid: { hex: "111111", a: 1 }, cap: "round" };
    return (
      theme.line({ ...l, join: "bevel" }).includes("<a:bevel/>") &&
      theme.line({ ...l, join: "miter" }).includes("<a:miter ") &&
      theme.line({ ...l, join: "round" }).includes("<a:round/>")
    );
  })();
  expect(matches).toBe(true);
});

test("그라데이션과 그림자의 방향을 반올림한 뒤에도 한 바퀴 미만의 각도로 기록한다", async () => {
  const matches = await (async () => {
    const { angle } = await import("../../src/pptx/paint.ts");
    return angle(359.9999999) === 0 && angle(-0.0000001) === 0 && angle(-90) === 16200000 && angle(450) === 5400000;
  })();
  expect(matches).toBe(true);
});

test("어두운 배경에 그림만 있는 자료도 새 텍스트가 배경과 대비되도록 테마를 선택한다", async () => {
  const matches = await (async () => {
    const { paletteOf } = await import("../../src/pptx/palette.ts");
    const one = (hex: string) => paletteOf([{ bg: { solid: { hex, a: 1 } }, nodes: [] }], { w: 1280, h: 720 });
    const dark = one("101820");
    return dark.ground === "101820" && dark.ink === "FFFFFF" && one("FFFFFF").ground === "FFFFFF" && one("FFFFFF").ink === "111111";
  })();
  expect(matches).toBe(true);
});

test("분해된 한글과 결합 부호를 폭 계산에서 정규화해 같은 글자의 글자 크기가 달라지지 않게 한다", async () => {
  const matches = await (async () => {
    const { widthOf, shareRun } = await import("../../src/pptx/fonts.ts");
    const run = {
      t: "한글",
      latin: "Arial",
      ea: "Apple SD Gothic Neo",
      size: 20,
      w: 39,
      weight: 400,
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      spacing: 1,
      baseline: 0,
      color: { hex: "000000", a: 1 },
    };
    const a = shareRun(run);
    const b = shareRun({ ...run, t: run.t.normalize("NFD") });
    return widthOf(a) === widthOf(b) && a.size === b.size && a.spacing === b.spacing && b.t === run.t.normalize("NFD");
  })();
  expect(matches).toBe(true);
});

test("슬라이드 이름과 대체 설명에서 탭과 줄바꿈이 XML 속성 공백으로 바뀌지 않도록 문자 참조로 저장한다", async () => {
  const matches = await (async () => {
    const { writePptx } = await import("../../src/pptx/write.ts");
    const { unzip } = await import("../../src/zip.ts");
    const slide = { bg: { solid: { hex: "FFFFFF", a: 1 } }, label: "첫 장", notes: "", nodes: [], media: {} };
    const deck = { title: "시험", fonts: { head: "Arial", body: "Arial" }, size: { w: 1280, h: 720 } };

    const label = "처음\t둘\n셋\r넷 & 끝";
    const xml = unzip(writePptx({ ...deck, slides: [{ ...slide, label }] }))
      .get("ppt/slides/slide1.xml")!
      .toString();
    return xml.includes('name="처음&#9;둘&#10;셋&#13;넷 &amp; 끝"');
  })();
  expect(matches).toBe(true);
});
