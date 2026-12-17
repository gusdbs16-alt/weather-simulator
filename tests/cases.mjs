// 검증 사례 모음. tests/*.test.mjs(빠른 검사)와 scripts/verify.mjs(보고서)가 함께 쓴다.
import { Solver, CONST, uniform, stretched } from '../web/core/solver.js';
import gust, { frontPos } from '../web/sims/gust-front/model.js';
import { config, spinUp, GRID } from '../web/sims/tornado/model.js';

/** 돌풍전선 탭의 기본 설정 그대로 (Straka et al. 1993) */
export function straka(dx, tEnd = 900) {
  const s = gust.make({ dT: -15, zc: 3, xr: 4, K: 75 }, dx), dt = s.cfg.dt;
  const a = s.totals(), n = Math.round(tEnd / dt), t0 = performance.now();
  for (let i = 0; i < n; i++) s.step();
  const b = s.totals(), wall = (performance.now() - t0) / 1000;
  return { s, wall, front: frontPos(s), th: s.minmax('th'), u: mm(s.u), w: mm(s.w), p: s.minmax('p').map(v => v / 100), dMass: b.mass / a.mass - 1, dTheta: b.theta / a.theta - 1, dThetaP: (b.theta - a.theta) };
}
/** 벤치마크용 촘촘한 격자 */
export const FINE = { nr: 110, nz: 80, dr0: 0.005, dz0: 0.004, dt: 0.5 };
export { GRID };
const mm = a => { let l = Infinity, h = -Infinity; for (const v of a) { if (v < l) l = v; if (v > h) h = v; } return [l, h]; };
export { mm };

/** 선형 중력파: 얕은 안정층 통로에서 작은 온위 섭동이 퍼진다. 해석해는 부시네스크 푸리에 적분 */
export function gravityWave({ dx = 200, nz = 20, tEnd = 1500, dt = 2 } = {}) {
  const Lx = 60000, Hz = 2000, Nb = 0.02, amp = 0.01, a = 2000, nx = Lx / dx;
  const s = new Solver({ xf: uniform(Lx, nx), zf: uniform(Hz, nz), dt, ns: 2 * Math.ceil(dt * 560 / dx / 2), theta0: z => 300 * Math.exp(Nb * Nb * z / CONST.g) });
  const F = x => Math.exp(-(((x - Lx / 2) / a) ** 2));
  s.setTheta((x, z) => amp * Math.sin(Math.PI * z / Hz) * F(x));
  for (let i = 0; i < Math.round(tEnd / dt); i++) s.step();
  const l = Math.PI / Hz, exact = x => { let r = 0; const dk = 2e-6; for (let k = dk / 2; k < 4 / a * 1.6; k += dk) { const sig = Nb * k / Math.hypot(k, l); r += Math.exp(-k * k * a * a / 4) * Math.cos(k * (x - Lx / 2)) * Math.cos(sig * tEnd) * dk; } return amp * r * a / Math.sqrt(Math.PI); };
  const k = nz >> 1; let e = 0, n = 0, num = [], ex = [], xs = [];
  for (let i = 0; i < nx; i++) { const x = s.xc[i + 3], q = s.th[s.id(i, k)] / Math.sin(Math.PI * s.zc1[k + 3] / Hz), y = exact(x); e += (q - y) ** 2; n += y * y; num.push(q); ex.push(y); xs.push(x); }
  return { err: Math.sqrt(e / n), xs, num, ex };
}

/** 격자 두 칸짜리 음파 잡음이 자라지 않는지 오래 적분해 본다 */
export function acousticNoise(steps = 3000) {
  const s = new Solver({ xf: uniform(3200, 64), zf: uniform(800, 4), dt: 0.5, ns: 6, g: 0 });
  s.setSwirl(() => 0, x => (Math.floor(x / 50) % 2 ? 10 : -10));
  for (let i = 0; i < steps; i++) s.step();
  return Math.max(...mm(s.p).map(Math.abs));
}

