#!/usr/bin/env node
// 회차 훑기 (wn-review). Node 표준 라이브러리만 쓴다. 입력 파일을 고치지 않는다.
//
// 독자 심사 전에 기계로 셀 수 있는 것만 센다. 판정은 심사자가 한다.
// 가짜 절단, 사이다가 있는지, 장르 계약을 지켰는지 같은 의미 판단은 하지 않는다.
//   막힘  R-LENGTH     분량이 하한보다 적다
//         R-FORBID     작품 규칙 파일의 금지어가 있다 (규칙의 severity가 advice면 제안)
//         R-LIMIT      작품 규칙 파일의 한도를 넘었다 (규칙의 severity가 advice면 제안)
//         R-TITLE      제목 줄이 `# N화. 제목` 하나가 아니다. 파일 이름 번호와 회차 번호가 다르다. 본문 안에 제목이 있다
//         R-ORDER      회차 번호가 겹치거나 거꾸로다 (건너뛰면 제안)
//   제안  R-TARGET     분량이 목표의 ±20% 밖이다
//         R-SAME-END   여러 회차가 같은 모양으로 끝난다. 두 회차의 마지막 문장이 같다
//         R-RECAP      회차 첫머리가 앞 화를 요약해 되풀이한다
//         R-OPEN-WALL  1화 첫 대사·상태창 전 서술이 기준 글자 수를 넘는다 (기준값은 근거 없는 시작값)
//   목록  episodes     회차마다 분량, 장면 수, 문단 수, 끝 모양, 첫머리·끝 문단
//         seams        앞 회차 끝 문단과 다음 회차 첫 문단 (가짜 절단은 심사자가 이것을 보고 판단한다)
//
// 사용: node scan-episode.mjs [--rules <rules.json>] [--count with-spaces|no-spaces|novelpia]
//                             [--min <숫자>] [--target <숫자>] [--json] <회차 파일...>   (회차 순서대로)
//       node scan-episode.mjs --list
// 결과 코드: 0 통과, 1 막힘, 2 실행 오류.
//
// 분량은 ../../wn-write/scripts/length.mjs로 센다. 규칙 파일 모양은 ../references/rules-file.md에 있다.
// 옵션이 규칙 파일보다 먼저다. --count가 규칙 파일의 세는 법과 다르면 규칙 파일의 하한·목표는 쓰지 않는다.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { bodyLines, countBody, countText, parseLengthArgs, judgeLength } from '../../wn-write/scripts/length.mjs';

export const CODES = ['R-LENGTH', 'R-FORBID', 'R-LIMIT', 'R-TITLE', 'R-ORDER', 'R-TARGET', 'R-SAME-END', 'R-RECAP', 'R-OPEN-WALL'];

const DEFAULT_WALL = 800; // 근거 없는 시작값. 작품 규칙 파일 openingWall.maxChars로 바꾼다.
const DEFAULT_SAME_END_RUN = 3;
const RECAP_MARK = /(지난\s*(화|회|이야기)|저번\s*(화|회)|이전\s*(화|회)|앞서\s*(말했|본|이야기했|밝혔)|앞에서\s*(말했|본|이야기했))/;
const OVERLAP = 20;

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

function regex(src, where) {
  try { return new RegExp(src, 'g'); } catch (e) { throw new UsageError(`정규식 오류(${where}): ${e.message}`); }
}

const ORD = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째', '일곱째', '여덟째', '아홉째', '열째'];
export const ordinal = (n) => (n >= 1 && n <= ORD.length ? ORD[n - 1] : `${n}번째`);

