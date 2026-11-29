#!/usr/bin/env node
// 장편 웹소설 바이블·회차 설계·본문 검사기 (wn-write). Node 표준 라이브러리만 쓴다.
//
// 코드 뜻과 막힘/제안 구분은 ../references/checks.md 「설계·본문 검사」 표에 있다.
// 결과 코드: 0 통과, 1 막힘, 2 실행 오류. 검사기는 입력 파일을 고치지 않는다.
//
// 사용:
//   node check.mjs bible <바이블> [--json]
//   node check.mjs design <회차 설계 카드> [--json]
//   node check.mjs body <회차 본문> [--design <회차 설계 카드>] [--count with-spaces|no-spaces|novelpia] [--min N] [--target N] [--json]
//   node check.mjs --list            검사기가 아는 코드 목록(정본 순서)
//
// 설계 문장 복붙 판정은 원본 oh-story-claudecode(MIT) check-outline-copy.js의 기준(연속 15자 초과)을
// 한국어에 맞게 옮긴 논픽션판 기준(한글·영문·숫자만 남겨 연속 16자)을 쓴다. 설계 카드 칸은
// 원본 check-outline-contract.js가 세부 개요에서 보는 칸(핵심 사건, 목표 정서, 주인공 목표, 장 끝)을
// 한국어 회차 설계 카드로 옮긴 것이다. 분량은 ./length.mjs로 센다.

import fs from 'node:fs';
import { bodyLines, countBody, parseLengthArgs, judgeLength } from './length.mjs';

// 정본 순서. ../references/checks.md 「설계·본문 검사」 표 첫 열과 같아야 한다. 자기 시험이 대조한다.
export const CODES = [
  'D-BIBLE', 'D-WEAPON', 'D-LOGLINE',
  'D-FIELD', 'D-SAIDA', 'D-CUT', 'D-CUT-FIRST', 'D-MUST', 'D-SCENE', 'D-SCENE-MANY', 'D-NEW', 'D-ASK', 'D-LONG',
  'B-META', 'B-TITLE', 'B-HEADING', 'B-LENGTH', 'B-LENGTH-RANGE', 'B-COPY', 'B-ENG', 'B-ENG-SOFT', 'B-WALL', 'B-MIX',
];

export const CUTS = ['위기', '폭로', '시한', '결정', '질문', '대사 중간', '없음'];
export const GRADES = ['그냥 쓴다', '쓰고 원장에 적는다', '먼저 작가에게 묻는다'];
const HEAD_FIELDS = ['회차', '권', '분량 목표', '시간·장소', '시점', '주인공 목표', '이 화의 사이다', '절단', '마지막 장면'];
const SCENE_COLUMNS = ['장면', '장소·인물', '위기', '해소', '다음 위기'];
const NEW_COLUMNS = ['요소', '등급', '처리'];
const BIBLE_SECTIONS = ['장르 계약', '한 줄 소개', '주인공', '주인공의 무기', '세계 규칙', '주요 인물', '판매처·분량·주기', '문체 기준'];
const WEAPON_COLUMNS = ['무기', '규칙', '한계', '대가', '처음 쓰는 회차'];

const PLACEHOLDER = /^(\{.*\}|<.*>|tbd|todo|\.\.\.|…|-|\?)$/i;
const MIN_RUN = 16;
const LONG_CELL = 120;
const MANY_SCENES = 2;
const LOGLINE_CHARS = 100;
const WALL_CHARS = 300;
const WALL_SENTENCES = 4;
const WALL_SENTENCE_CHARS = 200; // 문장 수 조건은 이만큼 길 때만 본다. 짧은 문장이 모인 문단은 벽이 아니다
const MIX_NARRATION = 30;
const LEDGER_TARGET = /\b[RF]\d{2,}\b|인물|장기 규칙|떡밥/;

// 본문 공정어. 대사(따옴표 안)는 보지 않는다.
const AFTER_HWA = '(?=\\s|$|[.,!?…”"’\'」』)\\]]|에서|에|의|는|은|도|를|을|부터|까지|로|만)';
const ENG_BLOCK = [
  new RegExp(`(?:이번|지난|다음)\\s?화${AFTER_HWA}`, 'g'),
  /(?:이번|지난|다음)\s?회차/g,
  /회차\s?설계|설계\s?카드|세부\s?개요|권\s?개요|연재\s?원장|복선/g,
];
const ENG_SOFT = [/독자/g, /떡밥/g, /클리셰/g];

