// 토네이도 실험통의 긴 벤치마크. 기준은 docs/specs/06-tornado.md. verify/fiedler_run.mjs가 쓴다
import { Solver } from '../web/core/solver.js';
import { config, spinUp, GRID } from '../web/sims/tornado/physics.js';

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
