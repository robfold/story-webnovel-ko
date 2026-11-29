#!/usr/bin/env node
// 연재 원장 검사기 (wn-write). Node 표준 라이브러리만 쓴다.
//
// 원장 형식은 ../references/terms.md 「연재 원장 형식」, 코드 뜻은 ../references/checks.md 「원장 검사」 표에 있다.
// 원본 oh-story-claudecode(MIT) story-long-write의 추적 거래(tracking_commit.js: 회차 결과, 인물 변화,
// 떡밥 상태, 장기 제약, 다음 회차 약속)를 마크다운 표 네 개로 줄였다. 원장을 고치는 일은 회차 확정
// 절차(../references/commit.md)가 하고, 이 검사기는 읽기만 한다.
// 결과 코드: 0 통과, 1 막힘, 2 실행 오류.
//
// 사용:
//   node check-ledger.mjs <연재원장.md> [--episodes <회차 폴더>] [--goguma N] [--json]
//   node check-ledger.mjs --list

import fs from 'node:fs';
import path from 'node:path';
import { countBody } from './length.mjs';
import { CUTS } from './check.mjs';

// 정본 순서. ../references/checks.md 「원장 검사」 표 첫 열과 같아야 한다. 자기 시험이 대조한다.
export const CODES = [
  'L-TABLE', 'L-EMPTY', 'L-ID', 'L-NUM', 'L-STATUS', 'L-HARVEST', 'L-EPISODE', 'L-CUT', 'L-CUT-FIRST', 'L-REF',
  'L-OVERDUE', 'L-GOGUMA', 'L-LENGTH-DIFF',
];

// 표마다: 열, `-`를 허용하는 열, 숫자 열(회차 번호), `-`를 허용하는 숫자 열.
const TABLES = {
  '장기 규칙': { cols: ['ID', '규칙', '처음 회차', '상태'], dash: [], ep: ['처음 회차'] },
  '인물': { cols: ['이름', '처음 회차', '마지막 회차', '지금 상태', '아는 것'], dash: ['아는 것'], ep: ['처음 회차', '마지막 회차'] },
  '떡밥': { cols: ['ID', '내용', '심은 회차', '거둘 회차', '상태', '거둔 회차'], dash: ['거둘 회차', '거둔 회차'], ep: ['심은 회차', '거둘 회차', '거둔 회차'] },
  '회차 기록': { cols: ['회차', '제목', '결과', '사이다', '절단', '새로 참이 된 것', '분량'], dash: ['새로 참이 된 것'], ep: ['회차'] },
};
const RULE_STATUS = ['유효', '폐기'];
const SEED_STATUS = ['심음', '일부 거둠', '거둠', '버림'];
const EP_FILE = /^(\d{3,4})(?:_v(\d+))?\.md$/;

function fail(msg) {
  process.stderr.write(`오류: ${msg}\n`);
  process.exit(2);
}

