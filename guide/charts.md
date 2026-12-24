# 차트 쓰는 법

`<figure class="chart" data-chart='…' aria-label="…">`의 크기는 CSS로 정하고, 글자 크기와 색은 `font-size`와 `color`를 따른다.
`hanjang check`나 `hanjang draw`가 숫자대로 SVG를 그려 넣는다. 숫자를 고치면 다시 그린다.
`data-chart`는 작은따옴표로 감싼 JSON이다. 안에 작은따옴표가 필요하면 `&#39;`로 쓴다.

| 이름 | 값 | 뜻 |
|---|---|---|
| `type` | `column` `bar` `line` `area` `pie` `doughnut` `scatter` | 세로 막대, 가로 막대, 선, 면, 원, 도넛, 점 |
| `categories` | `["1월","2월"]` | 가로축 이름. 점(`scatter`)에는 쓰지 않는다 |
| `series` | `[{…}]` | 줄마다 하나. 아래를 본다 |
| `stacked` | `true` `"percent"` | 쌓기, 100%로 쌓기 |
| `labels` | `true` `"last"` `[1,3]` `false` | 모두 적기, 마지막 값만, 그 자리만(0부터 센다), 적지 않기. 면(`area`)과 점(`scatter`)에는 안 적힌다 |
| `labelSize` | `30` | 막대와 선에 적는 숫자의 크기(px). 안 적으면 다른 글자와 같다 |
| `labelAt` | `"inside"` | 나란한 막대의 숫자를 막대 끝 안쪽에 적는다. 막대가 짧으면 밖으로 나온다 |
| `format` | `"#,##0"` `"0.0"` `"0%"` `"0\"%\""` `"#,##0\"명\""` | 숫자 꼴. `0%`는 0.48을 48%로, `0"%"`는 48을 48%로 적는다. 늘고 준 양은 `"\"+\"0;\"−\"0"`(앞은 늘어난 값, 뒤는 줄어든 값) |
| `legend` | `none` `top` `bottom` `right` | 범례 자리 |
| `axis` | `{"step":20,"title":"%","hide":true}` | 값 축. 숫자를 막대 위에 적었으면 `hide`. `min`과 `max`도 있지만 되도록 적지 않는다. 비워 두면 가장 큰 값 조금 위까지 알아서 잡고, 파워포인트에서 숫자를 고치면 함께 늘어난다. 적으면 거기에 묶여 더 큰 숫자가 잘린다. 막대의 `min`은 0이다 |
| `xAxis` | `{"step":5}` `{"hide":true}` `{"min":0,"max":7,"title":"거리"}` | 이름이 많으면 `step`마다 하나씩 적고(하루하루 31개라면 5), 아예 감추려면 `hide`. 이름을 빈칸으로 두지 않는다. 숫자를 고칠 때 어느 막대인지 알 수 없다. `"line":false`는 막대가 딛고 선 선을 없앤다. 맨 뒤의 셋은 점 차트의 가로축 |
| `gap` | `60` | 막대 사이 틈(막대 너비의 %) |
| `grid` | `false` | 가로 눈금선 없애기 |
| `dot` | `12` | 선과 점 차트의 점 크기(px). 0이면 점 없음 |

`series` 하나에는 `name`, `values`(빈 값은 `null`), `color`가 들어간다. 그 밖에 넣을 수 있는 것은 아래와 같다.

| 이름 | 값 | 뜻 |
|---|---|---|
| `colors` | `[null,"#d1495b",null]` | 막대나 조각 하나만 다른 색으로. 자리마다 색이나 `null` |
| `labels` `format` | 위와 같다 | 이 줄만 다르게 |
| `labelColor` | `"#d1495b"` | 이 줄에 적는 숫자의 색 |
| `outline` | `{"color":"#ffffff","width":4}` | 막대와 조각의 테두리. 바탕색으로 두르면 조각 사이가 벌어져 보인다 |
| `line` | `true` | 세로 막대 위에 겹치는 선. 막대의 숫자가 선에 걸리면 숫자를 모두 막대 아래쪽에 적는다 |
| `dash` `width` | `true` `2` | 점선, 선 굵기(px) |
| `dots` | `"last"` `[2,5]` `false` | 선에서 점을 찍을 자리. `labels`와 같은 꼴 |
| `x` | `[1.2,2.1]` | 점 차트의 가로 값 |
| `"color":"none"` | | 보이지 않는 받침(폭포, 일정 막대, 깔때기) |

