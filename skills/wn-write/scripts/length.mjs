// 회차 본문 분량 세기. 규칙은 ../references/length.md에 있다.
// 네 스킬의 검사기가 이 모듈을 같이 쓴다. 세는 법을 바꾸면 length.md도 같이 고친다.
//
//   import { countBody, bodyLines, lengthDefaults, parseLengthArgs } from '../../wn-write/scripts/length.mjs';

export const COUNT_MODES = ['with-spaces', 'no-spaces', 'novelpia'];

// 세는 범위: 맨 위 `>` 머리줄, `#` 제목 줄, HTML 주석, `***` 장면 전환 줄,
// `## 작가 메모`부터 끝까지를 뺀다. 남은 줄을 원래 줄 번호와 함께 돌려준다.
export function bodyLines(text) {
  const src = String(text).replace(/\r\n?/g, '\n');
  // 주석은 줄 번호를 지키려고 같은 수의 줄바꿈으로 바꾼다.
  const noComments = src.replace(/<!--[\s\S]*?-->/g, (m) => '\n'.repeat((m.match(/\n/g) || []).length));
  const lines = noComments.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length && (lines[i].startsWith('>') || lines[i].trim() === '')) i++;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (/^##\s+작가 메모\s*$/.test(l)) break;
    if (/^#{1,6}\s/.test(l)) continue;
    if (l.trim() === '***') continue;
    out.push({ line: i + 1, text: l });
  }
  return out;
}

export function countText(s, mode = 'with-spaces') {
  if (!COUNT_MODES.includes(mode)) throw new Error(`세는 법을 모른다: ${mode}`);
  let t = String(s).replace(/[\r\n]/g, '');
  if (mode !== 'with-spaces') t = t.replace(/[\s 　]/g, '');
  if (mode === 'novelpia') t = t.replace(/[.…,!?"'“”‘’「」『』]/g, '');
  return [...t].length;
}

export function countBody(text, mode = 'with-spaces') {
  return countText(bodyLines(text).map((x) => x.text).join(''), mode);
}

export function lengthDefaults(mode = 'with-spaces') {
  if (mode === 'novelpia') return { min: 3000, target: null };
  if (mode === 'no-spaces') return { min: 4000, target: null };
  return { min: 4000, target: 5000 };
}

// --count, --min, --target를 읽는다. 모르는 세는 법이면 오류를 던진다.
export function parseLengthArgs(argv) {
  const get = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const mode = get('--count') || 'with-spaces';
  if (!COUNT_MODES.includes(mode)) throw new Error(`--count는 ${COUNT_MODES.join('|')} 가운데 하나다: ${mode}`);
  const d = lengthDefaults(mode);
  const min = get('--min') !== undefined ? Number(get('--min')) : d.min;
  const target = get('--target') !== undefined ? Number(get('--target')) : d.target;
  if (!Number.isFinite(min) || (target !== null && !Number.isFinite(target))) throw new Error('--min, --target는 숫자다');
  return { mode, min, target };
}

// 하한 아래는 막힘, 목표 ±20% 밖은 제안.
export function judgeLength(n, { min, target }) {
  if (n < min) return { level: 'block', reason: `하한 ${min}자보다 ${min - n}자 적다` };
  if (target && (n < target * 0.8 || n > target * 1.2)) return { level: 'advice', reason: `목표 ${target}자의 ±20% 밖이다` };
  return { level: 'ok', reason: '' };
}
