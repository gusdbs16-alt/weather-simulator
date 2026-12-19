// 공통 습윤 과정 시험 (명세 docs/specs/12-moist.md). 빠른 것은 moist.test.mjs, 전체 표는 verify/moist.mjs
import { Solver, CONST, uniform } from '../web/core/solver.js';
import { MoistSolver, MC, qsat, satadj, kessler, kesslerRates, vRain, surfaceFlux, latent } from '../web/core/moist.js';
import * as CC from '../web/sims/convective-cell/physics.js';

const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
const maxWind = s => { let m = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i <= s.nx; i++) { const c = s.id(i, k); m = Math.max(m, Math.abs(s.u[c]), Math.abs(s.w[c])); if (s.cfg.swirl && i < s.nx) m = Math.max(m, Math.abs(s._v(c, i))); } return m; };
export const rng = (seed = 1) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

/** M1: 물·난류 없는 MoistSolver가 Solver와 비트 단위로 같은지 (x–z 기포, r–z 회전) */
export function regression(n = 100) {
  const cases = [
    { geom: 'slab', xf: uniform(4000, 40), zf: uniform(4000, 40), dt: 1, ns: 6, theta0: z => 300 + 0.003 * z, init: s => s.setTheta((x, z) => 2 * Math.exp(-((x - 2000) ** 2 + (z - 1000) ** 2) / 4e5)) },
    { geom: 'cyl', xf: uniform(5000, 40), zf: uniform(5000, 40), dt: 1, ns: 6, swirl: true, theta0: () => 300, init: s => s.setSwirl((r, z) => 10 * r / 2000 * Math.exp(1 - r / 2000) * (1 - z / 5000)) },
  ];
  return cases.map(c => {
    const a = new Solver(c), b = new MoistSolver(c); c.init(a); c.init(b);
    for (let k = 0; k < n; k++) { a.step(); b.step(); }
    let same = true; for (const v of ['R', 'U', 'W', 'T', 'M']) for (let i = 0; i < a.N; i++) if (a[v][i] !== b[v][i]) { same = false; break; }
    return { geom: c.geom, same };
  });
}

/** M2, M5, C2: 대류셀 기본 설정 2시간의 보존과 양수 */
export function conserve(p = { q0: 14 }, tend = CC.TEND) {
  const s = CC.make(p), m0 = s.totals().mass, w0 = s.water();
  let neg = 0, n = 0;
  while (s.t < tend - 1e-9) {
    s.step(); n++;
    for (const Q of s.Q) for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) if (Q[s.id(i, k)] < 0) neg++;
  }
  const t = s.totals();
  return { mass: Math.abs(t.mass / m0 - 1), water: Math.abs((t.water + t.rain) / w0 - 1), neg, steps: n, rain: t.rain, fixed: s.fixed };
}

/** BF02 포화 중립 사운딩 (CM1 isnd=4와 같은 반복): 10 m 표 { z, th, qv, qc } */
export function bf02(top = 10500, dz = 10) {
  const { Rd, cp, g, p0 } = CONST, { lv1, lv2, cpl, eps, er } = MC, the = 320, qt = 0.02, n = Math.round(top / dz) + 1;
  const z = Float64Array.from({ length: n }, (_, i) => i * dz), th = new Float64Array(n), qv = new Float64Array(n), pi = new Float64Array(n);
  const T_of = (p, t) => { const q = qsat(p, t); return the * Math.pow(p / (1 + q / eps) / p0, Rd / (cp + cpl * qt)) / Math.exp((lv1 - lv2 * t) * q / (t * (cp + cpl * qt))); };
  let p = 1e5, t = the, tl = t;
  for (let k = 0; k < 20; k++) { t = T_of(p, t); t = tl + 0.3 * (t - tl); tl = t; }
  pi[0] = 1; th[0] = t; qv[0] = qsat(p, t);
  for (let i = 1; i < n; i++) {
    let last = th[i - 1], t2, th2, q2 = qv[i - 1];
    pi[i] = pi[i - 1] - g * dz / (cp * th[i - 1]);
    for (let it = 0; it < 200; it++) {
      th2 = last; t2 = th2 * pi[i];
      const tb = 0.5 * (th[i - 1] * (1 + qv[i - 1] * er) / (1 + qt) + th2 * (1 + q2 * er) / (1 + qt));
      pi[i] = pi[i - 1] - g * dz / (cp * tb); p = p0 * Math.pow(pi[i], cp / Rd);
      q2 = qsat(p, t2); t2 = T_of(p, t2); th2 = t2 / pi[i];
      if (Math.abs(th2 - last) <= 1e-4) break; last = last + 0.3 * (th2 - last);
    }
    th[i] = th2; qv[i] = qsat(p0 * Math.pow(pi[i], cp / Rd), th2 * pi[i]);
  }
  return { z, th, qv, qc: qv.map(v => qt - v), dz };
}
const interp = (snd, key) => zz => { const s = Math.min(Math.max(zz / snd.dz, 0), snd.z.length - 1.000001), i = Math.floor(s), a = snd[key]; return a[i] + (s - i) * (a[i + 1] - a[i]); };