/** 단일 음파 정상파: p' = A cos(kx) cos(ckt). 온위 일정, 중력 없음 */
export function soundWave(n = 64, dt = 1, ns = 4) {
  const L = 12800, s = new Solver({ xf: uniform(L, n), zf: uniform(800, 4), dt, ns, g: 0, divDamp: 0 });
  const kx = Math.PI / L, A = 10, g1 = CONST.cp / CONST.cv;
  s.setSwirl(() => 0, x => A * Math.cos(kx * x));
  const c = Math.sqrt(g1 * CONST.Rd * 300), T = 2 * L / c, steps = Math.round(T / dt);
  for (let i = 0; i < steps; i++) s.step();
  let cs = 0, nn = 0; for (let i = 0; i < n; i++) { const b = Math.cos(kx * s.xc[i + 3]); cs += s.p[s.id(i, 1)] * b; nn += b * b; }
  return { amp: cs / nn / A, expect: Math.cos(c * kx * steps * dt) };
}

/** Lamb–Oseen 소용돌이 감쇠 (축대칭, 마찰 없는 바닥) */
export function lambOseen({ nr = 60, nu = 50, tEnd = 1500, dt = 0.5 } = {}) {
  const G = 2 * Math.PI * 8000, r0 = 400, R = 6000;
  const v = (r, t) => G / (2 * Math.PI * r) * (1 - Math.exp(-r * r / (r0 * r0 + 4 * nu * t)));
  const s = new Solver({ xf: stretched(R, nr, 50, 20), zf: uniform(400, 4), dt, ns: 6, g: 0, geom: 'cyl', K: nu, swirl: true });
  const rho = s.rhob[s.id(5, 1)], P = r => { let q = 0; const n = 400, b = 3e4; const x0 = Math.log(r), h = (Math.log(b) - x0) / n; for (let i = 0; i < n; i++) { const y = Math.exp(x0 + (i + 0.5) * h); q -= v(y, 0) ** 2 * h; } return rho * q; };
  s.setSwirl(r => v(r, 0), r => P(r) - P(R));
  for (let i = 0; i < Math.round(tEnd / dt); i++) s.step();
  let m = 0, me = 0, e = 0; const f = s.field('v');
  for (let i = 0; i < nr; i++) { const r = s.xc[i + 3], ex = v(r, tEnd); me = Math.max(me, ex); m = Math.max(m, f[nr + i]); if (r < 3000) e = Math.max(e, Math.abs(f[nr + i] - ex)); }
  return { vmax: m, exact: me, err: Math.abs(m / me - 1), profErr: e / me };
}

/** 강체 회전 유지 */
export function solidBody() {
  const om = 0.005, R = 4000, s = new Solver({ xf: uniform(R, 40), zf: uniform(1000, 10), dt: 1, ns: 6, g: 0, geom: 'cyl', K: 50, swirl: true, wallOmega: om, bc: { bottom: 'noslip', top: 'noslip', right: 'noslip' } });
  balancedRotation(s, om);
  for (let i = 0; i < 1000; i++) s.step();
  const f = s.field('v'); let e = 0; for (let k = 0; k < 10; k++) for (let i = 0; i < 40; i++) e = Math.max(e, Math.abs(f[k * 40 + i] - om * s.xc[i + 3]));
  return { err: e / (om * R), uw: Math.max(...mm(s.u).map(Math.abs), ...mm(s.w).map(Math.abs)) / (om * R) };
}

/** 강체 회전과 평형인 기압으로 초기화 (등온위: 압축성 평형식 c_p θ dπ/dr = ω² r) */
export function balancedRotation(s, om, r0 = 0) {
  const { cp, Rd, p0 } = CONST, R = s.xf[s.nx];
  s.setSwirl(r => om * r, r => { const pi = 1 + om * om * (r * r - (r0 || R * R / 2)) / (2 * cp * 300); return p0 * (Math.pow(pi, cp / Rd) - 1); });
}

