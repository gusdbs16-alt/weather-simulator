// 빌딩풍의 선행 영역 평형(B3b, B3c, 명세 22b의 G1b·G1c)과 건물 없는 본 영역(B4)의 판정. 검증 표(building-wind.mjs)와 관문 계산(bw_wall.mjs)이 함께 쓴다
import { T_EQ } from './building-wind_jobs.mjs';
import { row } from './util.mjs';
import * as P from '../web/sims/building-wind/physics.js';
const US2 = P.US0 ** 2, f2 = v => v.toFixed(2), f3 = v => v.toFixed(3), p1 = v => `${(v * 100).toFixed(1)} %`;

/** 선행 영역 한 건의 행. sp: 30,000 s 뒤 1,200 s 평균, q: 이어 적분한 12,000 s 평균, ddx: 선행 영역의 Δx [m] */
export function equilRows(sp, q, dir, ddx) {
  const rows = [], { z, zf } = sp, nz = z.length, Lz = zf[nz], at = `풍향 ${dir}°, 선행 Δx ${ddx} m`;
  const face = (a, k) => (a[k - 1] * (z[k] - zf[k]) + a[k] * (zf[k] - z[k - 1])) / (z[k] - z[k - 1]), tot = k => q.sgs[k] + (k ? face(q.res, k) : 0); // 면 k를 지나는 응력: 아격자·보조·벽 + 분해된 것 (셀 중심 값을 면으로 보간)
  let dmax = 0, zd = 0; for (let k = 1; k < nz; k++) if (zf[k] >= 20 && zf[k] <= 300) { const d = Math.abs(tot(k) / US2 - (1 - zf[k] / Lz)); if (d > dmax) { dmax = d; zd = zf[k]; } }
  rows.push(row(`B3b 선행 영역의 평형 (${at}, 30,000 s 뒤 ${T_EQ} s 평균): 평균 지면 응력 / u*₀² (처음 ${P.T_AVG} s만의 값 ${f3(sp.wall)}, 앞·뒤 절반 ${q.halves.map(h => f3(h.wall)).join(', ')})`, '1', f3(q.wall), '±3 %', Math.abs(q.wall - 1) <= 0.03));
  rows.push(row(`B3b 분해된 응력 + 아격자 응력(보조 응력 포함)과 u*₀²(1 − z/L_z)의 차 / u*₀² (${at}, z = 20~300 m의 최댓값, 그 고도)`, '0', `${f3(dmax)} (${zd.toFixed(0)} m)`, '0.1 이하', dmax <= 0.1));
  rows.push(row(`B3b 첫 칸(0.5 m)의 평균 풍속 / 로그 법칙 (${at})`, '1', f3(q.first), '±10 %', Math.abs(q.first - 1) <= 0.1));
  let rmax = 0, zr = 0; for (let k = 0; k < nz; k++) if (z[k] >= 2.5 - 1e-9 && z[k] <= 60) { const r = q.Us[k] / P.logwind(z[k]) - 1; if (Math.abs(r) > Math.abs(rmax)) { rmax = r; zr = z[k]; } }
  rows.push(row(`B3c 평균 풍속 / 로그 법칙 − 1 (${at}, ${T_EQ} s 평균, z = 2.5~60 m에서 가장 큰 값, 그 고도${dir === 0 ? '. 계수를 0°로 맞추었으므로 예측의 검증이 아니라 확인' : ''}). 고도 ${[2, 7, 16, 31].map(k => z[k].toFixed(1)).join(', ')} m의 풍속 ${[2, 7, 16, 31].map(k => f2(q.Us[k])).join(', ')} m/s`, '0', `${p1(rmax)} (${zr.toFixed(1)} m)`, '±15 %', Math.abs(rmax) <= 0.15));
  rows.push(row(`B3c 고도 40 m 평균 풍속의 y 방향 편차 (${at}, ${P.T_AVG} s 평균, 최대)`, '0', p1(sp.ymax), '±5 %', sp.ymax <= 0.05));
  if (sp.yfix && dir === 45) rows.push(row(`선행 영역의 고정된 x에서 고도 40 m 평균 풍속의 y 방향 편차 (${at}, ${P.T_AVG} s 평균. x마다 구한 최댓값, 표준편차의 x 평균)`, '0', `${p1(sp.yfix[0])}, ${p1(sp.yfix[1])}`, '–', null));
  if (q.yfixes && dir === 45) rows.push(row(`위와 같은 값, 앞·뒤 ${T_EQ / 2} s 평균 (${at}). 두 최댓값이 모두 5 %를 넘으면 다음 단계 전에 멈춤`, '0', q.yfixes.map(v => `${p1(v[0])}, ${p1(v[1])}`).join('; '), '–', null));
  // G1c: φ* = 실제 전단 ÷ 로그 법칙의 전단 (그 평균 구간의 실제 u*), 풍속의 단조 증가, 분해된 응력의 몫
  const us = Math.sqrt(q.wall) * P.US0, ph = []; let mono = true; for (let k = 1; k < nz; k++) if (zf[k] >= 1 - 1e-9 && zf[k] <= 60) { ph.push((q.Us[k] - q.Us[k - 1]) / (us / P.KAPPA * Math.log(z[k] / z[k - 1]))); if (!(q.Us[k] > q.Us[k - 1])) mono = false; }
  const lo = Math.min(...ph), hi = Math.max(...ph), share = h => { const k = z.findIndex(v => v > h), w = (h - z[k - 1]) / (z[k] - z[k - 1]); return (q.res[k - 1] * (1 - w) + q.res[k] * w) / us ** 2; };
  rows.push(row(`G1c 무차원 전단 φ* (${at}, z = 1~60 m의 최솟값~최댓값), 풍속의 단조 증가`, '1', `${f2(lo)}~${f2(hi)}, ${mono ? '단조' : '단조 아님'}`, '0.7~1.4, 단조', lo >= 0.7 && hi <= 1.4 && mono));
  rows.push(row(`G1c 분해된 응력 / u*² (${at}, z = Δx = ${ddx} m)`, '–', f3(share(ddx)), '0.6 이상', share(ddx) >= 0.6));
  rows.push(row(`G1c 분해된 응력 / u*² (${at}, z = 2Δx = ${2 * ddx} m)`, '–', f3(share(2 * ddx)), '0.8 이상', share(2 * ddx) >= 0.8));
  rows.push(row(`선행 영역의 쿠랑 수, 확산 수 (${at}, 최댓값)`, '–', `${f2(sp.worst.cfl)}, ${f2(sp.worst.diff)}`, '1 이하', sp.worst.cfl <= 1 && sp.worst.diff <= 1));
  return rows;
}
/** G1b: 두 격자(8 m, 4 m)의 고도 2.5 m 평균 풍속의 비 */
export const gridRow = (q8, q4, dir) => { const r = q4.Us[2] / q8.Us[2]; return row(`G1b 고도 2.5 m 평균 풍속의 비, 선행 Δx 4 m ÷ 8 m (풍향 ${dir}°, ${T_EQ} s 평균)`, '1', f3(r), '1 ± 0.05', Math.abs(r - 1) <= 0.05); };

