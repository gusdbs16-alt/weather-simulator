// 엘니뇨·라니냐 검증 표. 실제 해안선의 해양은 docs/specs/09b-enso-coast.md의 C1~C17, Gill 대기는 docs/specs/09-enso.md의 G1, G7
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { memo } from '../scripts/cache.mjs';
import { row, pct, python, pyVersion } from './util.mjs';
import { P } from '../web/sims/enso/physics.js';
import { MUS, MUG } from '../web/sims/enso/coupled.js';
import { gap } from '../tests/enso_coast.mjs';
const exec = promisify(execFile);
export const title = '엘니뇨·라니냐';
export const note = '\n구성 R은 동서 해안이 남북으로 곧은 직사각형 대양(123.3°E~80.1°W)이고, 구성 C는 화면에 쓰는 실제 해안선의 대양이다. 결합 모드의 기준은 `verify/enso.py`의 독립 고유값이다: 해가 exp(λt)에 비례한다고 두고 장파 방정식의 특성선 위에서 정확히 적분해 λ를 구하며, 시간 적분과 웹 솔버의 격자를 쓰지 않는다. 항마다의 확인(C15)은 명세의 식을 따로 쓴 `verify/enso_coast.py`와 비교한 것이다. T_E는 동태평양(동서 영역의 60~90 %, 위도 약 1.8° 안)의 평균 수온 편차, s는 기준 결합 세기에 대한 비다. 실제 관측 자료와는 비교하지 않았다.\n';
// 계산 하나를 프로세스 하나로, 한꺼번에 최대 VERIFY_JOBS개 (맥에서는 4개)
let free = +(process.env.VERIFY_JOBS || 4); const wait = [], slot = async f => { if (free > 0) free--; else await new Promise(r => wait.push(r)); try { return await f(); } finally { if (wait.length) wait.shift()(); else free++; } };
const run = (f, ...a) => memo(`enso-${f}`, { files: ['verify/enso_coast_run.mjs'], args: [f, a] }, () => slot(async () => JSON.parse((await exec(process.execPath, ['verify/enso_coast_run.mjs', f, JSON.stringify(a)], { maxBuffer: 1 << 28 })).stdout).r));
const py = (file, ...a) => memo('enso-py', { files: [file], args: a, env: pyVersion() }, () => slot(async () => JSON.parse(await python([file, ...a]))));
const S = [0.8, 1, 1.1], ATM = [['stat', '통계 대기'], ['gill', 'Gill 대기']], old = { stat: P.muS, gill: P.muG }, mu = { stat: MUS, gill: MUG }, off = (a, b) => Math.abs(a / b - 1), per = v => `${(v * 100).toFixed(2)} %`;
/** C15: 난수 상태의 두 단계를 Python 식과 비교 */
const terms = () => memo('enso-terms', { files: ['verify/enso_coast_run.mjs', 'verify/enso_coast.py'], env: pyVersion() }, () => slot(async () => {
  const f = `tmp/enso_terms_${process.pid}.json`, T = await exec(process.execPath, ['verify/enso_coast_run.mjs', 'twoSteps'], { maxBuffer: 1 << 28 }), { q, out } = JSON.parse(T.stdout).r; fs.writeFileSync(f, JSON.stringify(q));
  try { const r = JSON.parse(await python(['verify/enso_coast.py', f])); return { pac: r.pac === out.pac, d: ['u', 'v', 'h', 'T'].map(k => { let d = 0, m = 0; r[k].forEach((w, i) => { d = Math.max(d, Math.abs(w - out[k][i])); m = Math.max(m, Math.abs(w)); }); return d / m; }) }; } finally { fs.rmSync(f); } }));
