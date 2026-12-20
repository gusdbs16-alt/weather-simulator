// 스콜선 검증 표. 기준은 docs/specs/21-squall-line.md
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { memo } from '../scripts/cache.mjs';
import { row, pct, python, pyVersion } from './util.mjs';
import * as CM1 from './cm1.mjs';
import { summary } from '../tests/squall-line.mjs';
import { ground } from '../web/sims/squall-line/physics.js';
import { sounding } from '../web/sims/convective-cell/physics.js';
export const title = '스콜선과 하층 시어';
export const note = '\nS3, S4의 값은 두 모델 모두 q_v0에 0, ±0.01, ±0.02 g/kg을 더한 5회 계산의 평균이고 괄호 안은 그 범위다. ΔU = 20 m/s, q_v0 = 13 g/kg만 q_v0 = 12.98~13.02 g/kg을 0.002 g/kg 간격으로 나눈 21회 계산의 평균과 범위다 (명세 21). CM1 r22.0의 설정은 `verify/squall-line.mjs`의 `patch`, 진단은 `verify/squall_cm1.py`다. CM1은 R_d와 c_p를 이 모델의 값(287, 1004 J/kg/K)으로 바꿔 빌드한 r22.0이다(`verify/cm1_constfix.py`). 전선 속도는 지면 기준이다.\n';
const MEM = [0, -0.02, -0.01, 0.01, 0.02], N = Number(process.env.VERIFY_JOBS) || 4;
/** CPU N개 안에서 차례로 띄운다 */
let used = 0; const wait = []; const pool = async (n, f) => { while (used + n > Math.max(N, n)) await new Promise(ok => wait.push(ok)); used += n; try { return await f(); } finally { used -= n; wait.splice(0).forEach(ok => ok()); } };
const run = q => memo('sq-run', { files: ['verify/squall_run.mjs'], args: q }, () => pool(1, async () => JSON.parse((await promisify(execFile)(process.execPath, ['verify/squall_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 26 })).stdout)));
const patch = { nx: 1200, ny: 1, nz: 40, dx: '500.0', dy: '500.0', dz: '500.0', dtl: '4.000', timax: '18000.0', tapfrq: '300.0', rstfrq: '-18000.0', statfrq: '60.0',
  cm1setup: 1, sgsmodel: 2, tconfig: 1, ptype: 1, eqtset: 2, efall: 0, idiss: 0, isnd: 7, iwnd: 0, iinit: 1, bbc: 1, tbc: 1, irdamp: 1, hrdamp: 0, zd: '15000.0', rdalpha: '3.3333333333e-3',
  isfcflx: 0, sfcmodel: 0, ipbl: 0, icor: 0, imove: 0, umove: '0.0', vmove: '0.0', advwenos: 0, idiff: 0, horizturb: 0, wbc: 1, ebc: 1, sbc: 1, nbc: 1,
  output_format: 2, output_filetype: 1, output_dbz: 0, output_tke: 0, output_sws: 0, output_svs: 0, output_sps: 0, output_srs: 0, output_sgs: 0, output_sus: 0, output_shs: 0 };
const cm1 = (dU, q0) => pool(4, async () => {
  const text = CM1.soundingText(sounding(q0 / 1000), 1e5, { top: 20500, u: z => ground(z, dU) - dU }), nc = await CM1.run(`squall-${dU}-q${q0}`, 'supercell', patch, text, { threads: 4 });
  return summary(await memo('sq-cm1', { files: ['verify/squall_cm1.py', 'web/sims/squall-line/physics.js'], args: { dU, q0, run: createHash('sha256').update(fs.readFileSync(nc.replace(/cm1out\.nc$/, 'key.json'))).digest('hex') }, env: pyVersion() }, async () => JSON.parse(await python(['verify/squall_cm1.py', nc]))), dU);
});
const q5 = q0 => MEM.map(d => Number((q0 + d).toFixed(2))), mean = (a, k) => a.reduce((s, r) => s + r[k], 0) / a.length;
/** 판정에 쓰는 q_v0 목록: 보통 5회, ΔU = 20 m/s·q_v0 = 13 g/kg만 12.98~13.02 g/kg을 0.002 간격으로 나눈 21회 (명세 21 '5회와 21회') */
const members = (dU, q0) => dU === 20 && q0 === 13 ? Array.from({ length: 21 }, (_, k) => Number((q0 + 0.002 * (k - 10)).toFixed(3))) : q5(q0);
const show = (a, k, n) => `${mean(a, k).toFixed(n)} (${Math.min(...a.map(r => r[k])).toFixed(n)}~${Math.max(...a.map(r => r[k])).toFixed(n)})`, e = v => v.toExponential(1);
const line = v => [show(v, 'w', 1), show(v, 'rain', 0), show(v, 'speed', 1), show(v, 'C', 1), show(v, 'tilt', 1)].join(', ');
/** S3의 허용 폭으로 두 5회 평균을 비교한다 */
const cmp = (a, r, tolC, tilt) => {
  const x = n => mean(a, n) / mean(r, n) - 1, d = n => mean(a, n) - mean(r, n);
  return { ok: Math.abs(x('w')) <= 0.15 && Math.abs(x('rain')) <= 0.25 && Math.abs(d('speed')) <= 1.5 && Math.abs(x('C')) <= tolC && (!tilt || Math.abs(d('tilt')) <= 4),
    text: `${pct(mean(a, 'w'), mean(r, 'w'))}, ${pct(mean(a, 'rain'), mean(r, 'rain'))}, ${d('speed').toFixed(1)} m/s, ${pct(mean(a, 'C'), mean(r, 'C'))}, ${d('tilt').toFixed(1)} km` };
};
export default async () => {
  const rows = [], have = CM1.have(), cases = [[0, 14], [5, 14], [10, 14], [15, 14], [20, 14], [25, 14], [20, 13], [20, 16]], key = (a, b) => `${a}/${b}`;
  // CM1을 먼저 줄 세우고 이 모델의 계산을 뒤에 둔다
  const ref = {}, me = {}; for (const [d, q] of cases) ref[key(d, q)] = have ? Promise.all(members(d, q).map(v => cm1(d, v))) : null;
  const still = memo('sq-run', { files: ['verify/squall_run.mjs'], args: { still: true, dU: 25, q0: 16 } }, () => pool(1, async () => JSON.parse((await promisify(execFile)(process.execPath, ['verify/squall_run.mjs', '{"still":true,"dU":25,"q0":16}'])).stdout)));
  for (const [d, q] of cases) me[key(d, q)] = Promise.all(members(d, q).map(v => run({ dU: d, q0: v })));
  const five = o => Promise.all(q5(14).map(q0 => run({ q0, ...o }))), fixed = five({ dU: 10, move: 0 }), wide = [0, 10].map(dU => five({ dU, L: 1200e3 }));
  const s1 = await still; rows.push(row('S1 기본장 유지 (기포 없음, ΔU = 25 m/s, q_v0 = 16 g/kg, 1시간): 최대 |w|, |u − ū|, |θ − θ̄|, |q_v − q̄_v|, 확산 수', '0', `${e(s1.w)}, ${e(s1.u)} m/s, ${e(s1.th)} K, ${e(s1.qv)} kg/kg, ${e(s1.K)}`, '10⁻⁶, 10⁻⁶ m/s, 10⁻⁶ K, 10⁻⁹ kg/kg 이하, 0', s1.w <= 1e-6 && s1.u <= 1e-6 && s1.th <= 1e-6 && s1.qv <= 1e-9 && s1.K === 0));
  const A = {}; for (const k in me) A[k] = await me[k];
  const b = A['20/14'][0]; rows.push(row('S2 보존 (기본 설정, 5시간): 건조 공기 질량, 물 + 지면 강수의 상대 오차, 음수 셀 (음수 보정량/누적 강수)', '0, 0, 0', `${e(b.mass)}, ${e(b.water)}, ${b.neg} (${(b.fixed * 100).toFixed(1)} %)`, '10⁻¹², 10⁻¹² 이하, 0', b.mass <= 1e-12 && b.water <= 1e-12 && b.neg === 0));
  for (const [d, q] of cases) {
    const k = key(d, q), a = A[k], nm = `${q === 14 ? 'S3' : 'S4'} CM1 비교 (ΔU = ${d} m/s, q_v0 = ${q} g/kg): w_line [m/s], 5시간 누적 강수 [t/m], 전선 속도 [m/s], C [m/s], 기울기 [km]`, tolC = d === 20 ? 0.3 : 0.15;
    if (!ref[k]) { rows.push(row(nm, 'CM1 없음', '–', '–', false)); continue; }
    const r = await ref[k], c = cmp(a, r, tolC, d !== 20); rows.push(row(nm, line(r), `${line(a)}; 차이 ${c.text}`, `±15 %, ±25 %, ±1.5 m/s, ±${tolC * 100} %, ${d === 20 ? '기울기는 비교만' : '±4 km'}`, c.ok));
  }
  const S = [0, 5, 10, 15, 20, 25], T = S.map(d => mean(A[key(d, 14)], 'tilt')), R = S.map(d => mean(A[key(d, 14)], 'C') / d), W = S.map(d => mean(A[key(d, 14)], 'w')), f = (a, n = 1) => a.map(v => v.toFixed(n)).join(', ');
  const refT = have ? f(await Promise.all(S.map(async d => mean(await ref[key(d, 14)], 'tilt')))) : '–';
  rows.push(row('S5 (가) 상승류의 기울기 (ΔU = 0, 5, 10, 15, 20, 25 m/s, 3~5시간) [km]', `CM1 ${refT}`, f(T), 'ΔU = 5, 10, 15에서 −4보다 작고 25에서 양', [1, 2, 3].every(i => T[i] < -4) && T[5] > 0));
  rows.push(row('S5 참고 C/ΔU (ΔU = 5, 10, 15, 20, 25 m/s)', '–', f(R.slice(1), 2), '기준 없음', null));
  rows.push(row('S5 (나) w_line (ΔU = 0, 5, 10, 15, 20, 25 m/s) [m/s]', '균형에 가까울 때 가장 강함', f(W), 'ΔU = 20에서 가장 큼', [0, 1, 2, 3, 5].every(i => W[4] > W[i])));
  const Q = [13, 14, 16].map(q => mean(A[key(20, q)], 'rain')); rows.push(row('S6 5시간 누적 강수의 q_v0 의존성 (ΔU = 20 m/s, 13, 14, 16 g/kg) [t/m]', '증가', f(Q, 0), '단조 증가', Q[0] < Q[1] && Q[1] < Q[2]));
  const what = 'w_line, 누적 강수, 전선 속도, C, 기울기', fx = await fixed, c7 = cmp(fx, A['10/14'], 0.15, true);
  rows.push(row(`S7 지면에 고정된 좌표 (ΔU = 10 m/s, 5회 평균): ${what}`, line(A['10/14']), `${line(fx)}; 차이 ${c7.text}`, '±15 %, ±25 %, ±1.5 m/s, ±15 %, ±4 km', c7.ok));
  for (const [i, d] of [[0, 0], [1, 10]]) { const r = await wide[i]; rows.push(row(`S8 폭 1,200 km (ΔU = ${d} m/s, 5회 평균): ${what}`, line(A[key(d, 14)]), `${line(r)}; 차이 ${cmp(r, A[key(d, 14)], 1, false).text}`, '기준 없음', null)); }
  const all = Object.values(A).flat().every(r => r.ok); rows.push(row('계산 상태 (쿠랑 수, 확산 수)', '정상', all ? '정상' : '이상', '정상', all));
  return rows;
};
