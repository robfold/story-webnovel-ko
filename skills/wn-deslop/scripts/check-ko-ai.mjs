#!/usr/bin/env node
// 한국어 웹소설 AI 문형 검사기 (wn-deslop). Node 표준 라이브러리만 쓴다.
//
// 원고를 고치지 않는다. 위치와 고칠 방향만 낸다.
// 규칙 목록과 뜻은 `--list`가 정본이다. references/patterns.md는 판단법만 적는다.
//
// 사용:
//   node check-ko-ai.mjs [--json] [--fail-on=blocking|all] [--whitelist <파일>] <회차 파일...>
//   node check-ko-ai.mjs --list
//
// 결과 코드: 0 통과, 1 막힘(--fail-on 기준), 2 실행 오류.
//
// 보는 범위는 ../../wn-write/scripts/length.mjs의 bodyLines와 같다. 맨 위 `>` 머리줄, `#` 제목,
// HTML 주석, `***` 장면 전환, `## 작가 메모` 아래는 보지 않는다. 그 밖에 상태창 줄(`[ … ]`, `【 … 】`)과
// 따옴표 안(대사 “…” "…", 속말 ‘…’ '…', 「…」 『…』)은 지문용 문형에서 뺀다.
//
// 원본 oh-story-claudecode(MIT) story-deslop의 check-ai-patterns.js, check-degeneration.js에서
// 옮긴 것은 틀뿐이다: 막힘/제안 구분, 모양/문맥 구분, 따옴표 안·주석 제외, 화이트리스트, --fail-on,
// 되풀이·잘림·공정어 새는 것을 막힘으로 보는 기준. 패턴은 한국어로 새로 만들었다. 중국어 패턴은 쓰지 않는다.

import fs from 'node:fs';
import { bodyLines, countBody } from '../../wn-write/scripts/length.mjs';