export default async () => {
  const both = f => Promise.all(ATM.map(([a]) => f(a))); // 모두 한꺼번에 시작하고 slot이 수를 묶는다
  const [kel, ros, grp, east, west, st, q, c5, ref, vol, en, seedy, cyc, snaps, pic, mir, shift, str, trm, cor, gl, gq, spg] = await Promise.all([run('speed', 0, 0.3, 1e6, 40), run('speed', 1, 0.6, 1.5e6, 60), py('verify/enso_coast.py', 'group'), run('reflect', 'east'), run('reflect', 'west'), run('steady'), py('verify/enso.py', 'check'),
    both(a => Promise.all(S.map(s => run('linear_box', a, +(old[a] * s).toPrecision(10))))), both(a => py('verify/enso.py', 'modes', a, ...S.map(s => `${+(old[a] * s).toPrecision(10)}`))), run('volume'), run('energy'),
    both(a => Promise.all([1, 2, 3].map(k => run('seeded', { atm: a, mu: mu[a] }, k)))), both(a => Promise.all([{}, { half: true }, { n: 2 }].map(o => run('cycle', { atm: a, mu: mu[a], ...o })))), both(a => Promise.all([{}, { half: true }, { n: 2 }].map(o => run('snap', { atm: a, mu: mu[a], ...o })))),
    run('picture', { atm: 'gill', mu: MUG }), both(a => run('mirror', { atm: a, mu: mu[a] })), run('shifted'), run('stretched'), terms(), run('coriolis'), run('gill'), py('verify/enso.py', 'gill'), both(a => Promise.all([0.5, 2].map(k => run('tropics', { atm: a, sponge: k }))))]);
  const rows = [], add = (...a) => rows.push(row(...a));
  add('R: 적도 켈빈파의 동진 속도 (C1)', `${P.c.toFixed(3)} m/s`, `${kel.toFixed(3)} m/s (${pct(kel, P.c)})`, '±1 %', off(kel, P.c) <= 0.01);
  const cr = P.c / 3 * grp; add('R: 첫째 적도 로스비파의 서진 속도 (가중 평균 군속도, C2)', `${cr.toFixed(3)} m/s`, `${(-ros).toFixed(3)} m/s (${pct(-ros, cr)})`, '±2 %', off(-ros, cr) <= 0.02);
  for (const [n, v, r] of [['동쪽 벽에서 켈빈파 → 로스비파', east.mean, 1 / (3 * Math.SQRT2)], ['서쪽 벽에서 로스비파 → 켈빈파', west.mean, 3 / Math.SQRT2]]) add(`R: 반사의 적분비: ${n} (C3)`, r.toFixed(3), `${v.toFixed(3)} (${pct(v, r)})`, '±3 %', off(v, r) <= 0.03);
  const top = Math.max(...q.steady.map(Math.abs)), d = Math.max(...st.h.map((v, i) => Math.abs(v - q.steady[i]))) / top; add('R: 일정한 바람의 정상 응답 (독립 계산, C4)', `서쪽 끝 ${q.steady[0].toFixed(2)} m, 동쪽 끝 ${q.steady.at(-1).toFixed(2)} m`, `${st.h[0].toFixed(2)} m, ${st.h.at(-1).toFixed(2)} m (최대 차이 ${per(d)})`, '최댓값의 3 % 이하', d <= 0.03);
  ATM.forEach(([a, n], i) => S.forEach((s, k) => { const [g, T] = ref[i][`${+(old[a] * s).toPrecision(10)}`], r = c5[i][k]; add(`R: 결합 모드, ${n}, s = ${s} (독립 고유값, C5)`, `${T.toFixed(2)}년, ${g.toFixed(3)}/년`, `${r.period.toFixed(2)}년 (${pct(r.period, T)}), ${r.growth.toFixed(3)}/년`, '주기 ±5 %, 성장률 ±0.06/년 (|기준| ≥ 0.05/년이면 부호 일치)', T > 0 && off(r.period, T) <= 0.05 && Math.abs(r.growth - g) <= 0.06 && (Math.abs(g) < 0.05 || r.growth * g > 0)); }));
  add('R: 늘어나는 남북 간격 (모든 줄 50 km와 4년의 h 비교, C14)', '0', `위도 13.5° 안 ${per(str[0])}, 밖 ${per(str[1])}`, '2 %, 5 % 이하', str[0] <= 0.02 && str[1] <= 0.05);
  add('C: 이어진 바다마다 부피 보존 (1년, C6)', '0', `${vol.worst.toExponential(1)} (바다 ${vol.basins}개)`, '10⁻¹¹ 이하', vol.worst <= 1e-11);
  add('C: 에너지의 표류 (감쇠 없이 1년, C7)', '0', per(en.drift), '1 % 이하', en.drift <= 0.01);
  add('C: 코리올리 힘이 하는 일 (난수 속도, C16)', '0', cor.toExponential(1), '10⁻¹² 이하', cor <= 1e-12);
  add('C: 모든 항을 켠 두 단계를 따로 쓴 식과 비교 (u, v, h, T, C15)', '0', `${trm.d.map(v => v.toExponential(0)).join(', ')}`, '10⁻¹⁰ 이하, 태평양 칸이 같음', trm.pac && Math.max(...trm.d) <= 1e-10);
  add('C: 동서로 137칸 옮긴 지도 (1년, C13)', '0', shift.toExponential(1), '10⁻⁹ 이하', shift <= 1e-9);
  ATM.forEach(([a, n], i) => { const r = seedy[i], P0 = r.map(v => v.period), m = Math.max(...P0) / Math.min(...P0) - 1, hm = Math.max(...r.map(v => v.hm)); add(`C: 기준 결합 세기 ${mu[a]} N/m²/K, ${n}: 난수로 시작한 세 경우의 성장률과 주기 (C17)`, '0.30/년', `${r.map(v => v.growth.toFixed(3)).join(', ')}/년, ${P0.map(v => v.toFixed(2)).join(', ')}년, |h| ≤ ${hm.toExponential(0)} m`, '±0.02/년, 주기의 차 2 % 이하, |h| 0.4 m 이하', r.every(v => Math.abs(v.growth - 0.3) <= 0.02) && m <= 0.02 && hm <= 0.4); });
  for (const [k, w, tol, l2] of [[1, '시간 간격 1/2 (C9)', 0.02, 0.03], [2, '격자와 시간 간격 1/2 (C8)', 0.05, 0.15]]) ATM.forEach(([a, n], i) => { const x = cyc[i][0], y = cyc[i][k], [g, far] = gap(snaps[i][0], snaps[i][k]); add(`C: ${n}, ${w}: 진폭, 주기, 4년의 h (위도 20° 안)`, `${y.amp.toFixed(2)} K, ${y.period.toFixed(2)}년`, `${x.amp.toFixed(2)} K (${pct(x.amp, y.amp)}), ${x.period.toFixed(2)}년 (${pct(x.period, y.period)}), h의 상대 L2 차이 ${per(g)} (20° 밖 ${per(far)}, 비교만)`, `±${tol * 100} %, h ${l2 * 100} % 이하`, off(x.amp, y.amp) <= tol && off(x.period, y.period) <= tol && g <= l2); });
  add('C: 화면의 바다 칸 (C10)', '값이 없는 칸 0, 태평양에 섞인 다른 바다 칸 0', `${pic.sees}칸 가운데 ${pic.bad}, ${pic.out}`, '0', !pic.bad && !pic.out);
  for (const v of pic.seams) add(`C: ${v.name}에서 이어짐: ${v.k} (칸 차이 / 양옆 5개 열의 최댓값, C11)`, '1 안팎', `${v.ratio.toFixed(2)} (이웃 쌍 ${v.n}개)`, '1.5 이하 (쌍 10개 이상)', v.n < 10 ? null : v.ratio <= 1.5);
  ATM.forEach(([a, n], i) => add(`C: ${n}, 초기 바람의 부호를 바꾸면 편차의 부호만 바뀜 (C12)`, '0', mir[i].toExponential(1), '10⁻¹⁰ 이하', mir[i] <= 1e-10));
  ATM.forEach(([a, n], i) => add(`C: ${n}, 남북 끝의 감쇠층을 0.5배, 2배로 바꿈`, `${seedy[i][0].period.toFixed(2)}년, ${seedy[i][0].growth.toFixed(3)}/년`, spg[i].map(v => `${v.period.toFixed(2)}년, ${v.growth.toFixed(3)}/년`).join('; '), '비교만', null));
  const N = ['u′', 'v′', '하층 수렴 ε_a p′ + F_aD₀']; gl.f.forEach((h, k) => h.forEach((a, w) => { const b = gq.f[k][w], m = Math.max(...b.map(Math.abs)); let e = 0; a.forEach((v, i) => { e = Math.max(e, Math.abs(v - b[i])); }); add(`Gill 정상해 ${N[w]} (${k ? '1 K 일정' : 'cos²'} 가열, 독립 그린 함수, G1)`, `최대 크기 ${m.toFixed(4)}`, `최대 차이 ${(e / m).toExponential(1)}`, '10⁻⁹ 이하', e / m <= 1e-9); }));
  for (const [k, n] of [['c', '하층 수렴'], ['v', 'v′']]) add(`Gill 정상해가 해안에서 이어짐: ${n} (1 K 일정 가열, G7)`, `평활 전 ${k === 'c' ? 120 : 74} %`, `이웃 칸 차이 / 최대 크기 ${(gl.seam[k] * 100).toFixed(1)} %`, '20 % 이하', gl.seam[k] <= 0.2);
  return rows;
};
