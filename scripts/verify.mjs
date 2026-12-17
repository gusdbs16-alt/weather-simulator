// 문헌 벤치마크와 해석해 시험을 돌려 web/data/*.json(화면용)과 docs/verification/*.md(보고서)를 만든다.
// 합격 범위는 docs/specs에 미리 적은 값이다. 여기서 바꾸지 않는다.
// 사용: node scripts/verify.mjs [gust-front|tornado|rossby-wave|cyclone]   (--chamber Om noslip 은 내부 호출용)
import fs from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import * as C from '../tests/cases.mjs';
const run = promisify(execFile), self = process.argv[1], arg = process.argv.slice(2);
if (arg[0] === '--f94') { const { s, hist, ...o } = C.fiedler({ Om: +arg[1] / 2, Re: 1 / +arg[2], noslip: arg[3] === '1', W: 20, grid: { ...C.GRID, dt: 0.35 } }, 100, 20); console.log(JSON.stringify(o)); process.exit(); }
if (arg[0] === '--edge') { const { s, hist, cfl } = C.fiedler({ Om: +arg[1], W: 30, Re: 4000, noslip: arg[2] === '1' }, 40, 1); console.log(JSON.stringify({ cfl, vpeak: Math.max(...hist.map(q => q[1])), wpeak: Math.max(...hist.map(q => q[2])) })); process.exit(); }
if (arg[0] === '--chamber') { const { s, hist, ...o } = C.fiedler({ Om: +arg[1], noslip: arg[2] === '1', rot: true }, 60, 10); console.log(JSON.stringify(o)); process.exit(); }
process.chdir(new URL('..', import.meta.url).pathname); fs.mkdirSync('tmp', { recursive: true });
const date = new Date().toLocaleDateString('sv-SE'), pct = (v, r) => `${((v / r - 1) * 100).toFixed(1)} %`, want = n => !arg.length || arg.includes(n);
const row = (name, ref, got, tol, pass) => ({ name, ref, got, tol, pass });
function save(id, title, rows, extra = '') {
  const commit = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return '-'; } })();
  fs.writeFileSync(`web/data/${id}.json`, JSON.stringify({ id, date, rows }, null, 1) + '\n');
  const st = r => r.pass === null ? '비교만' : r.pass ? '통과' : '**미달**';
  fs.writeFileSync(`docs/verification/${id}.md`, `# 검증 보고서 — ${title}\n\n${date}, 커밋 ${commit} 이후 작업본, Node ${process.version}. \`scripts/verify.mjs\`가 자동으로 만든 문서다.\n\n| 확인한 것 | 기준 | 이 모델 | 합격 범위 | 판정 |\n|---|---|---|---|---|\n${rows.map(r => `| ${r.name} | ${r.ref} | ${r.got} | ${r.tol} | ${st(r)} |`).join('\n')}\n${extra}`);
  console.log(`${id}: 통과 ${rows.filter(r => r.pass).length}, 미달 ${rows.filter(r => r.pass === false).length}, 비교만 ${rows.filter(r => r.pass === null).length}`); rows.filter(r => r.pass === false).forEach(r => console.log('  ✗', r.name, r.got, '기준', r.ref));
}
const py = a => JSON.parse(execFileSync(process.env.PYTHON || 'conda', process.env.PYTHON ? ['verify/analytic.py', ...a] : ['run', '-n', 'cli', 'python', 'verify/analytic.py', ...a], { encoding: 'utf8' }).trim().split('\n').at(-1));

// 지도형 모델: verify/<현상>.mjs가 표를 만든다. Python 쪽은 verify/waves.py
const waves = q => { const i = 'tmp/waves_in.json', o = 'tmp/waves_out.json', a = ['verify/waves.py', i, o]; fs.writeFileSync(i, JSON.stringify(q)); execFileSync(process.env.PYTHON || 'conda', process.env.PYTHON ? a : ['run', '-n', 'cli', 'python', ...a], { stdio: 'inherit' }); return JSON.parse(fs.readFileSync(o)); };
for (const id of ['rossby-wave', 'cyclone']) if (want(id) && fs.existsSync(`verify/${id}.mjs`)) { const V = await import(`../verify/${id}.mjs`); save(id, V.title, V.default({ row, waves }), V.note); }
if (!want('gust-front') && !want('tornado')) process.exit();