/** BF02 설정의 MoistSolver. 기본장의 q_v는 이 모델의 p̄, T̄에서 정확히 포화가 되도록 되풀이해 맞춘다 */
export function bf02Solver({ dx = 100, L = 10e3, H = 10e3, dt = 1, bubble = true } = {}) {
  const snd = bf02(H + 500), qt = 0.02, th0 = interp(snd, 'th');
  const zf = uniform(H, Math.round(H / dx)), zc = Array.from({ length: zf.length - 1 }, (_, k) => 0.5 * (zf[k] + zf[k + 1]));
  let qv = zc.map(z => interp(snd, 'qv')(z)), s;
  const fn = arr => z => { const k = Math.min(Math.max((z - zc[0]) / dx, 0), zc.length - 1.000001), i = Math.floor(k); return arr[i] + (k - i) * (arr[i + 1] - arr[i]); };
  for (let it = 0; it < 6; it++) {
    const q = fn(qv);
    s = new MoistSolver({ geom: 'slab', xf: uniform(L, Math.round(L / dx)), zf, dt, ns: 6, theta0: th0, qv0: q, ql0: z => qt - q(z), water: ['v', 'c'], micro: null, adjust: true });
    qv = zc.map((z, k) => { const c = s.id(0, k), p = s.pb[c], T = s.thdb[c] * Math.pow(p / CONST.p0, CONST.Rd / CONST.cp); return qsat(p, T); });
  }
  if (bubble) { // θ_ρ에 약 +2 K 기포, q_t 일정, 포화 (CM1 iinit=4의 식 그대로)
    s.setMoist((x, z) => {
      const b = Math.hypot(x / 2000, (z - 2000) / 2000), d = b < 1 ? 2 * Math.cos(0.5 * Math.PI * b) ** 2 : 0;
      if (!d) return null;
      const k = s.id(0, Math.floor(z / dx)), thr0 = s.thdb[k] * (1 + s.qvb[k] / MC.eps) / (1 + qt), pi = Math.pow(s.pb[k] / CONST.p0, CONST.Rd / CONST.cp);
      let th = s.thdb[k], q = s.qvb[k];
      for (let it = 0; it < 30; it++) { q = qsat(s.pb[k], th * pi); th = (d / 300 + (1 + qt) / (1 + q)) * thr0 * (1 + q) / (1 + MC.er * q); }
      q = qsat(s.pb[k], th * pi);
      return { th, qv: q, qc: qt - q };
    });
  }
  return s;
}