// ── 규칙 표 (정본) ────────────────────────────────────────────────
// severity: blocking(막힘) | advisory(제안)
// review: mechanical(모양이 확실, 그 자리에서 고친다) | semantic(문맥을 읽고 판단)
// layer: 표현 | 필치 | 인과
// 순서는 references/patterns.md 「코드 표」의 순서와 같다. 자기 시험이 대조한다.
export const RULES = [
  { code: 'KO-CONCLUDE', severity: 'blocking', review: 'mechanical', layer: '표현',
    desc: '지문 속 「결론적으로」「요약하자면」「종합하면」 같은 마무리 표지',
    hint: '표지를 지운다. 뒤 문장이 앞 장면을 다시 말하면 문장째 지운다' },
  { code: 'KO-SIMPLY-NOT', severity: 'blocking', review: 'mechanical', layer: '표현',
    desc: '「단순히/단지/그저 ~가 아니라(아니었다)」「~에 그치지 않고」 부풀리기',
    hint: '아무도 그렇게 믿지 않은 쪽을 부정한 것이면 앞쪽을 지우고 뒤쪽을 바로 쓴다' },
  { code: 'KO-IMPORTANT', severity: 'blocking', review: 'mechanical', layer: '표현',
    desc: '지문 속 「~하는 것이 중요했다/핵심이었다」「중요한 것은」 설교',
    hint: '왜 중요한지를 인물의 셈(무엇을 잃는지)이나 다음 행동으로 보인다' },
  { code: 'KO-EMPTY-EMPHASIS', severity: 'blocking', review: 'mechanical', layer: '표현',
    desc: '「과언이 아니었다」「두말할 나위 없이」「의심의 여지가 없었다」 빈 강조',
    hint: '강조어를 지우고 장면의 결과나 숫자로 세기를 보인다' },
  { code: 'KO-DUP-SENT', severity: 'blocking', review: 'mechanical', layer: '표현',
    desc: '같은 지문 문장(15자 이상)이 두 번 나온다(복읽기·생성 붕괴)',
    hint: '뒤쪽을 지우거나 그 자리 역할에 맞게 새로 쓴다. 작가가 일부러 되풀이한 후렴이면 화이트리스트에 올린다' },
  { code: 'WN-TRAILER-END', severity: 'blocking', review: 'mechanical', layer: '필치',
    desc: '회차 끝 세 문단의 예고·교훈·요약 맺음(「운명의 수레바퀴」「그때는 아직 몰랐다」「이것이 ~의 시작이었다」)',
    hint: '예고와 교훈을 지우고 장면 안에서 끊는다. 절단 유형(위기·폭로·시한·결정·질문·대사 중간) 가운데 하나로 닫는다' },
  { code: 'WN-META', severity: 'blocking', review: 'mechanical', layer: '표현',
    desc: '지문에 새어 나온 공정어·자리표시(이번 화, 다음 화, 독자, 떡밥, 복선, 세부 개요, 설계 카드, (중략), TODO, AI로서, **굵게**)',
    hint: '작업용 말을 지우고 그 자리에 장면을 쓴다. 이야기 속 낱말(낚시 떡밥, 인물 이름)이면 화이트리스트에 올린다' },
  { code: 'WN-REPEAT-PARA', severity: 'blocking', review: 'mechanical', layer: '표현',
    desc: '같은 지문 문단(20자 이상)이 두 번 나온다(생성 되풀이)',
    hint: '되풀이된 문단을 지우고 앞뒤를 다시 잇는다. 사실이 빠졌는지 원장과 대조한다' },
  { code: 'WN-TRUNCATED', severity: 'blocking', review: 'mechanical', layer: '표현',
    desc: '본문 마지막 줄이 끝 부호 없이 끊겼다(생성 잘림)',
    hint: '잘린 문단을 다시 쓴다. 대사 중간 절단이면 말줄임표와 닫는 따옴표로 끝낸다' },
  { code: 'KO-NOT-BUT', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '「A가 아니라 B」「A가 아니었다. B였다」 뒤집기 문형 밀도(5회 이상이고 1천 자당 1회 이상)',
    hint: '한 회차의 핵심 뒤집기 한 곳만 이 문형으로 두고, 나머지는 B를 바로 쓰거나 장면으로 보인다' },
  { code: 'KO-TRIAD', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '판박이 셋 나열(「A, B, 그리고 C」「~하고, ~하며, ~한」)',
    hint: '셋 가운데 하는 일이 같은 항을 합친다. 셋이 다 필요하면 「그리고」를 빼고 우리말 나열로 쓴다' },
  { code: 'KO-ENDING-RUN', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '같은 끝맺음(「~고 있었다」「~뿐이었다」 등)이 지문 세 문장 이상 잇달아 나온다(대사에서 끊는다)',
    hint: '가운데 문장의 끝을 바꾸거나 두 문장을 묶는다. 일부러 만든 반복이면 그대로 둔다' },
  { code: 'KO-OPENER-RUN', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '같은 첫 어절(「그는」「도윤은」)로 시작하는 지문 문장이 세 번 이상 잇달아 나온다(대사에서 끊는다)',
    hint: '주어를 한 번만 두고 뒤 문장은 생략하거나 순서를 바꾼다' },
  { code: 'KO-PARA-OPENER', severity: 'advisory', review: 'semantic', layer: '필치',
    desc: '지문 문단 첫머리 반복(이웃한 네 지문 문단 중 셋, 또는 같은 접속어로 여는 문단이 네 개 이상)',
    hint: '문단 첫 문장이 앞 문단 끝을 받게 다시 쓴다. 접속어는 흐름이 꺾이는 자리에만 남긴다' },
  { code: 'KO-UNIFORM', severity: 'advisory', review: 'semantic', layer: '필치',
    desc: '문장 길이가 고르게 같은 문단(다섯 문장 이상, 길이 변동 0.2 미만) 또는 지문 전체 변동이 0.3 미만(30문장 이상)',
    hint: '힘을 줄 문장은 짧게 끊고, 이유·조건은 한 문장에 묶어 길이에 굴곡을 만든다' },
  { code: 'KO-SIGNPOST', severity: 'advisory', review: 'semantic', layer: '필치',
    desc: '지문 속 「살펴보자」「알아보자」 같은 길안내 말(2회 이상)',
    hint: '서술자가 끼어드는 안내를 지우고 바로 장면으로 간다' },
  { code: 'KO-RHETORICAL', severity: 'advisory', review: 'semantic', layer: '필치',
    desc: '물음 바로 뒤에 답을 대는 자문자답(「왜일까? 이유는 간단했다」) 2회 이상',
    hint: '곧장 답할 물음은 답만 쓴다. 답을 미루는 물음(절단의 질문)은 남긴다' },
  { code: 'KO-AI-VOCAB', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '번역투 상투어(여정·다양한·진정한·핵심적인 역할·새로운 지평 등) 3회 이상이고 1천 자당 1회 이상',
    hint: '그 말이 가리키는 구체 대상(누가·무엇을·얼마나)으로 바꾼다' },
  { code: 'KO-TRANSLATIONESE', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '번역 문형(「~에 있어서」「~을 가지고 있었다」「~에 의해」「~로 인해」) 3회 이상',
    hint: '우리말 어순으로 풀어 쓴다(「~에 있어서」→「~에서」, 「~을 가지고 있었다」→「~이 있었다」)' },
  { code: 'KO-EM-DASH', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '지문 속 줄표(—). 대사 속 줄표는 보지 않는다',
    hint: '줄표 앞뒤를 두 문장으로 나누거나 쉼표·말줄임표로 바꾼다' },
  { code: 'KO-NOT-ONLY', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '「~뿐만 아니라」 2회 이상',
    hint: '더하는 쪽만 쓰거나 두 문장으로 나눈다' },
  { code: 'WN-BODY-CLICHE', severity: 'advisory', review: 'semantic', layer: '필치',
    desc: '판박이 몸 반응(심장이 쿵, 숨이 턱, 등골이 서늘, 소름이 돋, 식은땀, 이를 악물) 4회 이상이고 1천 자당 0.8회 이상. 기준값은 근거 없음, 조정 가능',
    hint: '반응이 다음 행동이나 판에 쓰이는 것만 남긴다. 나머지는 지우고 대사·선택·결과로 긴장을 보인다' },
  { code: 'WN-EMOTION-NAME', severity: 'advisory', review: 'semantic', layer: '필치',
    desc: '감정에 이름을 붙여 설명하는 문형(「분노를 느꼈다」「슬픔이 밀려왔다」「안도감이 들었다」) 3회 이상. 기준값은 근거 없음, 조정 가능',
    hint: '「화가 났다」처럼 바로 쓰거나, 그 감정이 만든 말·행동·셈으로 바꾼다. 장면이 이미 보인 감정이면 지운다' },
  { code: 'WN-SEEM', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '「~것만 같았다」「~듯했다」「마치」 비유·짐작 표지 5회 이상이고 1천 자당 1.2회 이상. 기준값은 근거 없음, 조정 가능',
    hint: '비유가 새 정보를 주는 한두 곳만 남기고 나머지는 보이는 것을 바로 쓴다' },
  { code: 'WN-GAZE-CLICHE', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '눈빛·입꼬리·미간 상투어(눈빛이 차갑게, 동공이 흔들, 입꼬리가 올라, 미간을 찌푸) 4회 이상이고 1천 자당 0.8회 이상. 「피식」은 세지 않는다. 기준값은 근거 없음, 조정 가능',
    hint: '표정 대신 그 인물이 하는 말이나 선택을 쓴다. 판을 바꾸는 표정 하나만 남긴다' },
  { code: 'WN-TAG-RUN', severity: 'advisory', review: 'semantic', layer: '표현',
    desc: '대사 꼬리표(「~라고 말했다」「~고 물었다」)가 이웃한 지문 여섯 문장 가운데 세 번 이상',
    hint: '대사를 따로 줄에 세우고 꼬리표를 지운다. 누가 말하는지 헷갈리면 행동 한 줄로 화자를 보인다' },
  { code: 'WN-STACCATO', severity: 'advisory', review: 'semantic', layer: '필치',
    desc: '한 문장짜리 짧은 지문 문단(공백·부호 빼고 12자 이하)이 대사 없이 여섯 개 이상 잇달아 나온다. 기준값은 근거 없음, 조정 가능',
    hint: '동작 나열을 한두 문장으로 묶고 인물의 셈이나 감정이 드러나는 문장을 끼운다. 힘줄 한 줄만 혼자 세운다' },
];

