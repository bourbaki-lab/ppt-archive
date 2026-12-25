import { expect, test } from "bun:test";

test("문단의 defRPr를 개별 글자와 목록 서식 사이에 적용하면 기본 글꼴 크기와 굵기를 보존한다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml(
      '<txBody><lstStyle><lvl1pPr><defRPr sz="1200" i="1"/></lvl1pPr></lstStyle><p><pPr ><defRPr sz="2250" b="1"/></pPr><r><rPr /><t>검토</t></r></p><p><pPr ><defRPr sz="2250"/></pPr><r><rPr sz="900"/><t>검토</t></r></p></txBody>',
    );
    const out = renderText(
      { body, parents: [], styles: [], title: false, baseColor: "#123456" },
      {
        scale: 1,
        face: (name) => name || "Calibri",
        stands: guessStands,
        color: () => null,
        fillColor: () => null,
        link: () => null,
        shadow: () => "",
      },
    );
    return out.includes("font-size:30px") && out.includes("font-weight:700") && out.includes("font-style:italic") && out.includes("font-size:12px");
  })();
  expect(matches).toBe(true);
});

test("목록 단계별 서식에서 생략한 속성을 defPPr로 보완하면 기본 정렬과 글자 속성이 살아난다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml(
      '<txBody><lstStyle><defPPr algn="r"><defRPr sz="2100" i="1"/></defPPr><lvl1pPr><defRPr sz="900"/></lvl1pPr></lstStyle><p><pPr ></pPr><r><rPr /><t>검토</t></r></p></txBody>',
    );
    const out = renderText(
      { body, parents: [], styles: [], title: false, baseColor: "#123456" },
      {
        scale: 1,
        face: (name) => name || "Calibri",
        stands: guessStands,
        color: () => null,
        fillColor: () => null,
        link: () => null,
        shadow: () => "",
      },
    );
    return out.includes("text-align:right") && out.includes("font-style:italic") && out.includes("font-size:12px") && !out.includes("font-size:28px");
  })();
  expect(matches).toBe(true);
});

test("문단 오른쪽 여백 marR도 변환하면 원본에서 허용한 줄 너비를 유지한다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml('<txBody><p><pPr marR="190500" marL="95250"></pPr><r><rPr /><t>검토</t></r></p></txBody>');
    const out = renderText(
      { body, parents: [], styles: [], title: false, baseColor: "#123456" },
      {
        scale: 1,
        face: (name) => name || "Calibri",
        stands: guessStands,
        color: () => null,
        fillColor: () => null,
        link: () => null,
        shadow: () => "",
      },
    );
    return /margin:[^;"]*px 20px [^;"]*px 10px/.test(out);
  })();
  expect(matches).toBe(true);
});

test("오른쪽에서 왼쪽으로 읽는 문단의 글 흐름과 명시한 왼쪽 정렬을 동시에 보존한다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml(
      '<txBody><p><pPr rtl="1" algn="l"></pPr><r><rPr /><t>مساء 2026</t></r></p><p><pPr rtl="0"></pPr><r><rPr /><t>서울</t></r></p></txBody>',
    );
    const out = renderText(
      { body, parents: [], styles: [], title: false, baseColor: "#123456" },
      {
        scale: 1,
        face: (name) => name || "Calibri",
        stands: guessStands,
        color: () => null,
        fillColor: () => null,
        link: () => null,
        shadow: () => "",
      },
    );
    return out.match(/direction:rtl/g)?.length === 1 && out.includes("text-align:left");
  })();
  expect(matches).toBe(true);
});

test("윗첨자와 아랫첨자의 백분율 baseline을 정수 표기와 같은 위치로 옮긴다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml(
      '<txBody><p><pPr ></pPr><r><rPr sz="2250" baseline="30%"/><t>검토</t></r></p><p><pPr ></pPr><r><rPr sz="2250" baseline="-10000"/><t>검토</t></r></p></txBody>',
    );
    const out = renderText(
      { body, parents: [], styles: [], title: false, baseColor: "#123456" },
      {
        scale: 1,
        face: (name) => name || "Calibri",
        stands: guessStands,
        color: () => null,
        fillColor: () => null,
        link: () => null,
        shadow: () => "",
      },
    );
    return out.includes("vertical-align:9px") && out.includes("vertical-align:-3px") && out.includes("font-size:20px");
  })();
  expect(matches).toBe(true);
});

