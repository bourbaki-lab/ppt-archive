# 출처와 권리

이 저장소는 [MIT 라이선스](LICENSE)로 나눈다. 디자인과 도해도 같다. 이 도구로 만든 발표 자료에는 저작권 표시를 붙이지 않아도 된다. 아래는 무엇이 어디서 왔는지 적은 것이다.

## 여기 들어 있는 것

| 무엇 | 어디서 왔나 |
|---|---|
| `designs/`의 덱 93개 | 한국어 디자인 아카이브를 만들면서 AI의 도움을 받아 새로 쓰고 그렸다. 57개는 그 아카이브의 슬라이드 견본, 36개는 웹 화면 견본에서 왔다. 웹 화면 견본에 있던 사진과 도판은 옮기지 않고 도형으로 새로 그렸다. 회사, 사람, 숫자는 모두 지어낸 것이다 |
| `guide/parts/`의 도해 44종 | 같은 아카이브의 인포그래픽 견본을 색만 변수로 바꿔 옮겼다. 그림과 숫자는 지어낸 것이다 |
| `guide/charts.json` · `looks.json` · `palettes.json` · `stories.json` | 같은 아카이브의 설명을 발표 자료에 맞게 줄였다 |
| `src/` | 새로 썼다 |
| `src/pptx/widths.ts`의 숫자 | 윈도우 글꼴의 글자 폭이다. 맥용 파워포인트가 그린 화면을 자로 재듯 쟀다. Impact, Arial Black, Calibri Light, 맑은 고딕 Semilight의 폭은 글꼴 파일에 적힌 값을 읽었다. 글꼴 파일은 들어 있지 않다 |

글꼴 파일, 사진, 동영상, 실제 회사의 슬라이드나 로고는 들어 있지 않다.

## 이름

디자인 이름 가운데에는 널리 쓰이는 발표 방식의 이름이 있다. 다카하시 메소드, 레시그 메소드, 페차쿠차, 하비볼, 10/20/30 규칙, SCQA 따위다. 방식을 만든 사람이나 단체와 이 도구는 아무 관계가 없고, 그들의 슬라이드를 옮기지도 않았다. 색 조합 설명에 나오는 IBM 카본과 KRDS는 색 값을 참고한 공개 디자인 시스템의 이름이다. PowerPoint, Excel, Chrome, ChatGPT, Codex, Claude, Gemini를 비롯한 상표는 저마다의 주인 것이다. 이 도구는 그 회사들이 만들거나 보증한 것이 아니다.

## 가져다 쓰는 꾸러미

이 저장소에는 들어 있지 않고 `bun install`이 내려받는다.

| 꾸러미 | 쓰임 | 라이선스 |
|---|---|---|
| [playwright-core](https://github.com/microsoft/playwright) 1.66.1 | 크롬을 움직인다 | Apache-2.0, © Microsoft Corporation |
| [pdfjs-dist](https://github.com/mozilla/pdf.js) 6.5.438 | PDF에서 글과 그림을 꺼낸다 | Apache-2.0, © Mozilla Foundation |
| typescript | 개발할 때 형식 검사 | Apache-2.0 |
| @types/bun | 개발할 때 형식 정의 | MIT |

`bun app/build.ts`로 만든 맥 앱에는 playwright-core와 pdfjs-dist, 그리고 [bun](https://bun.sh)이 함께 들어간다. bun은 MIT 라이선스이고, 그 안에 든 JavaScriptCore는 LGPL-2 라이선스다. 앱을 남에게 나누어 주려면 이 라이선스 글을 함께 넣어야 한다.

파일 형식은 공개 규격인 Office Open XML(ECMA-376)을 따랐다.