## 보기

볼 막대 하나만 칠하기

```json
{"type":"bar","categories":["대기 시간","가격","맛"],"series":[{"name":"불만","values":[48,27,14],"color":"#c3cad8","colors":["#d1495b",null,null]}],"labels":true,"legend":"none","format":"0\"%\"","axis":{"hide":true}}
```

마지막 값만 적은 선 두 개

```json
{"type":"line","categories":["2023","2024","2025"],"series":[{"name":"온라인","values":[44,52,58],"color":"#d1495b"},{"name":"매장","values":[56,48,42],"color":"#5b6478"}],"labels":"last","legend":"top","format":"0\"%\"","axis":{"step":20}}
```

마지막 달에만 점을 찍고 숫자를 적기

```json
{"type":"line","categories":["8월","9월","10월","11월"],"series":[{"name":"우리","values":[31,44,40,61],"color":"#5b6478","colors":[null,null,null,"#d1495b"],"dots":"last","labels":"last"},{"name":"평균","values":[35,36,37,39],"color":"#c3cad8","dots":false}],"dot":14,"legend":"top","axis":{"hide":true}}
```

흰 틈을 두고 이어 붙인 막대. 조각을 다 더한 것이 전체라면 `percent`로 쌓아야 막대가 끝까지 찬다

```json
{"type":"bar","stacked":"percent","categories":["예산"],"series":[{"name":"사람","values":[62],"color":"#2f5da8","outline":{"color":"#ffffff","width":4}},{"name":"장비","values":[25],"color":"#5b9a6f","outline":{"color":"#ffffff","width":4}},{"name":"나머지","values":[13],"color":"#c3cad8","outline":{"color":"#ffffff","width":4}}],"labels":true,"labelSize":28,"legend":"top","format":"0\"%\"","axis":{"hide":true},"xAxis":{"hide":true}}
```

볼 막대에만 숫자를 적고, 평균은 점선으로

```json
{"type":"column","categories":["월","화","수","목"],"series":[{"name":"손님","values":[31,28,64,40],"color":"#c3cad8","colors":[null,null,"#d1495b",null]},{"name":"평균","values":[41,41,41,41],"color":"#5b6478","line":true,"dash":true,"width":2,"labels":"last"}],"labels":[2],"labelSize":30,"legend":"none","axis":{"hide":true}}
```

실제는 실선, 전망은 점선. 두 줄이 이어지게 만나는 달의 값을 양쪽에 적는다

```json
{"type":"line","categories":["9월","10월","11월","12월"],"series":[{"name":"실제","values":[42,48,55,null],"color":"#0b5fff"},{"name":"전망","values":[null,null,55,63],"color":"#0b5fff","dash":true}],"labels":"last","legend":"top"}
```

막대에 목표 선 겹치기

```json
{"type":"column","categories":["9월","10월","11월"],"series":[{"name":"실제","values":[48,63,71],"color":"#c3cad8"},{"name":"목표","values":[55,60,65],"color":"#d1495b","line":true}],"legend":"top"}
```

## 파워포인트에서 달라지는 점

- 100%로 쌓은 막대의 숫자표는 파워포인트가 비율을 셈해 주지 않는다. 합이 100이나 1이 되는 값을 넣는다.
- 단위가 다른 두 줄을 한 차트에 겹치는 일(왼쪽 축과 오른쪽 축)은 하지 않는다. 차트를 둘로 나눈다.
- 평균선과 목표선은 SVG로 따로 긋지 말고 값이 모두 같은 `line` 줄로 넣는다. 숫자를 고치면 함께 움직인다.
- 설명 선, 화살표, 강조 띠는 차트 위에 따로 놓은 SVG나 글로 그린다. 숫자를 고치면 자리가 어긋나니 꼭 필요한 하나만 쓴다. 자리는 눈대중하지 말고 `hanjang draw` 뒤에 `<figure>` 안에 생긴 SVG의 `<circle cx cy>`나 `<rect>`에서 읽는다. 차트의 왼쪽 위에서 잰 px이다.
- 선에 적는 숫자는 점 위에 놓이고, 선이 그 자리를 지나면 아래나 옆으로 비킨다. 파워포인트에서도 같은 쪽이다. 그래도 비킬 곳이 없으면 `check`가 "선이 숫자를 지나감"이라고 알린다. 숫자를 골라 적거나(`"labels":[0,3]`) 차트를 키운다.