/** M6: 습윤 정지 대기 1시간 */
export function rest() {
  const out = [];
  const a = CC.make({ q0: 14 }, { bubble: false }); while (a.t < 3600 - 1e-9) a.step(); out.push({ name: '불포화 WK82, x–z, smag', v: maxWind(a) });
  const snd = CC.sounding(0.014);
  const b = new MoistSolver({ geom: 'cyl', xf: uniform(100e3, 50), zf: uniform(20e3, 40), dt: 10, ns: 4, theta0: z => snd.th[Math.min(Math.round(z / 10), snd.z.length - 1)], qv0: z => snd.qv[Math.min(Math.round(z / 10), snd.z.length - 1)], water: ['v', 'l'], micro: 're87', vt: 7, f: 5e-5, turb: { kind: 'aniso', lh: 1000, linf: 100, Pr: 1 } });
  while (b.t < 3600 - 1e-9) b.step(); out.push({ name: '불포화 WK82, r–z, aniso, f = 5×10⁻⁵', v: maxWind(b) });
  const c = bf02Solver({ bubble: false }); while (c.t < 3600 - 1e-9) c.step(); out.push({ name: '포화 BF02, x–z, 난류 없음', v: maxWind(c) });
  return out;
}

/** T5: 옆 흡수층은 연직속도에만 작용한다 (CM1 hrdamp). 바깥 벽 옆, 위 흡수층 아래에서 물리 과정을 1 스텝 거쳐도 θ, u, v는 그대로이고 w만 준다.
 *  θ까지 되돌리던 때에는 태풍 모의의 바깥 벽 100 km 안에서 1일째부터 깊은 대류가 생겼다 */
export function sideSponge() {
  const s = new MoistSolver({ geom: 'cyl', xf: uniform(400e3, 40), zf: uniform(20e3, 20), dt: 20, ns: 4, theta0: z => 300 + 4e-3 * z, f: 5e-5, damp: { zd: 15e3, xd: 100e3, alpha: 1 / 300 }, swirl: true });
  for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k), r = s.xc[i + 3]; s.T[c] = s.R[c] * (s.thb[c] + 1); s.M[c] = s.R[c] * (r * 5 + 0.5 * s.cfg.f * r * r); if (i) s.U[c] = s.R[c] * 2; if (k) s.W[c] = s.R[c] * 0.5; }
  const i = s.nx - 2, lo = s.id(i, 5), hi = s.id(i, 18), a = { T: s.T.slice(), U: s.U.slice(), M: s.M.slice(), W: s.W.slice() };
  s._physics(20);
  const d = (q, c) => Math.abs(s[q][c] / a[q][c] - 1);
  return { side: Math.max(d('T', lo), d('U', lo), d('M', lo)), w: s.W[lo] / a.W[lo], top: d('T', hi) };
}
/** T4: 불포화 공기에 아주 작은 구름물(10⁻²⁰⁰ kg/kg)이 있어도 N_m²는 구름물이 없을 때와 같아야 함 (CM1 nmsat = 10⁻¹⁰).
 *  결과: N_m²의 최대 차이, 두 경우의 K_v 최대 */
export function tinyCloud() {
  const snd = CC.sounding(0.014);
  const s = new MoistSolver({ geom: 'cyl', xf: uniform(100e3, 50), zf: uniform(20e3, 40), dt: 10, ns: 4, theta0: z => snd.th[Math.min(Math.round(z / 10), snd.z.length - 1)], qv0: z => snd.qv[Math.min(Math.round(z / 10), snd.z.length - 1)], water: ['v', 'l'], micro: 're87', vt: 7, f: 5e-5, turb: { kind: 'aniso', lh: 1000, linf: 100, Pr: 1 } });
  const run = q => { for (let c = 0; c < s.N; c++) s.Q[s.ic][c] = s.R[c] * q; s._prim(); s._turb(); return { N2: Float64Array.from(s.N2), kv: Math.max(...s.Kv) }; };
  const a = run(1e-200), b = run(0); let d = 0;
  for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); d = Math.max(d, Math.abs(a.N2[c] - b.N2[c])); }
  return { dN2: d, kvTiny: a.kv, kvDry: b.kv };
}

