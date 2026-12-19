// 태풍의 물리 설정. 명세 docs/specs/10-typhoon.md (방정식은 12-moist.md)
import { MoistSolver, qsat, MC } from '../../core/moist.js';
import { CONST, uniform } from '../../core/solver.js';

export const RMAX = 1500e3, TOP = 25e3, NZ = 50;   // 영역 반지름, 높이 [m], 연직 칸 수
export const F = 5e-5, CD = 1e-3;                  // 전향력 매개변수 [1/s], 항력 계수
export const DAY = 86400;

/** CM1 stretch_x=2와 같은 수평 면 좌표: 280 km까지 4 km, 바깥은 4 km에서 16 km로 선형 증가 (nx = 192) */
export function grid(din = 4000, dout = 16000, inner = 280e3, total = RMAX) {
  const ndx = 0.5 * (din + dout), n2 = Math.round(inner / din), n3 = Math.round((total - inner) / ndx);
  const c2 = (ndx - din) / (ndx * ndx * (n3 - 1)), c1 = din / ndx - c2 * ndx, xf = new Float64Array(n2 + n3 + 1);
  for (let i = 0; i <= n2; i++) xf[i] = i * din;
  for (let n = 1; n <= n3; n++) xf[n2 + n] = n2 * din + (c1 + c2 * n * ndx) * n * ndx;
  return xf;
}

/**
 * 습윤 열대 평균 사운딩 (Dunion 2011, doi:10.1175/2010JCLI3496.1, 원문 미확인). 값은 CM1 r22.0의
 * config_files/hurricane_axisymmetric/input_sounding을 그대로 옮겼다: 첫 줄 지면 기압 [hPa], θ [K], q_v [g/kg], 그 아래 z [m], θ, q_v.
 */
export const DUNION = { ps: 1014.80, th: 298.6949, qv: 18.63960, rows: [
  [124, 299.6500, 18.58188], [810, 301.6888, 15.30626], [1541, 304.5541, 11.98349], [3178, 312.2750, 6.76311],
  [4437, 317.8749, 4.15019], [5887, 324.8602, 2.42535], [7596, 332.5846, 1.11535], [9690, 339.6121, 0.32924],
  [10949, 342.8986, 0.13712], [12418, 346.4510, 0.04282], [14203, 353.9290, 0.01063], [16590, 383.2672, 0.00532],
  [20726, 494.1519, 0.04066], [40000, 1010.8810, 0]] };

/**
 * CM1 isnd=7과 같은 방법으로 만든 θ(z), q_v(z) (base.F): 사운딩 층의 기압은 θ_v의 층 평균으로 정역학 적분하고,
 * 층 사이는 θ, 상대습도, 기압, 기온을 고도에 대해 선형 보간한 뒤 q_v = RH·q_s(p, T)로 정한다.
 * q_v가 10⁻¹²보다 작은 층은 RH = 0.01 %로 둔다 (CM1과 같음).
 */
export function cm1Sounding(snd = DUNION) {
  const { Rd, cp, g, p0 } = CONST, er = MC.er, kap = Rd / cp;
  const z = [0, ...snd.rows.map(r => r[0])], th = [snd.th, ...snd.rows.map(r => r[1])], qv = [snd.qv, ...snd.rows.map(r => r[2])].map(q => q / 1000);
  const n = z.length, pi = new Float64Array(n), p = new Float64Array(n), T = new Float64Array(n), rh = new Float64Array(n);
  const thv = th.map((t, k) => t * (1 + er * qv[k]) / (1 + qv[k]));
  pi[0] = Math.pow(snd.ps * 100 / p0, kap);
  for (let k = 1; k < n; k++) pi[k] = pi[k - 1] - g * (z[k] - z[k - 1]) / (cp * 0.5 * (thv[k] + thv[k - 1]));
  for (let k = 0; k < n; k++) {
    p[k] = p0 * Math.pow(pi[k], 1 / kap); T[k] = th[k] * pi[k];
    if (qv[k] < 1e-12) qv[k] = 1e-4 * qsat(p[k], T[k]);
    rh[k] = qv[k] / qsat(p[k], T[k]);
  }
  const at = zz => { let k = 1; while (k < n - 1 && z[k] < zz) k++; const a = (zz - z[k - 1]) / (z[k] - z[k - 1]); return [k, a]; };
  const lin = (A, k, a) => A[k - 1] + a * (A[k] - A[k - 1]);
  return {
    ps: snd.ps * 100,
    th: zz => { const [k, a] = at(zz); return lin(th, k, a); },
    qv: zz => { const [k, a] = at(zz); return lin(rh, k, a) * qsat(lin(p, k, a), lin(T, k, a)); },
  };
}

