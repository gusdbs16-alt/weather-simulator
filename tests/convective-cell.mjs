// 대류셀 시험 (명세 docs/specs/13-convective-cell.md). 빠른 것은 convective-cell.test.mjs, 전체 표는 verify/convective-cell.mjs
import * as P from '../web/sims/convective-cell/physics.js';
import { vRain } from '../web/core/moist.js';

/**
 * 1분마다의 진단 (명세 13 '진단량'). 반쪽 영역이므로 누적 강수는 2배해 전체 폭 값으로 낸다.
 * 행: t [s], wmax, wmin [m/s], rain [kg m⁻¹], rate: 최하층 강수율 최대 [mm/h]와 그 위치 xr [m], top: 구름 꼭대기 [m],
 *     core: |x| ≤ 5 km, z ≤ 5 km의 최대 w, down: xr에서 10 km 안·고도 3 km 아래의 최소 w, th1: 최하층 θ′ 최소 [K]
 */
export function run(p = { q0: 14 }, opt = {}) {
  const s = P.make(p, opt), tend = opt.tend ?? P.TEND, rows = [], { nx, nz, R, vol } = s;
  const sample = () => {
    const w = s.field('w'), qc = s.field('qc'), qr = s.field('qr'), th = s.field('th');
    let wmax = -Infinity, wmin = Infinity, top = 0, core = -Infinity, rate = 0, xr = 0, th1 = Infinity;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const j = k * nx + i, x = s.xc[i + 3], z = s.zc[s.id(i, k)];
      wmax = Math.max(wmax, w[j]); wmin = Math.min(wmin, w[j]);
      if (qc[j] >= 1e-4) top = Math.max(top, z);
      if (x <= 5e3 && z <= 5e3) core = Math.max(core, w[j]);
    }
    for (let i = 0; i < nx; i++) {
      const c = s.id(i, 0), rho = R[c] / vol[c], r = rho * vRain(rho, qr[i]) * qr[i] * 3600;
      if (r > rate) { rate = r; xr = s.xc[i + 3]; }
      th1 = Math.min(th1, th[i]);
    }
    let down = Infinity;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const x = s.xc[i + 3], z = s.zc[s.id(i, k)]; if (Math.abs(x - xr) <= 10e3 && z <= 3e3) down = Math.min(down, w[k * nx + i]); }
    rows.push({ t: Math.round(s.t), wmax, wmin, rain: 2 * s.rainTotal, rate, xr, top, core, down, th1 });
  };
  sample();
  let ok = true;
  while (s.t < tend - 1e-9) {
    for (let n = 0; n < Math.round(60 / s.cfg.dt); n++) s.step();
    sample(); ok &&= s.health().ok;
  }
  return { rows, ok, s };
}

/** 첫 정점: w_max ≥ 5 m/s인 첫 극대 (1분 간격 값). 없으면 null */
export function firstPeak(rows) {
  for (let n = 1; n < rows.length - 1; n++) if (rows[n].wmax >= 5 && rows[n].wmax >= rows[n - 1].wmax && rows[n].wmax > rows[n + 1].wmax) return rows[n];
  return null;
}

/** 명세 13의 요약: 첫 정점, 60분 누적 강수, 최고 구름 꼭대기, C5 (가)~(마) */
export function summary(rows) {
  const pk = firstPeak(rows), at = t => rows.find(r => r.t === t);
  const rmax = rows.reduce((a, r) => r.rate > a.rate ? r : a, rows[0]);
  const later = pk ? at(pk.t + 1800) : null;
  return {
    peak: pk ? pk.wmax : 0, tpeak: pk ? pk.t : null, rain60: at(3600)?.rain ?? null, top: Math.max(...rows.map(r => r.top)),
    trate: rmax.t, rate: rmax.rate, down: rmax.down, th1: rmax.th1, core30: later ? later.core : null,
  };
}

/** C1: 기포 없이 1시간, 최대 풍속 */
export function rest() {
  const s = P.make({ q0: 14 }, { bubble: false });
  while (s.t < 3600 - 1e-9) s.step();
  let m = 0; for (const f of ['u', 'w']) for (const v of s.field(f)) m = Math.max(m, Math.abs(v));
  return m;
}
