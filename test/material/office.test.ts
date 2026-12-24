import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { readDocx } from "../../src/material/docx.ts";
import { cellOf, markdownTable, PAGE, tableText, toTable, unpaged, type Cell } from "../../src/material/table.ts";
import { Unreadable, type Read, type Reader } from "../../src/material/types.ts";
import { readXlsx, shapeOf } from "../../src/material/xlsx.ts";
import { unzip, zip } from "../../src/zip.ts";
import { cafeSales, drawing, excelFile, item, nightBusReport, para, png, RIDERS, run, serial, styled, wordFile, wordTable, type SheetIn } from "./make-office.ts";

const word = (bytes: Buffer) => readDocx(bytes, null as never);
const excel = (bytes: Buffer) => readXlsx(bytes, null as never);
const won = (n: number) => n.toLocaleString("en-US");
const body = async (inside: string, o?: Parameters<typeof wordFile>[1]) => (await word(wordFile(inside, { bare: true, ...o }))).text;
const sheet = async (rows: SheetIn["rows"], more: Partial<SheetIn> = {}, o?: Parameters<typeof excelFile>[1]) => excel(excelFile([{ name: "표", rows, ...more }], o));
/** What the person would be told. */
async function refusal(read: Reader, bytes: Buffer): Promise<string> {
  const e = await read(bytes, null as never).then(() => null, (e: unknown) => e);
  expect(e).toBeInstanceOf(Unreadable);
  const said = (e as Error).message;
  expect(said).toMatch(/올려 주세요\.$/);
  return said;
}
/** Takes a finished file apart, changes it and packs it again. */
function changed(bytes: Buffer, change: (parts: Record<string, string | Buffer>) => void): Buffer {
  const parts: Record<string, string | Buffer> = Object.fromEntries(unzip(bytes));
  change(parts);
  return zip(parts);
}

describe("심야버스 보고서(워드)", () => {
  let read: Read;
  test("쪽수, 제목, 번호가 붙은 제목", async () => {
    read = await word(nightBusReport());
    expect(read.size).toBe("4쪽");
    expect(read.text.split("\n").filter((l) => l.startsWith("#"))).toEqual(["# 새벽시 심야버스 시범 운행 결과", "# 1. 한눈에 보기", "# 2. 왜 시작했나", "# 3. 어떻게 운행했나", "# 4. 누가 얼마나 탔나", "## 4.1 노선별 승객", "## 4.2 시간대와 까닭", "# 5. 계획과 실제", "# 6. 앞으로 할 일"]);
    expect(read.missed).toEqual([]);
    expect(read.scans).toEqual([]);
  });
  test("표의 숫자가 모두 그대로 있고 합계가 맞다", () => {
    for (const [m, a, b, c] of RIDERS) expect(read.text).toContain(`| ${m} | ${won(a)} | ${won(b)} | ${won(c)} | ${won(a + b + c)} |`);
    expect(read.text).toContain("| 합계 | 58,870 | 39,650 | 24,310 | 122,830 |");
    expect(58870 + 39650 + 24310).toBe(122830);
  });
  test("세로로 합친 칸의 말은 줄마다 되풀이된다", () => {
    expect(read.text).toContain("| 운행 | 정시 도착률 | 90.0% | 87.4% |");
    expect(read.text).toContain("| 돈 | 운임 수입 | 2억 원 | 2억 2,109만 원 |");
  });
  test("글에 적힌 셈이 표와 맞는다", () => {
    const said = (n: number, digits = 1) => expect(read.text).toContain(`${n.toFixed(digits)}%`);
    said((23870 / 16810 - 1) * 100);
    said((7940 / 5130 - 1) * 100);
    said((58870 / 122830) * 100);
    said((4318 / 4392) * 100);
    said((1024 / 1240) * 100);
    said((22109 / 61700) * 100);
    expect(Math.round(122830 / 183)).toBe(671);
    expect(Math.round(617_000_000 / 122830)).toBe(5023);
    expect(4392).toBe(183 * 24);
    expect(4392 - 4318).toBe(74);
    expect(29 + 18 + 9 + 7).toBe(63);
    expect(new Set(read.text.match(/\d[\d,.]*\d|\d/g)).size).toBeGreaterThan(80);
  });
  test("목록 번호와 가지 번호", () => {
    expect(read.text).toContain("1) N1의 배차 간격을 30분에서 20분으로 줄인다.\n  가. 버스 2대와 운전원 5명을 더 둔다.\n  나. 한 해에 1억 8,600만 원이 더 든다.\n2) N3 노선을");
    expect(read.text).toContain("- 하루 600명 이상이 타는지 확인한다.");
  });
  test("각주는 단 곳 바로 뒤에 온다", () => {
    expect(read.text).toContain("하루 평균은 671명이다.[각주 1] 4월에 16,810명이던");
    expect(read.text).toContain("42.0% 늘었다.\n\n[각주 1] 승객 수는 교통카드 기록을 센 것이다. 현금으로 탄 승객 1.2%는 들어 있지 않다.\n\n운행비는");
  });
  test("그림과 그 설명", () => {
    expect(read.pictures).toHaveLength(1);
    const [p] = read.pictures;
    expect([p.ext, p.w, p.h]).toEqual(["png", 720, 400]);
    expect(p.about).toBe("「3. 어떻게 운행했나」 부분. 그림 1. 중앙역 정류장에 선 N1 버스(그린 그림). 밤 정류장에 불을 켜고 서 있는 파란 심야버스");
    expect(read.text).toContain("[그림: 밤 정류장에 불을 켜고 서 있는 파란 심야버스]");
  });
  test("머리글과 바닥글은 처음과 끝에 한 번씩, 쪽 번호 없이 나오고, 만들 때마다 같은 파일이 나온다", () => {
    expect(read.text).toStartWith("[머리글]\n머리글: 가상 자료\n\n# 새벽시");
    expect(read.text).toEndWith("다를 수 있다.\n\n[바닥글]\n바닥글");
    expect(nightBusReport().equals(nightBusReport())).toBe(true);
  });
});

