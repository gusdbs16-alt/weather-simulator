// 대류셀의 물리 설정. 명세 docs/specs/13-convective-cell.md (방정식은 12-moist.md)
import { MoistSolver, qsat, MC } from '../../core/moist.js';
import { CONST, uniform } from '../../core/solver.js';

export const L = 80e3, TOP = 20e3;   // 반쪽 영역의 폭(왼쪽 벽이 대칭면), 높이 [m]
export const TEND = 7200;            // 모의 시간 [s]

/**
 * Weisman & Klemp (1982) 사운딩 (CM1 isnd=5와 같은 식): 10 m 간격 표 { z, th, qv }.
 * q0: 하층 혼합비 상한 [kg/kg]. 상대습도는 RH = 1 − 0.75 (z/12 km)^1.25 (대류권계면 위 0.25)
 */
export function sounding(q0 = 0.014, { dz = 10, top = TOP + 1000 } = {}) {
  const { Rd, cp, g, p0 } = CONST, ztr = 12e3, n = Math.round(top / dz) + 1, a = 0.75;
  const z = Float64Array.from({ length: n }, (_, i) => i * dz), th = new Float64Array(n), rh = new Float64Array(n), qv = new Float64Array(n), pi = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (z[i] < ztr) { th[i] = 300 + 43 * Math.pow(z[i] / ztr, 1.25); rh[i] = 1 - a * Math.pow(z[i] / ztr, 1.25); }
    else { th[i] = 343 * Math.exp(g / (213 * cp) * (z[i] - ztr)); rh[i] = 1 - a; }
  }
  for (let it = 0; it < 20; it++) { // θ_ρ 정역학과 q_v를 함께 수렴시킨다 (CM1과 같은 반복)
    const tr = i => th[i] * (1 + qv[i] / MC.eps) / (1 + qv[i]);
    pi[0] = 1;
    for (let i = 1; i < n; i++) pi[i] = pi[i - 1] - g * dz / (cp * 0.5 * (tr(i) + tr(i - 1)));
    for (let i = 0; i < n; i++) { const p = p0 * Math.pow(pi[i], cp / Rd); qv[i] = Math.min(rh[i] * qsat(p, th[i] * pi[i]), q0); }
  }
  return { z, th, qv, dz };
}
export const interp = (snd, key) => zz => { const s = Math.min(Math.max(zz / snd.dz, 0), snd.z.length - 1.000001), i = Math.floor(s), a = snd[key]; return a[i] + (s - i) * (a[i + 1] - a[i]); };

/** 초기 기포 (CM1 iinit=1): 1 K, 수평 반지름 10 km, 연직 반지름 1.4 km, 중심 고도 1.4 km. 왼쪽 벽(x = 0)이 기포의 중심 */
export const bubble = (x, z) => { const b = Math.hypot(x / 10e3, (z - 1400) / 1400); return b < 1 ? Math.cos(0.5 * Math.PI * b) ** 2 : 0; };

/** p: { q0 [g/kg] }. opt: dx [m], bubble 등 시험용 */
export function config(p, opt = {}) {
  const dx = opt.dx || 500, snd = sounding(p.q0 / 1000);
  return {
    geom: 'slab', xf: uniform(L, Math.round(L / dx)), zf: uniform(TOP, Math.round(TOP / dx)), dt: opt.dt || 3 * dx / 500, ns: 6,
    theta0: interp(snd, 'th'), qv0: interp(snd, 'qv'), water: ['v', 'c', 'r'], micro: 'kessler',
    turb: { kind: 'smag', Pr: 1 / 3, form: 'cm1' }, damp: { zd: 15e3, xd: 10e3, alpha: 1 / 300 }, snd, ...opt.cfg,
  };
}

export function make(p, opt = {}) {
  const c = config(p, opt), s = new MoistSolver(c);
  if (opt.bubble !== false) s.setMoist((x, z) => ({ th: c.theta0(z) + bubble(x, z) }));
  return s;
}