/** M7: BF02 습윤 기포 1000초의 진단 */
export function bubble(s = bf02Solver()) {
  while (s.t < 1000 - 1e-9) s.step();
  return bubbleDiag(s);
}
export function bubbleDiag(s) {
  const thr = s.field('thr'), w = s.field('w'); let wmax = 0, top = 0, mz = 0, m = 0;
  for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) {
    const c = s.id(i, k), j = k * s.nx + i; wmax = Math.max(wmax, w[j]);
    if (thr[j] >= 0.5) top = Math.max(top, s.zc[c]);
    if (thr[j] > 0) { m += s.R[c] * thr[j]; mz += s.R[c] * thr[j] * s.zc[c]; }
  }
  return { wmax, top, zm: mz / m };
}

/** T1: 정해진 바람장에서 K (안쪽 셀만 비교) */
export function coefficients() {
  const out = [], a = 0.004, N2 = 2e-6; // a² − N²/Pr = 1.0×10⁻⁵ > 0
  // 선형 시어와 안정 성층 (smag)
  const s = new MoistSolver({ geom: 'slab', xf: uniform(20e3, 20), zf: uniform(10e3, 20), dt: 1, ns: 6, theta0: z => 300 * Math.exp(N2 * z / 9.81), turb: { kind: 'smag', Pr: 1 / 3 } });
  for (let k = 0; k < s.nz; k++) for (let i = 1; i < s.nx; i++) { const c = s.id(i, k); s.U[c] = 0.5 * (s.R[c] + s.R[c - 1]) * a * s.zc[c]; }
  s._prim(); s._turb();
  let e = 0; for (let k = 1; k < s.nz - 1; k++) for (let i = 1; i < s.nx - 1; i++) { const c = s.id(i, k), L = 0.18 * Math.cbrt(1e3 * 1e3 * 500), K = L * L * Math.sqrt(Math.max(a * a - 3 * N2, 0)); e = Math.max(e, rel(s.Kh[c], K)); }
  out.push({ name: '선형 시어 + 안정 성층 (smag)', err: e });
  // 순수 변형 u = a x, w = −a z (smag, 중립)
  const d = new MoistSolver({ geom: 'slab', xf: uniform(20e3, 20), zf: uniform(10e3, 20), dt: 1, ns: 6, theta0: () => 300, turb: { kind: 'smag', Pr: 1 / 3 } });
  for (let k = 0; k < d.nz; k++) { for (let i = 1; i < d.nx; i++) { const c = d.id(i, k); d.U[c] = 0.5 * (d.R[c] + d.R[c - 1]) * a * d.xf[i]; } }
  for (let k = 1; k < d.nz; k++) for (let i = 0; i < d.nx; i++) { const c = d.id(i, k); d.W[c] = 0.5 * (d.R[c] + d.R[c - d.NX]) * -a * d.zf[k]; }
  d._prim(); d._turb();
  e = 0; for (let k = 1; k < d.nz - 2; k++) for (let i = 1; i < d.nx - 2; i++) { const c = d.id(i, k), L = 0.18 * Math.cbrt(1e3 * 1e3 * 500), K = L * L * 2 * a; e = Math.max(e, rel(d.Kh[c], K)); }
  out.push({ name: '순수 변형 (smag)', err: e });
  // CM1 꼴 (w면의 K, 주기 경계): 선형 시어 + 안정 성층은 안쪽 면에서 같은 값, 맨 아래·위 면은 0. 순수 변형은 셀 중심(위아래 면 평균)에서 같은 값
  for (const [name, set, want] of [['선형 시어 + 안정 성층 (smag, CM1 꼴)', 'shear', (L) => L * L * Math.sqrt(a * a - 3 * N2)], ['순수 변형 (smag, CM1 꼴)', 'strain', (L) => L * L * 2 * a]]) {
    const q = new MoistSolver({ geom: 'slab', xf: uniform(20e3, 20), zf: uniform(10e3, 20), dt: 1, ns: 6, periodic: set === 'shear', theta0: set === 'shear' ? z => 300 * Math.exp(N2 * z / 9.81) : () => 300, turb: { kind: 'smag', Pr: 1 / 3, form: 'cm1' } });
    for (let k = 0; k < q.nz; k++) for (let i = 0; i <= q.nx; i++) { const c = q.id(i, k); q.U[c] = 0.5 * (q.R[c] + q.R[c - 1]) * a * (set === 'shear' ? q.zc[c] : q.xf[i]); }
    if (set === 'strain') for (let k = 1; k < q.nz; k++) for (let i = 0; i < q.nx; i++) { const c = q.id(i, k); q.W[c] = 0.5 * (q.R[c] + q.R[c - q.NX]) * -a * q.zf[k]; }
    q._prim(); q._turb(); const L = 0.18 * Math.cbrt(1e3 * 1e3 * 500); e = 0;
    if (set === 'shear') for (let i = 0; i < q.nx; i++) { for (let k = 1; k < q.nz; k++) e = Math.max(e, rel(q.Kvf[q.id(i, k)], want(L))); e = Math.max(e, q.Kvf[q.id(i, 0)], q.Kvf[q.id(i, q.nz)]); }
    else for (let k = 1; k < q.nz - 2; k++) for (let i = 1; i < q.nx - 2; i++) e = Math.max(e, rel(q.Kh[q.id(i, k)], want(L)));
    out.push({ name, err: e });
  }
  // 강체 회전 (aniso, 축대칭): K_h = 0. l_h²Ω에 대한 비
  const r = new MoistSolver({ geom: 'cyl', xf: uniform(50e3, 25), zf: uniform(10e3, 20), dt: 10, ns: 4, theta0: () => 300, f: 5e-5, turb: { kind: 'aniso', lh: 1000, linf: 100, Pr: 1 } });
  const Om = 1e-4; for (let k = 0; k < r.nz; k++) for (let i = 0; i < r.nx; i++) { const c = r.id(i, k), x = r.xc[i + 3]; r.M[c] = r.R[c] * (Om * x * x + 0.5 * 5e-5 * x * x); }
  r._prim(); r._turb();
  e = 0; for (let k = 0; k < r.nz; k++) for (let i = 0; i < r.nx; i++) e = Math.max(e, r.Kh[r.id(i, k)] / (1e6 * Om));
  out.push({ name: '강체 회전 (aniso, K_h/(l_h²Ω))', err: e });
  // 축대칭 변형 (aniso). 텐서 꼴 D_h² = 2(∂u/∂r)² + 2(u/r)², CM1 꼴 D_h² = 2(r∂(u/r)/∂r)² + 2(∂w/∂z)²
  // 순수 변형 u = a r, w = −2a z: 텐서 4a², CM1 0 + 8a².  u = b r², w = −3b r z: CM1 2(br)² + 2(3br)² = 20 b²r² (수평 발산 3br로 잘못 쓰면 36 b²r²)
  const cyl = (form, u, w) => { // u(면 반지름) [m/s], w(셀 중심 반지름, 면 고도)
    const q = new MoistSolver({ geom: 'cyl', xf: uniform(50e3, 25), zf: uniform(10e3, 20), dt: 10, ns: 4, theta0: () => 300, f: 5e-5, turb: { kind: 'aniso', lh: 1000, linf: 100, Pr: 1, form } });
    for (let k = 0; k < q.nz; k++) for (let i = 1; i < q.nx; i++) { const c = q.id(i, k); q.U[c] = 0.5 * (q.R[c] + q.R[c - 1]) * u(q.xf[i]); }
    for (let k = 1; k < q.nz; k++) for (let i = 0; i < q.nx; i++) { const c = q.id(i, k); q.W[c] = 0.5 * (q.R[c] + q.R[c - q.NX]) * w(q.xc[i + 3], q.zf[k]); }
    q._prim(); return q;
  };
  const b = a / 25e3;
  for (const [name, form, u, w, K, k0] of [['순수 변형, 기본 꼴', 'tensor', r => a * r, (r, z) => -2 * a * z, () => 2 * a, 1], ['순수 변형, CM1 꼴', 'cm1', r => a * r, (r, z) => -2 * a * z, () => Math.sqrt(8) * a, 0],
    ['u = br², CM1 꼴', 'cm1', r => b * r * r, (r, z) => -3 * b * r * z, r => Math.sqrt(20) * b * r, 0]]) {
    const q = cyl(form, u, w); q._turb();
    e = 0; for (let k = k0; k < q.nz - 2; k++) for (let i = 1; i < q.nx - 2; i++) e = Math.max(e, rel(q.Kh[q.id(i, k)], 1e6 * K(q.xc[i + 3])));
    out.push({ name: `축대칭 ${name} (aniso K_h)`, err: e });
  }
  // CM1 꼴의 K_v는 w면에서: 접선풍의 연직 시어 S, 중립. 지면에 가장 가까운 면까지 K_v = l_v(z)² S
  const q = cyl('cm1', () => 0, () => 0); for (let k = 0; k < q.nz; k++) for (let i = 0; i < q.nx; i++) { const c = q.id(i, k), r = q.xc[i + 3]; q.M[c] = q.R[c] * (r * 0.01 * q.zc[c] + 0.5 * 5e-5 * r * r); }
  q._prim(); q._turb(); e = 0; for (let k = 1; k < q.nz; k++) for (let i = 0; i < q.nx; i++) e = Math.max(e, rel(q.Kvf[q.id(i, k)], 0.01 / (1 / 1e4 + 1 / (0.4 * q.zf[k]) ** 2)));
  out.push({ name: '접선풍 연직 시어, CM1 꼴 (w면의 K_v)', err: e });
  return out;
}

