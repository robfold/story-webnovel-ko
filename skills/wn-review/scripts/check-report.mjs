#!/usr/bin/env node
// 독자 심사 보고서 형식 검사 (wn-review). Node 표준 라이브러리만 쓴다. 입력 파일을 고치지 않는다.
//
// 심사 결과는 점수가 아니라 회차·장면·문단 위치와 고칠 방향, 돌려보낼 곳이다. 그 모양만 본다.
//   막힘  V-SCOPE  머리에 「- 심사 범위:」 줄이 없거나 비었다
//         V-SCORE  보고서 어디에든 점수·등급·통과 판정(7/10, 3점, S2, PASS, ★, 합격 등)이 있다. 「」 안 원문은 빼고 본다
//         V-EMPTY  찾은 것이 하나도 없는데 「찾은 문제 없음」이라고도 쓰지 않았다
//         V-FIELD  찾은 것 하나에 「위치」「원문」「문제」「고칠 방향」 가운데 빠진 줄이 있다
//         V-ROUTE  「돌려보낼 곳」이 없거나 설계로·문장만·원장 가운데 하나가 아니다
//         V-LOC    「위치」에 회차(N화)와 장면·문단 서수가 없다
//         V-QUOTE  「원문」에 낫표(「」)로 옮긴 원문이 없다
//   제안  V-ITEM   「심사 항목」이 없거나 심사표(references/rubric.md 「항목」 표)에 없는 이름이다
// 결과 코드: 0 통과, 1 막힘, 2 실행 오류.
//
// 사용: node check-report.mjs [--json] <보고서 파일>
//       node check-report.mjs --list
// 보고서 양식은 ../references/rubric.md 「보고서 양식」 절에 있다. 심사 항목 이름은 같은 문서의 「항목」 표에서 읽는다.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const CODES = ['V-SCOPE', 'V-SCORE', 'V-EMPTY', 'V-FIELD', 'V-ROUTE', 'V-LOC', 'V-QUOTE', 'V-ITEM'];
const FIELDS = ['위치', '원문', '문제', '고칠 방향'];
export const ROUTES = ['설계로', '문장만', '원장'];
const SCORE = /\b\d+(\.\d+)?\s*\/\s*(5|10|100)\b|\d+\s*점(?![검수])|점수|등급\s*[A-F]\b|\bS[1-4]\b|\bPASS\b|\bFAIL\b|\bWARN\b|\bAPPROVE\b|\bREJECT\b|\bCONCERNS\b|[★☆]|불합격|합격/g;
const ORDINAL = '(첫째|둘째|셋째|넷째|다섯째|여섯째|일곱째|여덟째|아홉째|열째|\\d+\\s*번째|마지막)';
const LOC_POINT = new RegExp(`\\d+\\s*화\\s*(${ORDINAL}\\s*장면\\s*)?${ORDINAL}\\s*(장면|문단)`);
const LOC_RANGE = /\d+\s*화\s*[~～-]\s*\d+\s*화.*원장/;

const RUBRIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'references', 'rubric.md');

class UsageError extends Error {}

function fail(msg) {
  process.stderr.write(`오류: ${msg}\n`);
  process.exit(2);
}

function read(p) {
  let st;
  try { st = fs.statSync(p); } catch (e) { throw new UsageError(`읽을 수 없다(${e.code || e.message}): ${p}`); }
  if (!st.isFile()) throw new UsageError(`파일이 아니다: ${p}`);
  return fs.readFileSync(p, 'utf8').replace(/^﻿/, '');
}