/** 선형 Ekman 층: 바닥만 조금 느리게 돈다 */
export function ekman() {
  const om = 0.01, eps = 0.02, nu = 25, d = Math.sqrt(nu / om), R = 3000, Hz = 600, nz = 60;
  const s = new Solver({ xf: uniform(R, 30), zf: uniform(Hz, nz), dt: 0.8, ns: 6, g: 0, geom: 'cyl', K: nu, swirl: true, wallOmega: om * (1 - eps), bc: { bottom: 'noslip' } });
  balancedRotation(s, om);
  for (let i = 0; i < Math.round(8 / om / 0.8); i++) s.step(); // 약 1.3 회전
  const i = 10, r = s.xc[i + 3], V = eps * om * r, v = s.field('v'), u = s.field('u');
  // 내부는 스핀다운으로 조금 느려지므로 층 위의 값을 바깥 흐름으로 쓴다
  const ref = v[(nz / 2) * s.nx + i] - om * (1 - eps) * r; let ev = 0, eu = 0; const prof = [];
  for (let k = 0; k < 25; k++) { const x = s.zc1[k + 3] / d, ve = ref * (1 - Math.exp(-x) * Math.cos(x)), ue = -ref * Math.exp(-x) * Math.sin(x); const vn = v[k * s.nx + i] - om * (1 - eps) * r, un = u[k * s.nx + i]; ev = Math.max(ev, Math.abs(vn - ve)); eu = Math.max(eu, Math.abs(un - ue)); prof.push([s.zc1[k + 3], vn, ve, un, ue]); }
  return { errV: ev / ref, errU: eu / ref, ref: ref / V, vOut: ref, prof };
}

/** 정지 대기와 총량 보존 (닫힌 영역, 마찰 없음) */
export function closedConservation(geom = 'slab', terrain = null) {
  const s = new Solver({ xf: uniform(12800, 64), zf: uniform(6400, 32), dt: 1.5, ns: 4, geom, swirl: geom === 'cyl', K: 75, terrain });
  s.setTheta((x, z) => { const L = Math.hypot((x - (geom === 'cyl' ? 0 : 6400)) / 2500, (z - 3000) / 1500); return L < 1 ? -5 * (1 + Math.cos(Math.PI * L)) : 0; });
  if (geom === 'cyl') s.setSwirl(r => 0.002 * r);
  const a = s.totals(); let mmax = 0; for (let k = 0; k < 32; k++) for (let i = 0; i < 64; i++) mmax = Math.max(mmax, s.m[s.id(i, k)]);
  for (let i = 0; i < 400; i++) s.step();
  const b = s.totals(); let m1 = 0; for (let k = 0; k < 32; k++) for (let i = 0; i < 64; i++) m1 = Math.max(m1, s.m[s.id(i, k)]);
  let sym = 0; if (geom === 'slab' && !terrain) for (let k = 0; k < 32; k++) for (let i = 0; i < 32; i++) sym = Math.max(sym, Math.abs(s.th[s.id(i, k)] - s.th[s.id(63 - i, k)]));
  return { mass: Math.abs(b.mass / a.mass - 1), theta: Math.abs(b.theta / a.theta - 1), ang: a.ang ? Math.abs(b.ang / a.ang - 1) : 0, over: m1 / mmax - 1, sym, ke: b.ke, s };
}

/** 안정층, 지형 위 정지 대기 */
export function restState(terrain) {
  const s = new Solver({ xf: uniform(20000, 40), zf: uniform(8000, 32), dt: 2, ns: 4, terrain, theta0: z => 300 * Math.exp(1e-4 * z / 9.81) });
  for (let i = 0; i < 300; i++) s.step();
  return Math.max(...mm(s.u).map(Math.abs), ...mm(s.w).map(Math.abs));
}

/** Fiedler 실험통: 토네이도 탭과 같은 설정 함수를 쓴다 (Rotunno 2013, 식 1-5). 출력은 무차원, 최대·최소는 r ≤ 0.5h 안에서 잰다.
 *  f94: Fiedler (1994)의 부력(식 12)과 경계조건(위와 옆은 자유활강) */