export function lineKind(text) {
  const t = text.trim();
  if (/^[“"「『]/.test(t)) return '대사';
  if (/^[‘']/.test(t)) return '속말';
  if (/^\[/.test(t)) return '상태창';
  return '지문';
}

const inScope = (kind, scope = 'all') => {
  if (scope === 'all') return true;
  if (scope === 'narration') return kind === '지문';
  if (scope === 'dialogue') return kind === '대사' || kind === '속말';
  throw new UsageError(`scope는 all|narration|dialogue 가운데 하나다: ${scope}`);
};

function splitSentences(text) {
  return text.split(/(?<=[.!?。？！…](?:[」』”"’')\]]*))\s+/).map((s) => s.trim()).filter(Boolean);
}

export function endShape(text) {
  const k = lineKind(text);
  if (k !== '지문') return k;
  const t = text.trim();
  if (/[?？][”"’')]*$/.test(t) || /(까|나|냐|니|는가|은가|던가)[.。]?$/.test(t)) return '질문';
  return '선언';
}

const norm = (s) => s.replace(/[\s 　]/g, '');

// 회차 파일 하나를 읽어 제목, 장면, 문단을 나눈다.
export function parseEpisode(file, text) {
  const raw = text.replace(/\r\n?/g, '\n');
  const rawLines = raw.split('\n');
  const base = path.basename(file);
  const problems = [];

  // 작가 메모 앞까지만 본다. 주석 안 줄은 빼고 본다.
  const noComments = raw.replace(/<!--[\s\S]*?-->/g, (m) => '\n'.repeat((m.match(/\n/g) || []).length)).split('\n');
  let memoAt = noComments.findIndex((l) => /^##\s+작가 메모\s*$/.test(l));
  if (memoAt < 0) memoAt = noComments.length;
  const titleLines = [];
  const innerHeadings = [];
  const sceneBreaks = [];
  for (let i = 0; i < memoAt; i++) {
    const l = noComments[i];
    if (/^#\s/.test(l)) titleLines.push({ line: i + 1, text: l });
    else if (/^#{2,6}\s/.test(l)) innerHeadings.push({ line: i + 1, text: l });
    if (l.trim() === '***') sceneBreaks.push(i + 1);
  }

  let number = null;
  let title = null;
  if (titleLines.length === 0) problems.push({ code: 'R-TITLE', line: 1, message: '제목 줄(`# N화. 제목`)이 없다' });
  if (titleLines.length > 1) problems.push({ code: 'R-TITLE', line: titleLines[1].line, message: `제목 줄이 ${titleLines.length}개다. 제목은 하나만 둔다` });
  if (titleLines.length) {
    const m = titleLines[0].text.match(/^#\s+(\d+)화\.\s+(\S.*)$/);
    if (!m) problems.push({ code: 'R-TITLE', line: titleLines[0].line, message: `제목 줄이 \`# N화. 제목\` 모양이 아니다: 「${titleLines[0].text.slice(0, 40)}」` });
    else {
      number = Number(m[1]);
      title = m[2].trim();
      const fm = base.match(/^(\d+)(?:[_.-][^/]*)?\.md$/);
      if (fm && Number(fm[1]) !== number) problems.push({ code: 'R-TITLE', line: titleLines[0].line, message: `파일 이름 번호 ${Number(fm[1])}와 제목의 ${number}화가 다르다` });
    }
  }
  for (const h of innerHeadings) problems.push({ code: 'R-TITLE', line: h.line, message: `본문 안에 제목이 있다: 「${h.text.slice(0, 40)}」. 장면 전환은 \`***\` 한 줄로 한다` });

  const paras = [];
  const sceneCount = new Map();
  for (const b of bodyLines(text)) {
    if (!b.text.trim()) continue;
    const scene = 1 + sceneBreaks.filter((n) => n < b.line).length;
    const inScene = (sceneCount.get(scene) || 0) + 1;
    sceneCount.set(scene, inScene);
    paras.push({ line: b.line, text: b.text.trim(), kind: lineKind(b.text), scene, inScene, index: paras.length + 1 });
  }
  return { file, base, number, title, paras, scenes: sceneCount.size, problems };
}

const where = (ep, p) => `${ep.number ?? '?'}화 ${ordinal(p.scene)} 장면 ${ordinal(p.inScene)} 문단 (${ep.base}:${p.line})`;

function lengthOptions(argv, rules) {
  const cli = [];
  for (const k of ['--count', '--min', '--target']) {
    const i = argv.indexOf(k);
    if (i >= 0) cli.push(k, argv[i + 1]);
  }
  const fromRules = [];
  const rl = rules?.length;
  if (rl) {
    const cliCount = cli.includes('--count') ? cli[cli.indexOf('--count') + 1] : null;
    const rulesCount = rl.count || 'with-spaces';
    if (!cliCount) fromRules.push('--count', rulesCount);
    if (!cliCount || cliCount === rulesCount) {
      if (rl.min !== undefined) fromRules.push('--min', String(rl.min));
      if (rl.target !== undefined && rl.target !== null) fromRules.push('--target', String(rl.target));
    }
  }
  try { return parseLengthArgs([...cli, ...fromRules]); } catch (e) { throw new UsageError(e.message); }
}

export function scanEpisodes(files, rules, len) {
  const blocks = [];
  const advice = [];
  const push = (item, sev = 'block') => (sev === 'advice' ? advice : blocks).push(item);
  const eps = files.map((f) => parseEpisode(f, read(f)));
  const wallMax = rules?.openingWall?.maxChars ?? DEFAULT_WALL;
  const runMax = rules?.sameEndRun ?? DEFAULT_SAME_END_RUN;
  const info = [];
  const seams = [];

  eps.forEach((ep, i) => {
    for (const p of ep.problems) push({ ...p, file: ep.base });
    const text = read(ep.file);

    // 분량
    const n = countBody(text, len.mode);
    const j = judgeLength(n, len);
    if (j.level === 'block') push({ code: 'R-LENGTH', line: 1, file: ep.base, message: `${ep.number ?? '?'}화 분량 ${n}자(${len.mode}). ${j.reason}` });
    if (j.level === 'advice') push({ code: 'R-TARGET', line: 1, file: ep.base, message: `${ep.number ?? '?'}화 분량 ${n}자(${len.mode}). ${j.reason}` }, 'advice');

    // 금지어·한도
    for (const f of rules?.forbidden || []) {
      const re = regex(f.pattern, f.id);
      for (const p of ep.paras) {
        if (!inScope(p.kind, f.scope)) continue;
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(p.text))) {
          push({ code: 'R-FORBID', rule: f.id, line: p.line, file: ep.base, where: where(ep, p), message: `${f.label}: 「${m[0]}」 (${f.source || '규칙 파일'})` }, f.severity);
          if (!m[0].length) re.lastIndex++;
        }
      }
    }
    for (const lim of rules?.limits || []) {
      const re = regex(lim.pattern, lim.id);
      const hits = [];
      for (const p of ep.paras) {
        if (!inScope(p.kind, lim.scope)) continue;
        for (const s of splitSentences(p.text)) { re.lastIndex = 0; if (re.test(s)) hits.push(p); }
      }
      if (hits.length > lim.max) push({ code: 'R-LIMIT', rule: lim.id, line: hits[lim.max].line, file: ep.base, where: hits.map((p) => where(ep, p)).join(', '), message: `${lim.label} ${hits.length}번(한도 ${lim.max}) (${lim.source || '규칙 파일'})` }, lim.severity);
    }

    // 회차 번호 순서
    const prev = i > 0 ? eps[i - 1] : null;
    if (prev && prev.number !== null && ep.number !== null) {
      if (ep.number <= prev.number) push({ code: 'R-ORDER', line: 1, file: ep.base, message: `${prev.base}(${prev.number}화) 다음이 ${ep.number}화다. 회차 번호가 겹치거나 거꾸로다` });
      else if (ep.number > prev.number + 1) push({ code: 'R-ORDER', line: 1, file: ep.base, message: `${prev.number}화 다음이 ${ep.number}화다. 사이 회차가 빠져 잇기와 가짜 절단을 볼 수 없다` }, 'advice');
    }

    // 1화 첫머리 설정 벽
    let wallChars = null;
    if (ep.number === 1) {
      const firstEvent = ep.paras.findIndex((p) => p.kind === '대사' || p.kind === '상태창');
      const before = (firstEvent < 0 ? ep.paras : ep.paras.slice(0, firstEvent)).map((p) => p.text).join('');
      wallChars = countText(before, 'with-spaces');
      if (wallChars > wallMax) {
        const at = ep.paras[0] || { line: 1, scene: 1, inScene: 1 };
        push({ code: 'R-OPEN-WALL', line: at.line, file: ep.base, where: where(ep, at), message: `첫 대사·상태창 전 서술이 ${wallChars}자(공백 포함)다. 기준 ${wallMax}자는 근거 없는 시작값이다${firstEvent < 0 ? '. 대사·상태창이 한 줄도 없다' : ''}` }, 'advice');
      }
    }

    // 앞 화 요약 되풀이
    const opening = ep.paras.slice(0, 2);
    if (ep.number !== 1 && opening.length) {
      const reasons = [];
      const marked = opening.find((p) => RECAP_MARK.test(p.text));
      if (marked) reasons.push(`첫머리에 요약 표지가 있다: 「${marked.text.match(RECAP_MARK)[0]}」`);
      if (prev && prev.number !== null && ep.number === prev.number + 1) {
        const tail = norm(prev.paras.slice(-3).map((p) => p.text).join(''));
        const head = norm(opening.map((p) => p.text).join(''));
        const chars = [...head];
        for (let k = 0; k + OVERLAP <= chars.length; k++) {
          const piece = chars.slice(k, k + OVERLAP).join('');
          if (tail.includes(piece)) { reasons.push(`첫머리가 ${prev.number}화 끝 문단과 ${OVERLAP}자 넘게 같다: 「${piece}」`); break; }
        }
      }
      if (reasons.length) {
        const at = marked || opening[0];
        push({ code: 'R-RECAP', line: at.line, file: ep.base, where: where(ep, at), message: `${reasons.join('. ')}. 독자는 산 회차에서 이미 읽은 내용을 다시 읽는다` }, 'advice');
      }
    }

    const last = ep.paras[ep.paras.length - 1] || null;
    const ss = last ? splitSentences(last.text) : [];
    const e = {
      file: ep.file, number: ep.number, title: ep.title, chars: n, mode: len.mode,
      scenes: ep.scenes, paragraphs: ep.paras.length,
      endShape: last ? endShape(last.text) : null,
      lastSentence: ss[ss.length - 1] || '',
      opening: opening.map((p) => ({ where: where(ep, p), text: p.text })),
      ending: ep.paras.slice(-3).map((p) => ({ where: where(ep, p), text: p.text })),
    };
    if (wallChars !== null) e.openingWallChars = wallChars;
    info.push(e);
    if (prev && prev.number !== null && ep.number === prev.number + 1) {
      seams.push({ from: `${prev.number}화`, to: `${ep.number}화`, end: info[i - 1].ending[info[i - 1].ending.length - 1] || null, opening: e.opening });
    }
  });

  // 끝 모양 되풀이
  let run = 1;
  for (let i = 1; i < info.length; i++) {
    const a = info[i - 1];
    const b = info[i];
    run = a.endShape && a.endShape === b.endShape ? run + 1 : 1;
    if (run === runMax) push({ code: 'R-SAME-END', line: 1, file: path.basename(b.file), message: `${info[i - runMax + 1].number}화부터 ${b.number}화까지 ${runMax}회차가 모두 「${b.endShape}」 모양으로 끝난다` }, 'advice');
  }
  const seen = new Map();
  for (const e of info) {
    const key = norm(e.lastSentence);
    if ([...key].length < 6) continue;
    if (seen.has(key)) push({ code: 'R-SAME-END', line: 1, file: path.basename(e.file), message: `${e.number}화 마지막 문장이 ${seen.get(key)}화 마지막 문장과 같다: 「${e.lastSentence}」` }, 'advice');
    else seen.set(key, e.number);
  }

  return { blocks, advice, episodes: info, seams };
}

function main(argv) {
  if (argv.includes('--list')) { process.stdout.write(JSON.stringify(CODES) + '\n'); return 0; }
  const json = argv.includes('--json');
  let rules = null;
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') continue;
    if (a === '--rules') {
      const p = argv[++i];
      if (!p) throw new UsageError('--rules 뒤에 파일이 없다');
      try { rules = JSON.parse(read(p)); } catch (e) { if (e instanceof SyntaxError) throw new UsageError(`규칙 파일 JSON 오류: ${e.message}`); throw e; }
      continue;
    }
    if (a === '--count' || a === '--min' || a === '--target') {
      if (argv[i + 1] === undefined) throw new UsageError(`${a} 뒤에 값이 없다`);
      i++;
      continue;
    }
    if (a.startsWith('--')) throw new UsageError(`모르는 옵션: ${a}`);
    files.push(a);
  }
  if (!files.length) throw new UsageError('사용: node scan-episode.mjs [--rules <rules.json>] [--count …] [--min N] [--target N] [--json] <회차 파일...>');
  const len = lengthOptions(argv, rules);
  const r = scanEpisodes(files, rules, len);
  const result = { ok: r.blocks.length === 0, count: len, ...r };

  if (json) process.stdout.write(JSON.stringify(result, null, 1) + '\n');
  else {
    const out = [`회차 훑기: ${r.blocks.length ? `막힘 ${r.blocks.length}건` : '통과'}${r.advice.length ? `, 제안 ${r.advice.length}건` : ''} (세는 법 ${len.mode}, 하한 ${len.min}${len.target ? `, 목표 ${len.target}` : ''})`];
    for (const b of r.blocks) out.push(`  [막힘 ${b.code}${b.rule ? ` ${b.rule}` : ''}] ${b.where || `${b.file}:${b.line}`}: ${b.message}`);
    for (const a of r.advice) out.push(`  [제안 ${a.code}${a.rule ? ` ${a.rule}` : ''}] ${a.where || `${a.file}:${a.line}`}: ${a.message}`);
    for (const e of r.episodes) {
      out.push('', `■ ${e.number ?? '?'}화 「${e.title ?? '제목 없음'}」 (${e.file})`, `  분량 ${e.chars}자(${e.mode}), 장면 ${e.scenes}개, 문단 ${e.paragraphs}개, 끝 모양 「${e.endShape}」${e.openingWallChars !== undefined ? `, 첫 대사 전 ${e.openingWallChars}자` : ''}`);
      out.push(`  끝 문단: ${e.ending.map((x) => x.text.slice(0, 40)).join(' / ')}`);
    }
    for (const s of r.seams) out.push('', `↔ ${s.from} 끝: ${s.end ? s.end.text : '없음'}`, `  ${s.to} 처음: ${s.opening.map((o) => o.text).join(' ').slice(0, 120)}`);
    process.stdout.write(out.join('\n') + '\n');
  }
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { if (e instanceof UsageError) fail(e.message); fail(e.stack || String(e)); }
}
