# NOTICE

이 저장소의 스킬 네 개는 `zenstory-ai/oh-story-claudecode`(MIT)의 장편 웹소설 판단 틀과 검사기 구조를 한국어 장편 웹소설 연재에 맞게 옮겨 고쳐 쓴 것이다. 코드와 문서는 한국어로 새로 썼다. 원본의 중국어 문장·문형 목록은 옮기지 않았다. 원본 절 이름은 출처를 밝히려고 괄호 안에 남겼다.

- 원본: https://github.com/zenstory-ai/oh-story-claudecode
- 읽은 판: 커밋 `7f2eb1c11d61bc23c2ded5d2ee6ebf00dccb2cdf`(2026-11-29). `story-short-analyze/references/analysis-short-hooks.md`는 이 판에 없어서 커밋 `3fde437b1af762f0b9c383c6e1a309f84d99ba83`(2026-11-02) 판을 읽었다.
- 검사기의 틀(결과 코드, 막힘·제안, 자기 시험, 한국어 AI 문형 `KO-` 코드)은 같은 원본을 비소설로 옮긴 `robfold/story-nonfiction-ko`(MIT)에서 이어 썼다.
- "Oh Story" 이름과 로고는 쓰지 않는다. MIT는 상표 사용을 허락하지 않는다.
- GPL·AGPL 도구의 코드와 문서는 가져오지 않았다.
- fixtures의 예문은 모두 새로 지은 글이다. 실존 작품의 문장을 쓰지 않았다.

## 무엇을 옮겼나

| 이 저장소 | 원본에서 옮긴 것 | 옮기지 않은 것 |
|---|---|---|
| `skills/wn-scan` | story-long-scan `SKILL.md`·`references/topic-decision.md`의 반복 모양 원칙, 단일 순위 경계, 판매처별 자기 숫자로만 비교, 오래된 상위작과 새 작품 구분, 고르는 네 단계와 가능성 판정. story-long-analyze `SKILL.md`·`references/stage1-golden-chapters.md`의 초반 세 회차 점검 칸(첫 장면, 첫 대사, 무기를 처음 보이는 회차, 회차 끝 절단)과 「눈대중 숫자 금지」. `references/stage3-plot-rhythm.md`의 사이다 순환 네 층(铺垫·释放·反应·衔接)과 「重组与复现指南」. `references/stage5-report.md`의 선택 결과 되적기. `references/author-facing.md`의 작가에게 말하는 규칙. story-short-analyze `references/analysis-short-hooks.md`(3fde437 판)의 강도 세 기준과 「구경꾼 반응은 저절로 갈고리가 아니다」 | 중국 플랫폼 순위 수집기(`*-rank-scraper.js`, `aggregate-rank.js`, `cdp-utils.js`), `platform-*.md`, `genre-trends.md`의 중국 장르·제목 표본, 표본 수 기준, 원문 문체 조각과 문체 생성, 장 색인·분석 실행 스크립트, 인물 관계도(`render_relation_chart.py`), `stage4-characters-settings.md`의 인물 문서 |
| `skills/wn-write` | story-long-write `SKILL.md`의 요청 범위마다 멈추는 곳(授权边界), 단계별 필독(写前必读), 새 요소 3등급(新增物三级), 작가에게 보고하는 법(面向作者的汇报). `references/flow-opening-plan.md`의 핵심 설정 방법, 题材定位 양식, 네 질문(四个排纲问题), 卷纲 양식. `references/flow-outline.md`의 세부 개요 칸, 초반 세 회차 계획과 여는 방식, 회차 첫머리·끝 갈고리, 쓰기 전 빈 곳 찾기(写纲前查缺), 감정선 단계, 긴 연재 규칙. `references/flow-drafting.md`의 한 회차 쓰는 순서, 본문 필치와 세로 화면 감각, 감정 쓰는 네 길, 새 요소 신고표. `references/flow-revision.md`의 증상 진단표와 고치기 단계. `references/tracking-protocol.md`의 회차 거래와 긴 연재 규칙(长跑防漂)을 마크다운 원장 네 표로 줄였다. `scripts/check-outline-copy.js`의 복붙 기준(연속 15자 초과 → 한글·영문·숫자 연속 16자)과 `scripts/check-outline-contract.js`가 보는 칸 | 장르 공식 22개(`references/genre-styles/`), 중국 판매처 장 분량·제목 규격, 작가 기억(`references/author-memory.md`, `scripts/author_memory_commit.js`), 하위 에이전트 호출(`references/agent-calls.md`, `scripts/build_*`), JSON 추적과 스크립트(`tracking_commit.js`, `storyctl.js`, `outline_view.js`), 문장부호 정규화 |
| `skills/wn-deslop` | story-deslop `SKILL.md`·`references/deslop-guide.md`의 세 층 진단(表达·用笔·故事 → 표현·필치·인과)과 판단 순서, 진단과 고치기의 구분, 원본 보존. `references/style-resolution.md`의 문체 우선순위와 화이트리스트 원칙. 「세로 화면 리듬은 지키고 진짜 AI 티만」 원칙과 웹소설 관행 보호(`deslop-guide.md`, story-long-write `references/flow-drafting.md` 3~5절). `scripts/check-ai-patterns.js`의 막힘/검토·기계/의미 구분, 따옴표 안·주석 제외, 화이트리스트, `--fail-on`. `scripts/check-degeneration.js`의 되풀이·잘림·자리표시·작업용 말을 막힘으로 보는 기준 | 중국어 금지어·문형 목록(`references/banned-words.md`)과 중국어 정규식 전부, 단편 규칙(`references/short-deslop.md`), 문장부호 정규화(`scripts/normalize-punctuation.js`), 하위 에이전트 파견·추적 커밋 절차, 고빈도 인물 이름 목록. 한국어 문형 27개는 `story-nonfiction-ko`의 `nf-deslop`에서 출발해 새로 만들었다 |
| `skills/wn-review` | story-review `SKILL.md`·`references/agent-prompts.md`의 「심사는 문제 찾기」 원칙과 다시점 심사(구조·인물·문장·일관성 → 독자·구조·연속성·기준 네 눈). `references/quality-rubric.md`의 통용 루브릭 핵심 차원과 「黄金三问」. 근거 없는 지적 금지, 작가용 보고(위치·원문·고칠 방향, 본문에 검사기 이름을 쓰지 않음; `SKILL.md`, `references/solo.md`). `references/batch-review.md`의 나눠 보기와 중후반 점검. `references/rubrics/qidian.md`·`fanqie.md`·`female.md`에서 한국 연재에도 맞는 원칙(설정은 갈등 속에서, 사이다는 진짜 막힘을 넘어, 무기는 규칙 안에서, 회차 끝에 다음 화를 읽을 이유) | S1~S4 등급, PASS/WARN/FAIL·APPROVE/CONCERNS/REJECT, 중국 플랫폼 루브릭(番茄·起点·晋江·知乎·短篇), 추적 파일 갱신(`references/review-tracking.md`, `tracking_commit.js`), 예비검사 스크립트, 호스트별 에이전트 배포 규칙, 여성향 세부 금기 목록. 검사기 두 개는 새로 썼다(`check-report.mjs`는 `nf-review`에서 출발) |

한국 판매처 분량·무료 구간·AI 정책과 연재 작법 근거(절단, 위기-해소-위기, 휴재와 이탈)는 원본이 아니라 한국 공개 원문·논문·보도에서 가져왔다. 출처는 `skills/wn-write/references/platforms.md`에 있다.

## 원본 저작권 표기와 허가 문구

```
MIT License

Copyright (c) 2025-2026 oh-story-claudecode

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
