// 문헌 벤치마크와 해석해 시험을 돌려 web/data/*.json(화면용)과 docs/verification/*.md(보고서)를 만든다.
// 합격 범위는 docs/specs에 미리 적은 값이다. 여기서 바꾸지 않는다. 표는 verify/<현상>.mjs가 만든다.
// 사용: node scripts/verify.mjs [--fresh] [gust-front|tornado|rossby-wave|cyclone|thermal|enso|turbulence|moist|geostrophic-adjustment|beta-drift|frontogenesis|qbo|equatorial-heating|convective-cell|mountain-wave|sea-breeze|typhoon|squall-line|supercell|building-wind]
// 입력이 같은 계산은 이전 결과를 다시 쓴다 (scripts/cache.mjs). --fresh는 모두 다시 계산한다.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { memo, log } from './cache.mjs';
import { row, waves, pyVersion } from '../verify/util.mjs';
process.chdir(new URL('..', import.meta.url).pathname); fs.mkdirSync('tmp', { recursive: true });
const ids = process.argv.slice(2).filter(a => a !== '--fresh'), ALL = { 'rossby-wave': ['verify/waves.py'], cyclone: ['verify/waves.py'], thermal: ['verify/thermal.py'], enso: ['verify/enso.py'], turbulence: ['verify/turbulence.py'], moist: ['verify/moist.py', 'verify/cm1_read.py'], 'geostrophic-adjustment': null, 'beta-drift': null, frontogenesis: null, qbo: null, 'gust-front': ['verify/analytic.py'], tornado: null , 'equatorial-heating': null, 'convective-cell': ['verify/cm1_read.py'], 'mountain-wave': null, 'sea-breeze': null, typhoon: null, 'squall-line': null, supercell: null, 'building-wind': null}; // 표 전체를 저장할 때 함께 볼 Python 파일. null이면 계산마다 따로 저장
const bad = ids.filter(i => !(i in ALL)); if (bad.length) { console.error(`모르는 현상: ${bad.join(', ')}`); process.exit(1); }
const date = new Date().toLocaleDateString('sv-SE');
function save(id, title, rows, extra = '') {
  const commit = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return '-'; } })();
  const day = t => new Date(t).toLocaleDateString('sv-SE'), old = log.used.map(q => day(q.made)).sort(), n = old.length + log.made.length;
  const from = old.length ? `계산 ${n}건 가운데 ${old.length}건은 입력(코드, 설정, 실행 환경)이 같은 이전 계산(${old[0] === old.at(-1) ? old[0] : `${old[0]}~${old.at(-1)}`})의 결과를 다시 썼다.` : `계산 ${n}건을 모두 새로 했다.`;
  fs.writeFileSync(`web/data/${id}.json`, JSON.stringify({ id, date, rows }, null, 1) + '\n');
  const st = r => r.pass === null ? '비교만' : r.pass ? '통과' : '**미달**';
  fs.writeFileSync(`docs/verification/${id}.md`, `# 검증 보고서 — ${title}\n\n${date}, 커밋 ${commit} 이후 작업본, Node ${process.version}. \`scripts/verify.mjs\`가 자동으로 만든 문서다. ${from}\n\n| 확인한 것 | 기준 | 이 모델 | 합격 범위 | 판정 |\n|---|---|---|---|---|\n${rows.map(r => `| ${r.name} | ${r.ref} | ${r.got} | ${r.tol} | ${st(r)} |`).join('\n')}\n${extra}`);
  console.log(`${id}: 통과 ${rows.filter(r => r.pass).length}, 미달 ${rows.filter(r => r.pass === false).length}, 비교만 ${rows.filter(r => r.pass === null).length}. ${from}`); rows.filter(r => r.pass === false).forEach(r => console.log('  ✗', r.name, r.got, '기준', r.ref));
}
for (const [id, py] of Object.entries(ALL)) if (!ids.length || ids.includes(id)) {
  log.used.length = log.made.length = 0; const file = `verify/${id}.mjs`, V = await import(`../${file}`), table = () => V.default({ row, waves });
  save(id, V.title, py ? await memo(`table-${id}`, { files: [file, 'verify/util.mjs', ...py], env: pyVersion() }, table) : await table(), V.note);
}