// rubric.md 「## 항목」 표의 첫 열(머리 행 제외)
export function rubricItems(rubricPath = RUBRIC) {
  const lines = read(rubricPath).split('\n');
  const start = lines.findIndex((l) => /^##\s+항목\s*$/.test(l));
  if (start < 0) throw new UsageError(`${rubricPath}에 「## 항목」 절이 없다`);
  const rows = [];
  let seen = false;
  for (const l of lines.slice(start + 1)) {
    if (/^##\s/.test(l)) break;
    if (!l.trim().startsWith('|')) { if (seen) break; continue; }
    seen = true;
    const first = l.trim().replace(/^\|/, '').split('|')[0].trim();
    if (/^:?-+:?$/.test(first)) continue;
    rows.push(first);
  }
  if (rows.length < 2) throw new UsageError(`${rubricPath} 「항목」 표를 읽지 못했다`);
  return rows.slice(1);
}

export function checkReport(text, items = rubricItems()) {
  const blocks = [];
  const advice = [];
  const lines = text.split('\n');
  if (!lines.some((l) => /^\s*-\s*심사 범위\s*:\s*\S/.test(l))) blocks.push({ code: 'V-SCOPE', line: 1, message: '머리에 「- 심사 범위:」 줄이 없거나 비었다. 어느 회차의 어느 판을 봤는지 적는다' });

  lines.forEach((l, i) => {
    if (/^\s*`/.test(l)) return;
    const bare = l.replace(/「[^」]*」/g, '「」');
    for (const m of bare.matchAll(SCORE)) {
      blocks.push({ code: 'V-SCORE', line: i + 1, message: `점수·판정 표기 「${m[0]}」. 위치와 순서로만 우선순위를 보인다` });
    }
  });

  // 「## 찾은 것」 절 안의 ### 묶음이 찾은 것 하나다
  const findings = [];
  let inFound = false;
  let cur = null;
  lines.forEach((l, i) => {
    const h2 = l.match(/^##\s+(.+?)\s*$/);
    if (h2) { inFound = /^찾은 것/.test(h2[1]); cur = null; return; }
    if (!inFound) return;
    const h3 = l.match(/^###\s+(.+?)\s*$/);
    if (h3) { cur = { title: h3[1], line: i + 1, fields: {} }; findings.push(cur); return; }
    if (!cur) return;
    const f = l.match(/^\s*-\s*([^:]+?)\s*:\s*(.*)$/);
    if (f) cur.fields[f[1].trim()] = f[2].trim();
  });

  if (!findings.length && !/찾은 문제 없음/.test(text)) blocks.push({ code: 'V-EMPTY', line: 1, message: '찾은 것이 없다. 없으면 무엇을 어디까지 읽었는지와 함께 「찾은 문제 없음」을 쓴다' });

  for (const f of findings) {
    const at = `「${f.title}」`;
    for (const k of FIELDS) if (!f.fields[k]) blocks.push({ code: 'V-FIELD', line: f.line, message: `${at}: 「${k}」 줄이 없거나 비었다` });

    // 「설계로」, 「문장만·원장」, 「원장 — 3화 확정 때 고친다」 모양. 줄표나 쌍점 앞의 갈래 이름만 본다.
    const route = f.fields['돌려보낼 곳'] || '';
    const tokens = route.split(/\s+[—-]\s+|[:：]/)[0].split(/[·,/]/).map((s) => s.trim()).filter(Boolean);
    if (!route) blocks.push({ code: 'V-ROUTE', line: f.line, message: `${at}: 「돌려보낼 곳」이 없다. ${ROUTES.join('·')} 가운데 고른다` });
    else if (!tokens.length || tokens.some((t) => !ROUTES.includes(t))) {
      blocks.push({ code: 'V-ROUTE', line: f.line, message: `${at}: 돌려보낼 곳에 ${ROUTES.join('·')} 말고 다른 말이 있다: 「${route.slice(0, 30)}」` });
    }

    const loc = f.fields['위치'] || '';
    if (loc && !LOC_POINT.test(loc) && !LOC_RANGE.test(loc)) blocks.push({ code: 'V-LOC', line: f.line, message: `${at}: 위치에 「N화 ○째 장면/문단」이 없다: 「${loc.slice(0, 40)}」` });

    const quote = f.fields['원문'] || '';
    if (quote && !/「[^」]+」/.test(quote) && !/^없음\s*\(.+\)$/.test(quote)) blocks.push({ code: 'V-QUOTE', line: f.line, message: `${at}: 원문을 「」로 옮기지 않았다. 빠진 것을 짚는 항목이면 「없음(빠진 것: …)」로 쓴다` });

    const item = f.fields['심사 항목'] || '';
    if (!item) advice.push({ code: 'V-ITEM', line: f.line, message: `${at}: 「심사 항목」이 없다` });
    else if (!items.includes(item)) advice.push({ code: 'V-ITEM', line: f.line, message: `${at}: 심사표에 없는 심사 항목이다: 「${item}」` });
  }
  return { blocks, advice, findings: findings.length };
}

function main(argv) {
  if (argv.includes('--list')) { process.stdout.write(JSON.stringify(CODES) + '\n'); return 0; }
  const json = argv.includes('--json');
  for (const a of argv) if (a.startsWith('--') && a !== '--json') throw new UsageError(`모르는 옵션: ${a}`);
  const files = argv.filter((a) => !a.startsWith('--'));
  if (files.length !== 1) throw new UsageError('사용: node check-report.mjs [--json] <보고서 파일>');
  const r = checkReport(read(files[0]));
  const result = { ok: r.blocks.length === 0, ...r };
  if (json) process.stdout.write(JSON.stringify(result, null, 1) + '\n');
  else {
    const out = [`심사 보고서 검사: ${result.ok ? '통과' : `막힘 ${r.blocks.length}건`}${r.advice.length ? `, 제안 ${r.advice.length}건` : ''} (찾은 것 ${r.findings}개)`];
    for (const b of r.blocks) out.push(`  [막힘 ${b.code}] ${b.line}행: ${b.message}`);
    for (const a of r.advice) out.push(`  [제안 ${a.code}] ${a.line}행: ${a.message}`);
    process.stdout.write(out.join('\n') + '\n');
  }
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { if (e instanceof UsageError) fail(e.message); fail(e.stack || String(e)); }
}
