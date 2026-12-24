import { describe, expect, test } from "bun:test";
import { knownNumbers, reckon, strangers, sums } from "../../src/make/numbers.ts";

const known = knownNumbers("거래처 96곳 가운데 87곳. 한 건에 14,600원, 낮에는 8,200원. 매출 280,000,000원. 비율 0.483, 방문 65,432명, 만족 47.6%. 기간은 2026년 3월~8월.");

describe("자료에 있는 숫자인지 가린다", () => {
  test("그대로 있는 숫자, 어림한 숫자, 억과 만으로 적은 숫자, 백분율로 바꾼 숫자는 안다", () => {
    expect(strangers("87곳, 14,600원, 2억 8천만 원, 48.3%, 6.5만 명, 48%, 2026년", "", known)).toEqual([]);
  });
  test("자료에 없는 숫자를 집어낸다", () => {
    expect(strangers("고객 73%가 만족했고 매출은 512억 원", "", known)).toEqual(["512억", "73"]);
  });
  test("크기를 나타내는 말이 붙은 숫자는 크기까지 맞아야 한다", () => {
    const few = knownNumbers("4,812명이 왔다. 1,204명, 1,590명, 2,018명. 비용은 월 630만 원, 한 해 35,000,000원. 한 번에 2만 명까지.");
    for (const made of ["예산 9억 원", "시장 5조 원", "회원 8만 명", "100억 원", "7천만 원", "9억 5천만 원", "매출 4,812억 원", "월 630억 원", "12만 명이 오던 곳", "1만 2,300명"]) expect([made, strangers(made, "", few).length]).toEqual([made, 1]);
    expect(strangers("월 630만 원, 6백30만 원, 3천5백만 원, 2만 명, 2만 3단계, 6,300,000원", "", few)).toEqual([]);
  });
  test("표가 억이나 백만으로 센다고 적혀 있으면 그 크기로 견준다", () => {
    const table = knownNumbers("(단위: 백만 원)\n매출 | 4,812 | 5,630\n영업이익 | 388 | 91");
    expect(strangers("매출 48억 원에서 56억 3천만 원으로, 영업이익 3억 8,800만 원", "", table)).toEqual([]);
    expect(strangers("매출(단위: 억 원) 48.1, 56", "", table)).toEqual([]);
    expect(strangers("매출 481억 원", "", table)).toEqual(["481억"]);
    expect(strangers("매출 480만 달러", "", knownNumbers("Revenue was $4.8 million"))).toEqual([]);
    expect(strangers("매출 4.8억 달러", "", knownNumbers("Revenue (in millions) 481.2"))).toEqual([]);
  });
  test("지어낸 두 자리 백분율이 다른 크기의 숫자 덕에 지나가지 않는다", () => {
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const many = Array.from({ length: 50 }, () => Math.round(10 ** (3 + next() * 4)));
    const passed = Array.from({ length: 89 }, (_, i) => i + 11).filter((n) => !strangers(`${n}%가 늘었다`, "", knownNumbers(many.join("명, "))).length && n !== 100);
    expect(passed.length).toBeLessThan(5);
  });
  test("같은 해와 같은 때를 달리 적은 것은 안다", () => {
    const when = knownNumbers("'25년 3월부터 오후 7시에 문을 닫는다. 2024년에는 23시까지 열었다.");
    expect(strangers("2025년, 24년, 19시, 오후 11시, 12개월, 24시간", "", when)).toEqual([]);
    expect(strangers("2031년, 20시, 13개월", "", when)).toEqual(["2031", "20", "13"]);
  });
  test("점으로 적은 날짜는 자료의 날짜와 견준다", () => {
    const when = knownNumbers("2019년 3월에 열고 2021-11-05에 옮겼다.");
    expect(strangers("2019.3, 2021.11, 2021.11.5", "", when)).toEqual([]);
    expect(strangers("2031.3", "", when)).toEqual(["2031.3"]);
  });
  test("표의 머리에 괄호 없이 적은 단위도 안다", () => {
    const table = knownNumbers("| 연도 | 매출 억원 |\n| --- | --- |\n| 23년 | 48 |\n| 24년 | 52 |");
    expect(strangers("48억 원, 52억 원", "", table)).toEqual([]);
    expect(strangers("490억 원", "", table)).toEqual(["490억"]);
    // The shift of a factory at the end of a line is no unit.
    expect(strangers("48조 원", "", knownNumbers("3교대 근무 조\n직원 48명"))).toEqual(["48조"]);
  });
  test("붙여 쓴 단위는 뒤에 무엇이 와도 단위다", () => {
    expect(strangers("유물 3만 점, 5,000만 화소, 3천 장, 250,000점", "", knownNumbers("유물 3만점, 5,000만화소 사진 3천장, 25만점"))).toEqual([]);
    expect(strangers("48 조용한 항구", "", knownNumbers("48곳"))).toEqual([]);
  });
  test("점으로 적은 날짜에서 달만 따로 적어도 안다", () => {
    expect(strangers("2021년 11월 25일", "", knownNumbers("2021.11.25 개업"))).toEqual([]);
    expect(strangers("2021년 12월", "", knownNumbers("2021.11.25 개업"))).toEqual(["12"]);
  });
  test("단위의 글자로 시작하는 낱말은 단위가 아니다", () => {
    expect(strangers("87 만족, 96 조치 완료, 87 천장, 96 백신, 1 조사, 2 조직", "", known)).toEqual([]);
    for (const made of ["87만 명", "87조 원", "87억원", "87천 원", "96조달러"]) expect([made, strangers(made, "", known).length]).toEqual([made, 1]);
  });
  test("나란히 적은 금액을 더하지 않는다", () => {
    const row = knownNumbers("12만 15만 18만, 5천 7천 9천, 1조 2조, 3만 14,600원, 2억 3천만 5천만");
    expect(strangers("12만 · 15만 · 18만 · 5천 · 7천 · 9천 · 1조 · 2조 · 3만 · 14,600 · 2억 3천만 · 5천만", "", row)).toEqual([]);
    expect(strangers("12만 15만 18만, 5천 7천 9천", "", row)).toEqual([]);
    expect(strangers("10월 11만 16만", "", knownNumbers("27만 명"))).toEqual(["11만", "16만"]);
    expect(strangers("45만 명", "", row)).toEqual(["45만"]);
  });
  test("작은 셈과 순서는 묻지 않는다", () => {
    expect(strangers("3단계, 5명, 1위, 100%", "", known)).toEqual([]);
  });
  test("노트의 셈이 맞으면 안다", () => {
    expect(strangers("6,400원 더 든다", "셈: 14,600원 − 8,200원 = 6,400원", known)).toEqual([]);
    expect(strangers("90.6%가 찬성", "셈: 87 ÷ 96 × 100 = 90.6%", known)).toEqual([]);
  });
  test("억과 만으로 적은 셈도 읽는다", () => {
    const cost = knownNumbers("N1 1억 9,600만 원, N2 4,300만 원");
    for (const line of ["1억 9,600만 원 + 4,300만 원 = 2억 3,900만 원", "19,600만 + 4,300만 = 23,900만", "19,600 + 4,300 = 23,900(만 원)"]) expect(strangers("한 해 2억 3,900만 원", `셈: ${line}`, cost)).toEqual([]);
    expect(strangers("한 해 2억 4,900만 원", "셈: 1억 9,600만 원 + 4,300만 원 = 2억 4,900만 원", cost)).not.toEqual([]);
    // Counted in 만 from the beginning, the unit said only at the end.
    const move = knownNumbers("예산 8억 4,000만 원보다 6,200만 원 적게 들었다. 한 대에 7,800만 원, 매출 84억");
    for (const line of ["84,000 − 6,200 = 77,800만 원", "84,000 − 6,200 = 77,800(만 원)", "84,000만 − 6,200만 = 7억 7,800만 원"]) expect(strangers("실제 비용 7억 7,800만 원", `셈: ${line}`, move)).toEqual([]);
    expect(strangers("1억 5,600만 원", "셈: 7,800 × 2 = 15,600만 원", move)).toEqual([]);
    expect(sums("셈: 84,000 − 6,300 = 77,700만 원", move)).toEqual([]);
    expect(sums("셈: 84,000 − 6,200 = 77,800원", move)).toEqual([]);
    expect(sums("셈: 84,000 − 6,200 = 87,800만 원", move)).toEqual([]);
  });
  test("앞의 셈에서 나온 값으로 이어서 셈하고, 화면에서는 어림할 수 있다", () => {
    const few = knownNumbers("1,204명, 1,590명, 비율 24.4, 36.1");
    expect(strangers("평균 1,397명", "셈: 1,204 + 1,590 = 2,794, 2,794 ÷ 2 = 1,397", few)).toEqual([]);
    expect(strangers("68%", "셈: 24.4 ÷ 36.1 × 100 = 67.6%", few)).toEqual([]);
  });
  test("틀린 셈과 자료에 없는 숫자로 한 셈은 믿지 않는다", () => {
    expect(sums("셈: 14,600 − 8,200 = 7,400", known)).toEqual([]);
    expect(sums("셈: 5,512 − 777 = 4,735", known)).toEqual([]);
  });
});
test("셈하기", () => {
  expect(reckon("(1+2)*3-4/2")).toBe(7);
  expect(reckon("-3+5")).toBe(2);
  expect(reckon("1+")).toBeNull();
  expect(reckon("")).toBeNull();
});