const RULE = Object.fromEntries(RULES.map((r) => [r.code, r]));

// ── 패턴 ─────────────────────────────────────────────────────────
const P = {
  conclude: /(결론적으로|요약하자면|요약하면|정리하자면|종합하자면|종합해\s*보면|종합하면|한마디로\s*정리하면)/g,
  simplyNot: /(단순히|단순한|단지|그저)\s*[^.!?。…\n]{0,40}?\s*아니(라|다|며|고|었)|에\s*그치지\s*않(고|는다|았다|았고|아)/g,
  important: /(것|점)이\s*(무엇보다\s*|가장\s*)?(중요|핵심|관건)(하다|이다|했다|였다|이었다|합니다|입니다|하다는|한\s*이유)|(중요한|핵심적인|핵심인)\s*(것|점)은|핵심은\s*[^.!?。\n]{1,40}에\s*있(다|었다)/g,
  emptyEmphasis: /과언이\s*아니|두말할\s*(나위|것)\s*(도\s*)?없|말할\s*것도\s*없이|의심의\s*여지(가|도|는)\s*없|아무리\s*강조해도\s*지나치지/g,
  trailer: /운명의\s*(수레바퀴|톱니바퀴|장난|시계)|이제\s*(막\s*)?시작(되었|됐|이었|일)\s*뿐|시작(에\s*불과|일\s*뿐)|(새로운|진정한)\s*(이야기|전설|인생|삶|역사|시대)(가|이)?\s*(시작|막을\s*올|열리)|(아무도|누구도|그때는\s*(아직\s*)?|그는\s*아직|그녀는\s*아직|나는\s*아직)\s*(몰랐다|알지\s*못했다)|알\s*리\s*(가\s*)?없었다|모든\s*것이\s*(달라질|바뀔|변할)\s*것이(었)?다|이것이\s*[^.!?\n]{0,30}(시작|서막)이었다|폭풍\s*(의\s*서막|전야)|(진정한|참된)\s*[가-힣]+(이란|란)\s/g,
  meta: /(이번|지난|다음|앞)\s*화(?:에서|에|는|의|까지|부터|로|가|도|를)?(?![가-힣])|(?<![가-힣])독자(?:들|분들|님|여러분)?(?:은|는|이|가|에게|도|의|를)?(?![가-힣])|떡밥|복선|세부\s*개요|설계\s*(?:카드|파일)|연재\s*원장|작가\s*메모|(?:이하|중간)\s*생략|[(（](?:중략|하략|생략)[)）]|TODO|placeholder|(?:AI|인공지능|언어\s*모델)(?:로서|으로서)|\*\*[^*\n]{1,80}\*\*/g,
  notBut: /(이|가)?\s*아니라\s/g,
  triadAnd: /[가-힣A-Za-z0-9]+[,，]\s*[가-힣A-Za-z0-9]+[,，]\s*그리고\s/g,
  triadSuffix: /[가-힣]+(하고|이고|롭고|답고)[,，]\s*[가-힣]+(하며|이며|로우며|다우며)[,，]?\s*[가-힣]+(한|인|운|로운|했다|였다)(?=[\s.。])/g,
  signpost: /(살펴|알아|짚어|생각해|들여다)\s*보(자|겠다|겠습니다|도록\s*하자|도록\s*하겠)|(이야기해|시작해|정리해)\s*보(자|겠)/g,
  rhetorical: /[?？]\s*(바로|답은|정답은|이유는|그건|그것은)\s|[?？]\s*(간단했다|간단하다)/g,
  aiVocab: /(여정|다양한|다채로운|진정한\s*의미|혁신적|획기적|핵심적인\s*역할|중요한\s*역할|시너지|인사이트|패러다임|새로운\s*지평|한\s*걸음\s*더\s*나아가|깊이\s*있는|의미\s*있는|가치\s*있는|극대화|최적화|잠재력을\s*발휘|다각도로|면밀히)/g,
  translationese: /에\s*있어서?\s|[을를]\s*가지고\s*있|에\s*의해(서)?\s|하는\s*데\s*있어|라는\s*점에서|것은\s*사실이(다|었다)|(으로|로)\s*인해/g,
  emDash: /[—―]/g,
  notOnly: /뿐(만)?\s*아니라/g,
  bodyCliche: /심장이\s*(쿵|철렁|덜컥|내려앉|멎|터질)|가슴이\s*(철렁|쿵|덜컥)|숨이\s*(턱|멎|막혔|막히)|등골이\s*(서늘|오싹|싸늘)|소름이\s*(돋|끼쳤|끼치)|식은땀이|온몸이\s*(얼어붙|굳어|떨렸|떨리)|피가\s*(차갑게|식는|거꾸로)|머리가\s*(하얘|새하얘)|눈앞이\s*(캄캄|아찔|하얘)|이를\s*(악물|꽉\s*깨물)|주먹을\s*(꽉|불끈)\s*쥐|침을\s*꿀꺽|입술을\s*(깨물|짓씹)/g,
  emotionName: /(분노|슬픔|기쁨|공포|두려움|절망|안도|불안|허탈|배신|죄책|수치|희열|환희|쾌감|짜릿|서글픔|외로움|그리움|분함|억울함|당혹|경악|전율)(감|함)?(을|를|이|가)\s*(느꼈|느낀|느끼|밀려왔|밀려들|밀려오|치밀어|솟구쳤|솟구치|휩싸였|사로잡혔|엄습|번졌|차올랐|들었)/g,
  seem: /것만\s*같(았|다|은)|듯(이)?\s*(했|하였|싶었)|듯한\s|마치\s/g,
  gaze: /눈빛이\s*(차갑|날카롭|번뜩|빛났|빛나|흔들|짙어|가라앉)|눈을\s*가늘게|눈동자가\s*(흔들|떨렸|커졌)|동공이\s*(흔들|지진|커졌|확장)|입꼬리가\s*(올라|비틀|씰룩|말려|휘어)|입가에\s*(미소|비웃음|조소|냉소)(가|를)?\s*(번졌|걸렸|떠올랐|머금|지었)|미간을\s*(찌푸|좁히|구기)|미간이\s*(좁혀|찌푸려)|눈썹이\s*(꿈틀|치켜)|목울대가|귓불이\s*(붉|빨개)|손가락\s*마디가\s*하얗/g,
  tag: /(라고|하고|며|면서|고)?\s*(말했|대답했|답했|물었|중얼거렸|외쳤|소리쳤|덧붙였|되물었|속삭였)다/,
};

