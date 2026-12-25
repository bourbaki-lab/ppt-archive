import { expect, test } from "bun:test";

test("UTF-16 BE 서명이 있는 한글 TSV를 바이트 순서에 맞게 읽는다", async () => {
  const matches = await (async () => {
    const { readFile } = await import("../../src/material/index.ts");
    const bytes = Buffer.from("\ufeff항목\t수량\n예약\t403", "utf16le").swap16();
    const read = await readFile({ name: "수량.tsv", bytes }, null as never);
    return read.text === "항목\t수량\n예약\t403";
  })();
  expect(matches).toBe(true);
});

test("공백 없는 긴 본문도 잘림 안내를 포함해 글자 수 한도를 지킨다", async () => {
  const matches = await (async () => {
    const { bounded, ROOM } = await import("../../src/material/html.ts");
    const { text, missed } = bounded("가".repeat(ROOM + 1));
    return text.length <= ROOM && text.startsWith("가".repeat(ROOM - 100)) && text.includes("끊었습니다") && missed.length > 0;
  })();
  expect(matches).toBe(true);
});

test("끊어 읽는 첫 블록의 경계에서 이모지 한 글자가 둘로 갈라지지 않게 한다", async () => {
  const matches = await (async () => {
    const { shorten } = await import("../../src/material/html.ts");
    const { text } = shorten(["가".repeat(9) + "😀문장"], 10, () => "생략");
    return text.startsWith("가".repeat(9)) && !/[\ud800-\udfff]/u.test(text);
  })();
  expect(matches).toBe(true);
});

test("병합 셀에 적힌 십억원 단위 금액은 중복 합산되지 않도록 한 번만 적는다", async () => {
  const matches = await (async () => {
    const { merged } = await import("../../src/material/html.ts");
    const amount = { cell: 3, text: "25십억원" };
    const text = merged([
      [
        { cell: 1, text: "상반기" },
        { cell: 2, text: "하반기" },
        { cell: 4, text: "항목" },
      ],
      [amount, amount, { cell: 5, text: "매출" }],
    ]);
    return text.includes("| 25십억원 | 〃 | 매출 |");
  })();
  expect(matches).toBe(true);
});

test("한국어 퍼센트 표기는 백분율 값으로 처리해 수량처럼 합계에 더하지 않는다", async () => {
  const matches = await (async () => {
    const { cellOf } = await import("../../src/material/table.ts");
    const cell = cellOf("12.5퍼센트");
    return cell.as === "percent" && cell.n === 0.125 && cell.text === "12.5퍼센트" && cellOf("12.5개").n === 12.5;
  })();
  expect(matches).toBe(true);
});

test("전각 퍼센트 부호가 붙은 셀도 원문을 유지하며 백분율로 읽는다", async () => {
  const matches = await (async () => {
    const { cellOf } = await import("../../src/material/table.ts");
    const a = cellOf("12.5％");
    return a.as === "percent" && a.n === 0.125 && a.text === "12.5％";
  })();
  expect(matches).toBe(true);
});

test("대소문자가 섞인 Word 목차 필드도 본문 중복에서 제외한다", async () => {
  const matches = await (async () => {
    const { readDocx } = await import("../../src/material/docx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "word/document.xml":
        '<w:document><w:body><w:p><w:fldSimple w:instr=" toc "><w:r><w:t>중복1</w:t></w:r></w:fldSimple></w:p><w:p><w:r><w:fldChar w:fldCharType="begin"/><w:instrText>ToC</w:instrText><w:fldChar w:fldCharType="separate"/><w:t>중복2</w:t><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>실제 제목</w:t></w:r></w:p></w:body></w:document>',
    });
    const { text, missed } = await readDocx(bytes, null as never);
    return text === "실제 제목";
  })();
  expect(matches).toBe(true);
});

