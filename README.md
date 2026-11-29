# story-webnovel-ko

한국어 장편 웹소설 연재를 돕는 에이전트 스킬 네 개입니다. 잘 읽히는 작품의 초반 회차를 공개본으로 해부하고, 작품과 회차를 설계해 쓰고, 연재 원장으로 앞뒤를 맞추고, AI 티를 빼고, 독자의 눈으로 심사합니다.

`zenstory-ai/oh-story-claudecode`(MIT, 중국 웹소설 도구)의 장편 판단 틀을 한국 연재 관행에 맞게 옮겼습니다. 무엇을 옮겼는지와 원본 저작권 표기는 [NOTICE.md](NOTICE.md)에 있습니다. 같은 원본을 비소설로 옮긴 [story-nonfiction-ko](https://github.com/robfold/story-nonfiction-ko)의 검사기 구조를 이어 씁니다.

## 먼저 알아 둘 것: 판매처 AI 정책

검사기 통과는 판매처 규칙을 지켰다는 뜻이 아닙니다. 2026-10 확인 기준으로 리디는 AI 창작물을 서비스하지 않는다고 보도됐고, 문피아 공모전은 본문·표지의 직접 AI 생성물을 받지 않습니다. AI 산출물 그 자체는 저작권 등록도 되지 않습니다. 이 도구는 작가가 설계하고, 고르고, 고치는 일을 돕습니다. 판매처별 내용과 출처는 [platforms.md](skills/wn-write/references/platforms.md)에 있습니다. 연재 전에 연재할 곳의 최신 원문을 다시 확인하세요.

## 네 단계

| 단계 | 스킬 | 하는 일 |
|---|---|---|
| 1. 훑기·해부 | `skills/wn-scan` | 판매처 공개본으로 후보를 모으고, 고른 작품의 초반 회차를 해부 카드로 쪼개고, 내 회차와 나란히 놓습니다 |
| 2. 설계·집필·원장 | `skills/wn-write` | 바이블, 권 개요, 회차 설계 카드를 쓰고 그 설계만 보고 본문을 씁니다. 회차를 확정할 때 연재 원장(장기 규칙·인물·떡밥·회차 기록)을 고칩니다 |
| 3. AI 티 빼기 | `skills/wn-deslop` | 표현·필치·인과 세 층으로 진단하고, 원하면 새 판 파일로 고칩니다. 상태창·짧은 문단·대사 연속 같은 웹소설 관행은 잡지 않습니다 |
| 4. 독자 심사 | `skills/wn-review` | 독자·구조·연속성·기준 네 눈으로 회차를 읽고 이탈 지점, 사이다 지연, 가짜 절단, 원장과 어긋난 곳을 위치와 함께 냅니다 |

## 쓰는 순서

1. **wn-scan**으로 같은 독자를 노리는 작품 1~3개의 초반 회차를 해부하고 내 작품과 비교합니다.
2. **wn-write**로 바이블과 권 개요를 쓰고, 회차마다 설계 카드 → 본문 → 회차 확정(원장 고치기) 순서로 갑니다. 이어 쓰기는 한 번에 최대 3화, 한 화씩 차례로 씁니다.
3. **wn-deslop**을 진단 모드로 돌립니다. 문장 문제는 본문 판에서 고치고, 설정·줄거리 문제는 설계로 돌아갑니다.
4. **wn-review**로 회차를 심사합니다. 항목마다 설계, 문장, 원장 가운데 돌아갈 곳이 붙습니다.
5. 무료 구간을 내고 선작·조회·결제 반응으로 판정합니다. 그 결과를 다음 권 설계의 근거로 씁니다.

## 기본값

- 회차 분량: 공백 포함 5,000자 목표, 4,000자 하한. 노벨피아는 노벨피아식(공백·문장부호 제외) 3,000자. 세는 법은 [length.md](skills/wn-write/references/length.md)에 있습니다.
- 절단: 1화에는 반드시 둡니다. 2화부터는 권하는 사항입니다.
- 새로 나온 요소는 세 등급으로 나눕니다. 그냥 쓰는 것, 쓰고 원장에 적는 것, 먼저 작가에게 묻는 것입니다. 용어와 파일 형식은 [terms.md](skills/wn-write/references/terms.md)에 있습니다.

## 설치

```sh
git clone https://github.com/robfold/story-webnovel-ko.git
cd story-webnovel-ko
npm test
mkdir -p ~/.agents/skills
cp -R skills/wn-scan skills/wn-write skills/wn-deslop skills/wn-review ~/.agents/skills/
```

네 스킬은 `wn-write`의 공통 문서와 분량 모듈을 상대 경로(`../wn-write/...`)로 가리킵니다. 넷을 같은 skills 폴더에 함께 두세요. 스킬이 바로 보이지 않으면 에이전트를 다시 시작하세요.

## 폴더

```
skills/<스킬>/SKILL.md         에이전트가 읽는 단계와 규칙
skills/<스킬>/references/      단계별로 읽는 문서
skills/<스킬>/scripts/         검사기와 fixtures(일부러 틀린 예·맞는 예)
scripts/selftest.mjs           저장소 자기 시험
cases/<작품>/                  해부 카드·심사 보고서·규칙 파일(작업 폴더, 저장소에 올리지 않음)
```

## 검사기

- Node 표준 라이브러리만 씁니다(Node 20 이상). 외부 API를 부르지 않습니다.
- 결과 코드는 모두 `0` 통과, `1` 막힘, `2` 실행 오류입니다. `--json`을 붙이면 JSON으로 냅니다.
- 검사기는 원고를 고치지 않습니다.
- 자기 시험: `npm test`(또는 `node scripts/selftest.mjs [--skill <스킬>]`). 검사기마다 일부러 틀린 예에 심은 코드를 잡는지(잡은 수/심은 수), 맞는 예에서 헛잡음이 없는지, 검사기의 코드 목록과 references 문서가 같은지를 봅니다.
- fixtures의 예문은 이 저장소를 위해 새로 지은 글입니다. 실존 작품의 문장을 쓰지 않았습니다.

## 라이선스

MIT. 원본 `oh-story-claudecode`의 저작권 표기는 [LICENSE](LICENSE)와 [NOTICE.md](NOTICE.md)에 함께 둡니다. "Oh Story" 이름과 로고는 쓰지 않습니다.