const CONNECTIVES = new Set(['그래서', '그리고', '하지만', '그런데', '또한', '따라서', '결국', '즉', '물론', '이처럼', '이렇게', '그러나', '게다가', '더구나', '반면', '한편']);
const ENDING_FAMILIES = [
  ['것이었다', /것이었다$/], ['것이다', /것이다$/], ['수 있었다', /수\s*있었다$/], ['수 없었다', /수\s*없었다$/],
  ['때문이었다', /때문이었다$/], ['셈이었다', /셈이었다$/], ['뿐이었다', /뿐이었다$/], ['고 있었다', /고\s*있었다$/],
  ['지 않았다', /지\s*않았다$/], ['아니었다', /아니었다$/], ['수 있다', /수\s*있다$/], ['뿐이다', /뿐이다$/],
];

// ── 입력 처리 ────────────────────────────────────────────────────
function die(msg) {
  process.stderr.write(`오류: ${msg}\n`);
  process.exit(2);
}

function readFile(path) {
  try {
    if (!fs.statSync(path).isFile()) die(`파일이 아니다: ${path}`);
    return fs.readFileSync(path, 'utf8').replace(/^﻿/, '');
  } catch (e) {
    if (e && e.code) die(`읽을 수 없다(${e.code}): ${path}`);
    throw e;
  }
}