/**
 * T2: 난류 연산자만 1시간 적분 (전진 오일러, Δt = 10 s, 역학 없음). 각운동량 총량 보존, 운동에너지 단조 감소,
 * 강체 회전에서 각 셀의 M이 바뀌지 않음 (상대 변화 max|ΔM|/M)
 */
export function turbOperator(hours = 1, form = 'tensor') {
  const run = (s, init) => {
    init(s); s._prim();
    const n = Math.round(hours * 3600 / s.cfg.dt), dt = s.cfg.dt, M0 = Float64Array.from(s.M);
    const sumM = () => { let a = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) a += s.M[s.id(i, k)]; return a; };
    const ke = () => { let e = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k), v = s._v(c, i); e += 0.5 * s.R[c] * (v * v + (0.5 * (s.u[c] + s.u[c + 1])) ** 2 + (0.5 * (s.w[c] + s.w[c + s.NX])) ** 2); } return e; };
    const m0 = sumM(); let e = ke(), mono = true, kmax = 0;
    for (let t = 0; t < n; t++) {
      s._turb(); kmax = Math.max(kmax, s.Kmax);
      for (let c = 0; c < s.N; c++) { s.M[c] += dt * s.tM[c]; s.U[c] += dt * s.tU[c]; s.W[c] += dt * s.tW[c]; }
      s._prim(); const e1 = ke(); if (e1 > e) mono = false; e = e1;
    }
    let dm = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); dm = Math.max(dm, Math.abs(s.M[c] - M0[c]) / Math.abs(M0[c])); }
    return { amom: Math.abs(sumM() / m0 - 1), mono, ke0: null, ke: e, dm, kmax };
  };
  const mk = turb => new MoistSolver({ geom: 'cyl', xf: uniform(100e3, 50), zf: uniform(10e3, 20), dt: 10, ns: 4, theta0: z => 300 + 0.003 * z, f: 5e-5, turb });
  const R = rng(3);
  const a = run(mk({ kind: 'aniso', lh: 1000, linf: 100, Pr: 1, form }), s => {
    for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k), x = s.xc[i + 3]; s.M[c] = s.R[c] * (x * 20 * Math.exp(-x / 30e3) * (1 - s.zc[c] / 12e3) + 3 * R() * x + 0.5 * 5e-5 * x * x); }
    for (let k = 0; k < s.nz; k++) for (let i = 1; i < s.nx; i++) { const c = s.id(i, k); s.U[c] = 0.5 * (s.R[c] + s.R[c - 1]) * (2 * R() - 1) * 5; }
    for (let k = 1; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); s.W[c] = 0.5 * (s.R[c] + s.R[c - s.NX]) * (2 * R() - 1); }
  });
  const b = run(mk({ kind: 'const', K: 500, Pr: 1 }), s => {
    for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k), x = s.xc[i + 3]; s.M[c] = s.R[c] * (1e-4 * x * x + 0.5 * 5e-5 * x * x); }
  });
  return { amom: a.amom, mono: a.mono, kmax: a.kmax, solid: b.dm, solidAmom: b.amom };
}

