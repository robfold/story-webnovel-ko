#!/usr/bin/env node
// 초반 회차 해부 카드 검사기 (wn-scan). Node 표준 라이브러리만 쓴다. 입력 파일을 고치지 않는다.
//
// 막는 것
//   C-EMPTY   머리 필수 줄, 열한 칸, 회차별 절단 표의 줄·칸이 비었다. 1화 절단 줄이 없다
//   C-SOURCE  판매처·주소가 공개 주소가 아니거나, 불법 공유·무단 업로드 사이트다
//   C-LOC     판단을 적은 칸에 위치가 없거나, 회차 안 판단의 위치에 N화가 없다
//   C-QUOTE   인용 하나가 100자를 넘거나, 한 칸의 인용이 세 개 이상이다
//   C-READ    읽힌 근거에 숫자도 「없음(이유)」도 없다
//   C-CUT     절단이 일곱 가지 유형 밖이다
//   C-RANGE   본 범위에 1화가 없다
// 제안: C-MECH(옮길 것이 비었다), C-LONG(칸이 160자를 넘는다), C-GUESS(본 것에 추측 말), C-NOT-MOVE(옮기지 않는 것이 비었다)
// 결과 코드: 0 통과, 1 막힘, 2 실행 오류.
//
// 사용:
//   node check-card.mjs <카드 파일...> [--json]
//   node check-card.mjs cells [--json]           열한 칸 이름(정본)
//   node check-card.mjs --list [--json]          코드 목록
//   node check-card.mjs stats <본문 파일...> [--count with-spaces|no-spaces|novelpia] [--json]
//
// 칸 이름과 코드의 뜻은 references/anatomy-card.md가 정한다. 자기 시험이 둘을 대조한다.

import fs from 'node:fs';
import { bodyLines, countText, parseLengthArgs } from '../../wn-write/scripts/length.mjs';

export const CELLS = ['한 줄 소개', '첫 장면', '결핍과 목표', '주인공의 무기', '장르 계약', '첫 사이다', '반응', '고구마 길이', '회차 모양', '설정 흘리기', '무료 구간 끝 갈고리'];
export const CUT_TYPES = ['위기', '폭로', '시한', '결정', '질문', '대사 중간', '없음'];
export const CODES = ['C-EMPTY', 'C-SOURCE', 'C-LOC', 'C-QUOTE', 'C-READ', 'C-CUT', 'C-RANGE', 'C-MECH', 'C-LONG', 'C-GUESS', 'C-NOT-MOVE'];

const COLUMNS = ['칸', '무엇을 했나', '위치', '옮길 것'];
const CUT_COLUMNS = ['회차', '절단', '끊은 자리', '다음 회차가 받는 법'];
const META_REQUIRED = ['작품', '판매처·주소', '본 범위', '확인 날짜', '읽힌 근거', '무료 구간'];
// 웹소설·웹툰 불법 공유와 무단 업로드로 알려진 곳. 판매처 공개 페이지가 아닌 사본은 근거로 쓰지 않는다.
const BANNED_HOSTS = ['booktoki', 'newtoki', 'manatoki', 'scribd.com', 'docdroid.net', 'z-lib', 'zlibrary', 'libgen', 'annas-archive', 'pdfdrive.com', 'mega.nz'];
const PLACEHOLDER = /^(\{\}|\{.*\}|tbd|todo|\.\.\.|…|-|<.*>)$/i;
const NONE = /^없음\s*\(.+\)$/;
// 회차 안 위치는 N화, 회차 밖 위치는 작품 페이지 쪽 자리다.
const LOC_MARK = /\d+\s*화|소개|작품\s*페이지|태그|키워드|회차\s*목록|공지/;
const GUESS = /것\s*같(?:다|았다|음)|듯하(?:다|였다)|듯싶|아마|짐작|추측/;
const MAX_QUOTE = 100;
const MAX_QUOTES_PER_CELL = 2;
const LONG_CELL = 160;

function fail(msg) {
  process.stderr.write(`오류: ${msg}\n`);
  process.exit(2);
}

function read(file) {
  try {
    if (!fs.statSync(file).isFile()) fail(`파일이 아니다: ${file}`);
    return fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  } catch (e) {
    if (e && e.code) fail(`읽을 수 없다(${e.code}): ${file}`);
    throw e;
  }
}

const isEmpty = (v) => !v || PLACEHOLDER.test(v.trim());
const splitRow = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());