/** 초기 소용돌이 (CM1 iinit=7, tctype=2) [m/s] */
export function vortex(r, z) {
  const vm = 15, r1 = 75e3, r2 = 200e3, r3 = 500e3, rdc = -0.35, zdd = 15e3;
  let v;
  if (r < r1) v = vm * r / r1;
  else if (r < r2) v = vm * Math.pow(r / r1, rdc);
  else if (r < r3) { const w3 = (r - r2) / (r3 - r2); v = (1 - w3) * vm * Math.pow(r / r1, rdc) + w3 * vm * 0.5 * (1 - w3); }
  else v = 0;
  return z < zdd ? v * (zdd - z) / zdd : 0;
}

/** p: { sst [°C], ck (C_K/C_D) }. opt로 시험용 설정을 바꾼다 */
export function config(p, opt = {}) {
  const snd = cm1Sounding(), ck = (opt.ck ?? p.ck) * CD; // 사운딩은 해수면 온도와 관계없이 같다
  return {
    geom: 'cyl', xf: opt.xf || grid(), zf: uniform(TOP, NZ), dt: opt.dt || 20, ns: opt.ns || 4, ps: snd.ps,
    theta0: snd.th, qv0: snd.qv, water: ['v', 'l'], micro: 're87', vt: 7, f: F,
    turb: { kind: 'aniso', lh: 1000, linf: 100, Pr: 1, form: 'cm1' }, surface: { sst: p.sst + 273.15, cd: CD, ck },
    rterm: { tau: 12 * 3600, cap: 1 }, damp: { zd: 20e3, xd: 100e3, alpha: 1 / 300 },
    bc: { bottom: 'free', top: 'free', right: 'free' }, snd, ...opt.cfg,
  };
}

export function make(p, opt = {}) {
  const c = config(p, opt), s = new MoistSolver(c);
  s.balance(opt.vortex || vortex);
  return s;
}

/** 진단: 최대 접선풍 [m/s], 최하층 대칭축과 바깥 경계의 기압 차 [hPa], 최하층 최대풍속반경 [km] (포물선 보간, 첫 셀이 최대면 그 셀 중심) */
export function diag(s) {
  let vmax = 0, kv = 0, iv = 0;
  for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const v = s._v(s.id(i, k), i); if (v > vmax) { vmax = v; kv = k; iv = i; } }
  let i1 = 0, v1 = -Infinity; for (let i = 0; i < s.nx; i++) { const v = s._v(s.id(i, 0), i); if (v > v1) { v1 = v; i1 = i; } }
  let rmw = s.xc[i1 + 3];
  if (i1 > 0 && i1 < s.nx - 1) { const a = s._v(s.id(i1 - 1, 0), i1 - 1), b = v1, c = s._v(s.id(i1 + 1, 0), i1 + 1), x0 = s.xc[i1 + 2], x1 = s.xc[i1 + 3], x2 = s.xc[i1 + 4];
    const d1 = (b - a) / (x1 - x0), d2 = (c - b) / (x2 - x1), cc = (d2 - d1) / (x2 - x0); if (cc < 0) rmw = 0.5 * (x0 + x1) - d1 / (2 * cc) }
  // Δp: 같은 시각 바깥 경계 셀과의 최하층 기압 차 (영역 전체의 기압 표류를 뺀다)
  return { vmax, zv: s.zc1[kv + 3], rv: s.xc[iv + 3], dp: (s.p[s.id(0, 0)] - s.p[s.id(s.nx - 1, 0)]) / 100, rmw: rmw / 1000, v1 };
}