test("순서 목록의 로마 숫자에서 40 이상도 50·100·500·1000과 감산 표기를 쓴다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml(
      '<txBody><p><pPr ><buAutoNum type="romanUcPeriod" startAt="944"/></pPr><r><rPr /><t>검토</t></r></p><p><pPr ><buAutoNum type="romanUcPeriod"/></pPr><r><rPr /><t>검토</t></r></p></txBody>',
    );
    const out = renderText(
      { body, parents: [], styles: [], title: false, baseColor: "#123456" },
      {
        scale: 1,
        face: (name) => name || "Calibri",
        stands: guessStands,
        color: () => null,
        fillColor: () => null,
        link: () => null,
        shadow: () => "",
      },
    );
    return out.includes(">CMXLIV.&nbsp;") && out.includes(">CMXLV.&nbsp;");
  })();
  expect(matches).toBe(true);
});

test("문단의 글머리 크기 단위를 먼저 선택해 상위 목록의 비율이 직접 지정한 포인트 크기를 덮지 않게 한다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml(
      '<txBody><lstStyle><lvl1pPr><buSzPct val="200000"/></lvl1pPr></lstStyle><p><pPr ><buSzPts val="900"/><buChar char="＊"/></pPr><r><rPr /><t>검토</t></r></p></txBody>',
    );
    const out = renderText(
      { body, parents: [], styles: [], title: false, baseColor: "#123456" },
      {
        scale: 1,
        face: (name) => name || "Calibri",
        stands: guessStands,
        color: () => null,
        fillColor: () => null,
        link: () => null,
        shadow: () => "",
      },
    );
    return /class="bu" style="[^"]*font-size:12px/.test(out);
  })();
  expect(matches).toBe(true);
});

test("글자 안의 줄바꿈을 HTML 줄바꿈으로 옮겨 여러 줄짜리 문구가 합쳐지지 않게 한다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml("<txBody><p><pPr ></pPr><r><rPr /><t>분기&#13;&#10;매출&#10;변동 &amp; 재고</t></r></p></txBody>");
    const out = renderText(
      { body, parents: [], styles: [], title: false, baseColor: "#123456" },
      {
        scale: 1,
        face: (name) => name || "Calibri",
        stands: guessStands,
        color: () => null,
        fillColor: () => null,
        link: () => null,
        shadow: () => "",
      },
    );
    return out.includes("분기<br>매출<br>변동 &amp; 재고");
  })();
  expect(matches).toBe(true);
});

test("잘못된 문단 수준을 지원 범위로 제한해 번호 목록 변환 중 배열 길이 예외를 막는다", async () => {
  const matches = await (async () => {
    const { renderText } = await import("../../src/read/text.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const { guessStands } = await import("../../src/habits.ts");
    const body = parseXml('<txBody><p><pPr lvl="1.5"><buAutoNum type="arabicPeriod"/></pPr><r><rPr /><t>검토</t></r></p></txBody>');
    try {
      const out = renderText(
        { body, parents: [], styles: [], title: false, baseColor: "#123456" },
        {
          scale: 1,
          face: (name) => name || "Calibri",
          stands: guessStands,
          color: () => null,
          fillColor: () => null,
          link: () => null,
          shadow: () => "",
        },
      );
      return out.includes(">1.&nbsp;");
    } catch {
      return false;
    }
  })();
  expect(matches).toBe(true);
});

test("바이트 순서 표식이 있는 UTF-16BE 파트를 읽어 제목과 한국어 문구 손실을 막는다", async () => {
  const matches = await (async () => {
    const { zip } = await import("../../src/zip.ts");
    const { Package } = await import("../../src/read/package.ts");
    const input = Buffer.from("\ufeff<t>연간 결산 📈</t>", "utf16le");
    const pkg = new Package(zip({ "a.xml": input, "b.xml": Buffer.from(input).swap16() }));
    return pkg.xml("a.xml")?.text === "연간 결산 📈" && pkg.xml("b.xml")?.text === "연간 결산 📈";
  })();
  expect(matches).toBe(true);
});

test("퍼센트 인코딩된 내부 파일명이 압축 안에 그대로 있으면 실제 경로를 먼저 사용한다", async () => {
  const matches = await (async () => {
    const { zip } = await import("../../src/zip.ts");
    const { Package } = await import("../../src/read/package.ts");
    const rels =
      '<Relationships><Relationship Id="i" Type="r/image" Target="../media/team%20chart.png"/><Relationship Id="j" Type="r/image" Target="../media/team%20photo.png"/></Relationships>';
    const pkg = new Package(zip({ "ppt/slides/_rels/s.xml.rels": rels, "ppt/media/team%20chart.png": "chart", "ppt/media/team photo.png": "photo" }));
    const links = pkg.links("ppt/slides/s.xml");
    return pkg.bytes(links.get("i")!.path)?.toString() === "chart" && pkg.bytes(links.get("j")!.path)?.toString() === "photo";
  })();
  expect(matches).toBe(true);
});

test("1904년 기준 날짜를 쓰는 차트는 1,462일 차이를 반영해 가로축 연도를 맞춘다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const root = parseXml(
      '<chartSpace><date1904 val="1"/><chart><plotArea><barChart><barDir val="col"/><ser><cat><numLit><formatCode>yyyy-mm-dd</formatCode><ptCount val="2"/><pt idx="0"><v>0</v></pt><pt idx="1"><v>60</v></pt></numLit></cat><val><numLit><ptCount val="2"/><pt idx="0"><v>1</v></pt><pt idx="1"><v>2</v></pt></numLit></val></ser></barChart><valAx/></plotArea></chart></chartSpace>',
    );
    const result = readChart(
      root,
      1,
      () => null,
      () => "#245678",
    );
    return result.rows.categories.join(",") === "1904.1.1,1904.3.1";
  })();
  expect(matches).toBe(true);
});