export function parseCard(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const meta = {};
  const metaLine = {};
  const sections = {};
  let cur = null;
  lines.forEach((l, i) => {
    const n = i + 1;
    const h = l.match(/^##\s+(.+?)\s*$/);
    if (h) { cur = h[1]; sections[cur] = { line: n, lines: [] }; return; }
    if (cur) { sections[cur].lines.push({ n, text: l }); return; }
    const m = l.match(/^\s*-\s*([^:]+?)\s*:\s*(.*)$/);
    if (m) { meta[m[1]] = m[2].trim(); metaLine[m[1]] = n; }
  });
  return { meta, metaLine, sections, text: lines.join('\n') };
}

function table(section) {
  if (!section) return null;
  const rows = section.lines.filter((x) => x.text.trim().startsWith('|'));
  if (!rows.length) return null;
  return { line: rows[0].n, header: splitRow(rows[0].text), rows: rows.slice(2).map((x) => ({ n: x.n, cells: splitRow(x.text) })) };
}

function quotes(text) {
  const out = [];
  const re = /「([^」]*)」|『([^』]*)』|“([^”]*)”|"([^"\n]*)"/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1] ?? m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

// 「1~3화, 15화」 같은 범위에서 회차 번호를 모은다.
export function episodesIn(range) {
  const set = new Set();
  const s = String(range || '');
  const spans = /(\d+)\s*화?\s*[~\-–]\s*(\d+)\s*화/g;
  let m;
  while ((m = spans.exec(s))) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    for (let k = Math.min(a, b); k <= Math.max(a, b) && k - Math.min(a, b) < 5000; k++) set.add(k);
  }
  const singles = /(\d+)\s*화/g;
  while ((m = singles.exec(s))) set.add(Number(m[1]));
  const lists = /(\d+(?:\s*[·,]\s*\d+)+)\s*화/g;
  while ((m = lists.exec(s))) m[1].split(/[·,]/).forEach((x) => set.add(Number(x.trim())));
  return set;
}

