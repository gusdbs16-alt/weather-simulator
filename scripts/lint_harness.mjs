// 하네스 검사. 오류가 있으면 종료 코드 1. 메시지마다 고치는 법을 함께 적는다.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..'); process.chdir(root);
const errs = [], err = (m, fix) => errs.push(`✗ ${m}\n    → ${fix}`), read = f => fs.readFileSync(f, 'utf8');
const files = execSync('git ls-files -co --exclude-standard', { encoding: 'utf8' }).split('\n').filter(f => f && fs.existsSync(f));

for (const f of ['AGENTS.md', 'CLAUDE.md', 'ARCHITECTURE.md', 'README.md', 'docs/plans/20261217_PLAN.md']) if (!fs.existsSync(f)) err(`필수 문서 없음: ${f}`, '복구하세요.');

// 공개 저장소에 들어가면 안 되는 것
for (const f of files) {
  if (/\.(pdf|nc|bin|hwp|pptx|docx)$/i.test(f)) err(`공개할 수 없는 파일: ${f}`, '.gitignore에 넣고 저장소 밖에 두세요.');
  if (!/\.(md|js|mjs|py|html|css|json)$/.test(f)) continue; const t = read(f);
  if (/(AIza[0-9A-Za-z_-]{30}|sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY)/.test(t)) err(`비밀값으로 보이는 문자열: ${f}`, '지우고 키를 새로 발급하세요.');
  if (/\b(10|192\.168|172\.(1[6-9]|2\d|3[01]))(\.\d{1,3}){2,3}\b/.test(t) && !f.endsWith('lint_harness.mjs')) err(`내부 서버 주소: ${f}`, '주소를 빼세요.');
  const n = t.split('\n').length, lim = f.endsWith('AGENTS.md') ? 200 : /\.(js|mjs|py)$/.test(f) ? 600 : Infinity; if (n > lim) err(`${f} ${n}줄 (한도 ${lim})`, '모듈이나 문서로 나누세요.');
  if (f.endsWith('.md')) for (const m of t.matchAll(/`((?:docs|web|tests|scripts|verify|spikes)\/[^`\s*<>]+)`/g)) if (!fs.existsSync(m[1])) err(`${f}: 없는 경로 ${m[1]}`, '문서나 경로를 고치세요.');
}

// 의존 방향: core는 밖을 import하지 않는다 (worker 제외), 외부 라이브러리 금지
for (const f of files.filter(f => /^web\/.*\.(js|html|css)$/.test(f))) { const t = read(f);
  if (f === 'web/core/solver.js' && /^\s*import /m.test(t)) err('solver.js가 다른 모듈을 import함', '솔버는 독립이어야 합니다.');
  if (/(from|import\()\s*['"]https?:|<script[^>]+src=["']https?:|@import\s+url\(["']?https?:/.test(t)) err(`${f}: 외부 라이브러리`, '빌드·외부 의존성 없이 작성하세요.'); }

// 페이지를 열 때 최신인지 확인하는 파일 목록이 실제 파일과 같아야 한다
{ const list = (read('web/index.html').match(/FILES = `([^`]*)`/)?.[1] || '').split(' '), real = files.filter(f => /^web\/.*\.(js|css)$/.test(f)).map(f => f.slice(4)), d = [...real.filter(f => !list.includes(f)), ...list.filter(f => !real.includes(f))]; if (d.length) err(`index.html의 FILES가 실제 파일과 다름: ${d.join(', ')}`, 'web/index.html의 목록을 고치세요.'); }

// 페이지마다 콘텐츠 보안 정책(CSP)이 있고, 허용하는 인라인 스크립트의 해시가 실제 내용과 같아야 한다 (다르면 브라우저가 스크립트를 막아 화면이 비어 보인다)
for (const f of files.filter(f => /^web\/.*\.html$/.test(f))) { const t = read(f), hash = [...t.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  const want = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' ${hash.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'">`;
  if (!t.includes(`<meta charset="utf-8">\n${want}\n`)) err(`${f}: 콘텐츠 보안 정책이 없거나 인라인 스크립트의 해시와 다름`, `<meta charset="utf-8"> 다음 줄을 이것으로 바꾸세요 (web/radar는 81.PAR_MAKE의 sim/build_web.py로 다시 만듭니다): ${want}`);
  if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(t.replace(/<script[^>]*>[\s\S]*?<\/script>/g, ''))) err(`${f}: HTML 속성에 쓴 스크립트(onclick 등)`, '정책이 막습니다. addEventListener로 옮기세요.'); }

// 색은 tokens.css에서만 정한다 (docs/design.md)
{ const m = read('web/css/style.css').match(/#[0-9a-f]{3,8}\b(?=[^{]*})|oklch\(|rgba?\(/i); if (m) err(`style.css에 색을 직접 씀: ${m[0]}`, 'web/css/tokens.css에 토큰으로 옮기세요.'); }

// 공개 탭마다 명세, 검증 보고서, 한계, 참고문헌. 미달이 있으면 공개 금지. 사용자가 미달인 채로 공개하기로 정한 항목만 content.js의 misses에 이름과 값을 적어 예외로 둔다 (web/ui/misses.js)
const { misses } = await import(path.join(root, 'web/ui/misses.js'));
const { SIMS, SCALES } = await import(path.join(root, 'web/sims/registry.js')), specs = fs.readdirSync('docs/specs');
for (const s of SIMS) { const g = SCALES.find(g => g.id === s.scale); if (!g || s.hi > g.hi || (s.parent ? s.hi < g.lo : s.lo < g.lo)) err(`${s.id}: 규모 칸과 크기가 맞지 않음`, 'registry.js의 scale, lo, hi를 확인하세요.'); }
for (const s of SIMS.filter(s => s.ready)) {
  if (!specs.some(x => x.includes(s.id))) err(`${s.id}: 물리 명세 없음`, 'docs/specs/에 합격 기준을 먼저 쓰세요.');
  const c = (await import(path.join(root, `web/sims/${s.id}/content.js`))).default, j = `web/data/${s.id}.json`; if (!fs.existsSync(j)) err(`${s.id}: 검증 보고서 없음`, 'npm run verify');
  else { const r = JSON.parse(read(j)), { unknown, stale } = misses(r, c.misses); for (const q of unknown) err(`${s.id}: 검증 미달 — ${q.name} (${q.got})`, '고치거나 registry.js에서 ready를 false로 두세요. misses에 더하는 것은 사용자가 정한 때만 합니다.'); for (const m of stale) err(`${s.id}: 알려진 미달이 보고서의 미달과 맞지 않음 — ${m.name} (${m.got})`, 'content.js의 misses를 보고서에 맞추고, 값이 나빠졌으면 사용자에게 알리세요.'); if (!r.rows.some(q => q.pass)) err(`${s.id}: 통과한 검증이 없음`, 'npm run verify'); }
  if (!fs.existsSync(`web/data/snap/${s.id}.json`)) err(`${s.id}: 첫 화면 그림 없음`, `node scripts/snapshots.mjs ${s.id}`);
  if (!(c.limits?.length >= 3)) err(`${s.id}: 한계 설명 부족`, 'content.js의 limits를 채우세요.'); if (!c.refs?.length) err(`${s.id}: 참고문헌 없음`, 'refs를 채우세요.');
}
errs.forEach(e => console.log(e)); console.log(`하네스 검사: 오류 ${errs.length}`); process.exit(errs.length ? 1 : 0);