function read(p) {
  try {
    if (!fs.statSync(p).isFile()) fail(`파일이 아니다: ${p}`);
    return fs.readFileSync(p, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  } catch (e) {
    if (e && e.code) fail(`읽을 수 없다(${e.code}): ${p}`);
    throw e;
  }
}

const item = (code, line, where, message) => ({ code, line: line ?? null, where, message });

function splitRow(line) {
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return body.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

export function parseLedger(text) {
  const parts = {};
  let cur = null;
  text.split('\n').forEach((line, i) => {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) { cur = h[1]; parts[cur] = { at: i + 1, lines: [] }; return; }
    if (cur) parts[cur].lines.push({ line: i + 1, text: line });
  });
  const tables = {};
  for (const [name, p] of Object.entries(parts)) {
    const t = p.lines.filter((l) => l.text.trim().startsWith('|'));
    tables[name] = { at: p.at, header: t.length ? splitRow(t[0].text) : null, headerLine: t[0]?.line, rows: t.slice(2).map((l) => ({ line: l.line, cells: splitRow(l.text) })) };
  }
  return tables;
}

const isNum = (v) => /^[1-9]\d*$/.test(v);

export function checkLedger(text, opt = {}) {
  const goguma = opt.goguma ?? 3;
  const blocks = [];
  const advice = [];
  const parsed = parseLedger(text);
  const ok = {};
  const rec = {};

  for (const [name, spec] of Object.entries(TABLES)) {
    const t = parsed[name];
    if (!t) { blocks.push(item('L-TABLE', null, `「## ${name}」`, '표가 없다')); continue; }
    if (!t.header) { blocks.push(item('L-TABLE', t.at, `「## ${name}」`, '표가 없다')); continue; }
    if (t.header.length !== spec.cols.length || !t.header.every((c, i) => c === spec.cols[i])) {
      blocks.push(item('L-TABLE', t.headerLine, `「${name}」 표 머리`, `열이 다르다. 기대: ${spec.cols.join(' | ')}`));
      continue;
    }
    ok[name] = true;
    rec[name] = [];
    for (const r of t.rows) {
      if (r.cells.length !== spec.cols.length) { blocks.push(item('L-TABLE', r.line, `「${name}」 표`, `칸 수 ${r.cells.length}, 기대 ${spec.cols.length}`)); continue; }
      const o = { line: r.line };
      spec.cols.forEach((c, i) => { o[c] = r.cells[i]; });
      for (const c of spec.cols) {
        const v = o[c];
        if (v === '') blocks.push(item('L-EMPTY', r.line, `「${name}」 「${c}」`, '빈 칸이다. 값이 없으면 `-`를 쓴다'));
        else if (v === '-' && !spec.dash.includes(c)) blocks.push(item('L-EMPTY', r.line, `「${name}」 「${c}」`, '`-`를 쓸 수 없는 칸이다'));
      }
      for (const c of spec.ep) {
        const v = o[c];
        if (v === '' || v === '-') continue; // 빈 칸과 허용 밖 `-`는 L-EMPTY가 맡는다
        if (!isNum(v)) blocks.push(item('L-NUM', r.line, `「${name}」 「${c}」`, `회차 번호가 아니다: ${v}`));
      }
      if (name === '회차 기록' && o['분량'] && o['분량'] !== '-' && !/^\d+$/.test(o['분량'])) blocks.push(item('L-NUM', r.line, '「회차 기록」 「분량」', `숫자만 쓴다: ${o['분량']}`));
      rec[name].push(o);
    }
  }

  // ID와 이름
  const dupCheck = (list, key, where, re, fmt) => {
    const seen = new Map();
    for (const o of list) {
      const v = o[key];
      if (!v || v === '-') continue;
      if (re && !re.test(v)) blocks.push(item('L-ID', o.line, where, `형식이 다르다: ${v}. 기대: ${fmt}`));
      if (seen.has(v)) blocks.push(item('L-ID', o.line, where, `${v}이(가) ${seen.get(v)}행에도 있다`));
      else seen.set(v, o.line);
    }
  };
  if (ok['장기 규칙']) dupCheck(rec['장기 규칙'], 'ID', '「장기 규칙」 ID', /^R\d{2,}$/, 'R + 두 자리 이상 숫자');
  if (ok['떡밥']) dupCheck(rec['떡밥'], 'ID', '「떡밥」 ID', /^F\d{3,}$/, 'F + 세 자리 이상 숫자');
  if (ok['인물']) dupCheck(rec['인물'], '이름', '「인물」 이름', null, '');

  // 상태
  if (ok['장기 규칙']) for (const o of rec['장기 규칙']) if (o['상태'] && o['상태'] !== '-' && !RULE_STATUS.includes(o['상태'])) blocks.push(item('L-STATUS', o.line, `「장기 규칙」 ${o.ID} 상태`, `값 밖이다: ${o['상태']}. 쓸 수 있는 것: ${RULE_STATUS.join(', ')}`));
  if (ok['떡밥']) for (const o of rec['떡밥']) if (o['상태'] && o['상태'] !== '-' && !SEED_STATUS.includes(o['상태'])) blocks.push(item('L-STATUS', o.line, `「떡밥」 ${o.ID} 상태`, `값 밖이다: ${o['상태']}. 쓸 수 있는 것: ${SEED_STATUS.join(', ')}`));

  // 회차 기록 순서
  let last = 0;
  if (ok['회차 기록']) {
    const eps = rec['회차 기록'].filter((o) => isNum(o['회차']));
    const seen = new Set();
    let expect = 1;
    for (const o of eps) {
      const n = Number(o['회차']);
      if (seen.has(n)) { blocks.push(item('L-EPISODE', o.line, '「회차 기록」 회차', `${n}화가 두 번 있다`)); continue; }
      if (n !== expect) blocks.push(item('L-EPISODE', o.line, '「회차 기록」 회차', `${expect}화가 와야 할 자리에 ${n}화가 있다. 1화부터 빠짐없이 차례로 적는다`));
      seen.add(n);
      expect = n + 1;
      last = Math.max(last, n);
    }
    for (const o of rec['회차 기록']) {
      if (o['절단'] && o['절단'] !== '-' && !CUTS.includes(o['절단'])) blocks.push(item('L-CUT', o.line, `「회차 기록」 ${o['회차']}화 절단`, `유형 밖이다: ${o['절단']}. 쓸 수 있는 것: ${CUTS.join(', ')}`));
      if (o['회차'] === '1' && o['절단'] === '없음') blocks.push(item('L-CUT-FIRST', o.line, '「회차 기록」 1화 절단', '1화는 절단을 반드시 둔다'));
    }
  }

  // 다른 표의 회차 번호가 기록 범위 안인가
  const within = (name, col, o) => {
    const v = o[col];
    if (ok['회차 기록'] && isNum(v) && Number(v) > last) blocks.push(item('L-EPISODE', o.line, `「${name}」 「${col}」`, `${v}화는 회차 기록에 없다(마지막 ${last}화)`));
  };
  if (ok['장기 규칙']) rec['장기 규칙'].forEach((o) => within('장기 규칙', '처음 회차', o));
  if (ok['인물']) rec['인물'].forEach((o) => {
    within('인물', '처음 회차', o);
    within('인물', '마지막 회차', o);
    if (isNum(o['처음 회차']) && isNum(o['마지막 회차']) && Number(o['처음 회차']) > Number(o['마지막 회차'])) blocks.push(item('L-EPISODE', o.line, `「인물」 ${o['이름']}`, '처음 회차가 마지막 회차보다 크다'));
  });

  // 떡밥 거두기
  if (ok['떡밥']) for (const o of rec['떡밥']) {
    within('떡밥', '심은 회차', o);
    within('떡밥', '거둔 회차', o);
    const st = o['상태'];
    const planted = isNum(o['심은 회차']) ? Number(o['심은 회차']) : null;
    const where = `「떡밥」 ${o.ID}`;
    if (st === '거둠' && o['거둔 회차'] === '-') blocks.push(item('L-HARVEST', o.line, where, '상태가 「거둠」인데 거둔 회차가 없다'));
    if (st !== '거둠' && isNum(o['거둔 회차'])) blocks.push(item('L-HARVEST', o.line, where, `상태가 「${st}」인데 거둔 회차가 있다`));
    if (planted && isNum(o['거둔 회차']) && Number(o['거둔 회차']) < planted) blocks.push(item('L-HARVEST', o.line, where, `거둔 회차 ${o['거둔 회차']}화가 심은 회차 ${planted}화보다 앞이다`));
    if (planted && isNum(o['거둘 회차']) && Number(o['거둘 회차']) < planted) blocks.push(item('L-HARVEST', o.line, where, `거둘 회차 ${o['거둘 회차']}화가 심은 회차 ${planted}화보다 앞이다`));
    if (['심음', '일부 거둠'].includes(st) && isNum(o['거둘 회차']) && Number(o['거둘 회차']) < last) advice.push(item('L-OVERDUE', o.line, where, `거둘 회차 ${o['거둘 회차']}화가 지났다(마지막 ${last}화). 거두거나, 계획을 미루거나, 버린다`));
  }

  // 새로 참이 된 것
  if (ok['회차 기록']) {
    const ids = new Set([...(rec['장기 규칙'] || []).map((o) => o.ID), ...(rec['떡밥'] || []).map((o) => o.ID)]);
    const names = new Set((rec['인물'] || []).map((o) => o['이름']));
    for (const o of rec['회차 기록']) {
      const v = o['새로 참이 된 것'];
      if (!v || v === '-') continue;
      for (const raw of v.split(/[,，·]/)) {
        const x = raw.trim();
        if (!x) continue;
        if (/^[RF]\d+$/.test(x)) {
          const table = x[0] === 'R' ? '장기 규칙' : '떡밥';
          if (ok[table] && !ids.has(x)) blocks.push(item('L-REF', o.line, `「회차 기록」 ${o['회차']}화`, `${x}이(가) 「${table}」 표에 없다`));
        } else if (ok['인물'] && !names.has(x)) {
          blocks.push(item('L-REF', o.line, `「회차 기록」 ${o['회차']}화`, `「${x}」이(가) 원장에 없다. 인물이면 「인물」 표에, 규칙·떡밥이면 ID로 적는다`));
        }
      }
    }

    // 고구마 연속
    let run = [];
    const flush = () => {
      if (!run.length) return;
      const span = run.length === 1 ? `${run[0]['회차']}화` : `${run[0]['회차']}~${run[run.length - 1]['회차']}화`;
      if (run.length >= goguma) advice.push(item('L-GOGUMA', run[0].line, `「회차 기록」 ${span}`, `사이다 없음이 ${run.length}화 이어진다(기준 ${goguma}화). 공개 근거가 없는 기준이라 작가가 판단한다`));
      run = [];
    };
    for (const o of rec['회차 기록']) {
      if (/^없음/.test(o['사이다'] || '')) run.push(o);
      else flush();
    }
    flush();

    // 본문 분량 대조
    if (opt.episodes) {
      let files;
      try { files = fs.readdirSync(opt.episodes); } catch (e) { fail(`회차 폴더를 읽을 수 없다(${e.code}): ${opt.episodes}`); }
      const latest = new Map();
      for (const f of files) {
        const m = f.match(EP_FILE);
        if (!m) continue;
        const n = Number(m[1]);
        const v = m[2] ? Number(m[2]) : 1;
        if (!latest.has(n) || latest.get(n).v < v) latest.set(n, { v, f });
      }
      for (const o of rec['회차 기록']) {
        if (!isNum(o['회차'])) continue;
        const n = Number(o['회차']);
        const hit = latest.get(n);
        if (!hit) { advice.push(item('L-LENGTH-DIFF', o.line, `「회차 기록」 ${n}화`, `회차 폴더에 ${String(n).padStart(n >= 1000 ? 4 : 3, '0')}.md가 없다`)); continue; }
        const actual = countBody(read(path.join(opt.episodes, hit.f)), 'with-spaces');
        if (/^\d+$/.test(o['분량']) && Number(o['분량']) !== actual) advice.push(item('L-LENGTH-DIFF', o.line, `「회차 기록」 ${n}화`, `원장 ${o['분량']}자, ${hit.f} 공백 포함 ${actual}자`));
      }
    }
  }
  return { blocks, advice, last };
}

function main(argv) {
  const json = argv.includes('--json');
  if (argv.includes('--list')) {
    process.stdout.write(JSON.stringify(CODES) + '\n');
    process.exit(0);
  }
  const get = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const valueOpts = new Set(['--episodes', '--goguma']);
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (valueOpts.has(argv[i])) { i++; continue; }
    if (argv[i].startsWith('--')) continue;
    pos.push(argv[i]);
  }
  if (!pos[0]) fail('사용: node check-ledger.mjs <연재원장.md> [--episodes <회차 폴더>] [--goguma N] [--json] | --list');
  const goguma = get('--goguma') !== undefined ? Number(get('--goguma')) : 3;
  if (!Number.isInteger(goguma) || goguma < 1) fail('--goguma는 1 이상의 정수다');
  const r = checkLedger(read(pos[0]), { episodes: get('--episodes'), goguma });
  const result = { mode: 'ledger', file: pos[0], ok: r.blocks.length === 0, lastEpisode: r.last, blocks: r.blocks, advice: r.advice };
  if (json) process.stdout.write(JSON.stringify(result, null, 1) + '\n');
  else {
    const out = [`원장 검사: ${result.ok ? '통과' : `막힘 ${r.blocks.length}건`}${r.advice.length ? `, 제안 ${r.advice.length}건` : ''} (마지막 ${r.last}화)`];
    const at = (x) => (x.line ? `${x.line}행 ` : '');
    for (const b of r.blocks) out.push(`  [막힘 ${b.code}] ${at(b)}${b.where}: ${b.message}`);
    for (const a of r.advice) out.push(`  [제안 ${a.code}] ${at(a)}${a.where}: ${a.message}`);
    process.stdout.write(out.join('\n') + '\n');
  }
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === new URL(`file://${fs.realpathSync(process.argv[1])}`).href) main(process.argv.slice(2));