export function checkCard(c) {
  const blocks = [];
  const advice = [];
  const block = (code, line, message) => blocks.push({ code, line: line ?? null, message });
  const advise = (code, line, message) => advice.push({ code, line: line ?? null, message });

  for (const key of META_REQUIRED) {
    if (isEmpty(c.meta[key])) block('C-EMPTY', c.metaLine[key], `머리 「${key}」가 비었다. 해당이 없으면 「없음(이유)」로 쓴다`);
  }
  const evidence = c.meta['읽힌 근거'] || '';
  if (!isEmpty(evidence) && !NONE.test(evidence) && !/\d/.test(evidence)) block('C-READ', c.metaLine['읽힌 근거'], '조회 수·선호작 수·순위 같은 숫자와 그 표시 위치가 없다. 없으면 「없음(이유)」로 쓴다');
  const src = c.meta['판매처·주소'] || '';
  if (!isEmpty(src) && !/https?:\/\/\S+/.test(src)) block('C-SOURCE', c.metaLine['판매처·주소'], '열 수 있는 공개 주소(https://…)가 없다');
  for (const [k, v] of Object.entries(c.meta)) {
    const host = BANNED_HOSTS.find((h) => (v || '').toLowerCase().includes(h));
    if (host) block('C-SOURCE', c.metaLine[k], `머리 「${k}」: 「${host}」는 불법 공유·무단 업로드 사이트다. 판매처 공개 페이지만 쓴다`);
  }
  const range = c.meta['본 범위'] || '';
  if (!isEmpty(range) && !NONE.test(range) && !episodesIn(range).has(1)) block('C-RANGE', c.metaLine['본 범위'], '본 범위에 1화가 없다. 초반 해부는 1화부터 본다');

  // 열한 칸
  const cells = table(c.sections['칸']);
  if (!cells || cells.header.join('|') !== COLUMNS.join('|')) {
    block('C-EMPTY', cells ? cells.line : c.sections['칸']?.line, `「## 칸」 표가 없거나 열이 다르다. 기대: ${COLUMNS.join(' | ')}`);
  } else {
    const byName = new Map(cells.rows.map((r) => [r.cells[0], r]));
    for (const name of CELLS) {
      const row = byName.get(name);
      if (!row) { block('C-EMPTY', cells.line, `칸 「${name}」 행이 없다`); continue; }
      const [, did, loc, mech] = row.cells;
      if (isEmpty(did)) { block('C-EMPTY', row.n, `칸 「${name}」 「무엇을 했나」가 비었다. 본 범위에 없으면 「없음(이유)」로 쓴다`); continue; }
      if (NONE.test(did)) continue;
      if (isEmpty(loc)) block('C-LOC', row.n, `칸 「${name}」에 위치가 없다. 다시 찾을 수 있게 N화와 자리를 쓴다`);
      else if (!LOC_MARK.test(loc)) block('C-LOC', row.n, `칸 「${name}」 위치 「${loc}」에 회차(N화)나 작품 페이지 쪽 자리가 없다`);
      for (const host of BANNED_HOSTS) if ((loc || '').toLowerCase().includes(host)) block('C-SOURCE', row.n, `칸 「${name}」 위치: 「${host}」는 불법 공유·무단 업로드 사이트다`);
      const qs = quotes([did, mech].join(' '));
      if (qs.length > MAX_QUOTES_PER_CELL) block('C-QUOTE', row.n, `칸 「${name}」의 인용이 ${qs.length}개다. 한 칸에 ${MAX_QUOTES_PER_CELL}개까지다`);
      if (isEmpty(mech)) advise('C-MECH', row.n, `칸 「${name}」 「옮길 것」이 비었다. 옮길 게 없으면 「없음(이유)」로 쓴다`);
      for (const v of [did, mech]) if (v && [...v].length > LONG_CELL) advise('C-LONG', row.n, `칸 「${name}」 길이가 ${[...v].length}자다. 카드는 기능만 짧게 적는다`);
      if (GUESS.test(did)) advise('C-GUESS', row.n, `칸 「${name}」 「무엇을 했나」에 추측 말이 있다. 본 것만 쓰고 추측은 「옮길 것」으로 옮긴다`);
    }
  }

  // 회차별 절단
  const cuts = table(c.sections['회차별 절단']);
  if (!cuts || cuts.header.join('|') !== CUT_COLUMNS.join('|')) {
    block('C-EMPTY', cuts ? cuts.line : c.sections['회차별 절단']?.line, `「## 회차별 절단」 표가 없거나 열이 다르다. 기대: ${CUT_COLUMNS.join(' | ')}`);
  } else {
    let hasFirst = false;
    for (const row of cuts.rows) {
      const [ep, cut, where, next] = row.cells;
      const m = (ep || '').match(/^(\d+)\s*화/);
      if (!m) { block('C-EMPTY', row.n, `회차 칸 「${ep || ''}」: N화로 쓴다`); continue; }
      if (Number(m[1]) === 1) hasFirst = true;
      if (isEmpty(cut)) block('C-EMPTY', row.n, `${ep} 절단이 비었다. 끊지 않았으면 「없음」이다`);
      else if (!CUT_TYPES.includes(cut)) block('C-CUT', row.n, `${ep} 절단 「${cut}」: 유형 밖이다. ${CUT_TYPES.join(', ')} 가운데 하나를 쓴다`);
      if (cut !== '없음' && isEmpty(where)) block('C-LOC', row.n, `${ep} 끊은 자리가 없다`);
      if (isEmpty(next)) block('C-EMPTY', row.n, `${ep} 「다음 회차가 받는 법」이 비었다. 안 봤으면 「없음(본 범위 밖)」이다`);
      const qs = quotes([where, next].join(' '));
      if (qs.length > MAX_QUOTES_PER_CELL) block('C-QUOTE', row.n, `${ep} 줄의 인용이 ${qs.length}개다. 한 줄에 ${MAX_QUOTES_PER_CELL}개까지다`);
    }
    if (!hasFirst) block('C-EMPTY', cuts.line, '1화 절단 줄이 없다');
  }

  // 인용 길이는 카드 전체에서 본다.
  const lines = c.text.split('\n');
  lines.forEach((l, i) => {
    for (const q of quotes(l)) {
      const n = [...q].length;
      if (n > MAX_QUOTE) block('C-QUOTE', i + 1, `인용이 ${n}자다. ${MAX_QUOTE}자 안으로 줄이고 나머지는 위치로만 가리킨다: ${[...q].slice(0, 20).join('')}…`);
    }
  });

  const notMove = (c.sections['옮기지 않는 것']?.lines || []).map((x) => x.text.match(/^\s*-\s+(.*)$/)?.[1]?.trim()).filter((v) => v && !PLACEHOLDER.test(v));
  if (!notMove.length) advise('C-NOT-MOVE', c.sections['옮기지 않는 것']?.line, '「## 옮기지 않는 것」이 비었다. 두고 올 인물·설정·사건 순서·대사를 적는다');
  return { blocks, advice };
}

