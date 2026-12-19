// 태풍 시험 (명세 docs/specs/10-typhoon.md). 빠른 것은 typhoon.test.mjs, 전체 표는 verify/typhoon.mjs
import * as P from '../web/sims/typhoon/physics.js';
import { CONST } from '../web/core/solver.js';

const H = 3;
/** 기본장 기온 T̄ [K] (셀마다) */
const baseT = s => Float64Array.from({ length: s.N }, (_, c) => s.thdb[c] * Math.pow(s.pb[c] / CONST.p0, CONST.Rd / CONST.cp));

/**
 * 계산하며 1시간마다 V_max, Δp, RMW, 이류 쿠랑 수를 기록하고, avg = [d0, d1] (일) 사이에는 v, u, T′(셀 중심)와
 * 고도 5 km 면의 w의 시간 평균장을 모은다. p: { sst [°C], ck (C_K/C_D) }. opt: 시험용 설정 (physics.config의 opt)
 */
export function run(p = { sst: 28, ck: 1 }, { days = 12, avg = null, ...opt } = {}) {
  const s = P.make(p, opt), rows = [], Tb = baseT(s), n = s.nx * s.nz, kf = s.zf.findIndex(z => Math.abs(z - 5000) < 1e-6);
  const mean = avg ? { v: new Float64Array(n), u: new Float64Array(n), T: new Float64Array(n), w5: new Float64Array(s.nx), k: 0 } : null;
  const sample = () => {
    const d = P.diag(s); rows.push({ t: Math.round(s.t), vmax: d.vmax, dp: d.dp, rmw: d.rmw, v1: d.v1, cfl: s.health().cfl });
    if (mean && s.t >= avg[0] * P.DAY - 1 && s.t <= avg[1] * P.DAY + 1) {
      const v = s.field('v'), u = s.field('u'), Ta = s.field('Ta');
      for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const j = k * s.nx + i, c = s.id(i, k); mean.v[j] += v[j]; mean.u[j] += u[j]; mean.T[j] += Ta[j] - Tb[c]; }
      for (let i = 0; i < s.nx; i++) mean.w5[i] += s.w[s.id(i, kf)];
      mean.k++;
    }
  };
  sample();
  let ok = true;
  const per = Math.round(3600 / s.cfg.dt);
  while (s.t < days * P.DAY - 1e-6) { for (let k = 0; k < per; k++) s.step(); sample(); ok &&= s.health().ok; }
  if (mean) for (const f of ['v', 'u', 'T', 'w5']) mean[f] = mean[f].map(x => x / mean.k);
  return { rows, ok, mean, s };
}

/** 시간 창 [d0, d1] (일)의 평균 */
export const window = (rows, d0, d1, key = 'vmax') => { const r = rows.filter(x => x.t >= d0 * P.DAY - 1 && x.t <= d1 * P.DAY + 1); return r.reduce((a, x) => a + x[key], 0) / r.length; };

/** P1: 습윤 기본장에서 균형 소용돌이만 (물리 과정 없음) 24시간. 최대 접선풍의 상대 변화, 최대 |w| */
export function balanced(hours = 24) {
  const cfg = { micro: null, adjust: false, turb: null, surface: null, rterm: null, damp: null };
  const s = P.make({ sst: 28, ck: 1 }, { cfg }), v0 = P.diag(s).vmax;
  let wmax = 0;
  while (s.t < hours * 3600 - 1e-6) { s.step(); for (const x of s.field('w')) wmax = Math.max(wmax, Math.abs(x)); }
  return { dv: Math.abs(P.diag(s).vmax / v0 - 1), wmax, ok: s.health().ok };
}

/** P2: 기본 설정에서 물 수지 |ΔW − (증발 − 강수)|/W₀ */
export function budget(days = 2) {
  const s = P.make({ sst: 28, ck: 1 }), W0 = s.water();
  while (s.t < days * P.DAY - 1e-6) s.step();
  return { err: Math.abs(s.water() - W0 - (s.evap - s.rainTotal)) / W0, evap: s.evap, rain: s.rainTotal, W0 };
}

/** 반지름 배열 r과 값 f에서 최대 위치 (이웃 세 점 포물선. 첫·끝 셀이 최대면 그 셀) */
function peakR(r, f) {
  let i = 0; for (let j = 1; j < f.length; j++) if (f[j] > f[i]) i = j;
  if (i === 0 || i === f.length - 1) return r[i];
  const [x0, x1, x2] = [r[i - 1], r[i], r[i + 1]], d1 = (f[i] - f[i - 1]) / (x1 - x0), d2 = (f[i + 1] - f[i]) / (x2 - x1), c = (d2 - d1) / (x2 - x0);
  return c < 0 ? 0.5 * (x0 + x1) - d1 / (2 * c) : x1;
}

/**
 * P6: 시간 평균장의 구조 (명세 10). s는 격자 정보에만 쓴다. 고도 5 km의 v는 두 셀 중심(4,750, 5,250 m)의 선형 보간, w는 5 km 면의 값.
 * (가) RMW₅ > RMW₁, (나) 대칭축 T′ 최대의 고도와 값 (고도 20 km 아래에서), (다) 최하층 u가 RMW₁~RMW₁ + 300 km에서 음수,
 * (라) 5 km w 최대 위치와 대칭축 w, (마) 고도 20 km 아래·반지름 1,400 km 안의 u 최대와 그 고도
 */
export function structure(s, mean) {
  const { nx, nz } = s, R = Array.from({ length: nx }, (_, i) => s.xc[i + H]), z = k => s.zc[s.id(0, k)];
  let ka = 0; while (z(ka + 1) < 5000) ka++;
  const a5 = (5000 - z(ka)) / (z(ka + 1) - z(ka)), v5 = Array.from({ length: nx }, (_, i) => (1 - a5) * mean.v[ka * nx + i] + a5 * mean.v[(ka + 1) * nx + i]);
  const rmw1 = peakR(R, Array.from(mean.v.subarray(0, nx))), rmw5 = peakR(R, v5);
  let kT = 0; for (let k = 0; k < nz; k++) if (z(k) < 20e3 && mean.T[k * nx] > mean.T[kT * nx]) kT = k;
  let inflow = true, umaxIn = -Infinity;
  for (let i = 0; i < nx; i++) if (R[i] >= rmw1 && R[i] <= rmw1 + 300e3) { umaxIn = Math.max(umaxIn, mean.u[i]); if (mean.u[i] >= 0) inflow = false; }
  let iw = 0; for (let i = 1; i < nx; i++) if (mean.w5[i] > mean.w5[iw]) iw = i;
  let ku = 0, iu = 0; for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) if (z(k) < 20e3 && R[i] <= 1400e3 && mean.u[k * nx + i] > mean.u[ku * nx + iu]) { ku = k; iu = i; }
  return { rmw1, rmw5, zT: z(kT), Tmax: mean.T[kT * nx], inflow, umaxIn, rw: R[iw], wmax5: mean.w5[iw], waxis: mean.w5[0], zu: z(ku), umax: mean.u[ku * nx + iu] };
}