const gw = C.gravityWave(), ek = C.ekman(); fs.writeFileSync('tmp/profiles.json', JSON.stringify({ gw: { x: gw.xs, q: gw.num }, ekman: ek })); const P = py(['tmp']);

if (want('gust-front')) {
  const r = C.straka(100), f = C.straka(50), band = (v, a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); return v >= lo - 0.05 * Math.abs(lo) && v <= hi + 0.05 * Math.abs(hi); };
  const mm = (n, v, a, b, u = 'm/s') => row(n, `${a} (${b}) ${u}`, `${v.toFixed(2)} ${u}`, '두 기준해 범위 ±5 %', band(v, a, b));
  // 소용돌이: 기압 최저점(둘레보다 0.3 hPa 이상 낮은 국소 최소) 가운데, 전선 앞머리와 같은 방향(음)의 와도가 감싸고 있는 곳
  const p = r.s.field('p'), eta = r.s.field('vort'), nx = r.s.nx, rot = [], anti = []; for (let k = 3; k < 40; k++) for (let i = 5; i < nx - 5; i++) { const v = p[k * nx + i]; let mn = true, ring = 0, n = 0; for (let a = -5; a <= 5 && mn; a++) for (let b = -5; b <= 5; b++) { const kk = k + a; if (kk < 0 || (!a && !b)) continue; const q = p[kk * nx + i + b]; if (q < v) { mn = false; break; } if (Math.max(Math.abs(a), Math.abs(b)) === 5) { ring += q; n++; } } if (mn && ring / n - v > 30) (eta[k * nx + i] < 0 ? rot : anti).push([((i + 0.5) / 10).toFixed(1), ((k + 0.5) / 10).toFixed(1)]); }
  const cn = C.closedConservation(), so = C.soundWave();
  save('gust-front', '돌풍전선', [
    row('전선 위치 (적분 15분, 지표 θ′ = −1 K)', '15,537 m', `${r.front.toFixed(0)} m (${pct(r.front, 15537)})`, '±1.5 %', Math.abs(r.front / 15537 - 1) <= 0.015),
    row('θ′ 최저', '−9.77 K', `${r.th[0].toFixed(2)} K`, '±0.5 K', Math.abs(r.th[0] + 9.77) <= 0.5),
    mm('u 최대', r.u[1], 36.46, 35.02), mm('u 최소', r.u[0], -15.19, -16.32), mm('w 최대', r.w[1], 12.93, 13.28), mm('w 최소', r.w[0], -15.95, -16.11),
    row('전선 선단과 회전 방향이 같은 소용돌이의 수', '3개', `${rot.length}개 (${rot.map(q => q[0] + ' km').join(', ')}), 반대 방향 ${anti.length}개`, '3개', rot.length === 3),
    row('p′ 최소, 최대', '−5.14 (−5.55), 2.87 (2.49) hPa', `${r.p[0].toFixed(2)}, ${r.p[1].toFixed(2)} hPa`, '참고', null),
    row('격자 간격 50 m에서의 전선 위치', '15,537 m', `${f.front.toFixed(0)} m (${pct(f.front, 15537)})`, '참고', null),
    row('건조 공기 질량 보존', '0', Math.abs(r.dMass).toExponential(1), '10⁻¹² 이하', Math.abs(r.dMass) <= 1e-12),
    row('온위 총량 보존 (보존형 확산, 닫힌 영역)', '0', cn.theta.toExponential(1), '10⁻¹² 이하', cn.theta <= 1e-12),
    row('음파의 한 주기 후 진폭비 (해석해)', '1', so.amp.toFixed(4), '±0.5 %', Math.abs(so.amp - so.expect) <= 0.005),
    row('선형 중력파 (Python 해석해)', '0', `상대 L2 오차 ${(P.gravity_wave_l2 * 100).toFixed(1)} %`, '5 % 이하', P.gravity_wave_l2 <= 0.05),
  ], '\n기준값: Straka et al. (1993) Table IV(전선 위치), Table V(나머지). 괄호는 같은 논문의 엇갈린 격자 기준해 REFS.\n');
}

