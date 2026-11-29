#!/usr/bin/env node
// 저장소 자기 시험. Node 표준 라이브러리만 쓴다.
//
// skills/*/scripts/fixtures/expect.json을 읽어 검사기마다 일부러 틀린 예와 맞는 예를 돌린다.
//   잡은 수/심은 수  틀린 예에 심은 코드 가운데 검사기가 실제로 낸 수
//   헛잡음          맞는 예(clean)에서 나온 코드 수. 0이어야 한다
//   결과 코드       기대한 0/1과 다르면 실패
//   문서 대조       검사기의 목록(종류·칸·규칙 코드)과 references 문서가 같은지
// 하나라도 어긋나면 결과 코드 1로 끝난다.
//
// 사용: node scripts/selftest.mjs [--json] [--skill <스킬 이름>]   (또는 npm test)
// 검사기 묶음(checkers 배열)마다 sync를 둘 수 있다. 머리의 sync는 단일 검사기 형식에서 쓴다.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillsDir = path.join(root, 'skills');
const json = process.argv.includes('--json');
const skillArg = process.argv.indexOf('--skill');
const only = skillArg >= 0 ? process.argv[skillArg + 1] : null;

function run(scriptsDir, checker, args) {
  const r = spawnSync(process.execPath, [path.join(scriptsDir, checker), ...args, '--json'], { cwd: scriptsDir, encoding: 'utf8' });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* 아래에서 실패로 센다 */ }
  return { status: r.status, out, stderr: r.stderr, stdout: r.stdout };
}

// JSON 결과에서 코드를 모은다. blocks 배열 안이거나 severity가 blocking이면 막힘이다.
function collect(node, inBlocks = false, acc = []) {
  if (Array.isArray(node)) { node.forEach((x) => collect(x, inBlocks, acc)); return acc; }
  if (node && typeof node === 'object') {
    if (typeof node.code === 'string') acc.push({ code: node.code, block: inBlocks || node.severity === 'blocking' });
    for (const [k, v] of Object.entries(node)) {
      if (k === 'code') continue;
      collect(v, k === 'blocks' ? true : k === 'advice' || k === 'findings' ? false : inBlocks, acc);
    }
  }
  return acc;
}

function firstColumn(docPath, heading) {
  const text = fs.readFileSync(docPath, 'utf8');
  const lines = text.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${heading}\\s*$`).test(l));
  if (start < 0) return null;
  const rows = [];
  let seenTable = false;
  for (const l of lines.slice(start + 1)) {
    if (/^##\s/.test(l)) break;
    if (!l.trim().startsWith('|')) { if (seenTable) break; continue; }
    seenTable = true;
    const cells = l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (/^-+$/.test(cells[0].replace(/:/g, ''))) continue;
    rows.push(cells[0]);
  }
  return rows.slice(1); // 머리 행을 뺀다
}

const reports = [];
let failed = false;

for (const skill of fs.readdirSync(skillsDir).sort()) {
  if (only && skill !== only) continue;
  const scriptsDir = path.join(skillsDir, skill, 'scripts');
  const expectPath = path.join(scriptsDir, 'fixtures', 'expect.json');
  if (!fs.existsSync(expectPath)) continue;
  const spec = JSON.parse(fs.readFileSync(expectPath, 'utf8'));
  const groups = spec.checkers || [spec];
  for (const g of groups) {
    const rep = { skill, checker: g.checker, planted: 0, caught: 0, falsePositives: 0, problems: [], cases: [] };
    for (const c of g.cases) {
      const r = run(scriptsDir, g.checker, c.args);
      const caseRep = { name: c.name, exit: r.status };
      if (!r.out) {
        rep.problems.push(`「${c.name}」 JSON 결과를 읽지 못했다 (rc=${r.status}) ${r.stderr.trim()}`);
        rep.cases.push(caseRep);
        continue;
      }
      if (c.exit !== undefined && r.status !== c.exit) rep.problems.push(`「${c.name}」 결과 코드 ${r.status}, 기대 ${c.exit}`);
      const codes = collect(r.out);
      if (c.planted) {
        caseRep.planted = {};
        for (const [code, n] of Object.entries(c.planted)) {
          const got = codes.filter((x) => x.code === code).length;
          rep.planted += n;
          rep.caught += Math.min(got, n);
          caseRep.planted[code] = `${Math.min(got, n)}/${n}`;
          if (got < n) rep.problems.push(`「${c.name}」 ${code} ${got}/${n}만 잡았다`);
        }
      }
      if (c.clean) {
        const noise = codes.filter((x) => c.clean === 'all' || x.block);
        rep.falsePositives += noise.length;
        caseRep.noise = noise.map((x) => x.code);
        if (noise.length) rep.problems.push(`「${c.name}」 맞는 예에서 ${noise.map((x) => x.code).join(', ')}가 나왔다`);
      }
      rep.cases.push(caseRep);
    }
    const sync = g.sync || (g === spec ? spec.sync : null);
    if (sync) {
      const listed = run(scriptsDir, g.checker, sync.list);
      const docPath = path.join(scriptsDir, sync.doc);
      const items = Array.isArray(listed.out) ? listed.out.map((x) => (typeof x === 'string' ? x : x.code)) : null;
      if (!items) rep.problems.push(`문서 대조: ${sync.list.join(' ')} 목록을 읽지 못했다`);
      else if (!fs.existsSync(docPath)) rep.problems.push(`문서 대조: ${sync.doc}가 없다`);
      else if (sync.kind === 'first-column') {
        const doc = firstColumn(docPath, sync.heading);
        const same = doc && doc.length === items.length && doc.every((x, i) => x === items[i]);
        rep.sync = same ? `일치(${items.length}개)` : `불일치: 검사기 [${items.join(', ')}] / 문서 [${(doc || []).join(', ')}]`;
        if (!same) rep.problems.push(`문서 대조 ${rep.sync}`);
      } else if (sync.kind === 'codes-mentioned') {
        const doc = fs.readFileSync(docPath, 'utf8');
        const missing = items.filter((x) => !doc.includes(x));
        rep.sync = missing.length ? `문서에 없는 코드: ${missing.join(', ')}` : `일치(${items.length}개 코드 모두 문서에 있다)`;
        if (missing.length) rep.problems.push(`문서 대조 ${rep.sync}`);
      }
    }
    if (rep.problems.length) failed = true;
    reports.push(rep);
  }
}

const total = reports.reduce((a, r) => ({ planted: a.planted + r.planted, caught: a.caught + r.caught, fp: a.fp + r.falsePositives }), { planted: 0, caught: 0, fp: 0 });
if (json) process.stdout.write(JSON.stringify({ ok: !failed, total, reports }, null, 1) + '\n');
else {
  const out = ['자기 시험'];
  for (const r of reports) {
    out.push(`  ${r.skill}/${r.checker}: 잡은 수/심은 수 ${r.caught}/${r.planted}, 맞는 예 헛잡음 ${r.falsePositives}${r.sync ? `, 문서 대조 ${r.sync}` : ''}${r.problems.length ? ' — 실패' : ' — 통과'}`);
    for (const p of r.problems) out.push(`      ${p}`);
  }
  out.push(`  합계: 잡은 수/심은 수 ${total.caught}/${total.planted}, 헛잡음 ${total.fp} — ${failed ? '실패' : '통과'}`);
  process.stdout.write(out.join('\n') + '\n');
}
process.exit(failed ? 1 : 0);