/** T3: 해면 플럭스 부호 — 따뜻하고 건조한 바다 위 한 스텝 */
export function surfaceSign() {
  const s = new MoistSolver({ geom: 'slab', xf: uniform(20e3, 10), zf: uniform(5e3, 10), dt: 10, ns: 4, theta0: () => 300, qv0: () => 0.01, water: ['v', 'l'], micro: null, adjust: false, surface: { sst: 303, cd: 1e-3, ck: 1e-3 } });
  for (let k = 0; k < s.nz; k++) for (let i = 1; i < s.nx; i++) { const c = s.id(i, k); s.U[c] = 0.5 * (s.R[c] + s.R[c - 1]) * 10; }
  s._prim();
  const c = s.id(5, 0), th0 = s.field('th')[5], q0 = s.Q[0][c] / s.R[c], u0 = s.u[c];
  s.step();
  return { dth: s.field('th')[5] - th0, dq: s.Q[0][c] / s.R[c] - q0, du: s.u[c] - u0 };
}

/** M3, M4, T3에 쓸 입력과 이 모델의 출력 (독립 Python이 같은 입력으로 다시 계산한다) */
export function implCases() {
  const R = rng(11), sat = [], kes = [], sfc = [];
  // 구름물은 포화 부족량 (1 − s) q_s에 비례해 넣어 네 경우가 섞이지 않게 한다 (포화 유지는 q_s의 10 %)
  const kinds = [['응결', 1.05, 0], ['일부 증발', 0.9, 2], ['완전 증발', 0.6, 0.2], ['포화 유지', 1, 0]];
  for (const [name, s, fq] of kinds) for (let n = 0; n < 6; n++) {
    const p = 4e4 + 6e4 * R(), T = 230 + 75 * R(), rho = p / (CONST.Rd * T), qv = s * qsat(p, T);
    const pp = rho * (CONST.Rd + MC.Rv * qv) * T, qs = qsat(pp, T), qv2 = s * qs; // 이 기압에서의 포화비
    const ql = s === 1 ? 0.1 * qs : fq * (1 - s) * qs;
    const o = satadj(rho, T, qv2, ql, ql) || { T, qv: qv2, qc: ql };
    sat.push({ name, rho, T, qv: qv2, qc: ql, out: o });
  }
  for (let n = 0; n < 1000; n++) {
    const p = 3e4 + 7e4 * R(), T = 240 + 65 * R(), rho = p / (CONST.Rd * T), qs = qsat(p, T);
    const qv = qs * (0.5 + 0.55 * R()), qc = R() < 0.3 ? 0 : 4e-3 * R(), qr = R() < 0.2 ? 0 : 6e-3 * R(), dt = 3;
    kes.push({ rho, p, T, qv, qc, qr, dt, r: kesslerRates(rho, p, T, qv, qc, qr), v: vRain(rho, qr), out: kessler(dt, rho, p, T, qv, qc, qr) });
  }
  for (let n = 0; n < 50; n++) {
    const c = { cd: 1e-3 * (0.5 + R()), ck: 1e-3 * (0.5 + R()), sst: 295 + 10 * R() }, za = 10 + 300 * R(), s1 = 40 * R(), th1 = 295 + 10 * R(), qv1 = 0.01 + 0.01 * R(), ps = 9.5e4 + 7e3 * R();
    sfc.push({ c, za, s1, th1, qv1, ps, out: surfaceFlux(c, za, s1, th1, qv1, ps) });
  }
  return { sat, kes, sfc, C: { ...CONST, ...MC, lv1: MC.lv1, lv2: MC.lv2, L0: latent(273.15) } };
}