test("Word의 숨김 서식 안에 있는 글상자가 별도 본문으로 다시 나타나지 않게 한다", async () => {
  const matches = await (async () => {
    const { readDocx } = await import("../../src/material/docx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "word/document.xml":
        "<w:document><w:body><w:p><w:r><w:rPr><w:vanish/></w:rPr><w:pict><v:shape><v:textbox><w:txbxContent><w:p><w:r><w:t>숨긴 설명</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r><w:r><w:t>공개 본문</w:t></w:r></w:p></w:body></w:document>",
    });
    const { text, missed } = await readDocx(bytes, null as never);
    return text === "공개 본문" && missed.some((m) => m.includes("숨긴"));
  })();
  expect(matches).toBe(true);
});

test("Word 수식에서 명시적으로 숨긴 근호 차수는 표시하지 않는다", async () => {
  const matches = await (async () => {
    const { readDocx } = await import("../../src/material/docx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "word/document.xml":
        '<w:document><w:body><w:p><m:oMath><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg><m:r><m:t>2</m:t></m:r></m:deg><m:e><m:r><m:t>x</m:t></m:r></m:e></m:rad></m:oMath></w:p></w:body></w:document>',
    });
    const { text, missed } = await readDocx(bytes, null as never);
    return text === "√x";
  })();
  expect(matches).toBe(true);
});

test("Word 합 기호에서 숨긴 위아래 첨자를 실제 식의 범위로 잘못 옮기지 않는다", async () => {
  const matches = await (async () => {
    const { readDocx } = await import("../../src/material/docx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "word/document.xml":
        '<w:document><w:body><w:p><m:oMath><m:nary><m:naryPr><m:chr m:val="∑"/><m:subHide m:val="1"/><m:supHide m:val="0"/></m:naryPr><m:sub><m:r><m:t>1</m:t></m:r></m:sub><m:sup><m:r><m:t>n</m:t></m:r></m:sup><m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary></m:oMath></w:p></w:body></w:document>',
    });
    const { text, missed } = await readDocx(bytes, null as never);
    return text === "∑^n x";
  })();
  expect(matches).toBe(true);
});

test("분산형 차트의 비어 있는 좌표는 실측 0과 구별한다", async () => {
  const matches = await (async () => {
    const { chartOf } = await import("../../src/material/xlsx.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const result = chartOf(
      parseXml(
        '<chartSpace><chart><plotArea><scatterChart><ser><xVal><numLit><pt idx="0"><v/></pt><pt idx="1"><v>0</v></pt></numLit></xVal><yVal><numLit><pt idx="0"><v>14</v></pt><pt idx="1"><v>24</v></pt></numLit></yVal></ser></scatterChart></plotArea></chart></chartSpace>',
      ),
    );
    return result.table?.body[0]?.[1]?.as === "blank" && result.table?.body[1]?.[1]?.n === 0;
  })();
  expect(matches).toBe(true);
});

test("Word 차트의 날짜·시각 계열은 엑셀 일련번호 대신 표시 형식에 맞춰 읽는다", async () => {
  const matches = await (async () => {
    const { chartOf } = await import("../../src/material/xlsx.ts");
    const { parseXml } = await import("../../src/read/xml.ts");
    const result = chartOf(
      parseXml(
        '<chartSpace><chart><plotArea><lineChart><ser><val><numLit><formatCode>yyyy-mm-dd</formatCode><pt idx="0"><v>45569</v></pt></numLit></val></ser><ser><val><numLit><formatCode>hh:mm</formatCode><pt idx="0"><v>0.5</v></pt></numLit></val></ser></lineChart></plotArea></chart></chartSpace>',
      ),
    );
    return (
      result.table?.body[0]?.[1]?.n === 20000 &&
      result.table.body[0][1].shape?.text(20000) === "2024-10-04" &&
      result.table.body[0][2].shape?.text(0.5) === "12:00"
    );
  })();
  expect(matches).toBe(true);
});