describe("카페 매출(엑셀)", () => {
  // Read again from the file with nothing of the reader: the sums have to agree with these.
  const parts = unzip(cafeSales());
  const strings = [...parts.get("xl/sharedStrings.xml")!.toString().matchAll(/<si><t>([^<]*)<\/t><\/si>/g)].map((m) => m[1]);
  const lines = [...parts.get("xl/worksheets/sheet1.xml")!.toString().matchAll(/<row r="(\d+)">(.*?)<\/row>/g)].slice(1).map((m) => {
    const v = [...m[2].matchAll(/<v>([^<]*)<\/v>/g)].map((x) => +x[1]);
    return { month: new Date(Date.UTC(1899, 11, 30) + v[0] * 864e5).getUTCMonth() + 1, branch: strings[v[1]], menu: strings[v[2]], cups: v[3], price: v[4], sales: v[5] };
  });
  const sum = (list: typeof lines, key: "cups" | "price" | "sales") => list.reduce((n, l) => n + l[key], 0);
  const per = (key: "branch" | "menu" | "month") => [...new Set(lines.map((l) => l[key]))].map((k) => ({ k, of: lines.filter((l) => l[key] === k) }));
  const share = (a: number, b: number) => `${((a / b) * 100).toFixed(1)}%`;
  let read: Read;

  test("파일 자체가 앞뒤가 맞는다", async () => {
    expect(lines).toHaveLength(2500);
    expect(lines.every((l) => l.cups * l.price === l.sales)).toBe(true);
    expect(per("month")).toHaveLength(12);
    expect(cafeSales().equals(cafeSales())).toBe(true);
    read = await excel(cafeSales());
    expect(read.size).toBe("시트 3개");
    expect(read.missed).toEqual(["내용이 많아 '매출 내역' 시트는 줄여서 옮겼습니다. 긴 표는 앞뒤 몇 줄과 모든 줄을 셈한 값만 들어 있습니다. 가운데 줄이 필요하면 그 부분만 따로 저장해 올려 주세요."]);
    expect(read.text.length).toBeLessThan(8000);
  });
  test("긴 표는 줄인 것을 말하고 처음과 끝을 보여 준다", () => {
    expect(read.text).toContain("모두 2,500줄인 긴 표입니다. 여기에는 앞 10줄과 뒤 5줄만 옮겼습니다.");
    expect(read.text).toContain("(가운데 2,485줄 줄임)");
    expect(read.text).toContain("옮기지 않은 줄까지 2,500줄을 모두 셈한 것입니다");
    expect(read.text.match(/^\| 2025-\d\d-\d\d \|/gm)).toHaveLength(15);
    const last = lines.at(-1)!;
    expect(read.text).toContain(`| 2025-12-31 | ${last.branch} | ${last.menu} | ${last.cups} | ${won(last.price)}원 | ${won(last.sales)}원 |`);
  });
  test("열마다 합계, 평균, 가장 큰 값과 작은 값", () => {
    const [cups, sales] = [sum(lines, "cups"), sum(lines, "sales")];
    expect(read.text).toContain(`| 매출 | 2,500 | ${won(sales)}원 | ${won(Math.round(sales / 2500))}원 |`);
    expect(read.text).toContain(`| 판매 잔 수 | 2,500 | ${won(cups)} | ${+(cups / 2500).toFixed(2)} |`);
    expect(read.text).toContain(`| 단가 | 2,500 | 내지 않음 | ${won(Math.round(sum(lines, "price") / 2500))}원 |`);
    const most = lines.reduce((a, b) => (b.sales > a.sales ? b : a));
    expect(read.text).toMatch(new RegExp(`${won(most.sales)}원 \\(2025-\\d\\d-\\d\\d, ${most.branch}, ${most.menu}\\)`));
  });
  test("달마다, 지점마다, 분류마다 셈이 맞다", () => {
    const [allCups, all] = [sum(lines, "cups"), sum(lines, "sales")];
    for (const key of ["month", "branch", "menu"] as const)
      for (const { k, of } of per(key)) {
        const [cups, sales] = [sum(of, "cups"), sum(of, "sales")];
        const name = key === "month" ? `2025년 ${k}월` : k;
        expect(read.text).toContain(`| ${name} | ${won(of.length)} | ${won(cups)} (${share(cups, allCups)}) | ${+(cups / of.length).toFixed(2)} | ${won(Math.round(sum(of, "price") / of.length))}원 | ${won(sales)}원 (${share(sales, all)}) | ${won(Math.round(sales / of.length))}원 |`);
      }
    const order = per("branch").sort((a, b) => sum(b.of, "sales") - sum(a.of, "sales")).map((g) => g.k);
    const at = order.map((k) => read.text.indexOf(`| ${k} | ${won(per("branch").find((g) => g.k === k)!.of.length)} |`));
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
  test("달과 지점을 겹친 표", () => {
    const head = read.text.match(/월·지점별 매출 합계\n\n\| 월 \| (.*) \|/)![1].split(" | ");
    for (const { k, of } of per("month")) expect(read.text).toContain(`| 2025년 ${k}월 | ${head.map((b) => `${won(sum(of.filter((l) => l.branch === b), "sales"))}원`).join(" | ")} |`);
  });
  test("요약 시트의 수식 값이 첫 시트의 셈과 같다", () => {
    const all = sum(lines, "sales");
    for (const { k, of } of per("branch")) expect(read.text).toContain(`| ${k} | ${won(sum(of, "cups"))} | ${won(sum(of, "sales"))}원 | ${share(sum(of, "sales"), all)} |`);
    expect(read.text).toContain(`| 합계 | ${won(sum(lines, "cups"))} | ${won(all)}원 | 100.0% |`);
    expect(read.text).toContain("[시트: 요약]\n\n2025년 지점별 매출(가상 자료)\n\n| 지점 | 판매 잔 수 | 매출 | 비중 |");
  });
  test("설문의 비율은 백분율로", () => {
    expect(read.text).toContain("| 기다리는 시간이 길었다 | 23.6% | 41.8% | 30.5% |");
    expect(read.text).toContain("| 응답한 사람 수 | 420 | 385 | 512 |");
  });
});

describe("숫자 서식", () => {
  const cases: [string, number, string][] = [
    ["General", 0.1 + 0.2, "0.3"], ["General", 1234.5, "1234.5"], ["#,##0", 1234567, "1,234,567"], ["#,##0", 1234.56, "1,234.56"], ["0.0%", 0.123, "12.3%"], ["0%", 0.1234, "12.34%"], ["0%", 1 / 3, "33%"],
    ["0.00", 2 / 3, "0.67"], ['#,##0"원"', 4500, "4,500원"], ["₩#,##0", 4500, "₩4,500"], ["₩#,##0;[Red]-₩#,##0", -4500, "-₩4,500"], ["#,##0;(#,##0)", -1200, "-1,200"], ["#,##0;△#,##0", -1200, "-1,200"], ["#,##0;▲#,##0", 1200, "1,200"],
    ['_-"₩"* #,##0_-;-"₩"* #,##0_-;_-"₩"* "-"_-;_-@_-', 88000, "₩88,000"], ['#,##0,"천원"', 1234000, "1,234천원"], ["00000", 482, "00482"], ["000-0000-0000", 1055501234, "010-5550-1234"],
    ["yyyy-mm-dd", 20000, "2024-10-04"], ['yyyy"년" m"월" d"일"', 20000, "2024년 10월 4일"], ["yyyy/mm/dd (aaa)", 20000, "2024/10/04 (금)"], ["h:mm", 0.5625, "13:30"], ["오전/오후 h:mm", 0.5625, "오후 1:30"], ["[h]:mm", 1.5, "36:00"], ["mm:ss", 0.0024, "03:27"], ["[$-412]AM/PM h:mm", 0.25, "오전 6:00"],
    ["# ?/?", 2.5, "2.5"], ["# ?/?", 0.25, "0.25"], ["# ??/??", 3, "3"], ["# ?/8", -1.125, "-1.125"], ['# ?/?"컵"', 1.5, "1.5컵"], ["?/?", 0.5, "0.5"], ['00"/"00', 1231, "12/31"],
  ];
  for (const [code, n, seen] of cases) test(`${code} → ${seen}`, () => expect(shapeOf(code).text(n)).toBe(seen));

  test("1900년과 1904년에서 세는 날짜", async () => {
    const styles = [{ format: "yyyy-mm-dd" }];
    const at = serial(2026, 3, 5);
    expect((await sheet([["날", "값"], [{ v: at, s: 1 }, 1]], {}, { styles })).text).toContain("| 2026-03-05 | 1 |");
    expect((await sheet([["날", "값"], [{ v: at - 1462, s: 1 }, 1]], {}, { styles, date1904: true })).text).toContain("| 2026-03-05 | 1 |");
    expect((await sheet([["날", "값"], [{ v: 59, s: 1 }, 1], [{ v: 61, s: 1 }, 2]], {}, { styles })).text).toContain("| 1900-02-28 | 1 |\n| 1900-03-01 | 2 |");
  });
});

describe("엑셀의 칸", () => {
  test("참과 거짓, 오류, 수식의 글자, 한자 읽기를 뺀 글자", async () => {
    const strings = ["<si><r><t>東京</t></r><r><rPr><b/></rPr><t> 지점</t></r><rPh sb=\"0\" eb=\"2\"><t>トウキョウ</t></rPh></si>"];
    const read = await sheet([["이름", "값"], [{ v: 0, t: "s" }, true], [{ v: "합친 글", f: "A1&B1" }, { v: "#DIV/0!", t: "e", f: "1/0" }]], {}, { strings });
    expect(read.text).toContain("| 東京 지점 | TRUE |\n| 합친 글 | #DIV/0! |");
  });
  test("위첨자는 앞 숫자에 붙지 않고, 일부만 그은 줄도 남는다", async () => {
    const part = (text: string, look = "") => `<r>${look && `<rPr>${look}</rPr>`}<t xml:space="preserve">${text}</t></r>`;
    const up = (text: string) => part(text, '<vertAlign val="superscript"/>');
    const strings = [part("51,077") + up("1") + up(")"), part("1.5×10") + up("6"), part("1,200m") + up("2"), part("12,000", "<strike/>") + part("9,900"), part("H") + part("2", '<vertAlign val="subscript"/>') + part("O")].map((s) => `<si>${s}</si>`);
    const read = await sheet([["항목", "값"], ...strings.map((_, v) => ["가", { v, t: "s" }])], {}, { strings });
    expect(read.text.match(/(?<=\| 가 \| ).*(?= \|)/g)).toEqual(["51,077^1)", "1.5×10^6", "1,200m^2", "~~12,000~~9,900", "H2O"]);
  });
  test("인쇄할 때 찍히는 머리글과 바닥글은 쪽 번호 없이 한 번만", async () => {
    const after = '<headerFooter differentFirst="1"><oddHeader>&amp;L&amp;"맑은 고딕,보통"&amp;10문서번호 가-12&amp;C&amp;A&amp;R대외비</oddHeader><oddFooter>&amp;C- &amp;P / &amp;N -&amp;R연구&amp;&amp;개발팀 02-555-0142</oddFooter><firstFooter>&amp;C&amp;P</firstFooter></headerFooter>';
    const rows = [["지점", "값"], ["가", 1]];
    const read = await excel(excelFile([{ name: "하나", rows, after }, { name: "둘", rows, after }]));
    const table = "| 지점 | 값 |\n| --- | --- |\n| 가 | 1 |";
    expect(read.text).toBe(`[시트: 하나]\n\n[머리글]\n문서번호 가-12\n대외비\n\n${table}\n\n[바닥글]\n연구&개발팀 02-555-0142\n\n[시트: 둘]\n\n${table}`);
  });
  test("시트에 얹은 확인란과 끼워 넣은 파일은 알린다", async () => {
    const control = (n: number, more = "") => ({ path: `xl/ctrlProps/ctrlProp${n}.xml`, body: `<?xml version="1.0"?><formControlPr xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" objectType="CheckBox" checked="Checked"${more}/>`, type: "application/vnd.ms-excel.controlproperties+xml" });
    const rels = [1, 2].map((n) => ({ id: `rId${n}`, type: "ctrlProp", to: `../ctrlProps/ctrlProp${n}.xml` }));
    const read = await sheet([["항목", "값"], ["가", 1]], { rels: [...rels, { id: "rId3", type: "package", to: "../embeddings/a.docx" }] }, { extra: [control(1), control(2, ' fmlaLink="B9"'), { path: "xl/embeddings/a.docx", body: "글" }] });
    expect(read.missed).toEqual(["'표' 시트에 끼워 넣은 다른 파일 1개는 읽지 못했습니다. 그 파일을 따로 저장해 함께 올려 주세요.", "'표' 시트에 얹은 확인란이나 목록 1개는 무엇이 골라졌는지 읽지 못했습니다."]);
  });
  test("칸 안에 바로 적은 글자", async () => {
    const xml = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>이름</t></is></c><c r="B1" t="inlineStr"><is><t>잔 &amp; 수</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><r><t>가</t></r><r><t>나</t></r></is></c><c r="B2"><v>3</v></c></row></sheetData></worksheet>';
    expect((await excel(excelFile([{ name: "표", xml }]))).text).toBe("[시트: 표]\n\n| 이름 | 잔 & 수 |\n| --- | --- |\n| 가나 | 3 |");
  });
  test("다른 프로그램이 적는 방식: 앞붙은 이름, 자리를 적지 않은 칸, 날짜 글자", async () => {
    const xml = "<?xml version='1.0'?><x:worksheet xmlns:x='http://schemas.openxmlformats.org/spreadsheetml/2006/main'><x:sheetData><x:row><x:c t='inlineStr'><x:is><x:t>날짜</x:t></x:is></x:c><x:c t='inlineStr'><x:is><x:t>값</x:t></x:is></x:c></x:row><x:row><x:c t='d'><x:v>2026-03-05T00:00:00</x:v></x:c><x:c><x:v>1.5E3</x:v></x:c></x:row></x:sheetData></x:worksheet>";
    expect((await excel(excelFile([{ name: "표", xml }]))).text).toBe("[시트: 표]\n\n| 날짜 | 값 |\n| --- | --- |\n| 2026-03-05 | 1500 |");
  });
  test("계산한 값이 없는 수식은 알린다", async () => {
    const read = await sheet([["이름", "값"], ["가", 3], ["나", { f: "B2*2" }], ["다", { f: "B2*3" }]]);
    expect(read.text).toContain("| 나 | (계산 값 없음) |");
    expect(read.missed).toEqual(["수식 2칸에 계산한 값이 들어 있지 않습니다. 엑셀에서 파일을 열어 한 번 저장한 뒤 다시 올려 주세요."]);
  });
  test("숨긴 시트와 행과 열은 빼고 알린다", async () => {
    const rows: SheetIn["rows"] = [["이름", "몰래", "값"], ["가", 777, 1], ["나", 778, 2], ["다", 779, 3]];
    const bytes = changed(excelFile([{ name: "보이는 표", rows, widths: [9, 9, 9] }, { name: "비밀", rows: [["숨김 999"]], state: "hidden" }, { name: "더 비밀", rows: [["숨김 998"]], state: "veryHidden" }]), (parts) => {
      const at = "xl/worksheets/sheet1.xml";
      parts[at] = parts[at].toString().replace('<col min="2" max="2"', '<col min="2" max="2" hidden="1"').replace('<row r="3">', '<row r="3" hidden="1">');
    });
    const read = await excel(bytes);
    expect(read.text).not.toMatch(/77\d|99\d|비밀|\| 나 \|/);
    expect(read.text).toContain("| 이름 | 값 |\n| --- | --- |\n| 가 | 1 |\n| 다 | 3 |");
    expect(read.text).toContain("(이 시트에서 숨긴 행 1개와 열 1개는 옮기지 않았습니다.)");
    expect(read.size).toBe("시트 1개");
    expect(read.missed.join("\n")).toContain("숨긴 시트 2개(비밀, 더 비밀)는 뺐습니다.");
    expect(read.missed.join("\n")).toContain("'보이는 표' 시트에서 숨긴 행 1개와 열 1개는 뺐습니다.");
  });
  test("두 줄짜리 머리글과 합친 칸", async () => {
    const rows: SheetIn["rows"] = [["지점", "상반기", null, "하반기", null], [null, "잔", "매출", "잔", "매출"], ["시청점", 10, 100, 20, 200], [null, 11, 110, 21, 210], ["해변점", 12, 120, 22, 220]];
    const read = await sheet(rows, { merges: ["A1:A2", "B1:C1", "D1:E1", "A3:A4"] });
    expect(read.text).toContain("| 지점 | 상반기 잔 | 상반기 매출 | 하반기 잔 | 하반기 매출 |");
    expect(read.text).toContain("| 시청점 | 10 | 100 | 20 | 200 |\n| 시청점 | 11 | 110 | 21 | 210 |");
  });
  test("한 시트의 여러 표는 따로 적는다", async () => {
    const read = await sheet([["지점", "값", null, "분류", "비율"], ["가", 1, null, "커피", 0.5], ["나", 2, null, "차", 0.5], [], ["월", "비용"], ["1월", 30], ["2월", 40], [], ["※ 모두 가상의 숫자입니다."]]);
    expect(read.text).toBe("[시트: 표]\n\n| 지점 | 값 |\n| --- | --- |\n| 가 | 1 |\n| 나 | 2 |\n\n| 분류 | 비율 |\n| --- | --- |\n| 커피 | 0.5 |\n| 차 | 0.5 |\n\n| 월 | 비용 |\n| --- | --- |\n| 1월 | 30 |\n| 2월 | 40 |\n\n※ 모두 가상의 숫자입니다.");
  });
  test("좁은 빈 열은 표를 나누지 않지만, 같은 이름으로 다시 시작하면 다른 표다", async () => {
    const one = await sheet([["지점", "1월", null, "2월"], ["가", 10, null, 20], ["나", 11, null, 21]]);
    expect(one.text).toContain("| 지점 | 1월 | 2월 |\n| --- | --- | --- |\n| 가 | 10 | 20 |");
    const two = await sheet([["사번", "나이", null, "사번", "지각"], [1001, 31, null, 1003, 2], [1002, 45, null, 1001, 0]]);
    expect(two.text).toContain("| 사번 | 나이 |\n| --- | --- |\n| 1001 | 31 |\n| 1002 | 45 |\n\n| 사번 | 지각 |");
  });
  test("빈 시트만 있으면 글이 없다", async () => {
    const read = await sheet([]);
    expect(read.text).toBe("");
    expect(read.missed).toEqual([]);
  });
});

describe("긴 표의 셈", () => {
  const styles = [{ format: "yyyy-mm-dd" }];
  /** 100 rows over two years, with a subtotal after every 50 and a total. */
  const rows = Array.from({ length: 100 }, (_, i) => ({ day: serial(2024 + Math.floor(i / 50), 1 + (i % 12), 3), id: 1001 + i, team: ["영업", "생산", "연구"][i % 3], cost: 0.1 * (i + 1), rate: 0.01 * (i % 40) }));
  test("합계 줄은 두 번 세지 않고, 번호는 더하지 않고, 소수에 찌꺼기가 없다", async () => {
    const part = (from: number) => rows.slice(from, from + 50).map((r) => [r.day, r.id, r.team, r.cost, r.rate]);
    const total = (name: string, list: typeof rows) => [name, null, null, list.reduce((n, r) => n + r.cost, 0), null];
    const read = await sheet([["날짜", "전표번호", "부서", "비용", "불량률"], ...part(0), total("소계", rows.slice(0, 50)), ...part(50), total("소계", rows.slice(50)), total("총계", rows)], { styles: [1] }, { styles });
    expect(read.text).toContain("표 안에 이미 있는 합계 줄 3개는 두 번 세지 않으려고 셈에서 뺐습니다.");
    expect(read.text).toContain("- 총계 | 505");
    expect(read.text).toContain("| 비용 | 100 | 505 | 5.05 | 0.1 (2024-01-03, 1001, 영업) | 10 (");
    expect(read.text).toContain("'불량률' 열은 더해도 뜻이 없어 합계를 내지 않았습니다.");
    expect(read.text).not.toMatch(/\| 전표번호 \| \d/);
    expect(read.text).not.toMatch(/\d\.\d{7,}/);
    const cents = (list: typeof rows) => list.reduce((n, r) => n + Math.round(r.cost * 10), 0);
    for (const y of [2024, 2025]) expect(read.text).toContain(`| ${y}년 | 50 | ${cents(rows.filter((_, i) => 2024 + Math.floor(i / 50) === y)) / 10} (`);
    for (const team of ["영업", "생산", "연구"]) expect(read.text).toMatch(new RegExp(`\\| ${team} \\| \\d+ \\| ${String(cents(rows.filter((r) => r.team === team)) / 10).replace(".", "\\.")} \\(`));
  });
  test.each([60, 300])("%d줄까지는 모두 옮긴다", async (length) => {
    const list = Array.from({ length }, (_, i) => [`${i}번 가게`, (i * 37) % 101]);
    const read = await sheet([["가게", "손님"], ...list]);
    for (const [name, n] of list) expect(read.text).toContain(`| ${name} | ${n} |`);
    expect(read.text).toMatch(new RegExp(`위 표의 ${length}줄을 모두 셈한 (값|것)입니다\\.`));
    expect(read.text).toContain(`| 손님 | ${length} | ${won(list.reduce((n, r) => n + (r[1] as number), 0))} |`);
    expect(read.missed).toEqual([]);
  });
  test("지운 줄이 그어진 칸은 지운 것으로 적고 셈하지 않는다", async () => {
    const list = Array.from({ length: 20 }, (_, i) => [`${i}번 가게`, i ? 1000 : { v: 77000, s: 1 }]);
    const file = changed(excelFile([{ name: "표", rows: [["가게", "값"], ...list] as never }], { styles: [{ bold: true }] }), (parts) => (parts["xl/styles.xml"] = String(parts["xl/styles.xml"]).replace("<b/>", "<b/><strike/>")));
    const { text } = await excel(file);
    expect(text).toContain("| 0번 가게 | ~~77000~~ |");
    expect(text).toContain("| 값 | 19 | 19,000 |");
  });
  /** The line of sums for the column of values and what is said under it, from the same table in Excel and in Word. */
  const summed = async (values: (string | number)[], name = "값") => {
    const rows: (string | number)[][] = [["지점", name], ...values.map((v, i) => [`${i + 1}호점`, v])];
    const [x, w] = [await sheet(rows), await word(wordFile(wordTable(rows.map((r) => r.map(String)), [2000, 2000]), { bare: true }))];
    return [x, w].map(({ text }) => ({ sums: text.match(new RegExp(`^\\| ${name} \\| (\\d.*) \\|$`, "m"))?.[1].split(" | ").slice(0, 4).join(" ") ?? null, all: /모두 셈한/.test(text), text }));
  };
  const many = (odd: Record<number, string>, count = 14) => Array.from({ length: count }, (_, i) => odd[i] ?? 1000 + i);
  test.each(["(1,500)", "▲1,500", "▼1,500", "△1,500", "1,500-", "–1,500", "(1,500)^1)"])("손으로 적은 빼기 %s", async (typed) => {
    for (const { sums, all } of await summed(many({ 1: typed, 5: typed }), "손익")) expect([sums, all]).toEqual([`14 ${won(14091 - 1001 - 1005 - 3000)} 648.93 -1,500 (모두 2줄)`, true]);
  });
  test("▲와 ▼를 섞어 쓴 열, 뜻이 갈리는 괄호는 더하지 않는다", async () => {
    const arrows = many({}).map((_, i) => `${i % 3 ? "▲" : "▼"}${won(1000 + i)}`);
    const under = many({}).map((v, i) => (i % 2 ? `(${i}00)` : v));
    for (const [values, mark] of [[arrows, "▼, ▲"], [many({ 1: "▲1,500", 2: "▼1,500" }), "▲, ▼"], [many({ 1: "△1,500", 2: "▽1,500" }), "△, ▽"], [arrows.map((a) => a.replace("▼", "▲")), "▲"], [under, "괄호"], [many({ 5: "(2,000)" }), "괄호"], [many({ 5: "▲110" }), "▲"], [many({}).map((v) => `${won(+v)} -`), "-"]] as const)
      for (const { sums, all, text } of await summed([...values])) {
        expect([sums, all]).toEqual([null, false]);
        expect(text).toContain(`'값' 열은 숫자에 붙은 표시(${mark})가 빼는 값이라는 뜻인지 알 수 없어 합계를 내지 않았습니다.`);
      }
  });
  test("읽지 못한 숫자가 있으면 합계를 내지 않고, 글자만 있는 칸은 뺐다고 말한다", async () => {
    for (const { sums, text } of await summed(many({ 3: "약 30만원", 4: "10^6" }))) {
      expect(sums).toBeNull();
      expect(text).toContain("'값' 열은 숫자로 읽지 못한 칸이 2개('약 30만원' 등) 있어 합계를 내지 않았습니다.");
    }
    for (const { sums, all, text } of [...(await summed(many({ 3: "미정" }))), ...(await summed(many({ 3: "미정^2)" })))]) {
      expect([sums, all]).toEqual(["13 13,088 1,007 1,000 (1호점)", false]);
      expect(text).toContain("위 표의 14줄에서 숫자로 적힌 칸만 셈한 값입니다.");
    }
    const long = await sheet([["지점", "값"], ...many({ 77: "약 30만원" }, 340).map((v, i) => [`${i}호점`, v])]);
    expect(long.text).not.toContain("모두 셈한");
  });
  test("단위가 다른 금액은 더하지 않고, 주 표시가 붙은 숫자는 숫자로 센다", async () => {
    for (const { sums } of await summed(many({}).map((_, i) => (i % 2 ? `${i}만원` : "5,000원")))) expect(sums).toBeNull();
    for (const { sums } of await summed(many({ 1: "1,101^1)", 2: "1,002*", 3: "1,003^4" }))) expect(sums).toBe("14 14,191 1,014 1,000 (1호점)");
  });
  test("합계 줄은 빼는 값까지 더해 알아본다", async () => {
    // A total that is right needs no sums below; one that is off is an amount like the others.
    for (const { sums } of await summed([...many({ 1: "(1,500)" }), won(14091 - 2501)])) expect(sums).toBeNull();
    for (const { sums } of await summed([...many({ 1: "(1,500)" }), won(14091 - 2500)], "손익")) expect(sums).toStartWith("15 23,181 ");
  });
  test("뜻이 갈리는 표시는 합계 줄이 맞아떨어질 때 빼는 값으로 읽는다", async () => {
    const list = many({ 1: "(1,500)", 7: "(200)" }, 80);
    const right = list.reduce<number>((n, v) => n + (typeof v === "number" ? v : -Number(v.replace(/\D/g, ""))), 0);
    const plus = list.reduce<number>((n, v) => n + (typeof v === "number" ? v : 0), 0);
    for (const { sums, text } of await summed([...list, right])) expect([sums?.split(" ")[1], text.includes("빼는 값(-)으로 읽고")]).toEqual([won(right), true]);
    for (const { sums } of await summed([...list, plus])) expect(sums).toBeNull();
  });
  test("금액 끝에 그은 줄은 빼는 표시가 아니다", async () => {
    for (const close of [(v: number) => `₩${won(v)}-`, (v: number) => `${won(v)}원-`])
      for (const { sums } of await summed(many({}).map((_, i) => close(1000 + i * i)))) expect(sums?.replace(/[₩원]/g, "")).toBe("14 14,819 1,059 1,000 (1호점)");
    // One amount and a dash on two lines of a cell are not one number.
    for (const { sums } of await summed(many({ 2: "-\n1,002", 3: "1,003\n-" }))) expect(sums).toBeNull();
  });
  test("숫자가 섞인 말 한마디 때문에 합계를 버리지 않고, 무엇을 뺐는지 말한다", async () => {
    for (const { sums, text } of await summed(many({ 3: "취소(3/18)" }))) {
      expect(sums).toBe("13 13,088 1,007 1,000 (1호점)");
      expect(text).toContain("셈에서 뺐습니다: '값' 1칸('취소(3/18)').");
    }
  });
  test("단위가 섞여 더하지 않은 열은 그렇다고 말한다", async () => {
    for (const { sums, text } of await summed(many({ 3: "30만원" }))) {
      expect(sums).toBeNull();
      expect(text).toContain("'값' 열은 단위가 서로 달라(단위 없음, 만원) 합계를 내지 않았습니다.");
    }
    const rate = (v: number | string) => ({ v, s: 1 }) as never;
    const { text } = await excel(excelFile([{ name: "표", rows: [["지점", "달성률", "손님"], ...many({}).map((_, i) => [`${i + 1}호점`, i === 4 ? "84%" : rate(0.8 + i / 100), 70 + i * i] as never)] }], { styles: [{ format: "0%" }] }));
    expect(text).toMatch(/^\| 달성률 \| 14 \| 내지 않음 \| 86\.5% \|/m);
  });
  test("넓이와 주 표시가 붙은 머리는 머리로 남고, 합친 칸은 값마다 한 번만 센다", async () => {
    const floors = Array.from({ length: 13 }, (_, i) => [`${i + 1}층`, won(52000 + i * 100), won(71000 + i * 100)]);
    for (const heads of [["평형", "59m²", "84m²"], ["평형", "59m2", "84m2"], ["나이", "20대*", "30대*"]]) {
      const { text } = await word(wordFile(wordTable([heads, ...floors], [2000, 2000, 2000]), { bare: true }));
      expect(text).toStartWith(`| ${heads.join(" | ")} |\n| ---`);
      expect(text).toContain(`| ${heads[1]} | 13 | 683,800 |`);
    }
    const { text } = await excel(excelFile([{ name: "표", rows: [["강좌", "값", "학생"], ...floors.map(([, , n], i) => [`${i}반`, i % 2 ? null : "30,000원", Number(String(n).replace(",", ""))] as never)], merges: ["B2:B3", "B4:B5", "B6:B7", "B8:B9", "B10:B11", "B12:B13"] }]));
    expect(text).toContain("| 0반 | 30,000원 | 71000 |\n| 1반 | 〃 | 71100 |");
    expect(text).toMatch(/^\| 값 \| 7 \| 210,000원 \|/m);
  });
  test("빈칸을 뜻하는 줄은 이름으로 세지 않는다", async () => {
    const rows = Array.from({ length: 200 }, (_, i) => [`${i + 1}번`, i % 4 ? `담당${i % 40}` : "-", String(1000 + i * i)]);
    const { text } = await word(wordFile(wordTable([["건", "담당자", "값"], ...rows], [2000, 2000, 2000]), { bare: true }));
    expect(text).toContain("담당자: 모두 30가지입니다.");
    expect(text).not.toMatch(/^\| - \| \d/m);
  });
  test("신호를 받으면 긴 시트를 읽다가 멈추고, 그 까닭을 돌려준다", async () => {
    const [big, stop, why] = [excelFile([{ name: "표", rows: Array.from({ length: 40000 }, (_, i) => [`가게 ${i}`, i, i * 3]) }]), new AbortController(), new Error("그만")];
    let ticks = 0;
    const beat = setInterval(() => ++ticks === 2 && stop.abort(why), 1);
    const e = await readXlsx(big, null as never, stop.signal).then(() => null, (e: unknown) => e);
    clearInterval(beat);
    expect(e).toBe(why);
  });
  test("아주 많은 표도 20만 자를 넘지 않고, 줄인 것을 말한다", async () => {
    const many = Array.from({ length: 30 }, (_, k): SheetIn => ({ name: `표 ${k + 1}`, rows: [["이름", ...Array.from({ length: 12 }, (_, m) => `${m + 1}월 매출`)], ...Array.from({ length: 58 }, (_, i) => [`${k}-${i} 거래처`, ...Array.from({ length: 12 }, (_, m) => (i + 1) * (m + 3) * 1117 + k)])] }));
    const read = await excel(excelFile(many));
    expect(read.text.length).toBeLessThanOrEqual(200_000);
    for (const s of many) expect(read.text).toContain(`[시트: ${s.name}]`);
    expect(read.missed.join()).toContain("시트는 줄여서 옮겼습니다");
    const first = many[0].rows!.slice(1).reduce((n, r) => n + (r[1] as number), 0);
    expect(read.text).toContain(won(first));
  });
});

const chart = (inside: string) => `<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>지점별 매출</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:layout/>${inside}</c:plotArea></c:chart></c:chartSpace>`;
const points = (list: (string | number)[]) => list.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("");
const series = (name: string, cats: string[], values: number[], code: string) => `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>A</c:f><c:strCache><c:ptCount val="1"/>${points([name])}</c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:f>A</c:f><c:strCache><c:ptCount val="${cats.length}"/>${points(cats)}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>B</c:f><c:numCache><c:formatCode>${code}</c:formatCode><c:ptCount val="${values.length}"/>${points(values)}</c:numCache></c:numRef></c:val></c:ser>`;
const barChart = chart(`<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${series("매출", ["시청점", "해변점"], [1530, 1837.5], "#,##0")}</c:barChart>`);
const CHART = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";

describe("워드의 갈피갈피", () => {
  test("고친 자국은 지금 글로 읽고, 줄바꿈과 탭과 이음은 글로 남는다", async () => {
    const text = await body(
      para(`${run("값은 ")}<w:del w:id="1" w:author="가"><w:r><w:delText>1,000원</w:delText></w:r></w:del><w:ins w:id="2" w:author="가">${run("1,200원")}</w:ins>${run("이다.")}`) +
        para(`${run("앞")}<w:r><w:tab/></w:r>${run("뒤")}<w:r><w:br/></w:r><w:hyperlink r:id="rId9">${run("이어진 글")}</w:hyperlink><w:r><w:noBreakHyphen/></w:r>${run("끝")}`),
    );
    expect(text).toBe("값은 1,200원이다.\n\n앞\t뒤\n이어진 글-끝");
  });
  test("쪽 번호 같은 코드는 빼고 그 결과는 남긴다", async () => {
    const code = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
    expect(await body(para(`${run("표 ")}${code("begin")}<w:r><w:instrText> SEQ 표 </w:instrText></w:r>${code("separate")}${run("3")}${code("end")}${run(" 참고")}`))).toBe("표 3 참고");
  });
  test("차례는 빼고, 채우지 않은 칸도 뺀다", async () => {
    const box = (props: string, inside: string) => `<w:sdt><w:sdtPr>${props}</w:sdtPr><w:sdtContent>${inside}</w:sdtContent></w:sdt>`;
    expect(await body(box('<w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj>', para("차례 1")) + box("<w:showingPlcHdr/>", para("[제목 입력]")) + box("<w:text/>", para("채운 글")))).toBe("채운 글");
  });
  test("글상자의 글은 한 번만 나온다", async () => {
    const box = `<w:txbxContent>${para("글상자 속 42명")}</w:txbxContent>`;
    const text = await body(para(`${run("앞글")}<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData uri="x"><wps:wsp><wps:txbx>${box}</wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:rect><v:textbox>${box}</v:textbox></v:rect></w:pict></mc:Fallback></mc:AlternateContent></w:r>`));
    expect(text).toBe("앞글\n\n글상자 속 42명");
  });
  test("목록은 끊겼다 이어지고, 다시 시작하라면 1부터 센다", async () => {
    expect(await body(item(2, 0, "하나") + para("사이 글") + item(2, 0, "둘") + item(2, 1, "가지") + item(2, 2, "잔가지") + item(2, 1, "또 가지") + item(2, 0, "셋") + item(2, 1, "새 가지") + item(4, 0, "다시 하나"))).toBe("1) 하나\n\n사이 글\n\n2) 둘\n  가. 가지\n    ① 잔가지\n  나. 또 가지\n3) 셋\n  가. 새 가지\n1) 다시 하나");
  });
  test("표 안의 표와 칸 안의 여러 줄", async () => {
    const small = wordTable([["월", "값"], ["1월", "10"], ["2월", "20"]], [900, 900]) + para("");
    const text = await body(wordTable([["항목", "내용"], ["가", { text: "", inside: para("첫 줄") + para("둘째 줄") }], ["나", { text: "", inside: small }]], [3000, 5000]));
    expect(text).toBe("| 항목 | 내용 |\n| --- | --- |\n| 가 | 첫 줄 / 둘째 줄 |\n| 나 | [안쪽 표 1] |\n\n[안쪽 표 1]\n\n| 월 | 값 |\n| --- | --- |\n| 1월 | 10 |\n| 2월 | 20 |");
  });
  test("줄을 그어 지운 글은 지운 글로 적는다", async () => {
    const line = (...parts: [string, string?][]) => para(parts.map(([t, look]) => run(t, look)).join(""));
    const crossed = "<w:strike/>";
    expect(await body(line(["가격은 "], ["12,0", crossed], ["00원 ", crossed], ["9,900원"]) + line(["정원 30명", "<w:dstrike w:val=\"true\"/>"]) + line(["그대로 25명", '<w:strike w:val="0"/>']))).toBe("가격은 ~~12,000원~~ 9,900원\n\n~~정원 30명~~\n\n그대로 25명");
  });
  test("아주 긴 표는 줄였다고 알린다", async () => {
    const read = await word(wordFile(wordTable([["지점", "매출"], ...Array.from({ length: 400 }, (_, i) => [`${i}호점`, won(1000 + ((i * 37) % 101))])], [3000, 3000])));
    expect(read.text).toContain("모두 400줄인 긴 표입니다.");
    expect(read.missed).toEqual(["아주 긴 표 1개는 앞뒤 몇 줄과 모든 줄을 셈한 값만 넣었습니다. 가운데 줄이 필요하면 그 부분만 따로 저장해 올려 주세요."]);
  });
  test("아주 긴 글은 제목으로 알리고 끊는다", async () => {
    const part = (name: string) => styled("1", name) + para("매출이 고르게 늘었다. ".repeat(400)).repeat(20);
    const read = await word(wordFile(["서울", "부산", "대구"].map(part).join("")));
    expect(read.text.length).toBeLessThan(200_100);
    expect(read.missed.join()).toMatch(/앞에서부터 [\d,]+자까지만 읽었습니다\. 빠진 부분은 '[^']*대구'입니다/);
  });
  test("칸 안의 긴 글을 자르지 않는다", async () => {
    const long = `${"긴 설명이 이어진다. ".repeat(400)}끝 숫자는 9,871억 원이다.`;
    expect(await body(wordTable([["항목", "내용"], ["가", long], ["나", "짧다"]], [2000, 6000]))).toContain("9,871억 원이다.");
  });
  test("긴 표는 모든 줄을 셈한 값과 함께 옮긴다", async () => {
    const rows = Array.from({ length: 90 }, (_, i) => [`2026년 ${1 + (i % 9)}월 ${1 + (i % 28)}일`, ["동부", "서부"][i % 2], won(1000 + i * 13)]);
    const text = await body(wordTable([["날짜", "지역", "비용(원)"], ...rows], [3000, 3000, 3000], 2));
    const total = Array.from({ length: 90 }, (_, i) => 1000 + i * 13).reduce((a, b) => a + b);
    for (const r of rows) expect(text).toContain(`| ${r.join(" | ")} |`);
    expect(text).toContain("아래 값은 위 표의 90줄을 모두 셈한 것입니다.");
    expect(text).toContain(`| 비용(원) | 90 | ${won(total)} |`);
    expect(text).toMatch(/\| 2026년 9월 \| 10 \| /);
  });
  test("차트는 숫자 표로 옮긴다", async () => {
    const frame = '<w:r><w:drawing><wp:inline><wp:extent cx="1" cy="1"/><wp:docPr id="7" name="차트 7"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rId20"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    const text = await body(para(frame), { extra: [{ path: "word/charts/chart1.xml", body: barChart, type: CHART, rel: { id: "rId20", type: "chart", to: "charts/chart1.xml" } }] });
    expect(text).toBe("[차트: 지점별 매출, 세로 막대 차트]\n\n| 항목 | 매출 |\n| --- | --- |\n| 시청점 | 1,530 |\n| 해변점 | 1,837.5 |");
  });
  const up = (s: string) => run(s, '<w:vertAlign w:val="superscript"/>');
  const down = (s: string) => run(s, '<w:vertAlign w:val="subscript"/>');
  test("위첨자와 아래첨자는 앞뒤 숫자에 붙지 않는다", async () => {
    const line = (...parts: string[]) => para(parts.map((p) => (p.startsWith("<") ? p : run(p))).join(""));
    const text = await body([
      line("세포는 1.5×10", up("6"), "개, 오차는 10", up("-3"), ", 넓이는 1,200m", up("2"), "이다."),
      line("이용자 51,077", up("1"), up(")"), "명, 잠정 2025", up("p)"), ", 52,930", '<w:r><w:rPr><w:rStyle w:val="a8"/></w:rPr><w:t>4</w:t></w:r>'),
      line(up("1"), "2026년 기준. 21", up("st"), " 상표", up("TM")),
      line("설탕 2", up("1"), "/", down("2"), "컵, log", down("2"), "8, 1010", down("2"), ", CO", down("2"), ", x", down("1"), up("2"), ", 1,234-", up("8)")),
      wordTable([["해", "값"], [{ text: "", inside: line("2026", up("3")) }, { text: "", inside: line("345", up("2)")) }]], [900, 900]),
    ].join(""));
    expect(text).toBe("세포는 1.5×10^6개, 오차는 10^-3, 넓이는 1,200m^2이다.\n\n이용자 51,077^1)명, 잠정 2025^p), 52,930^4\n\n1 2026년 기준. 21st 상표TM\n\n설탕 2 1/2컵, log2 8, 1010_2, CO2, x1^2, 1,234-^8)\n\n| 해 | 값 |\n| --- | --- |\n| 2026^3 | 345^2) |");
  });
  test("칸의 줄표는 남는다", async () => {
    expect(await body(wordTable([["항목", "값", "비고"], ["가", "-", "없음"], ["나", "3", ""]], [900, 900, 900]) + para("---"))).toBe("| 항목 | 값 | 비고 |\n| --- | --- | --- |\n| 가 | - | 없음 |\n| 나 | 3 |  |");
  });

  const field = (code: string, shown: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(shown)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
  const part = (kind: "header" | "footer", n: number, inside: string) => ({ path: `word/${kind}${n}.xml`, body: `<?xml version="1.0"?><w:${kind === "header" ? "hdr" : "ftr"} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${inside}</w:${kind === "header" ? "hdr" : "ftr"}>`, type: `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml`, rel: { id: `rId${kind === "header" ? 3 : 4}${n}`, type: kind, to: `${kind}${n}.xml` } });
  test("머리글과 바닥글은 쓰이는 것만 한 번씩, 쪽 번호와 되풀이된 제목은 빼고 읽는다", async () => {
    const refs = (o: { titlePage?: boolean }) => `<w:sectPr>${[["first", 2], ["even", 3], ["default", 4]].map(([type, n]) => `<w:headerReference w:type="${type}" r:id="rId3${n}"/>`).join("")}<w:footerReference w:type="default" r:id="rId42"/>${o.titlePage ? "<w:titlePg/>" : ""}</w:sectPr>`;
    const extra = [
      part("header", 2, para("첫 쪽: 문서번호 납품-2026-0417")),
      part("header", 3, para("짝수 쪽")),
      part("header", 4, para("납품 확인서") + wordTable([["주식회사 별마루", { text: "", inside: para(field("PAGE", "3") + run(" / ") + field("NUMPAGES", "12")) }]], [3000, 3000])),
      part("footer", 2, para(run("계좌: 가온은행 301-0455-7712-01 (예금주 별마루) - ") + `<w:fldSimple w:instr=" PAGE ">${run("7")}</w:fldSimple>` + run(" -"))),
    ];
    const read = (titlePage: boolean) => body(styled("a3", "납품 확인서") + para(`본문의 쪽은 `.concat("그대로")) + para(run("지금 ") + field("PAGE", "5") + run("쪽")) + `<w:p><w:pPr>${refs({ titlePage })}</w:pPr></w:p>`, { extra });
    const words = "# 납품 확인서\n\n본문의 쪽은 그대로\n\n지금 5쪽\n\n[바닥글]\n계좌: 가온은행 301-0455-7712-01 (예금주 별마루)";
    expect(await read(true)).toBe(`[머리글]\n첫 쪽: 문서번호 납품-2026-0417\n주식회사 별마루\n\n${words}`);
    expect(await read(false)).toBe(`[머리글]\n주식회사 별마루\n\n${words}`);
  });
  test("쪽 번호 둘레의 말만 뺀다", () => {
    const left = (s: string) => unpaged(s.replaceAll("#", PAGE));
    for (const s of ["- # -", "# / #", "Page # of #", "제 # 쪽", "총 #페이지 중 #페이지", "(#/#)", "[#]"]) expect(left(s)).toBe("");
    expect(["전체 공개 #", "# 총 배점 100점", "총 배점 100점 | 3학년 의 # / #", "# 전체 공개", "※ 총 #면 중 #면", "p. #, 1학기 총 30문항"].map(left)).toEqual(["전체 공개", "총 배점 100점", "총 배점 100점 | 3학년", "전체 공개", "", "1학기 총 30문항"]);
    expect(["사업부장 #", "대외비 | #쪽 중 #쪽", "2026년 3월호. #", "# | 연간 보고서 2026", "가-12 #/# 개정 3", "주의 #"].map(left)).toEqual(["사업부장", "대외비", "2026년 3월호.", "연간 보고서 2026", "가-12 개정 3", "주의"]);
  });
  test("수식은 한 줄로 적는다", async () => {
    const r = (s: string) => `<m:r><m:t>${s}</m:t></m:r>`;
    expect(await body(para(`${run("넓이는 ")}<m:oMath>${r("S=")}<m:f><m:num>${r("1")}</m:num><m:den>${r("2")}</m:den></m:f>${r("a")}<m:sSup><m:e>${r("h")}</m:e><m:sup>${r("2")}</m:sup></m:sSup></m:oMath>`))).toBe("넓이는 S=1/2ah^2");
  });
  test("제목 스타일이 없으면 글자 크기로 가린다", async () => {
    const big = (s: string, size: number) => para(run(s, `<w:sz w:val="${size}"/>`));
    expect(await body(big("큰 제목", 40) + para("본문이 이어진다. 본문은 제목보다 길다.") + big("작은 제목", 28) + para("또 본문이다."))).toBe("# 큰 제목\n\n본문이 이어진다. 본문은 제목보다 길다.\n\n## 작은 제목\n\n또 본문이다.");
  });
  test("작은 그림과 같은 그림은 빼고, 읽을 수 없는 그림은 센다", async () => {
    const image = (n: number, name: string, bytes: Buffer) => ({ path: `word/media/${name}`, body: bytes, rel: { id: `rId${n}`, type: "image", to: `media/${name}` } });
    const [large, tiny] = [png(100, 80, (x) => [x, 20, 90]), png(20, 20, () => [0, 0, 0])];
    const read = await word(wordFile(styled("1", "사진") + [20, 21, 22, 23].map((n) => para(drawing(`rId${n}`, "", 100, 80, n))).join("") + para("창가에서 찍은 모습이다."), { extra: [image(20, "a.png", large), image(21, "b.png", tiny), image(22, "c.png", large), image(23, "d.emf", Buffer.alloc(200, 1))] }));
    expect(read.pictures.map((p) => [p.name, p.w, p.h])).toEqual([["a.png", 100, 80]]);
    expect(read.pictures[0].about).toStartWith("「1. 사진」 부분");
    expect(read.missed.join()).toContain("그림 1개는 읽을 수 없는 형식(EMF)이라 뺐습니다.");
  });
  test("쪽수를 모르면 문단 수를 말한다", async () => {
    expect((await word(wordFile(para("하나") + para("둘")))).size).toBe("문단 2개");
  });
  test("빈 문서는 빈 글로 돌려준다", async () => {
    expect((await word(wordFile(para("")))).text).toBe("");
  });
});

test("엑셀의 차트는 제목과 종류를 말한다", async () => {
  const picture = `<?xml version="1.0"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><xdr:twoCellAnchor><xdr:graphicFrame macro=""><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`;
  const read = await sheet([["지점", "매출"], ["시청점", 1530], ["해변점", 1837.5]], { after: '<drawing r:id="rId1"/>', rels: [{ id: "rId1", type: "drawing", to: "../drawings/drawing1.xml" }] }, {
    extra: [
      { path: "xl/drawings/drawing1.xml", body: picture, type: "application/vnd.openxmlformats-officedocument.drawing+xml" },
      { path: "xl/drawings/_rels/drawing1.xml.rels", body: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>' },
      { path: "xl/charts/chart1.xml", body: barChart, type: CHART },
    ],
  });
  expect(read.text).toEndWith("| 해변점 | 1837.5 |\n\n[차트: 지점별 매출, 세로 막대 차트, 계열 매출]");
});

describe("열 수 없는 파일", () => {
  const [docx, xlsx] = [nightBusReport(), cafeSales()];
  const ole = (...inside: string[]) => Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(600), ...inside.map((s) => Buffer.from(s, "utf16le"))]);
  test("옛 형식과 암호", async () => {
    expect(await refusal(readDocx, ole("WordDocument"))).toBe("옛 형식(.doc)이거나 암호가 걸린 파일입니다. 워드에서 열어 암호 없이 .docx로 저장한 뒤 올려 주세요.");
    expect(await refusal(readXlsx, ole("Workbook"))).toContain("(.xls)");
    expect(await refusal(readXlsx, ole("EncryptedPackage"))).toBe("암호가 걸린 엑셀 파일입니다. 엑셀에서 열어 암호를 없애고 .xlsx로 저장한 뒤 올려 주세요.");
  });
  test("서로 바뀐 파일, 다른 압축 파일, 이름만 엑셀인 웹 문서, 한글 문서, 빈 파일", async () => {
    expect(await refusal(readDocx, xlsx)).toContain("속은 엑셀 파일입니다");
    expect(await refusal(readXlsx, docx)).toContain("속은 워드 파일입니다");
    expect(await refusal(readXlsx, zip({ "a.txt": "글" }))).toContain("엑셀 파일이 아닙니다");
    expect(await refusal(readXlsx, Buffer.from("<html><body><table><tr><td>1</td></tr></table>"))).toContain("속은 웹 문서");
    expect(await refusal(readDocx, zip({ mimetype: "application/hwp+zip", "Contents/section0.xml": "<a/>" }))).toContain("한글 문서입니다");
    expect(await refusal(readDocx, Buffer.alloc(0))).toContain("빈 파일입니다");
    expect(await refusal(readDocx, Buffer.from("그냥 글"))).toContain("워드 파일이 아닙니다");
  });
  test("잘리거나 깨진 파일은 어디가 깨졌든 문장으로 말한다", async () => {
    for (const part of [0.02, 0.3, 0.6, 0.9, 0.999]) {
      expect(await refusal(readDocx, docx.subarray(0, Math.floor(docx.length * part)))).toContain("손상");
      expect(await refusal(readXlsx, xlsx.subarray(0, Math.floor(xlsx.length * part)))).toContain("손상");
    }
    let told = 0;
    for (let at = 60; at < docx.length; at += 397) {
      const bad = Buffer.from(docx);
      bad[at] ^= 0x10;
      const e = await word(bad).then(() => null, (e: unknown) => e);
      if (e) told++;
      if (e) expect(e).toBeInstanceOf(Unreadable);
    }
    expect(told).toBeGreaterThan(5);
  });
  test("푼 글이 파일에 적힌 검사값과 다르면 읽지 않는다", async () => {
    // As if one byte of the document had changed and the packing had not noticed.
    const listed = Buffer.from(docx);
    let entry = listed.indexOf(Buffer.from("504b0102", "hex"));
    while (!listed.toString("latin1", entry + 46, entry + 46 + listed.readUInt16LE(entry + 28)).endsWith("document.xml")) entry = listed.indexOf(Buffer.from("504b0102", "hex"), entry + 4);
    listed.writeUInt32LE((listed.readUInt32LE(entry + 16) ^ 1) >>> 0, entry + 16);
    expect(await refusal(readDocx, listed)).toContain("손상");
  });
  test("풀면 500MB가 넘는 파일은 풀지 않는다", async () => {
    const bomb = Buffer.from(xlsx);
    const at = bomb.indexOf(Buffer.from("504b0102", "hex"));
    bomb.writeUInt32LE(600 * 2 ** 20, at + 24);
    expect(await refusal(readXlsx, bomb)).toContain("500MB가 넘는");
  });
  test("64비트로 크기를 적은 파일도 읽는다", async () => {
    expect((await excel(wide(excelFile([{ name: "표", rows: [["가", "나"], ["다", 12]] }])))).text).toContain("| 다 | 12 |");
  });
});

/** The same zip as some Java programs write it: sizes and places in 64 bits, with 0xffffffff where they usually stand. */
function wide(bytes: Buffer): Buffer {
  const body: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, data] of unzip(bytes)) {
    const packed = deflateRawSync(data);
    const title = Buffer.from(name);
    const crc = Bun.hash.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(45, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(45, 4);
    entry.writeUInt16LE(45, 6);
    entry.writeUInt16LE(0x800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(0xffffffff, 20);
    entry.writeUInt32LE(0xffffffff, 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt16LE(28, 30);
    entry.writeUInt32LE(0xffffffff, 42);
    const extra = Buffer.alloc(28);
    extra.writeUInt16LE(1, 0);
    extra.writeUInt16LE(24, 2);
    extra.writeBigUInt64LE(BigInt(data.length), 4);
    extra.writeBigUInt64LE(BigInt(packed.length), 12);
    extra.writeBigUInt64LE(BigInt(at), 20);
    body.push(local, title, packed);
    list.push(entry, title, extra);
    at += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const count = list.length / 3;
  const far = Buffer.alloc(56);
  far.writeUInt32LE(0x06064b50, 0);
  far.writeBigUInt64LE(44n, 4);
  far.writeBigUInt64LE(BigInt(count), 24);
  far.writeBigUInt64LE(BigInt(count), 32);
  far.writeBigUInt64LE(BigInt(directory.length), 40);
  far.writeBigUInt64LE(BigInt(at), 48);
  const pointer = Buffer.alloc(20);
  pointer.writeUInt32LE(0x07064b50, 0);
  pointer.writeBigUInt64LE(BigInt(at + directory.length), 8);
  pointer.writeUInt32LE(1, 16);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0xffff, 8);
  end.writeUInt16LE(0xffff, 10);
  end.writeUInt32LE(0xffffffff, 12);
  end.writeUInt32LE(0xffffffff, 16);
  return Buffer.concat([...body, directory, far, pointer, end]);
}

describe("표를 글로", () => {
  const grid = (rows: string[][]): Cell[][] => rows.map((r) => r.map(cellOf));
  test("마크다운 표", () => {
    expect(markdownTable([["가", "나|다"], ["첫 줄\n둘째 줄"]])).toBe("| 가 | 나\\|다 |\n| --- | --- |\n| 첫 줄 / 둘째 줄 |  |");
    expect(markdownTable([])).toBe("");
  });
  test("표 위의 제목과 아래의 출처는 표에서 뗀다", () => {
    const { before, table, after } = toTable(grid([["2026년 실적", "", ""], ["월", "매출", "비용"], ["1월", "10", "7"], ["2월", "12", "8"], ["자료: 가상 회사", "", ""]]), ["가", "나", "다"]);
    expect([before, after]).toEqual([["2026년 실적"], ["자료: 가상 회사"]]);
    expect(tableText(table!)).toEqual({ text: "| 월 | 매출 | 비용 |\n| --- | --- | --- |\n| 1월 | 10 | 7 |\n| 2월 | 12 | 8 |", whole: true });
  });
  test("머리글 없이 숫자로 시작하면 첫 줄도 값이다", () => {
    const { table } = toTable(grid([["3", "4"], ["5", "9"]]), ["A열", "B열"]);
    expect(table!.head.join("")).toBe("");
    expect(table!.body).toHaveLength(2);
  });
  test("글로 적힌 금액과 날짜를 알아본다", () => {
    expect([cellOf("1,234만원").n, cellOf("₩ 5,000").n, cellOf("-12.5%").n, cellOf("△3,000").n]).toEqual([1234, 5000, -0.125, -3000]);
    expect(["2026.3.5.", "2026년 3월 5일", "3월", "010-5550-1234", "007"].map((s) => cellOf(s).as)).toEqual(["date", "date", "text", "text", "code"]);
  });
});