// 회차 본문의 잰 값. 막지 않고 숫자만 낸다.
export function stats(text, mode = 'with-spaces') {
  const paras = bodyLines(text).map((x) => ({ line: x.line, text: x.text.trim() })).filter((x) => x.text);
  const lens = paras.map((p) => countText(p.text, 'with-spaces')).sort((a, b) => a - b);
  const median = lens.length ? (lens.length % 2 ? lens[(lens.length - 1) / 2] : (lens[lens.length / 2 - 1] + lens[lens.length / 2]) / 2) : 0;
  const isDialogue = (t) => /^[“"]/.test(t);
  const dialogue = paras.filter((p) => isDialogue(p.text)).length;
  const firstIdx = paras.findIndex((p) => isDialogue(p.text));
  const before = firstIdx < 0 ? paras : paras.slice(0, firstIdx);
  return {
    count: mode,
    length: countText(paras.map((p) => p.text).join(''), mode),
    paragraphs: paras.length,
    median_paragraph: median,
    dialogue_ratio: paras.length ? Math.round((dialogue / paras.length) * 1000) / 1000 : 0,
    first_dialogue_paragraph: firstIdx < 0 ? null : firstIdx + 1,
    first_dialogue_line: firstIdx < 0 ? null : paras[firstIdx].line,
    chars_before_first_dialogue: firstIdx < 0 ? null : countText(before.map((p) => p.text).join(''), mode),
    inner_lines: paras.filter((p) => /^[‘']/.test(p.text)).length,
    status_lines: paras.filter((p) => /^\[/.test(p.text)).length,
  };
}

function print(json, value, plain) {
  process.stdout.write(json ? JSON.stringify(value, null, 1) + '\n' : plain + '\n');
}

function main(argv) {
  const json = argv.includes('--json');
  if (argv.includes('--list')) { print(json, CODES, CODES.join('\n')); process.exit(0); }
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') continue;
    if (['--count', '--min', '--target'].includes(argv[i])) { i++; continue; }
    args.push(argv[i]);
  }
  if (!args.length) fail('사용: node check-card.mjs <카드 파일...> [--json] | cells | --list | stats <본문 파일...> [--count …]');
  if (args[0] === 'cells') { print(json, CELLS, CELLS.join('\n')); process.exit(0); }
  if (args[0] === 'stats') {
    let mode;
    try { ({ mode } = parseLengthArgs(argv)); } catch (e) { fail(e.message); }
    const files = args.slice(1);
    if (!files.length) fail('사용: node check-card.mjs stats <본문 파일...> [--count with-spaces|no-spaces|novelpia] [--json]');
    const results = files.map((f) => ({ file: f, ...stats(read(f), mode) }));
    const plain = results.map((r) => `잰 값: ${r.file} — 분량 ${r.length}자(${r.count}), 문단 ${r.paragraphs}개, 문단 길이 가운데값 ${r.median_paragraph}자, 대사 문단 비율 ${r.dialogue_ratio}, 첫 대사 ${r.first_dialogue_paragraph === null ? '없음' : `${r.first_dialogue_paragraph}번째 문단(${r.first_dialogue_line}행), 그 앞 ${r.chars_before_first_dialogue}자`}, 속말 줄 ${r.inner_lines}, 상태창 줄 ${r.status_lines}`).join('\n');
    print(json, results.length === 1 ? { ok: true, ...results[0] } : { ok: true, results }, plain);
    process.exit(0);
  }
  const results = args.map((f) => ({ file: f, ...checkCard(parseCard(read(f))) }));
  const ok = results.every((r) => !r.blocks.length);
  const out = [];
  for (const r of results) {
    out.push(`해부 카드 검사: ${r.file} — ${r.blocks.length ? `막힘 ${r.blocks.length}건` : '통과'}${r.advice.length ? `, 제안 ${r.advice.length}건` : ''}`);
    for (const b of r.blocks) out.push(`  [막힘 ${b.code}]${b.line ? ` ${b.line}행` : ''}: ${b.message}`);
    for (const a of r.advice) out.push(`  [제안 ${a.code}]${a.line ? ` ${a.line}행` : ''}: ${a.message}`);
  }
  print(json, results.length === 1 ? { ok, ...results[0] } : { ok, results }, out.join('\n'));
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === new URL(`file://${fs.realpathSync(process.argv[1])}`).href) main(process.argv.slice(2));