/** 건물이 없는 본 영역(B4)의 행. r: 본 영역 계산의 결과, avg: 평균 시간 [s], q: 같은 풍향의 선행 영역 12,000 s 평형 통계 */
export function emptyRows(r, dir, avg, q = null) {
  const rows = [], { nx, zc, ur } = r, at = `풍향 ${dir}°, ${avg} s 평균, Δt ${+r.dt.toFixed(4)} s`, kz = [...zc.keys()].filter(k => zc[k] >= 2.5 - 1e-9 && zc[k] <= 200); let du = 0, dv = 0;
  for (const k of kz) for (let i = 0; i < nx; i++) {
    if (r.xf[i] >= -160 && r.xf[i] <= 256) du = Math.max(du, Math.abs(r.ymean.u[i + nx * k] - r.ymean.u[nx * k]) / ur);
    if (r.xc[i] >= -160 && r.xc[i] <= 256) dv = Math.max(dv, Math.abs(r.ymean.v[i + nx * k] - r.ymean.v[nx * k]) / ur);
  }
  rows.push(row(`B4 건물이 없는 본 영역 (${at}): x = −160~256 m, z = 2.5~200 m에서 y 평균 ⟨u⟩, ⟨v⟩와 유입면 값의 차 / U_r (U_r = ${f2(ur)} m/s, 쿠랑 수 최대 ${f2(r.worst.cfl)})`, '0', `${p1(du)}, ${p1(dv)}`, '5 % 이하', du <= 0.05 && dv <= 0.05));
  const tb = ['su', 'sv', 'sw', 'uw'].map(q => { let m = 0, h = 0; for (const k of kz) { const d = r.x0[q][k] / r.inflow[q][k] - 1; if (!(Math.abs(d) <= Math.abs(m))) { m = d; h = zc[k]; } } return [m, h]; });
  rows.push(row(`B4 x = 0의 σ_u, σ_v, σ_w, −⟨u′w′⟩ / 유입면 값 − 1 (${at}, z = 2.5~200 m에서 가장 큰 값과 그 고도)`, '0', tb.map(([m, h]) => `${p1(m)} (${h.toFixed(0)} m)`).join(', '), '±25 %', tb.every(([m]) => Math.abs(m) <= 0.25)));
  // 비교만: 유입면 첫 칸은 경계의 영향을 받으므로, x = 0의 값을 선행 영역의 평형 통계와도 견준다 (명세 22b). 응력은 바람 방향 성분. 선행 영역의 분산은 층 전체에서 구한 것이라 고정된 줄무늬의 몫이 든다
  if (q) { const t = dir * Math.PI / 180, ref = { su: q.su, sv: q.sv, sw: q.sw, st: q.res.map(v => -v) }, c = p0 => { const p = { ...p0, st: p0.uw.map((v, k) => v * Math.cos(t) + (p0.vw?.[k] ?? 0) * Math.sin(t)) }; return Object.keys(ref).map(n => { let m = 0, h = 0; for (const k of kz) { const d = p[n][k] / ref[n][k] - 1; if (Math.abs(d) > Math.abs(m)) { m = d; h = zc[k]; } } return `${p1(m)} (${h.toFixed(0)} m)`; }).join(', '); };
    rows.push(row(`σ_u, σ_v, σ_w, 바람 방향의 −⟨u_s′w′⟩ / 선행 영역의 평형 통계 − 1 (${at}, z = 2.5~200 m에서 가장 큰 값과 그 고도): x = 0; 유입면 첫 칸`, '0', `${c(r.x0)}; ${c(r.inflow)}`, '–', null)); }
  const dev = a => { const ym = a.reduce((x, y) => x + y) / a.length; return Math.max(...a.map(x => Math.abs(x / ym - 1))); }, dy = dev(r.uy);
  rows.push(row(`B4 고도 40 m, x = 0의 ⟨u⟩(y)의 편차 (${at}, 최대${r.uyh ? `. 앞·뒤 절반만의 평균으로는 ${r.uyh.map(a => p1(dev(a))).join(', ')}` : ''})`, '0', p1(dy), '±5 %', dy <= 0.05));
  // 비교만: 유입면부터 x = 350 m까지의 y 평균 ⟨w⟩와 지면 응력의 치우침 (명세 22b)
  let wm = 0; const g = []; for (let i = 1; i < nx; i++) if (r.xc[i] <= 350) { for (const k of kz) wm = Math.max(wm, Math.abs(r.ymean.w[i + nx * k]) / ur); g.push(Math.hypot(r.ground.tx[i], r.ground.ty[i]) / US2); }
  rows.push(row(`건물이 없는 본 영역의 유입면 다음 칸~x = 350 m (${at}): max|y 평균 ⟨w⟩| / U_r; y 평균 지면 응력 / u*₀²의 범위`, '0; 1', `${p1(wm)}; ${f2(Math.min(...g))}~${f2(Math.max(...g))}`, '–', null));
  // 비교만: B4는 유입면에 견준 변화만 보므로, 유입 자체의 치우침(G1c)이 건물 자리에 그대로 있는지 절대값으로도 적는다
  { const { ix } = r, us2 = Math.hypot(r.ground.tx[ix], r.ground.ty[ix]), sp = k => Math.hypot(r.ymean.u[ix + nx * k], r.ymean.v[ix + nx * k]), ph = kz.filter(k => zc[k] <= 60).map(k => (sp(k) - sp(k - 1)) / (Math.sqrt(us2) / P.KAPPA * Math.log(zc[k] / zc[k - 1]))), k = zc.findIndex(v => v > 4), w = (4 - zc[k - 1]) / (zc[k] - zc[k - 1]), uw = Math.abs(r.x0.uw[k - 1] * (1 - w) + r.x0.uw[k] * w) / (us2 * Math.cos(dir * Math.PI / 180));
    rows.push(row(`건물이 없는 본 영역의 x = 0 (${at}): 무차원 전단 φ* (z = 2~60 m); 분해된 x 방향 응력 / (u*² cos θ), z = 4 m; 고도 2.5 m의 풍속 / 로그 법칙`, '1; –; 1', `${f2(Math.min(...ph))}~${f2(Math.max(...ph))}; ${f2(uw)}; ${f3(sp(2) / P.logwind(zc[2]))}`, '–', null)); }
  return rows;
}