test("엑셀에서 너비와 높이를 소수 형식의 0으로 기록한 숨김 열과 행을 제외한다", async () => {
  const matches = await (async () => {
    const { readXlsx } = await import("../../src/material/xlsx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="표" r:id="s"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="s" Type="worksheet" Target="sheet.xml"/></Relationships>',
      "xl/sheet.xml":
        '<worksheet><cols><col min="2" max="2" width="0.0"/></cols><sheetData><row r="1"><c r="A1" t="str"><v>공개</v></c><c r="B1" t="str"><v>내부자료열</v></c></row><row r="2" ht="0.00"><c r="A2" t="str"><v>내부자료행</v></c></row></sheetData></worksheet>',
    });
    const { text, missed } = await readXlsx(bytes, null as never);
    return text.includes("공개") && !text.includes("내부자료열") && !text.includes("내부자료행") && missed.some((m) => m.includes("행 1개와 열 1개"));
  })();
  expect(matches).toBe(true);
});

test("엑셀의 빈 캐시가 공백만 담을 때 수식 값을 0으로 꾸미지 않는다", async () => {
  const matches = await (async () => {
    const { readXlsx } = await import("../../src/material/xlsx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="표" r:id="s"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="s" Type="worksheet" Target="sheet.xml"/></Relationships>',
      "xl/sheet.xml": '<worksheet><sheetData><row><c t="str"><v>상태</v></c><c><f>SUM(A2:A4)</f><v>   </v></c></row></sheetData></worksheet>',
    });
    const { text, missed } = await readXlsx(bytes, null as never);
    return text.includes("(계산 값 없음)") && missed.some((m) => m.includes("수식 1칸"));
  })();
  expect(matches).toBe(true);
});

test("엑셀 셀 속성의 등호 주변에 공백이 있어도 데이터 유형과 열 위치를 인식한다", async () => {
  const matches = await (async () => {
    const { readXlsx } = await import("../../src/material/xlsx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="표" r:id="s"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="s" Type="worksheet" Target="sheet.xml"/></Relationships>',
      "xl/sheet.xml":
        '<worksheet><sheetData><row><c r = "A1" t = "inlineStr"><is><t>방문자</t></is></c><c r = "B1" t = "b"><v>1</v></c></row></sheetData></worksheet>',
    });
    const { text, missed } = await readXlsx(bytes, null as never);
    return text.includes("방문자") && text.includes("TRUE");
  })();
  expect(matches).toBe(true);
});

test("엑셀에서 행 속성 등호 주변 공백으로 숨긴 자료가 드러나지 않게 한다", async () => {
  const matches = await (async () => {
    const { readXlsx } = await import("../../src/material/xlsx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="표" r:id="s"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="s" Type="worksheet" Target="sheet.xml"/></Relationships>',
      "xl/sheet.xml":
        '<worksheet><sheetData><row r = "1"><c t="str"><v>보이는 자료</v></c></row><row r = "2" hidden = "true"><c t="str"><v>내부용</v></c></row></sheetData></worksheet>',
    });
    const { text, missed } = await readXlsx(bytes, null as never);
    return text.includes("보이는 자료") && !text.includes("내부용") && missed.some((m) => m.includes("행 1개"));
  })();
  expect(matches).toBe(true);
});

test("엑셀 ISO 날짜 셀이 달력에 없는 날이면 다음 달 날짜로 바꾸지 않고 원문을 남긴다", async () => {
  const matches = await (async () => {
    const { readXlsx } = await import("../../src/material/xlsx.ts");
    const { zip } = await import("../../src/zip.ts");
    const bytes = zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="표" r:id="s"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="s" Type="worksheet" Target="sheet.xml"/></Relationships>',
      "xl/sheet.xml": '<worksheet><sheetData><row><c t="d"><v>2024-02-30</v></c><c t="d"><v>2024-02-29</v></c></row></sheetData></worksheet>',
    });
    const { text, missed } = await readXlsx(bytes, null as never);
    return text.includes("2024-02-30") && !text.includes("2024-03-01") && text.includes("2024-02-29");
  })();
  expect(matches).toBe(true);
});