export function fiedler(opt, tUnits = 60, avg = 10, log = null) {
  // rot: Rotunno (2013) 총설의 부력(식 5)과 점착 윗면. 벽의 세부와 ν₁은 원문에 없어 추정이다
  const { Om, W = 34, Re = 1e4, noslip = true, rot = false } = opt, h = 10000, cfg = config({ Om, W, Re, noslip }, opt.grid || GRID);
  if (rot) { cfg.force = (r, z) => { const q = Math.hypot(r, z - h / 2) / h; return q <= 0.5 ? W * W / h * 0.5 * (1 + Math.cos(2 * Math.PI * q)) : 0; }; cfg.bc = { ...cfg.bc, top: 'noslip' }; }
  const s = new Solver(cfg), om = cfg.wallOmega; spinUp(s, om);
  const rho = s.rhob[s.id(0, 5)], U = h / W, nT = Math.round(tUnits * U / cfg.dt), n0 = nT - Math.round(avg * U / cfg.dt), hist = [], wax = new Float64Array(s.nz); let acc = null, na = 0, cfl = 0;
  const diag = () => {
    const u = s.field('u'), w = s.field('w'), v = s.field('v'), p = s.field('p'), phi = c => (p[c] / rho - 0.5 * (om * s.xc[c % s.nx + 3]) ** 2) / W / W; let vm = 0, zv = 0, rv = 0, wm = [9, -9], um = [9, -9], ph = [9, -9];
    for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = k * s.nx + i, r = s.xc[i + 3]; if (r > 0.5 * h) break;
      const a = (v[c] - om * r) / W; if (a > vm) { vm = a; zv = s.zc1[k + 3] / h; rv = r / h; }
      const f = phi(c); ph = [Math.min(ph[0], f), Math.max(ph[1], f)];
      wm = [Math.min(wm[0], w[c] / W), Math.max(wm[1], w[c] / W)]; um = [Math.min(um[0], u[c] / W), Math.max(um[1], u[c] / W)]; }
    let kw = 0; while (s.zc1[kw + 3] < 0.5 * h) kw++; const low = ph[0] - phi(kw * s.nx + s.nx - 1); // 바깥벽 가운데 높이를 0으로 둔 기압 최소
    const wa = z => { let k = 0; while (s.zc1[k + 3] < z * h) k++; return w[k * s.nx] / W; };
    return [vm, wm[1], ph[1] - ph[0], um[0], wm[0], um[1], zv, rv, wa(0.05), wa(0.2), wa(0.6), wa(0.8), low];
  };
  for (let i = 1; i <= nT; i++) {
    s.step();
    if (i % Math.round(0.5 * U / cfg.dt) === 0) { const d = diag(), q = s.health(); cfl = Math.max(cfl, q.cfl); if (!q.ok) throw new Error('발산 t=' + i * cfg.dt / U); hist.push([i * cfg.dt / U, ...d]); if (log) log(hist.at(-1)); if (i > n0) { na++; acc = acc ? acc.map((x, j) => x + d[j]) : d; const w = s.field('w'); for (let k = 0; k < s.nz; k++) wax[k] += w[k * s.nx]; } }
  }
  const [vmax, wmax, dphi, umin, wmin, umax, zv, rv, w05, w20, w60, w80, pmin] = acc.map(x => x / na);
  // 시간 평균한 중심축 w가 상승에서 하강으로 처음 바뀌는 높이, 그리고 순간 최댓값의 범위
  let zb = null; for (let k = 1; k < s.nz; k++) if (wax[k - 1] > 0 && wax[k] <= 0) { zb = (s.zc1[k + 2] + (s.zc1[k + 3] - s.zc1[k + 2]) * wax[k - 1] / (wax[k - 1] - wax[k])) / h; break; }
  const last = hist.slice(-na), rng = j => [Math.min(...last.map(q => q[j])), Math.max(...last.map(q => q[j]))];
  return { zb, vr: rng(1), wr: rng(2), pr: rng(3), vmax, wmax, dphi, umin, wmin, umax, zv, rv, w05, w20, w60, w80, pmin, cfl, hist, s };
}
export const unstableSetup = () => new Solver({ xf: uniform(1000, 20), zf: uniform(1000, 10), dt: 1, ns: 4 });