/** M8: 좌우 주기 경계. 시험마다 끝 시각 [s]을 줄 수 있다 */
export const periodic = {
  cfg(o = {}) { const c = CC.config({ q0: 14 }), n = o.n || 160; return { ...c, xf: uniform(500 * n, n), periodic: true, damp: o.damp, u0: o.u0, snd: undefined }; },
  make(o) { const c = this.cfg(o), s = new MoistSolver(c), L = s.xf[s.nx], x0 = o.x0 ?? L / 2; if (o.bubble !== false) s.setMoist((x, z) => { let d = x - x0; d -= L * Math.round(d / L); return { th: c.theta0(z) + CC.bubble(d, z) }; }); return s; },
  shear: z => 15 * Math.min(z / 2500, 1) - 7.5,
  /** (가) 정지 대기의 기포: 주기 영역과 대칭면을 쓴 벽 경계 반쪽 영역의 w 차이 */
  mirror(tend = 1200) {
    const damp = { zd: 15e3, alpha: 1 / 300 }, a = this.make({ n: 320, damp }), b = new MoistSolver({ ...CC.config({ q0: 14 }), damp }), th = b.cfg.theta0; b.setMoist((x, z) => ({ th: th(z) + CC.bubble(x, z) }));
    while (a.t < tend - 1e-9) { a.step(); b.step(); }
    let d = 0, w = 0; for (let k = 0; k <= b.nz; k++) for (let i = 0; i < b.nx; i++) { const v = b.w[b.id(i, k)]; w = Math.max(w, Math.abs(v)); d = Math.max(d, Math.abs(v - a.w[a.id(160 + i, k)]), Math.abs(v - a.w[a.id(159 - i, k)])); }
    return { d, w };
  },
  /** (나) 시어와 기포: 질량, 물, x 운동량의 오차 */
  conserve(tend = 3600) {
    const s = this.make({ u0: this.shear }), mom = () => { let m = 0, a = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const v = s.U[s.id(i, k)]; m += v; a += Math.abs(v); } return [m, a]; };
    const m0 = s.totals().mass, w0 = s.water(), [p0, a0] = mom(); while (s.t < tend - 1e-9) s.step();
    return { mass: Math.abs(s.totals().mass / m0 - 1), water: Math.abs((s.water() + s.rainTotal) / w0 - 1), mom: Math.abs(mom()[0] - p0) / a0, wmax: Math.max(...s.field('w')), ok: s.health().ok };
  },
  /** (다) 기포를 n칸 옮긴 계산과의 w 차이 */
  shift(tend = 1200, n = 37) {
    const a = this.make({ u0: this.shear }), b = this.make({ u0: this.shear, x0: 40e3 + 500 * n }); while (a.t < tend - 1e-9) { a.step(); b.step(); }
    let d = 0; for (let k = 0; k <= a.nz; k++) for (let i = 0; i < a.nx; i++) d = Math.max(d, Math.abs(a.w[a.id(i, k)] - b.w[b.id((i + n) % a.nx, k)])); return d;
  },
  /** (라) 기포가 없으면 시어가 있는 기본장이 유지됨 */
  still(tend = 3600) {
    const s = this.make({ u0: this.shear, bubble: false, damp: { zd: 15e3, alpha: 1 / 300 } }); while (s.t < tend - 1e-9) s.step();
    let w = 0, u = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); w = Math.max(w, Math.abs(s.w[c])); u = Math.max(u, Math.abs(s.u[c] - this.shear(s.zc[c]))); } return { w, u };
  },
};