if (want('tornado')) {
  const ref = [[0.01, 1, .32, .94, .58, -.14], [0.025, 1, .68, 1.30, 1.37, -.29], [0.08, 1, .88, .59, .64, -.52], [0.01, 0, .56, .71, .67, -.13], [0.025, 0, .69, .65, .59, -.15], [0.08, 0, .78, .58, .57, -.14]];
  // Fiedler (1994) Fig. 6, 8, 12: [2Ω, ν₀, 바닥 점착, −u 최소, v 최대, w 최대, −φ 최소, 정상 상태인가]
  const F94 = [[0, 2.5e-4, 1, .151, 0, .790, 0, 1], [.02, 2.5e-4, 1, .150, .353, .930, .184, 1], [.05, 2.5e-4, 1, .377, .858, 1.58, 1.60, 1], [.07, 2.5e-4, 1, .541, 1.04, 1.70, 1.97, 1], [.10, 2.5e-4, 1, .517, .891, 1.12, 1.24, 1], [.20, 2.5e-4, 1, .507, .836, .382, .580, 1],
    [0, 1.25e-4, 1, .163, 0, .774, 0, 1], [.02, 1.25e-4, 1, .151, .494, 1.09, .392, 1], [.04, 1.25e-4, 1, .502, 1.09, 1.98, 2.35, 1], [.05, 1.25e-4, 1, .590, 1.08, 1.51, 1.66, 0], [.07, 1.25e-4, 1, .620, 1.04, 1.13, 1.24, 1], [.20, 1.25e-4, 1, .682, 1.11, .512, .685, 0], [.07, 2.5e-4, 0, 0, .9027, .5727, .6644, 1]];
  const q = [...ref.map(c => ['--chamber', c]), ...F94.map(c => ['--f94', c]), ...F94.map(c => ['indep', c]), ...[[0, 1], [0.035, 1], [0.1, 1], [0.035, 0]].map(c => ['--edge', c])], out = []; await Promise.all(Array.from({ length: +process.env.VERIFY_JOBS || Math.min(6, os.cpus().length - 1) }, async () => { for (let j; (j = q.shift());) { const [kind, c] = j, py = process.env.PYTHON ? [process.env.PYTHON] : ['conda', 'run', '-n', 'cli', 'python'], { stdout } = kind === 'indep' ? await run(py[0], [...py.slice(1), 'verify/fiedler.py', ...c.slice(0, 3), c[1] < 2e-4 ? 120 : 100, 100].map(String), { env: { ...process.env, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' } }) : await run(process.execPath, [self, kind, ...c.slice(0, 3)]); out.push([c, JSON.parse(stdout), kind]); console.log(kind, c.slice(0, 3).join(' '), stdout.trim()); } }));
  const get = (o, n) => out.find(([c, , kind]) => kind === '--chamber' && c[0] === o && c[1] === n)[1], rows = [], cmp = (n, v, r, t) => row(n, r.toFixed(2), `${v.toFixed(2)} (${pct(v, r)})`, t ? `참고 (처음 기준 ±${t} %)` : '참고', null);
  // 웹 솔버 대 독립 코드(verify/fiedler.py)는 합격 판정, 원문 값은 참고. 화면 범위 밖(ν₀ < 2.5×10⁻⁴)은 모두 참고
  for (const c of F94) { const pick = k => out.find(x => x[0] === c && x[2] === k)[1], o = pick('--f94'), q = pick('indep'), [om, nu, ns, u, v, w, f] = c, paper = { v, w, '−φ': f, '−u': u }, ref = [], got = []; let ok = true;
    for (const [n, x, r, t] of [['v', o.vmax, q.vmax, 5], ['w', o.wmax, q.wmax, 5], ['−φ', -o.pmin, -q.pmin, 5], ['−u', -o.umin, -q.umin, 10]]) { if (!om && (n === 'v' || n === '−φ')) continue; const pass = Math.abs(x - r) <= (r < 0.3 ? 0.02 : r * t / 100); ok &&= pass; ref.push(`${n} ${r.toFixed(2)}${paper[n] ? ` (원문 ${paper[n].toFixed(2)})` : ''}`); got.push(`${n} ${x.toFixed(2)} (${pct(x, r)}${pass ? '' : ', 벗어남'})`); }
    const main = nu >= 2.5e-4; rows.push(row(`실험통 2Ω=${om.toFixed(2)}, ν₀=${(nu * 1e4).toFixed(2)}×10⁻⁴${ns ? '' : ', 지표 마찰 없음'}: 독립 코드와 비교`, ref.join(', '), got.join(', '), main ? '±5 % (u ±10 %)' : '참고', main ? ok : null)); }
  for (const [om, ns, v, w, f, u] of ref) { const o = get(om, ns), n = `Rotunno (2013), Ω=${om} ${ns ? '마찰' : '자유활강'}`; rows.push(cmp(`${n}: v 최대`, o.vmax, v, 15), cmp(`${n}: w 최대`, o.wmax, w, ns ? 20 : 0), cmp(`${n}: 기압 최대−최소`, o.dphi, f, ns ? 20 : 0), cmp(`${n}: u 최소`, o.umin, u, 0)); }
  const a = get(0.01, 1), b = get(0.025, 1), c = get(0.08, 1), ax = o => [o.w05, o.w20, o.w60, o.w80].map(x => x.toFixed(2)).join(', ');
  for (const [c, , kind] of out) if (kind === '--edge') { const o = out.find(x => x[0] === c)[1]; rows.push(row(`조절 범위의 모서리: Ω=${c[0]}, W=30, Re=4000${c[1] ? '' : ', 지표 마찰 없음'}의 최대 쿠랑 수`, '–', `${o.cfl.toFixed(2)} (v ${o.vpeak.toFixed(2)}W, w ${o.wpeak.toFixed(2)}W)`, '1.2 이하', o.cfl <= 1.2)); }
  rows.push(row('Rotunno (2013), Ω=0.01 마찰: 중심축 전체가 상승', '한 세포', `높이 0.05, 0.2, 0.6, 0.8h의 w = ${ax(a)}`, '참고', null),
    row('Rotunno (2013), Ω=0.025 마찰: 아래 제트, 위 하강', '소용돌이 붕괴', `w = ${ax(b)}`, '참고', null),
    row('Rotunno (2013), Ω=0.08 마찰: 하강이 지표 부근까지', '두 세포', `w = ${ax(c)}`, '참고', null),
    row('Rotunno (2013), Ω=0.025 마찰: 상승이 하강으로 바뀌는 높이', '0.45h (본문)', b.zb === null ? '없음' : `${b.zb.toFixed(2)}h`, '참고', null),
    row('Rotunno (2013), Ω=0.08 마찰: 마지막 10 시간 단위의 순간값 범위', 'w 0.59, 기압 0.64', `w ${c.wr.map(x => x.toFixed(2)).join('~')}, 기압 ${c.pr.map(x => x.toFixed(2)).join('~')}`, '참고', null));
  const lo = C.lambOseen(), so = C.solidBody(), cy = C.closedConservation('cyl');
  rows.push(row('Lamb–Oseen 소용돌이 감쇠 (해석해)', `${lo.exact.toFixed(3)} m/s`, `${lo.vmax.toFixed(3)} m/s`, '±2 %', lo.err <= 0.02), row('강체 회전 유지', '0', so.err.toExponential(1), '10⁻³ 이하', so.err <= 1e-3 && so.uw <= 1e-3),
    row('선형 Ekman 층 (Python 경계값 풀이)', '0', `u ${(P.ekman_u * 100).toFixed(1)} %, v ${(P.ekman_v * 100).toFixed(1)} %`, '5 % 이하', P.ekman_u <= 0.05 && P.ekman_v <= 0.05), row('각운동량 총량 보존 (마찰 없음)', '0', cy.ang.toExponential(1), '10⁻¹² 이하', cy.ang <= 1e-12), row('각운동량이 처음 최댓값을 넘지 않음', '0', `${(cy.over * 100).toFixed(3)} %`, '1 % 이하', cy.over <= 0.01));
  save('tornado', '토네이도 형성', rows, '\n실험통의 기준은 원문의 방정식을 다른 꼴과 다른 방법으로 푼 독립 코드(`verify/fiedler.py`)의 해다. 괄호 안 원문 값은 Fiedler (1994) Fig. 6, 8, 12이며, 2Ω = 0.07 부근에서 이 모델과 크게 다르다. 독립 코드는 격자를 성기게 하면 원문 쪽으로, 촘촘히 하면 이 모델 쪽으로 간다 (명세 개정 4). 모두 W로 나눈 무차원 값이고 마지막 20 시간 단위의 평균이다.\nRotunno (2013) 값(Fig. 10, 11)은 ν₁과 벽 조건의 세부가 원문에 없어 같은 설정인지 확인할 수 없으므로 참고로만 비교한다.\n');
}