test("엑셀 1900년 윤일 호환 규칙을 적용해 1월과 2월의 날짜를 하루 앞당겨 표시하는 오류를 바로잡는다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const root = parseXml(
      '<chartSpace><chart><plotArea><barChart><barDir val="col"/><ser><cat><numLit><formatCode>yyyy-mm-dd</formatCode><ptCount val="4"/><pt idx="0"><v>1</v></pt><pt idx="1"><v>59</v></pt><pt idx="2"><v>60</v></pt><pt idx="3"><v>61</v></pt></numLit></cat><val><numLit><ptCount val="4"/><pt idx="0"><v>1</v></pt><pt idx="1"><v>2</v></pt><pt idx="2"><v>3</v></pt><pt idx="3"><v>4</v></pt></numLit></val></ser></barChart><valAx/></plotArea></chart></chartSpace>',
    );
    const result = readChart(
      root,
      1,
      () => null,
      () => "#245678",
    );
    return result.rows.categories.join(",") === "1900.1.1,1900.2.28,1900.2.29,1900.3.1";
  })();
  expect(matches).toBe(true);
});

test("계열 숫자 서식을 값 캐시에서 찾아 범주 날짜 서식이 수치 표기로 넘어가지 않게 한다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const root = parseXml(
      '<chartSpace><chart><plotArea><barChart><barDir val="col"/><ser><cat><numLit><formatCode>yyyy-mm-dd</formatCode><ptCount val="2"/><pt idx="0"><v>44927</v></pt><pt idx="1"><v>45292</v></pt></numLit></cat><val><numLit><formatCode>0.0%</formatCode><ptCount val="2"/><pt idx="0"><v>0.23</v></pt><pt idx="1"><v>0.47</v></pt></numLit></val></ser></barChart><valAx/></plotArea></chart></chartSpace>',
    );
    const result = readChart(
      root,
      1,
      () => null,
      () => "#245678",
    );
    return result.spec?.format === "0.0%" && result.rows.categories.join(",") === "2023.1.1,2024.1.1";
  })();
  expect(matches).toBe(true);
});

test("먼저 읽은 계열에 범주가 없으면 뒤에서 읽은 실제 범주명이 임시 번호보다 우선하도록 한다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const root = parseXml(
      '<chartSpace><chart><plotArea><barChart><barDir val="col"/><ser><val><numLit><ptCount val="2"/><pt idx="0"><v>3</v></pt><pt idx="1"><v>6</v></pt></numLit></val></ser><ser><cat><strLit><ptCount val="2"/><pt idx="0"><v>1분기</v></pt><pt idx="1"><v>2분기</v></pt></strLit></cat><val><numLit><ptCount val="2"/><pt idx="0"><v>5</v></pt><pt idx="1"><v>8</v></pt></numLit></val></ser></barChart><valAx/></plotArea></chart></chartSpace>',
    );
    const result = readChart(
      root,
      1,
      () => null,
      () => "#245678",
    );
    return result.spec?.categories?.join(",") === "1분기,2분기" && result.rows.categories[0] === "1분기";
  })();
  expect(matches).toBe(true);
});