function fail(msg) {
  process.stderr.write(`오류: ${msg}\n`);
  process.exit(2);
}

function read(path) {
  try {
    if (!fs.statSync(path).isFile()) fail(`파일이 아니다: ${path}`);
    return fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  } catch (e) {
    if (e && e.code) fail(`읽을 수 없다(${e.code}): ${path}`);
    throw e;
  }
}

const isEmpty = (v) => v === undefined || v === null || !String(v).trim() || PLACEHOLDER.test(String(v).trim());
const item = (code, line, where, message) => ({ code, line: line ?? null, where, message });

// `## 이름` 절로 나눈다. 줄 번호(1부터)를 같이 둔다.
function sections(text) {
  const out = { head: [], parts: {}, at: {} };
  let cur = null;
  text.split('\n').forEach((line, i) => {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) { cur = h[1]; out.parts[cur] = []; out.at[cur] = i + 1; return; }
    (cur ? out.parts[cur] : out.head).push({ line: i + 1, text: line });
  });
  return out;
}

function splitRow(line) {
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return body.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

function table(lines) {
  const t = (lines || []).filter((l) => l.text.trim().startsWith('|'));
  if (!t.length) return null;
  return { header: splitRow(t[0].text), headerLine: t[0].line, rows: t.slice(2).map((l) => ({ line: l.line, cells: splitRow(l.text) })) };
}

function bullets(lines) {
  return (lines || [])
    .map((l) => ({ line: l.line, text: l.text.match(/^\s*-\s+(.*)$/)?.[1]?.trim() }))
    .filter((b) => b.text !== undefined);
}

const meaningful = (bs) => bs.filter((b) => !isEmpty(b.text));
const sameColumns = (h, want) => h && h.length === want.length && h.every((c, i) => c === want[i]);

// ---------- 바이블 ----------

export function checkBible(text) {
  const s = sections(text);
  const blocks = [];
  const advice = [];
  for (const name of BIBLE_SECTIONS) {
    if (!(name in s.parts)) { blocks.push(item('D-BIBLE', null, `「## ${name}」`, '절이 없다')); continue; }
    const content = s.parts[name].filter((l) => l.text.trim() && !isEmpty(l.text.replace(/^\s*-\s*/, '').replace(/^[^:]+:\s*/, '')));
    if (!content.length) blocks.push(item('D-BIBLE', s.at[name], `「## ${name}」`, '내용이 없다'));
  }
  if ('주인공의 무기' in s.parts) {
    const t = table(s.parts['주인공의 무기']);
    const none = meaningful(bullets(s.parts['주인공의 무기'])).some((b) => /^없음/.test(b.text));
    if (!t) {
      if (!none) blocks.push(item('D-WEAPON', s.at['주인공의 무기'], '「## 주인공의 무기」', '무기 표가 없다. 무기가 없는 작품이면 「- 없음(이유)」를 적는다'));
    } else if (!sameColumns(t.header, WEAPON_COLUMNS)) {
      blocks.push(item('D-WEAPON', t.headerLine, '무기 표 머리', `열이 다르다. 기대: ${WEAPON_COLUMNS.join(' | ')}`));
    } else if (!t.rows.length) {
      blocks.push(item('D-WEAPON', t.headerLine, '무기 표', '행이 없다'));
    } else {
      for (const r of t.rows) {
        for (const col of ['규칙', '한계', '대가']) {
          const v = r.cells[WEAPON_COLUMNS.indexOf(col)];
          if (isEmpty(v)) blocks.push(item('D-WEAPON', r.line, `무기 「${r.cells[0] || '?'}」 「${col}」`, '비어 있다'));
          else if (col !== '규칙' && /^없음/.test(v)) blocks.push(item('D-WEAPON', r.line, `무기 「${r.cells[0] || '?'}」 「${col}」`, '한계와 대가가 없는 무기는 고구마를 만들지 못하고 주인공의 판단을 대신한다'));
        }
      }
    }
  }
  if ('한 줄 소개' in s.parts) {
    const lines = s.parts['한 줄 소개'].filter((l) => l.text.trim());
    const joined = lines.map((l) => l.text.replace(/^\s*-\s*/, '').trim()).join(' ');
    if (lines.length > 1 || [...joined].length > LOGLINE_CHARS) advice.push(item('D-LOGLINE', s.at['한 줄 소개'], '「## 한 줄 소개」', `${lines.length}줄, ${[...joined].length}자. 한 줄, ${LOGLINE_CHARS}자 안으로 줄인다`));
  }
  return { blocks, advice };
}

// ---------- 회차 설계 ----------

export function parseDesign(text) {
  const s = sections(text);
  const meta = {};
  const metaLine = {};
  for (const l of s.head) {
    const m = l.text.match(/^\s*-\s*([^:]+?)\s*:\s*(.*)$/);
    if (m) { meta[m[1]] = m[2].trim(); metaLine[m[1]] = l.line; }
  }
  return {
    s, meta, metaLine,
    scenes: table(s.parts['장면']),
    newItems: s.parts['새 요소'],
    decisions: s.parts['작가 결정'],
    verbatim: meaningful(bullets(s.parts['원문 그대로'])).map((b) => b.text),
  };
}

export function checkDesign(d) {
  const blocks = [];
  const advice = [];
  const { meta, metaLine, s } = d;
  const long = (v, line, where) => { if (v && [...v].length > LONG_CELL) advice.push(item('D-LONG', line, where, `${[...v].length}자. 설계에는 기능만 쓴다`)); };

  for (const key of HEAD_FIELDS) {
    if (!(key in meta)) blocks.push(item('D-FIELD', null, `머리 「${key}」`, '칸이 없다'));
    else if (isEmpty(meta[key])) blocks.push(item('D-FIELD', metaLine[key], `머리 「${key}」`, '비어 있다'));
    else long(meta[key], metaLine[key], `머리 「${key}」`);
  }
  const ep = meta['회차'];
  if (!isEmpty(ep) && !/^[1-9]\d*$/.test(ep)) blocks.push(item('D-FIELD', metaLine['회차'], '머리 「회차」', `양의 정수가 아니다: ${ep}`));
  if (!isEmpty(meta['분량 목표']) && !/\d/.test(meta['분량 목표'])) blocks.push(item('D-FIELD', metaLine['분량 목표'], '머리 「분량 목표」', '숫자가 없다. 목표 글자 수와 세는 법을 적는다'));
  if (!('작가 결정' in s.parts)) blocks.push(item('D-FIELD', null, '「## 작가 결정」', '절이 없다. 정한 것이 없으면 「- 없음」을 적는다'));

  const saida = meta['이 화의 사이다'];
  if (!isEmpty(saida) && /^없음\s*[.。]?\s*$/.test(saida)) blocks.push(item('D-SAIDA', metaLine['이 화의 사이다'], '머리 「이 화의 사이다」', '「없음」만 있다. 없으면 이유를 같이 적는다'));

  const cut = meta['절단'];
  if (!isEmpty(cut)) {
    if (!CUTS.includes(cut)) blocks.push(item('D-CUT', metaLine['절단'], '머리 「절단」', `유형 밖이다: ${cut}. 쓸 수 있는 것: ${CUTS.join(', ')}`));
    else if (cut === '없음' && ep === '1') blocks.push(item('D-CUT-FIRST', metaLine['절단'], '머리 「절단」', '1화는 절단을 반드시 둔다'));
  }

  for (const name of ['반드시 일어날 일', '일어나면 안 될 일']) {
    if (!(name in s.parts)) { blocks.push(item('D-MUST', null, `「## ${name}」`, '절이 없다')); continue; }
    const bs = meaningful(bullets(s.parts[name]));
    if (!bs.length) blocks.push(item('D-MUST', s.at[name], `「## ${name}」`, name === '일어나면 안 될 일' ? '비어 있다. 없으면 「- 없음」을 적는다' : '비어 있다'));
    else if (name === '반드시 일어날 일' && bs.every((b) => /^없음/.test(b.text))) blocks.push(item('D-MUST', s.at[name], `「## ${name}」`, '반드시 일어날 일이 없는 회차는 하는 일이 없다'));
    bs.forEach((b) => long(b.text, b.line, `「${name}」`));
  }

  const sc = d.scenes;
  if (!('장면' in s.parts) || !sc) blocks.push(item('D-SCENE', s.at['장면'] ?? null, '「## 장면」', '장면 표가 없다'));
  else if (!sameColumns(sc.header, SCENE_COLUMNS)) blocks.push(item('D-SCENE', sc.headerLine, '장면 표 머리', `열이 다르다. 기대: ${SCENE_COLUMNS.join(' | ')}`));
  else if (!sc.rows.length) blocks.push(item('D-SCENE', sc.headerLine, '장면 표', '행이 없다'));
  else {
    sc.rows.forEach((r, i) => SCENE_COLUMNS.forEach((col, j) => {
      const v = r.cells[j];
      if (isEmpty(v)) blocks.push(item('D-SCENE', r.line, `장면 ${i + 1}행 「${col}」`, '비어 있다'));
      else if (j > 0) long(v, r.line, `장면 ${i + 1}행 「${col}」`);
    }));
    if (sc.rows.length > MANY_SCENES) advice.push(item('D-SCENE-MANY', sc.headerLine, '장면 표', `장면 ${sc.rows.length}개. 공백 포함 5,000자 회차의 주 장면은 1~2개다. 큰 장면은 두 회차로 나눈다`));
  }

  const decisions = meaningful(bullets(d.decisions)).filter((b) => !/^없음/.test(b.text));
  if (!('새 요소' in s.parts)) blocks.push(item('D-NEW', null, '「## 새 요소」', '절이 없다. 새 요소가 없으면 「- 없음」을 적는다'));
  else {
    const t = table(d.newItems);
    const none = meaningful(bullets(d.newItems)).some((b) => /^없음/.test(b.text));
    if (!t && !none) blocks.push(item('D-NEW', s.at['새 요소'], '「## 새 요소」', '표도 「- 없음」도 없다'));
    else if (t && !sameColumns(t.header, NEW_COLUMNS)) blocks.push(item('D-NEW', t.headerLine, '새 요소 표 머리', `열이 다르다. 기대: ${NEW_COLUMNS.join(' | ')}`));
    else if (t) {
      t.rows.forEach((r) => {
        const [name, grade, how] = r.cells;
        const where = `새 요소 「${name || '?'}」`;
        if (isEmpty(name)) blocks.push(item('D-NEW', r.line, where, '「요소」가 비어 있다'));
        if (!GRADES.includes(grade)) { blocks.push(item('D-NEW', r.line, where, `등급 밖이다: ${grade || '(빈 칸)'}. 쓸 수 있는 것: ${GRADES.join(', ')}`)); return; }
        if (grade === '쓰고 원장에 적는다' && (isEmpty(how) || !LEDGER_TARGET.test(how))) blocks.push(item('D-NEW', r.line, where, '원장 어디에 적는지(ID R01·F001, 「인물」) 「처리」에 없다'));
        if (grade === '먼저 작가에게 묻는다') {
          const m = (how || '').match(/^작가 결정\s*(\d+)$/);
          if (!m) blocks.push(item('D-ASK', r.line, where, '작가 답을 받기 전이다. 이 요소가 든 회차는 본문으로 넘기지 않는다'));
          else if (Number(m[1]) < 1 || Number(m[1]) > decisions.length) blocks.push(item('D-ASK', r.line, where, `「작가 결정」 절에 ${m[1]}번째 항목이 없다`));
        }
      });
    }
  }
  decisions.forEach((b) => long(b.text, b.line, '「작가 결정」'));
  return { blocks, advice };
}

// ---------- 본문 ----------

const QUOTES_ALL = /“[^”]*”|"[^"\n]*"|‘[^’]*’|'[^'\n]*'|「[^」]*」|『[^』]*』/g;
const QUOTES_DOUBLE = /“[^”]*”|"[^"\n]*"/g;
const SENT_END = /(?:[.?!]+|…+)(?=\s|$|[”"’'」』)\]])/g;

function normalize(text) {
  const chars = [];
  const pos = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (/[가-힣A-Za-z0-9]/.test(c)) { chars.push(c.toLowerCase()); pos.push(i); }
  }
  return { s: chars.join(''), pos };
}

// 복붙을 볼 설계 칸. 이름·장소처럼 본문에 그대로 나와야 하는 칸은 뺀다.
function designPieces(d) {
  const out = [];
  for (const key of ['주인공 목표', '이 화의 사이다', '마지막 장면']) if (!isEmpty(d.meta[key])) out.push({ where: `설계 머리 「${key}」`, text: d.meta[key] });
  for (const name of ['반드시 일어날 일', '일어나면 안 될 일', '작가 결정']) {
    meaningful(bullets(d.s.parts[name])).forEach((b, i) => out.push({ where: `설계 「${name}」 ${i + 1}번째`, text: b.text }));
  }
  if (d.scenes && sameColumns(d.scenes.header, SCENE_COLUMNS)) {
    d.scenes.rows.forEach((r, i) => ['위기', '해소', '다음 위기'].forEach((col) => {
      const v = r.cells[SCENE_COLUMNS.indexOf(col)];
      if (!isEmpty(v)) out.push({ where: `설계 장면 ${i + 1}행 「${col}」`, text: v });
    }));
  }
  return out;
}

export function checkBody(bodyText, d, lengthOpt) {
  const blocks = [];
  const advice = [];
  const raw = bodyText.split('\n');

  // 머리줄
  const firstReal = raw.findIndex((l) => l.trim());
  if (firstReal < 0 || !/^>\s*wn-write v\d+\.\d+/.test(raw[firstReal])) advice.push(item('B-META', firstReal >= 0 ? firstReal + 1 : null, '맨 위 머리줄', '「> wn-write v0.1 · 설계: <설계 카드 경로>」가 없다'));

  // 제목 줄과 추가 제목. 주석 안과 `## 작가 메모` 뒤는 보지 않는다.
  const noComments = bodyText.replace(/<!--[\s\S]*?-->/g, (m) => '\n'.repeat((m.match(/\n/g) || []).length)).split('\n');
  const memoAt = noComments.findIndex((l) => /^##\s+작가 메모\s*$/.test(l));
  const scope = memoAt >= 0 ? noComments.slice(0, memoAt) : noComments;
  const headings = scope.map((l, i) => ({ line: i + 1, text: l })).filter((x) => /^#{1,6}\s/.test(x.text));
  const title = headings[0];
  if (!title || !/^#\s/.test(title.text)) blocks.push(item('B-TITLE', title?.line, '제목 줄', '「# N화. 제목」 줄이 없다'));
  else {
    const m = title.text.match(/^#\s+([1-9]\d*)화\.\s+\S/);
    if (!m) blocks.push(item('B-TITLE', title.line, '제목 줄', `형식이 다르다: ${title.text}. 기대: # N화. 제목`));
    else if (d && /^[1-9]\d*$/.test(d.meta['회차'] || '') && m[1] !== d.meta['회차']) blocks.push(item('B-TITLE', title.line, '제목 줄', `제목은 ${m[1]}화, 설계 카드는 ${d.meta['회차']}화다`));
  }
  for (const h of headings.slice(title ? 1 : 0)) blocks.push(item('B-HEADING', h.line, '본문 제목', `본문 안에 제목을 더 두지 않는다: ${h.text}. 장면 전환은 빈 줄과 ***로 한다`));

  // 분량
  const count = countBody(bodyText, lengthOpt.mode);
  const j = judgeLength(count, lengthOpt);
  if (j.level === 'block') blocks.push(item('B-LENGTH', null, '분량', `${lengthOpt.mode} ${count}자. ${j.reason}`));
  else if (j.level === 'advice') advice.push(item('B-LENGTH-RANGE', null, '분량', `${lengthOpt.mode} ${count}자. ${j.reason}`));

  // 줄마다: 공정어, 문단 벽, 대사·지문 섞임
  const lines = bodyLines(bodyText).filter((x) => x.text.trim());
  for (const { line, text } of lines) {
    const narration = text.replace(QUOTES_ALL, ' ');
    for (const re of ENG_BLOCK) for (const m of narration.matchAll(re)) blocks.push(item('B-ENG', line, '본문', `지문에 공정어 「${m[0]}」. 이야기 밖의 말을 본문에 쓰지 않는다`));
    for (const re of ENG_SOFT) for (const m of narration.matchAll(re)) advice.push(item('B-ENG-SOFT', line, '본문', `지문에 「${m[0]}」. 이야기 속 말이면 두고, 작품 밖 말이면 지운다`));
    const chars = [...text.trim()].length;
    const sentences = (text.match(SENT_END) || []).length || 1;
    if (chars > WALL_CHARS || (sentences > WALL_SENTENCES && chars > WALL_SENTENCE_CHARS)) advice.push(item('B-WALL', line, '문단', `${chars}자, ${sentences}문장. 모바일 문단은 1~3문장이다. 나눈다`));
    const rest = text.replace(QUOTES_DOUBLE, '').trim();
    if (rest !== text.trim() && [...rest].length >= MIX_NARRATION) advice.push(item('B-MIX', line, '문단', `대사와 지문 ${[...rest].length}자가 한 줄에 있다. 대사와 지문은 줄을 나눈다`));
  }

  // 설계 복붙
  if (d) {
    let body = lines.map((x) => x.text).join('\n');
    for (const q of d.verbatim) {
      const core = q.replace(/^["“「『'‘]+|["”」』'’]+$/g, '');
      if (core) body = body.split(core).join('\u0000');
    }
    const grams = new Map();
    for (const p of designPieces(d)) {
      const { s } = normalize(p.text);
      for (let k = 0; k + MIN_RUN <= s.length; k++) {
        const g = s.slice(k, k + MIN_RUN);
        if (!grams.has(g)) grams.set(g, p.where);
      }
    }
    for (const part of body.split('\u0000')) {
      const { s, pos } = normalize(part);
      let k = 0;
      while (k + MIN_RUN <= s.length) {
        const src = grams.get(s.slice(k, k + MIN_RUN));
        if (!src) { k++; continue; }
        let end = k + MIN_RUN;
        while (end < s.length && grams.has(s.slice(end - MIN_RUN + 1, end + 1))) end++;
        const snippet = part.slice(pos[k], pos[end - 1] + 1).replace(/\s+/g, ' ');
        blocks.push(item('B-COPY', null, src, `${end - k}자 같다: ${snippet.slice(0, 80)}. 설계에는 기능만 두고 문장은 본문에서 새로 쓴다`));
        k = end;
      }
    }
  }
  return { blocks, advice, length: { mode: lengthOpt.mode, count, min: lengthOpt.min, target: lengthOpt.target } };
}

// ---------- 실행 ----------

function optValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function main(argv) {
  const json = argv.includes('--json');
  if (argv.includes('--list')) {
    process.stdout.write(JSON.stringify(CODES) + '\n');
    process.exit(0);
  }
  const valueOpts = new Set(['--design', '--count', '--min', '--target']);
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (valueOpts.has(argv[i])) { i++; continue; }
    if (argv[i].startsWith('--')) continue;
    pos.push(argv[i]);
  }
  const [mode, file] = pos;
  const usage = '사용: node check.mjs bible <바이블> | design <설계 카드> | body <본문> [--design <설계 카드>] [--count with-spaces|no-spaces|novelpia] [--min N] [--target N] | --list [--json]';
  if (!['bible', 'design', 'body'].includes(mode) || !file) fail(usage);

  let r;
  if (mode === 'bible') r = checkBible(read(file));
  else if (mode === 'design') r = checkDesign(parseDesign(read(file)));
  else {
    let lengthOpt;
    try { lengthOpt = parseLengthArgs(argv); } catch (e) { fail(e.message); }
    const designPath = optValue(argv, '--design');
    const d = designPath ? parseDesign(read(designPath)) : null;
    r = checkBody(read(file), d, lengthOpt);
  }
  const result = { mode, file, ok: r.blocks.length === 0, blocks: r.blocks, advice: r.advice };
  if (r.length) result.length = r.length;
  if (json) process.stdout.write(JSON.stringify(result, null, 1) + '\n');
  else {
    const out = [`${mode} 검사: ${result.ok ? '통과' : `막힘 ${r.blocks.length}건`}${r.advice.length ? `, 제안 ${r.advice.length}건` : ''}`];
    if (r.length) out.push(`  분량: ${r.length.mode} ${r.length.count}자 (하한 ${r.length.min}${r.length.target ? `, 목표 ${r.length.target}` : ''})`);
    const at = (x) => (x.line ? `${x.line}행 ` : '');
    for (const b of r.blocks) out.push(`  [막힘 ${b.code}] ${at(b)}${b.where}: ${b.message}`);
    for (const a of r.advice) out.push(`  [제안 ${a.code}] ${at(a)}${a.where}: ${a.message}`);
    process.stdout.write(out.join('\n') + '\n');
  }
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === new URL(`file://${fs.realpathSync(process.argv[1])}`).href) main(process.argv.slice(2));