// 따옴표 안을 □로 가린다. 위치(글자 수)는 그대로 둔다. 대사와 속말을 모두 가린다.
const QUOTE_PAIRS = { '「': '」', '『': '』', '“': '”', '"': '"', '‘': '’', "'": "'" };
export function maskQuotes(s) {
  const out = [...s];
  let close = null;
  for (let i = 0; i < out.length; i++) {
    const c = out[i];
    if (close) {
      if (c === close) { close = null; continue; }
      if (c !== '\n') out[i] = '□';
    } else if (QUOTE_PAIRS[c]) {
      close = QUOTE_PAIRS[c];
    }
  }
  return out.join('');
}

function maskWhitelist(s, spans) {
  let t = s;
  for (const span of spans) {
    if (!span) continue;
    t = t.split(span).join(' '.repeat(span.length));
  }
  return t;
}

const STATUS_RE = /^\s*[[【].*[\]】]\s*$/;

// 문단 목록을 만든다. 웹소설은 한 줄이 한 문단이다.
// kind: prose(지문·대사 줄) | status(상태창 줄) | other(본문에 두지 않는 줄)
export function paragraphs(text) {
  const paras = [];
  for (const { line, text: t } of bodyLines(text)) {
    if (!t.trim()) continue;
    if (STATUS_RE.test(t)) { paras.push({ kind: 'status', line, text: t }); continue; }
    if (/^\s*(>|\||```|---\s*$)/.test(t)) { paras.push({ kind: 'other', line, text: t }); continue; }
    paras.push({ kind: 'prose', line, text: t });
  }
  return paras;
}

// 문장으로 나눈다. 가린 글(masked)에서 끝 부호를 찾는다.
export function sentences(para, masked) {
  const raw = [...para.text];
  const m = [...masked];
  const out = [];
  let start = 0;
  const push = (end) => {
    const r = raw.slice(start, end).join('');
    const mm = m.slice(start, end).join('');
    if (r.trim()) out.push({ raw: r.trim(), masked: mm.trim(), line: para.line });
    start = end;
  };
  for (let i = 0; i < m.length; i++) {
    if (/[.!?。？！…]/.test(m[i])) {
      let j = i + 1;
      while (j < m.length && /[.!?。？！…」』”'")\]]/.test(m[j])) j++;
      if (j >= m.length || /\s/.test(m[j])) { push(j); i = j - 1; }
    }
  }
  push(m.length);
  return out;
}

const visible = (s) => s.replace(/[\s□.,!?。？！、·:;'"「」『』“”‘’()\[\]*_~…-]/g, '').length;
const quoteRatio = (s) => { const n = s.replace(/\s/g, '').length; return n ? (s.match(/□/g) || []).length / n : 0; };
const isDialogue = (masked) => quoteRatio(masked) > 0.5;
const firstWord = (s) => (s.replace(/^[\s*_「『“"‘'(\[]+/, '').match(/^[^\s,，.!?。…]+/) || [''])[0].replace(/[,，.]$/, '');
function endingKey(s) {
  const t = s.replace(/[\s.!?。？！…」』”"')\]*]+$/g, '');
  for (const [name, re] of ENDING_FAMILIES) if (re.test(t)) return name;
  const words = t.split(/\s+/);
  return words[words.length - 1] || '';
}

function snippet(s, max = 60) {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max) + '…' : t;
}

function excerptAround(text, index, len) {
  const from = Math.max(0, index - 15);
  return snippet(text.slice(from, index + len + 15), 70);
}

const TERMINAL_RE = /[.!?。？！…~”"’'」』)）\]】〉》]$/;

// ── 검사 ─────────────────────────────────────────────────────────
export function analyze(text, opts = {}) {
  const spans = opts.whitelist || [];
  const paras = paragraphs(text);
  const findings = [];
  const add = (code, extra) => findings.push({ code, severity: RULE[code].severity, review: RULE[code].review, layer: RULE[code].layer, message: RULE[code].desc, hint: RULE[code].hint, ...extra });

  const prose = paras.filter((p) => p.kind === 'prose');
  // 화이트리스트를 가린 글(문체 규칙용)과 가리지 않은 글(공정어용)을 따로 만든다.
  const perPara = prose.map((p) => {
    const masked = maskQuotes(maskWhitelist(p.text, spans));
    const ss = sentences(p, masked);
    return { p, masked, rawMasked: maskQuotes(p.text), ss, dialogue: isDialogue(masked) };
  });

  const sentAll = []; // 읽는 순서의 지문 문장
  const runs = [[]]; // 대사 문장·상태창에서 끊는다
  let totalVisible = 0;
  let lastLine = 0;
  const statusLines = new Set(paras.filter((x) => x.kind === 'status').map((x) => x.line));
  for (const x of perPara) {
    // 상태창 줄이 사이에 끼면 흐름이 끊긴 것으로 본다.
    for (let l = lastLine + 1; l < x.p.line; l++) if (statusLines.has(l)) { runs.push([]); break; }
    lastLine = x.p.line;
    totalVisible += visible(x.masked);
    for (const s of x.ss) {
      if (isDialogue(s.masked) || visible(s.masked) === 0) { runs.push([]); continue; }
      sentAll.push(s);
      runs[runs.length - 1].push(s);
    }
  }

  const perHit = (code, re, scope, key = 'masked') => {
    for (const x of scope) {
      const src = x[key];
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(src))) {
        add(code, { line: x.p.line, excerpt: excerptAround(x.p.text, m.index, m[0].length) });
        if (m[0].length === 0) re.lastIndex++;
      }
    }
  };
  perHit('KO-CONCLUDE', P.conclude, perPara);
  perHit('KO-SIMPLY-NOT', P.simplyNot, perPara);
  perHit('KO-IMPORTANT', P.important, perPara);
  perHit('KO-EMPTY-EMPHASIS', P.emptyEmphasis, perPara);
  perHit('WN-META', P.meta, perPara.map((x) => ({ ...x, metaSrc: maskWhitelist(x.rawMasked, spans) })), 'metaSrc');
  const narr = perPara.filter((x) => !x.dialogue);
  perHit('WN-TRAILER-END', P.trailer, narr.slice(-3));
  perHit('KO-TRIAD', P.triadAnd, perPara);
  perHit('KO-TRIAD', P.triadSuffix, perPara);

  // 같은 문장 두 번
  {
    const seen = new Map();
    for (const s of sentAll) {
      const key = s.masked.replace(/[\s.,!?。？！…「」『』“”‘’"'()*_~-]/g, '');
      if (key.length < 15 || key.includes('□')) continue;
      if (seen.has(key)) add('KO-DUP-SENT', { line: s.line, excerpt: snippet(s.raw), first: seen.get(key) });
      else seen.set(key, s.line);
    }
  }

  // 같은 문단 두 번
  {
    const seen = new Map();
    for (const x of narr) {
      const key = x.masked.replace(/[\s.,!?。？！…「」『』“”‘’"'()*_~-]/g, '');
      if (key.replace(/□/g, '').length < 20) continue;
      if (seen.has(key)) add('WN-REPEAT-PARA', { line: x.p.line, excerpt: snippet(x.p.text), first: seen.get(key) });
      else seen.set(key, x.p.line);
    }
  }

  // 잘림: 본문 마지막 줄(상태창 줄 포함)이 끝 부호 없이 끝난다
  {
    const last = paras.filter((x) => x.kind === 'prose' || x.kind === 'status').pop();
    if (last && !TERMINAL_RE.test(last.text.trim())) add('WN-TRUNCATED', { line: last.line, excerpt: snippet(last.text.trim().slice(-40)) });
  }

  // 밀도 패턴(제안 한 건에 위치를 모은다)
  const kilo = Math.max(totalVisible, 1) / 1000;
  const density = (re, { min, perKilo = 0 }) => {
    const lines = [];
    for (const { p, masked } of perPara) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(masked))) {
        lines.push(p.line);
        if (m[0].length === 0) re.lastIndex++;
      }
    }
    return lines.length >= min && lines.length / kilo >= perKilo ? lines : null;
  };
  const report = (code, lines, label) => {
    if (!lines) return;
    add(code, { line: lines[0], lines, count: lines.length, perKilo: +(lines.length / kilo).toFixed(2), excerpt: label || '' });
  };

  // 「A가 아니라 B」 + 「A가 아니었다. B였다」
  {
    const lines = [];
    for (const { p, masked } of perPara) {
      P.notBut.lastIndex = 0;
      let m;
      while ((m = P.notBut.exec(masked))) {
        const before = masked.slice(Math.max(0, m.index - 45), m.index);
        if (/(단순히|단순한|단지|그저)/.test(before)) continue; // KO-SIMPLY-NOT이 맡는다
        if (/뿐(만)?\s*$/.test(before)) continue; // KO-NOT-ONLY가 맡는다
        lines.push(p.line);
      }
    }
    for (const s of sentAll) {
      if (/아니(었)?다[.。]?$/.test(s.masked.replace(/[」』”"')\]\s…]+$/, ''))) lines.push(s.line);
    }
    lines.sort((a, b) => a - b);
    if (lines.length >= 5 && lines.length / kilo >= 1.0) report('KO-NOT-BUT', lines, `「~가 아니라」·「~가 아니었다.」 ${lines.length}회`);
  }

  // 같은 끝맺음·같은 첫 어절이 잇달아
  for (const run of runs) {
    const usable = run.filter((s) => visible(s.masked) >= 4);
    const scan = (code, keyFn, minLen) => {
      let i = 0;
      while (i < usable.length) {
        const k = keyFn(usable[i].masked);
        let j = i + 1;
        while (j < usable.length && k && keyFn(usable[j].masked) === k) j++;
        if (k && j - i >= minLen) add(code, { line: usable[i].line, lines: usable.slice(i, j).map((s) => s.line), count: j - i, excerpt: `「${k}」 ${j - i}번` });
        i = Math.max(j, i + 1);
      }
    };
    scan('KO-ENDING-RUN', endingKey, 3);
    scan('KO-OPENER-RUN', firstWord, 3);
  }

  // 문단 첫머리(지문 문단만, 대사 문단은 건너뛴다)
  {
    const seq = narr.map((x) => ({ line: x.p.line, w: firstWord(x.masked) }));
    const used = new Set();
    for (let i = 0; i < seq.length; i++) {
      const w = seq[i].w;
      if (!w || used.has(seq[i].line)) continue;
      const hits = seq.slice(i, i + 4).filter((x) => x.w === w);
      if (hits.length >= 3) {
        seq.slice(i).filter((x) => x.w === w).forEach((x) => used.add(x.line));
        add('KO-PARA-OPENER', { line: hits[0].line, lines: hits.map((x) => x.line), count: hits.length, excerpt: `「${w}」로 여는 지문 문단 ${hits.length}개(이웃 네 문단 안)` });
      }
    }
    const tally = {};
    for (const x of seq) if (CONNECTIVES.has(x.w)) (tally[x.w] ||= []).push(x.line);
    for (const [w, lines] of Object.entries(tally)) {
      if (lines.length >= 4) add('KO-PARA-OPENER', { line: lines[0], lines, count: lines.length, excerpt: `「${w}」로 여는 지문 문단 ${lines.length}개(회차 전체)` });
    }
  }

  // 문장 길이 굴곡
  const cv = (xs) => { if (xs.length < 2) return 0; const mu = xs.reduce((a, b) => a + b, 0) / xs.length; const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / xs.length); return mu ? sd / mu : 0; };
  const lens = sentAll.map((s) => visible(s.masked)).filter((n) => n > 0);
  for (const { p, ss, dialogue } of perPara) {
    if (dialogue) continue;
    const xs = ss.filter((s) => !isDialogue(s.masked)).map((s) => visible(s.masked)).filter((n) => n > 0);
    if (xs.length >= 5 && cv(xs) < 0.2) add('KO-UNIFORM', { line: p.line, count: xs.length, excerpt: `문단 문장 ${xs.length}개, 길이 ${xs.join('·')}자, 변동 ${cv(xs).toFixed(2)}` });
  }
  const docCv = cv(lens);
  if (lens.length >= 30 && docCv < 0.3) add('KO-UNIFORM', { line: sentAll[0]?.line || 1, count: lens.length, excerpt: `지문 문장 ${lens.length}개, 길이 변동 ${docCv.toFixed(2)}` });

  const dense = (code, re, cfg) => { const lines = density(re, cfg); if (lines) report(code, lines, `${lines.length}회`); };
  dense('KO-SIGNPOST', P.signpost, { min: 2 });
  dense('KO-RHETORICAL', P.rhetorical, { min: 2 });
  dense('KO-AI-VOCAB', P.aiVocab, { min: 3, perKilo: 1.0 });
  dense('KO-TRANSLATIONESE', P.translationese, { min: 3 });
  dense('KO-EM-DASH', P.emDash, { min: 1 });
  dense('KO-NOT-ONLY', P.notOnly, { min: 2 });
  dense('WN-BODY-CLICHE', P.bodyCliche, { min: 4, perKilo: 0.8 });
  dense('WN-EMOTION-NAME', P.emotionName, { min: 3 });
  dense('WN-SEEM', P.seem, { min: 5, perKilo: 1.2 });
  dense('WN-GAZE-CLICHE', P.gaze, { min: 4, perKilo: 0.8 });

  // 대사 꼬리표: 이웃한 지문 여섯 문장 창에 꼬리표 셋 이상
  {
    // 꼬리표가 붙은 문장의 순번. 첫 꼬리표에서 여섯 문장 창 안에 셋 이상이면 묶음을 잡고,
    // 다음 꼬리표가 바로 앞 꼬리표에서 다섯 문장 안이면 같은 묶음으로 늘린다.
    const idx = sentAll.map((s, k) => (P.tag.test(s.masked) ? k : -1)).filter((k) => k >= 0);
    let a = 0;
    while (a < idx.length) {
      const inWin = idx.filter((k) => k >= idx[a] && k <= idx[a] + 5).length;
      if (inWin < 3) { a++; continue; }
      let b = a;
      while (b + 1 < idx.length && idx[b + 1] - idx[b] <= 5) b++;
      const lines = idx.slice(a, b + 1).map((k) => sentAll[k].line);
      add('WN-TAG-RUN', { line: lines[0], lines, count: lines.length, excerpt: `대사 꼬리표 ${lines.length}번` });
      a = b + 1;
    }
  }

  // 한 문장짜리 짧은 지문 문단이 대사 없이 여섯 개 이상
  {
    let run = [];
    const flush = () => {
      if (run.length >= 6) add('WN-STACCATO', { line: run[0], lines: run, count: run.length, excerpt: `짧은 지문 문단 ${run.length}개 연속` });
      run = [];
    };
    let prevLine = 0;
    for (const x of perPara) {
      for (let l = prevLine + 1; l < x.p.line; l++) if (statusLines.has(l)) { flush(); break; }
      prevLine = x.p.line;
      const short = !x.dialogue && x.ss.length === 1 && visible(x.masked) > 0 && visible(x.masked) <= 12;
      if (short) run.push(x.p.line); else flush();
    }
    flush();
  }

  findings.sort((a, b) => (a.severity === b.severity ? a.line - b.line : a.severity === 'blocking' ? -1 : 1));
  const mean = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const strip = ({ severity, ...rest }) => rest;
  return {
    stats: {
      chars: countBody(text, 'with-spaces'),
      narrationVisible: totalVisible,
      sentences: lens.length,
      meanSentence: +mean.toFixed(1),
      sentenceCv: +docCv.toFixed(2),
      paragraphs: prose.length,
      dialogueParagraphs: perPara.filter((x) => x.dialogue).length,
      statusLines: statusLines.size,
    },
    blocks: findings.filter((f) => f.severity === 'blocking').map(strip),
    advice: findings.filter((f) => f.severity !== 'blocking').map(strip),
  };
}

// ── 실행 ─────────────────────────────────────────────────────────
function main(argv) {
  const opts = { json: false, failOn: 'blocking', whitelist: [] };
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--list') { process.stdout.write(JSON.stringify(RULES, null, 1) + '\n'); process.exit(0); }
    else if (a.startsWith('--fail-on=')) {
      opts.failOn = a.slice(10);
      if (!['blocking', 'all'].includes(opts.failOn)) die('--fail-on은 blocking 또는 all이다');
    } else if (a === '--whitelist') {
      const f = argv[++i];
      if (!f) die('--whitelist 뒤에 파일이 없다');
      opts.whitelist = readFile(f).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    } else if (a.startsWith('--')) die(`모르는 옵션: ${a}`);
    else files.push(a);
  }
  if (!files.length) die('사용: node check-ko-ai.mjs [--json] [--fail-on=blocking|all] [--whitelist <파일>] <회차 파일...> | --list');

  const results = files.map((f) => ({ file: f, ...analyze(readFile(f), opts) }));
  let failed = false;
  for (const r of results) if (opts.failOn === 'blocking' ? r.blocks.length : r.blocks.length + r.advice.length) failed = true;
  if (opts.json) process.stdout.write(JSON.stringify(results.length === 1 ? results[0] : results, null, 1) + '\n');
  else {
    const out = [];
    for (const r of results) {
      const s = r.stats;
      out.push(`AI 문형 검사: ${r.file}`);
      out.push(`  막힘 ${r.blocks.length}건, 제안 ${r.advice.length}건 (분량 공백 포함 ${s.chars}자, 지문 글자 ${s.narrationVisible}자(따옴표 밖, 공백·부호 제외), 지문 문장 ${s.sentences}개, 평균 ${s.meanSentence}자, 길이 변동 ${s.sentenceCv}, 대사 문단 ${s.dialogueParagraphs}개, 상태창 줄 ${s.statusLines}개)`);
      for (const [label, list] of [['막힘', r.blocks], ['제안', r.advice]]) {
        for (const f of list) {
          const uniq = f.lines ? [...new Set(f.lines)] : [f.line];
          const dens = f.perKilo != null ? ` (${f.count}회, 1천 자당 ${f.perKilo})` : '';
          out.push(`  [${label} ${f.code}] ${uniq.join('·')}행 ${f.layer}${dens}: ${f.excerpt}`);
          out.push(`      고칠 방향: ${f.hint}`);
        }
      }
    }
    process.stdout.write(out.join('\n') + '\n');
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === new URL(`file://${fs.realpathSync(process.argv[1])}`).href) main(process.argv.slice(2));