test("차트 숫자 캐시의 공백을 결측치로 읽어 실측한 0과 구분한다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const root = parseXml(
      '<chartSpace><chart><plotArea><barChart><barDir val="col"/><ser><val><numLit><ptCount val="3"/><pt idx="0"><v>   </v></pt><pt idx="1"><v>0</v></pt><pt idx="2"><v> -3.25 </v></pt></numLit></val></ser></barChart><valAx/></plotArea></chart></chartSpace>',
    );
    const result = readChart(
      root,
      1,
      () => null,
      () => "#245678",
    );
    return JSON.stringify(result.rows.series[0].values) === "[null,0,-3.25]";
  })();
  expect(matches).toBe(true);
});

test("값을 생략한 차트 불리언 요소를 기본 참으로 해석해 숨긴 축과 표시한 숫자를 보존한다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const root = parseXml(
      '<chartSpace><chart><plotArea><lineChart><ser><val><numLit><ptCount val="2"/><pt idx="0"><v>3</v></pt><pt idx="1"><v>8</v></pt></numLit></val></ser><dLbls><showVal/></dLbls><marker/></lineChart><catAx><delete/></catAx><valAx><delete/></valAx></plotArea></chart></chartSpace>',
    );
    const result = readChart(
      root,
      1,
      () => null,
      () => "#245678",
    );
    return result.spec?.axis?.hide === true && result.spec.xAxis?.hide === true && result.spec.labels === true && (result.spec.dot ?? 0) > 0;
  })();
  expect(matches).toBe(true);
});

test("분산형 차트 가로축 숨김을 세로축과 분리해 범위는 유지하고 눈금 노출만 막는다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const source =
      '<chartSpace><chart><plotArea><scatterChart><ser><xVal><numLit><ptCount val="2"/><pt idx="0"><v>3</v></pt><pt idx="1"><v>4</v></pt></numLit></xVal><yVal><numLit><ptCount val="2"/><pt idx="0"><v>6</v></pt><pt idx="1"><v>7</v></pt></numLit></yVal></ser></scatterChart><valAx><scaling><min val="2"/></scaling><delete val="1"/><axPos val="b"/></valAx><valAx><axPos val="l"/></valAx></plotArea></chart></chartSpace>';
    const result = readChart(
      parseXml(source),
      1,
      () => null,
      () => "#245678",
    );
    const ticks = readChart(
      parseXml(source.replace('<delete val="1"/>', '<tickLblPos val="none"/><spPr><ln><noFill/></ln></spPr>')),
      1,
      () => null,
      () => "#245678",
    );
    return (
      ticks.spec?.xAxis?.hide === true &&
      ticks.spec.xAxis.line === false &&
      result.spec?.xAxis?.hide === true &&
      result.spec.xAxis.min === 2 &&
      !result.spec.axis?.hide
    );
  })();
  expect(matches).toBe(true);
});

test("가로 막대의 마지막 유효값에 붙인 라벨은 뒤쪽 결측치를 포함해 뒤집은 실제 값의 위치로 보낸다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const root = parseXml(
      '<chartSpace><chart><plotArea><barChart><barDir val="bar"/><ser><val><numLit><ptCount val="3"/><pt idx="0"><v>1</v></pt><pt idx="1"><v>3</v></pt></numLit></val><dLbls><dLbl><idx val="1"/><showVal val="1"/></dLbl></dLbls></ser></barChart><valAx/></plotArea></chart></chartSpace>',
    );
    const result = readChart(
      root,
      1,
      () => null,
      () => "#245678",
    );
    return JSON.stringify(result.spec?.labels) === "[1]" && result.spec?.series[0].values[1] === 3;
  })();
  expect(matches).toBe(true);
});

test("원형 차트의 전체 레이블 설정에서 개별적으로 숨긴 조각은 다시 열어도 숨긴다", async () => {
  const matches = await (async () => {
    const { readChart } = await import("../../src/read/chart.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const spec = (deleted: number) =>
      readChart(
        parseXml(`<chartSpace><chart><plotArea><pieChart><ser>
  <val><numLit><ptCount val="4"/><pt idx="0"><v>11</v></pt><pt idx="1"><v>23</v></pt><pt idx="2"><v>12</v></pt><pt idx="3"><v>7</v></pt></numLit></val>
  <dLbls><dLbl><idx val="2"/><delete val="${deleted}"/></dLbl><showPercent val="1"/></dLbls>
</ser></pieChart></plotArea></chart></chartSpace>`),
        1,
        () => null,
        () => "#245678",
      ).spec;
    return JSON.stringify(spec(1)?.labels) === "[0,1,3]" && spec(0)?.labels === true;
  })();
  expect(matches).toBe(true);
});
