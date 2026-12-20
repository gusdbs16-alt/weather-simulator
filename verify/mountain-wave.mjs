// 산악파 검증 표. 기준은 docs/specs/19-mountain-wave.md
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import { memo } from '../scripts/cache.mjs';
import { row, pct, python, pyVersion } from './util.mjs';
import * as CM1 from './cm1.mjs';
import { hill, theta0, M0, ZS as ZSH, jump, JX } from '../web/sims/mountain-wave/physics.js';
const exec = promisify(execFile), KM = 1e-3;
export const title = '산악파와 풍하측 강풍';
export const note = '\n선형 참조 해는 `verify/mountain_wave.py`(NumPy)가 선형화한 완전 압축성 정상 방정식을 파수마다 풀어 합성한 값이다. CM1 r22.0의 설정은 `verify/cm1.mjs`의 `mountainPatch`, 진단은 `verify/mountain_cm1.py`다. CM1은 R_d와 c_p를 이 모델의 값(287, 1004 J/kg/K)으로 바꿔 빌드한 r22.0이다(`verify/cm1_constfix.py`). 비교 영역은 x = −30~60 km, 고도 0.25~10 km이다. 물뜀(W12~W14)은 4~6시간 평균 온위에서 상류 고도 3 km의 등온위선이 지상 1.5 km 아래로 내려갔다가 그 높이와 3 km의 중간까지 되돌아오는 첫 위치 x_J로 판정한다 (`physics.js`의 `jump`). h_m > 1,200 m는 두 모델 모두 Δt = 2 s다.\n';
const X = Array.from({ length: 181 }, (_, i) => -30e3 + 500 * i), Z = Array.from({ length: 40 }, (_, k) => 250 * (k + 1)), FZ = [2000, 5000, 8000];
const run = q => memo('mw-run', { files: ['verify/mountain_run.mjs'], args: q }, async () => JSON.parse((await exec(process.execPath, ['verify/mountain_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 27 })).stdout));
/** 선형 참조 해. 표본 격자의 w, u와 −40~80 km에서 적분한 운동량 플럭스 */
const linear = q => memo('mw-linear', { files: ['verify/mountain_wave.py'], args: q, env: pyVersion() }, async () => {
  const f = `tmp/mwl_${process.pid}_${q.U0}_${q.S}.json`, ask = async c => { fs.writeFileSync(f, JSON.stringify(c)); const o = JSON.parse(await python(['verify/mountain_wave.py', f])); fs.rmSync(f); return o; };
  const c = { U0: q.U0, S: q.S, zs: ZSH, N: 0.01, th0: 288, h: q.h, a: 5000 }, g = await ask({ ...c, x: X, z: Z }), xf = Array.from({ length: 241 }, (_, i) => -40e3 + 500 * i), m = await ask({ ...c, x: xf, z: FZ });
  return { w: g.w.flat(), u: g.u.flat(), err: g.err, flux: FZ.map((_, j) => m.rho[j] * xf.reduce((s, _x, i) => s + (i && i < 240 ? 1 : 0.5) * m.u[j][i] * m.w[j][i] * 500, 0)) };
});
/** 상대 L2 차이. 지상 125 m보다 낮은 점과 고도 top보다 높은 점은 뺀다 */
const l2 = (a, b, h, top = 1e4) => { const g = hill(h); let e = 0, n = 0; a.forEach((v, i) => { const z = Z[Math.floor(i / 181)]; if (z > top || z < g(X[i % 181]) + 125) return; e += (v - b[i]) ** 2; n += b[i] ** 2; }); return Math.sqrt(e / n); };
/** 고도 3 km, x = 20~60 km의 w에 A cos kx + B sin kx + C를 최소제곱으로 맞춘 파장 [km] */
const wavelength = w => {
  const k = Z.indexOf(3000), xs = [], ws = []; X.forEach((x, i) => { if (x >= 20e3) { xs.push(x); ws.push(w[k * 181 + i]); } });
  const cost = L => { const B = xs.map(x => [Math.cos(2 * Math.PI * x / L), Math.sin(2 * Math.PI * x / L), 1]), M = [0, 1, 2].map(a => [...[0, 1, 2].map(b => B.reduce((s, q) => s + q[a] * q[b], 0)), B.reduce((s, q, i) => s + q[a] * ws[i], 0)]);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (b !== a) { const f = M[b][a] / M[a][a]; for (let c = a; c < 4; c++) M[b][c] -= f * M[a][c]; }
    const C = M.map((q, a) => q[3] / q[a]); return B.reduce((s, q, i) => s + (ws[i] - q[0] * C[0] - q[1] * C[1] - C[2]) ** 2, 0); };
  let best = 0, m = Infinity; for (let L = 8e3; L <= 35e3; L += 20) { const c = cost(L); if (c < m) { m = c; best = L; } } return best * KM;
};
const cm1 = async (name, U0, h, S, o = {}) => { // o: {dt [s], jump}
  const u = z => U0 + S * Math.min(z, ZSH), rows = []; for (let z = 50; z <= 24500; z += 50) rows.push(`${z.toFixed(2)} ${theta0(z).toFixed(5)} 0.0 ${u(z).toFixed(5)} 0.0`);
  const ter = Buffer.from(Float32Array.from({ length: 660 }, (_, i) => hill(h)(-150e3 + (i + 0.5) * 500)).buffer);
  const nc = await CM1.run(name, 'nh_mountain_waves', CM1.mountainPatch(6, o.dt || 4), `1000.0000 288.00000 0.0\n${rows.join('\n')}\n`, { threads: 4, files: { 'perts.dat': ter } });
  return memo('mw-cm1', { files: ['verify/mountain_cm1.py', 'verify/cm1.mjs'], args: { name, U0, h, S, ...o }, env: pyVersion() }, async () => JSON.parse(await python(['verify/mountain_cm1.py', nc, 4, 6, U0, S, ...(o.jump ? ['jump'] : [])])));
};
const e = v => v.toExponential(1), p1 = v => `${(v * 100).toFixed(1)} %`, ms = v => `${v.toFixed(2)} m/s`;
export default async () => {
  const rows = [], have = CM1.have(), S3 = 3e-3;
  const job = { w1: run({ U0: 10, h: 0, S: S3, hours: 6 }), w1b: run({ U0: 0, h: 2000, S: 0, hours: 6 }), w6: run({ U0: 10, h: 300, S: 0, hours: 6, avg: [4, 6], fields: true }), w11: run({ U0: 10, h: 1000, S: 0, hours: 6, avg: [4, 6], ext: 150e3 }), w2: run({ U0: 10, h: 500, S: 0, hours: 6, avg: [4, 6], fields: true, z: [3000] }),
    w3: run({ U0: 10, h: 10, S: 0, hours: 24, fields: true, z: FZ }), w4: run({ U0: 20, h: 10, S: 0, hours: 24, fields: true, z: FZ }), w5: run({ U0: 10, h: 10, S: S3, hours: 24, fields: true, z: FZ }),
    w7: run({ U0: 10, h: 500, S: S3, hours: 6, avg: [4, 6], fields: true }), w8: run({ U0: 10, h: 1000, S: 0, hours: 6, avg: [4, 6], fields: true, z: [3000] }), w9: run({ U0: 10, h: 500, S: 0, hours: 6, avg: [4, 6], f: 2, fields: true }),
    w12: run({ U0: 20, h: 2000, S: 0, hours: 6, avg: [4, 6], jump: true }), w13: run({ U0: 20, h: 1500, S: 0, hours: 6, avg: [4, 6], jump: true }), w14: run({ U0: 20, h: 2000, S: 0, hours: 6, avg: [4, 6], jump: true, f: 2 }) };
  const corner = []; for (const U0 of [5, 25]) for (const h of [100, 1200, 2000]) for (const S of [0, 4e-3]) corner.push(run({ U0, h, S, hours: 6, avg: [4, 6] }));
  const ref = { w3: linear({ U0: 10, S: 0, h: 10 }), w4: linear({ U0: 20, S: 0, h: 10 }), w5: linear({ U0: 10, S: S3, h: 10 }) };
  const C = have ? { w6: cm1('mw-h300', 10, 300, 0), w7: cm1('mw-h500-s3', 10, 500, S3), w8: cm1('mw-h1000', 10, 1000, 0), w12: cm1('mw-h2000-u20', 20, 2000, 0, { dt: 2, jump: true }), w13: cm1('mw-h1500-u20', 20, 1500, 0, { dt: 2, jump: true }) } : null;
  const w1 = await job.w1; rows.push(row('W1 통과류 유지 (산 없음, U₀ = 10 m/s, S = 3 m/s/km, 6시간): 최대 |u − U|, |w|', '0', `${e(w1.dev)} m/s`, '10⁻⁸ m/s 이하', w1.ok && w1.dev <= 1e-8));
  const wb = await job.w1b; rows.push(row('W1b 정지 대기와 지형 (U₀ = 0, h_m = 2,000 m, 6시간): 최대 |u|, |w|', '0', `${e(wb.dev)} m/s`, '10⁻⁶ m/s 이하', wb.ok && wb.dev <= 1e-6));
  const w2 = await job.w2; rows.push(row('W2 질량 보존 (기본 설정, 6시간): 건조 공기 질량의 상대 변화', '0', e(w2.mass), '10⁻¹² 이하', Math.abs(w2.mass) <= 1e-12));
  for (const [id, nm] of [['w3', 'W3 선형 산악파 (h_m = 10 m, U₀ = 10 m/s, 24시간)'], ['w4', 'W4 선형 산악파 (h_m = 10 m, U₀ = 20 m/s, 24시간)']]) {
    const a = await job[id], r = await ref[id], ew = l2(a.end.w, r.w, 10), eu = l2(a.end.u, r.u, 10, 5000), q = a.flux.map((v, j) => v / r.flux[j] - 1);
    rows.push(row(`${nm}: w(고도 10 km까지), u′(5 km까지)의 상대 L2 오차, 고도 2, 5, 8 km 운동량 플럭스의 차이`, '선형 참조 해', `${p1(ew)}, ${p1(eu)}; ${q.map(p1).join(', ')}`, 'w 10 %, u′ 15 % 이하, ±7 %', ew <= 0.1 && eu <= 0.15 && q.every(v => Math.abs(v) <= 0.07)));
  }
  const w5 = await job.w5, r5 = await ref.w5, e5 = l2(w5.end.w, r5.w, 10), la = wavelength(w5.end.w), lb = wavelength(r5.w);
  rows.push(row('W5 선형 갇힌파 (h_m = 10 m, U₀ = 10 m/s, S = 3 m/s/km, 24시간): w의 상대 L2 오차, 풍하파의 파장', `참조 해, ${lb.toFixed(2)} km`, `${p1(e5)}, ${la.toFixed(2)} km (${pct(la, lb)})`, '15 % 이하, ±1.5 %', e5 <= 0.15 && Math.abs(la / lb - 1) <= 0.015));
  const gain = r => r.umax - 10;
  if (C) {
    const w6 = await job.w6, c6 = await C.w6, d6 = [l2(w6.mean.w, c6.mean.w, 300), l2(w6.mean.u, c6.mean.u, 300)];
    rows.push(row('W6 비선형, CM1 비교 (h_m = 300 m, U₀ = 10 m/s, 4~6시간 평균): w, u′의 상대 L2 차이, 지면 최대 풍속의 증가량', `CM1, ${ms(gain(c6))}`, `${d6.map(p1).join(', ')}; ${ms(gain(w6))} (${pct(gain(w6), gain(c6))})`, '15 % 이하, ±10 %', d6.every(v => v <= 0.15) && Math.abs(gain(w6) / gain(c6) - 1) <= 0.1));
    const w7 = await job.w7, c7 = await C.w7, d7 = l2(w7.mean.w, c7.mean.w, 500), l7 = wavelength(w7.mean.w), m7 = wavelength(c7.mean.w);
    rows.push(row('W7 비선형 갇힌파, CM1 비교 (h_m = 500 m, U₀ = 10 m/s, S = 3 m/s/km, 4~6시간 평균): w의 상대 L2 차이, 파장', `CM1, ${m7.toFixed(2)} km`, `${p1(d7)}, ${l7.toFixed(2)} km (${pct(l7, m7)})`, '20 % 이하, ±1.5 %', d7 <= 0.2 && Math.abs(l7 / m7 - 1) <= 0.015));
    const w8 = await job.w8, c8 = await C.w8, h = v => v === null ? '없음' : `${v.toFixed(1)}시간`;
    rows.push(row('W8 쇄파와 강풍, CM1 비교 (h_m = 1,000 m, U₀ = 10 m/s): 고도 1~6 km에서 ∂θ/∂z < −1 K/km가 처음 생긴 시각, 4~6시간 평균 지면 최대 풍속의 증가량', `${h(c8.over)}, ${ms(gain(c8))}`, `${h(w8.over)}, ${ms(gain(w8))} (${pct(gain(w8), gain(c8))})`, '두 모델 모두 3시간 안, ±15 %', w8.over !== null && w8.over <= 3 && c8.over !== null && c8.over <= 3 && Math.abs(gain(w8) / gain(c8) - 1) <= 0.15));
    const J = (r, h) => jump(r.thj, JX.map(hill(h))), km = v => v === null ? '없음' : `${(v * KM).toFixed(1)} km`, jd = j => `${j.jump ? '있음' : '없음'} (z_min ${(j.zmin * KM).toFixed(2)} km, x_J ${km(j.xJ)})`, g20 = r => r.umax - 20;
    const w12 = await job.w12, c12 = await C.w12, a12 = J(w12, 2000), b12 = J(c12, 2000);
    rows.push(row('W12 물뜀, CM1 비교 (h_m = 2,000 m, U₀ = 20 m/s, 4~6시간 평균): 물뜀, 물뜀 위치 x_J, 지면 최대 풍속의 증가량', `${jd(b12)}, ${ms(g20(c12))}`, `${jd(a12)}${a12.xJ !== null && b12.xJ !== null ? ` (${pct(a12.xJ, b12.xJ)})` : ''}, ${ms(g20(w12))} (${pct(g20(w12), g20(c12))})`, '두 모델 모두 있음, ±15 %, ±15 %', a12.jump && b12.jump && Math.abs(a12.xJ / b12.xJ - 1) <= 0.15 && Math.abs(g20(w12) / g20(c12) - 1) <= 0.15));
    const w13 = await job.w13, c13 = await C.w13, a13 = J(w13, 1500), b13 = J(c13, 1500);
    rows.push(row('W13 물뜀이 없는 경우, CM1 비교 (h_m = 1,500 m, U₀ = 20 m/s, 4~6시간 평균): 물뜀', jd(b13), jd(a13), '두 모델 모두 없음', !a13.jump && !b13.jump));
  } else for (const n of ['W6', 'W7', 'W8', 'W12', 'W13']) rows.push(row(`${n} CM1 비교`, 'CM1 없음', '–', '–', false));
  { const w12 = await job.w12, w14 = await job.w14, a = jump(w12.thj, JX.map(hill(2000))), b = jump(w14.thj, JX.map(hill(2000))), g = r => r.umax - 20, km = v => v === null ? '없음' : `${(v * KM).toFixed(1)} km`;
    rows.push(row('W14 물뜀의 격자 (W12를 Δx, Δζ, Δt 절반으로): 물뜀, 4~6시간 평균 지면 최대 풍속의 증가량', `${b.jump ? '있음' : '없음'}, ${ms(g(w14))}`, `${a.jump ? '있음' : '없음'}, ${ms(g(w12))} (${pct(g(w12), g(w14))})`, '두 격자 모두 있음, ±15 %', a.jump && b.jump && Math.abs(g(w12) / g(w14) - 1) <= 0.15));
    rows.push(row('W14 참고: 물뜀 위치 x_J (격자 절반, 기본 격자; 시간·격자에 수렴하지 않아 판정하지 않음)', km(b.xJ), `${km(a.xJ)}${a.xJ !== null && b.xJ !== null ? ` (${pct(a.xJ, b.xJ)})` : ''}`, '기준 없음', null)); }
  const w9 = await job.w9, d9 = l2(w2.mean.w, w9.mean.w, 500, 8000); rows.push(row('W9 격자 (기본 설정을 Δx, Δζ, Δt 절반으로): 4~6시간 평균 지면 최대 풍속의 증가량, 고도 8 km까지 w의 상대 L2 차이', ms(gain(w9)), `${ms(gain(w2))} (${pct(gain(w2), gain(w9))}), ${p1(d9)}`, '±10 %, 15 % 이하', Math.abs(gain(w2) / gain(w9) - 1) <= 0.1 && d9 <= 0.15));
  const cs = await Promise.all(corner), all = [w1, wb, w2, ...(await Promise.all([job.w6, job.w11, job.w3, job.w4, job.w5, job.w7, job.w8, job.w9, job.w12, job.w13, job.w14])), ...cs], cm = Math.max(...all.map(r => r.cfl));
  rows.push(row('W10 계산 상태 (조절값의 열두 꼭짓점과 위 계산 모두): 값이 유한하고 기압·밀도가 양, 이류 쿠랑 수', '정상', `${all.every(r => r.ok) ? '정상' : '이상'}, ${cm.toFixed(2)}`, '정상, 1.2 이하', all.every(r => r.ok) && cm <= 1.2));
  const w8 = await job.w8, w11 = await job.w11, w3 = await job.w3, r3 = await ref.w3;
  rows.push(row('W11 영역 (W8을 옆 경계를 150 km씩 더 먼 곳에 두고): 4~6시간 평균 지면 최대 풍속의 증가량', ms(gain(w11)), `${ms(gain(w8))} (${pct(gain(w8), gain(w11))})`, '±5 %', Math.abs(gain(w8) / gain(w11) - 1) <= 0.05));
  rows.push(row('운동량 플럭스와 선형 정역학 값 M₀의 비 (참고, U₀ = 10 m/s): 선형 참조 해(고도 2 km), 이 모델 h_m = 10, 500, 1,000 m', '기준 없음', `${(r3.flux[0] / M0({ U0: 10, h: 10 })).toFixed(2)}; ${(w3.flux[0] / M0({ U0: 10, h: 10 })).toFixed(2)}, ${(w2.flux[0] / M0({ U0: 10, h: 500 })).toFixed(2)}, ${(w8.flux[0] / M0({ U0: 10, h: 1000 })).toFixed(2)} (500, 1,000 m는 6시간째 고도 3 km)`, '기준 없음', null));
  rows.push(row('참조 해의 확인 (참고): 적분 경로와 분해능을 바꾼 두 선형 해의 w 상대 차 (W3, W4, W5)', '기준 없음', (await Promise.all(Object.values(ref))).map(r => e(r.err.w)).join(', '), '기준 없음', null));
  return rows;
};
