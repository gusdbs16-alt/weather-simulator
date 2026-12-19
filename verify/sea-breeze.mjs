// 해륙풍 검증 표. 기준은 docs/specs/20-sea-breeze.md
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { memo } from '../scripts/cache.mjs';
import { row, pct, pyVersion } from './util.mjs';
const exec = promisify(execFile);
export const title = '해륙풍';
export const note = '\n참조 해는 `verify/sea_breeze.py`(NumPy, SciPy)가 푼다. 선형 해는 x를 cos/sin 급수, z를 Chebyshev 점으로 두고 시간은 행렬 지수로, 비선형 해는 유사 스펙트럼법과 2차 IMEX로 구한다. 상대 L2 오차는 |x| ≤ 150 km, z ≤ 3 km의 모델 격자점에서 잰다.\n';
const run = q => memo('sb-run', { files: ['verify/breeze_run.mjs', ...(q.ref ? ['verify/sea_breeze.py'] : [])], args: q, env: q.ref ? pyVersion() : null }, async () => JSON.parse((await exec(process.execPath, ['verify/breeze_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 26 })).stdout));
const e = v => v.toExponential(1), p1 = v => `${(v * 100).toFixed(1)} %`, four = r => `u ${p1(r.u)}, v ${p1(r.v)}, w ${p1(r.w)}, b ${p1(r.b)}`;
const base = { dT: 6, lat: 35, N: 0.01, hours: 48 }, at = (r, h) => r.hist.find(q => Math.abs(q[0] - h) < 1e-6);
export default async () => {
  const rows = [], lin = { dT: 0.01, N: 0.01, hours: 24, o: { side: false }, at: [6, 24], ref: 'linear', res: { nz: 64, nk: 4875 }, res2: { nz: 80, nk: 6000 } };
  const J = { b1: run({ ...base, dT: 0, hours: 24 }), b2: run(base), b3: run({ ...lin, lat: 45 }), b4: run({ ...lin, lat: 15 }), b5: run({ dT: 8, lat: 35, N: 0.01, hours: 12, o: { L: 800e3, side: false, K0: 50, linf: 0, A: 5000 }, at: [12], ref: 'nonlinear', res: { nz: 56, nx: 2400, dt: 15 }, res2: { nz: 44, nx: 1600, dt: 30 } }),
    b6: run({ dT: 6, lat: 0, N: 0.01, hours: 12, o: { F: 'one', side: false }, at: [12], ref: 'column' }), b7: run({ ...base, hours: 12, o: { f: 2 } }), b8: run({ ...base, lat: -35 }), b10: run({ dT: 6, lat: 15, N: 0.016, hours: 48, keep: true }), b10L: run({ dT: 6, lat: 15, N: 0.016, hours: 48, keep: true, o: { L: 6000e3 } }), s1: run({ ...base, dT: 8, hours: 12 }), s2: run({ ...base, dT: 8, hours: 12, o: { f: 2 } }), b11: run({ dT: 12, lat: 0, N: 0.01, hours: 12, noise: 1e-4, o: { F: 'one' } }) };
  const corner = []; for (const dT of [2, 8]) for (const lat of [0, 60]) for (const N of [0.01, 0.016]) corner.push(run({ dT, lat, N, hours: 48 }));
  const b1 = await J.b1; rows.push(row('B1 정지 유지 (ΔT = 0, 24시간): 최대 풍속', '0', `${b1.wind} m/s`, '0', b1.wind === 0));
  const b2 = await J.b2; rows.push(row('B2 열 수지 (기본 설정, 48시간): Σb의 변화와 지면 플럭스·위 흡수층 합의 차 / 누적 지면 플럭스', '0', e(b2.budget), '10⁻¹⁰ 이하', b2.budget <= 1e-10));
  const okl = r => r.u <= 0.04 && r.v <= 0.04 && r.b <= 0.04 && r.w <= 0.08;
  for (const [n, nm] of [['b3', 'B3 선형 (위도 45°, ΔT = 0.01 K)'], ['b4', 'B4 선형 (위도 15°, ΔT = 0.01 K)']]) { const r = await J[n]; for (const h of [6, 24]) rows.push(row(`${nm}, ${h}시간째: 참조 해에 대한 상대 L2 오차`, '선형 참조 해', four(r.err[h]), 'u, v, b 4 % 이하, w 8 % 이하', okl(r.err[h]))); }
  const b5 = await J.b5, r5 = b5.err[12]; rows.push(row('B5 비선형 (ΔT = 8 K, 위도 35°, K₀ = 50, A = 5,000 m²/s, 12시간째): 참조 해에 대한 상대 L2 오차, 이류를 뺀 해와의 u 차이', '비선형 참조 해', `${four(r5)}; ${p1(b5.nonlin)}`, 'u, v, b 5 % 이하, w 10 % 이하; 10 % 이상', r5.u <= 0.05 && r5.v <= 0.05 && r5.b <= 0.05 && r5.w <= 0.1 && b5.nonlin >= 0.1));
  const b6 = await J.b6, e6 = b6.err[12]; rows.push(row('B6 대류 혼합 (모든 곳을 같게 데움, ΔT = 6 K, f = 0, 처음 바람 있음, 12시간째): b, u, v의 상대 L2 오차', '1차원 참조 해', `${p1(e6.b)}, ${p1(e6.u)}, ${p1(e6.v)}`, '각각 3 % 이하', e6.b <= 0.03 && e6.u <= 0.03 && e6.v <= 0.03));
  const b7 = await J.b7, a = at(b2, 9), b = at(b7, 9); rows.push(row('B7 격자 (Δx, Δz, Δt 절반, 18시): 해풍 최대 풍속, 전선 위치', `${b[3].toFixed(2)} m/s, ${(b[5] / 1e3).toFixed(1)} km`, `${a[3].toFixed(2)} m/s (${pct(a[3], b[3])}), ${(a[5] / 1e3).toFixed(1)} km`, '±5 %, ±3 km', Math.abs(a[3] / b[3] - 1) <= 0.05 && Math.abs(a[5] - b[5]) <= 3000));
  const b8 = await J.b8; rows.push(row('B8 바람 회전 (해안, 고도 100 m, 24~48시간, 위도 35°와 −35°): 하루 평균 바람 둘레의 누적 회전각 (시계 방향이 음)', '−360°, +360°', `${b2.turn.toFixed(0)}°, ${b8.turn.toFixed(0)}°`, '−420~−300°, 300~420°', b2.turn >= -420 && b2.turn <= -300 && b8.turn >= 300 && b8.turn <= 420));
  const cs = await Promise.all(corner), b10 = await J.b10, b10L = await J.b10L, b11 = await J.b11, all = [b1, b2, b5, b6, b7, b8, b10, b10L, b11, await J.b3, await J.b4, ...cs], cm = Math.max(...all.map(r => r.cfl)), gm = Math.max(...all.map(r => r.gw));
  rows.push(row('B9 계산 상태 (조절값의 여덟 꼭짓점과 위 계산 모두): 값이 유한함, 이류 쿠랑 수, 중력파 쿠랑 수', '정상', `${all.every(r => r.ok) ? '정상' : '이상'}, ${cm.toFixed(2)}, ${gm.toFixed(2)}`, '정상, 1.0 이하, 0.8 이하', all.every(r => r.ok) && cm <= 1 && gm <= 0.8));
  const dif = n => { let e = 0, q = 0; b10L.end[n].forEach((v, i) => { e += (b10.end[n][i] - v) ** 2; q += v * v; }); return Math.sqrt(e / q); };
  rows.push(row('B10 옆 경계 (위도 15°, N = 0.016 s⁻¹, 48시간째): 옆 벽을 3,000 km에서 6,000 km로 옮긴 해와의 상대 L2 차이 (|x| ≤ 100 km, z ≤ 3 km)', '0', `u ${p1(dif('u'))}, v ${p1(dif('v'))}, b ${p1(dif('b'))}`, '각각 5 % 이하', ['u', 'v', 'b'].every(n => dif(n) <= 0.05)));
  const w0 = Math.max(...b11.wmax.slice(0, 6)), w1 = Math.max(...b11.wmax.slice(6)); rows.push(row('B11 혼합층의 안정 (모든 곳을 같게 데움, ΔT = 12 K, N = 0.010 s⁻¹, 위도 0°, 처음 b에 ±10⁻⁴ m/s²의 난수 교란): 최대 |w|, 첫 1시간과 1~12시간', '커지지 않음', `${e(w0)}, ${e(w1)} m/s`, '뒤의 값이 앞의 값 이하', w1 <= w0));
  const s1 = await J.s1, s2 = await J.s2, wm = r => Math.max(...r.wmax.slice(0, 72)), um = r => Math.max(...r.hist.slice(0, 72).map(h => h[3])); rows.push(row('가장 강한 설정의 격자 (참고, ΔT = 8 K, N = 0.010 s⁻¹, 첫 12시간, Δx, Δz, Δt 절반): 최대 w, 해풍 최대 풍속', `${wm(s2).toFixed(2)} m/s, ${um(s2).toFixed(2)} m/s`, `${wm(s1).toFixed(2)} m/s (${pct(wm(s1), wm(s2))}), ${um(s1).toFixed(2)} m/s (${pct(um(s1), um(s2))})`, '기준 없음', null));
  rows.push(row('참조 해의 분해능 (참고): 격자와 모드 수를 바꾼 두 참조 해의 상대 L2 차이 (B3, B4 24시간째, B5)', '기준 없음', [await J.b3, await J.b4, b5].map(r => four(r.refgrid)).join(' / '), '기준 없음', null));
  const day = b2.hist.filter(h => h[0] <= 12), pk = day.reduce((m, h) => h[3] > m[3] ? h : m), ngt = b2.hist.filter(h => h[0] > 12 && h[0] <= 24).reduce((m, h) => h[1] < m[1] ? h : m);
  rows.push(row('화면 진단 (참고, 기본 설정): 첫날 해풍 최대 풍속과 시각, 밤 해안 육풍(고도 100 m) 최대와 시각, 지표 열플럭스 최대', '기준 없음', `${pk[3].toFixed(1)} m/s (${(9 + pk[0]).toFixed(1)}시), ${(-ngt[1]).toFixed(1)} m/s (${((9 + ngt[0]) % 24).toFixed(1)}시), ${Math.max(...day.map(h => h[6])).toFixed(0)} W/m²`, '기준 없음', null));
  return rows;
};
