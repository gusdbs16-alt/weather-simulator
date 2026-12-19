// 슈퍼셀(명세 11) 시험 사례. 빠른 시험(supercell.test.mjs)과 검증 표(verify/supercell.mjs)가 함께 쓴다.
// 웹과 같은 WGSL 코드를 Node의 WebGPU(Dawn)로 돌린다.
import { create, globals } from 'webgpu';
import { Storm, device } from '../web/sims/supercell/gpu.js';
import { setup, initial, bubble, center, diagnose } from '../web/sims/supercell/physics.js';
import { MoistSolver } from '../web/core/moist.js';
import { uniform } from '../web/core/solver.js';
import { sounding, interp } from '../web/sims/convective-cell/physics.js';
Object.assign(globalThis, globals);
let gpu = create([]), dev, failed = null; // gpu를 잡아 두지 않으면 Dawn이 장치를 거둬 간다
/** 어댑터를 얻을 때까지 몇 번 다시 시도한다. 서버의 NVIDIA 드라이버는 앞 프로세스가 GPU를 놓는 동안 Vulkan 인스턴스를 만들지 못할 때가 있다 */
async function retry(f) { for (let i = 0; ; i++) { const r = await f(gpu); if (r || i === 4) return r; await new Promise(ok => setTimeout(ok, 2000)); gpu = create([]); } }
export async function open() {
  if (!dev) { dev = await retry(device); if (!dev) throw new Error('WebGPU 어댑터가 없습니다'); dev.onuncapturederror = e => { failed = e.error.message; console.error('WebGPU 오류:', failed); }; }
  return dev;
}
export const adapter = async () => { const a = await retry(g => g.requestAdapter({ powerPreference: 'high-performance' })); if (!a) throw new Error('WebGPU 어댑터가 없습니다'); return `${a.info.vendor} ${a.info.description || a.info.architecture}`.trim(); };
/** 장치를 닫는다 (서버의 NVIDIA 드라이버는 닫지 않고 끝내면 종료할 때 가끔 SIGSEGV로 죽는다) */
export async function close() { if (dev) { await dev.queue.onSubmittedWorkDone(); dev.destroy(); dev = undefined; await new Promise(ok => setTimeout(ok, 100)); } }
const check = async () => { await dev.queue.onSubmittedWorkDone(); if (failed) throw new Error('WebGPU 오류: ' + failed); };
export async function storm(g) { const s = new Storm(await open(), g); await check(); return s; }

/** 배정밀도 2차원 솔버 (명세 12의 주기 경계). 같은 사운딩·바람·기포·물리 */
export function solver2d(p, L = 192e3, n = 192, turb = true) {
  const snd = sounding((p.q0 ?? 14) / 1000), th = interp(snd, 'th'), h = setup(p, { nx: 4, ny: 4 }).hodo;
  const s = new MoistSolver({ geom: 'slab', xf: uniform(L, n).map(x => x - L / 2), zf: uniform(20e3, 40), dt: 6, ns: 6, periodic: true, theta0: th, qv0: interp(snd, 'qv'),
    u0: z => h.u(z) - h.cx, water: ['v', 'c', 'r'], micro: 'kessler', turb: turb ? { kind: 'smag', Pr: 1 / 3, form: 'cm1' } : undefined, damp: { zd: 15e3, alpha: 1 / 300 } });
  s.setMoist((x, z) => ({ th: th(z) + bubble(Math.abs(x), z) }));
  return s;
}

/**
 * S1: y로 균일한 기포 (axis 'x') 또는 x로 균일하게 돌린 경우 (axis 'y'), U_s = 30 m/s, T초.
 * 모든 셀(면)의 w 차이 / 최대 w, θ_m′ 차이 / 최대 |θ_m′|
 */
export async function twoD(T = 1800, axis = 'x', m = 4, turb = false) {
  const p = { Us: 30, shape: 'straight' }, along = axis === 'x', g = setup(p, along ? { nx: 192, ny: m } : { nx: m, ny: 192 }); if (!turb) g.cs = 0;
  if (!along) { [g.base.u0, g.base.v0] = [g.base.v0, g.base.u0]; } // 바람을 y 방향으로
  const s3 = await storm(g); s3.load(initial(g, (x, y, z) => bubble(Math.abs(along ? x : y), z)));
  const s2 = solver2d(p, 192e3, 192, turb), n = Math.round(T / 6);
  for (let i = 0; i < n; i += 50) { s3.step(Math.min(50, n - i)); for (let q = 0; q < Math.min(50, n - i); q++) s2.step(); await check(); }
  const [tm, , , , w] = await s3.read('P', [0, 1, 2, 3, 4]); await check();
  const { NH } = s3, nx = g.nx; let dw = 0, wm = 0, dt = 0, tmx = 0, spread = 0;
  for (let k = 0; k <= 40; k++) for (let a = 0; a < 192; a++) for (let b = 0; b < m; b++) {
    const c = along ? a + nx * b + NH * k : b + nx * a + NH * k, c2 = s2.id(a, k);
    if (k > 0 && k < 40) { const W = s2.w[c2]; dw = Math.max(dw, Math.abs(w[c] - W)); wm = Math.max(wm, Math.abs(W)); if (b) spread = Math.max(spread, Math.abs(w[c] - w[c - (along ? nx * b : b)])); }
    if (k < 40) { const t = s2.th[c2]; dt = Math.max(dt, Math.abs(tm[c] - t)); tmx = Math.max(tmx, Math.abs(t)); }
  }
  s3.destroy();
  return { w: dw / wm, th: dt / tmx, wmax: wm, thmax: tmx, spread };
}

/** 2차원 솔버(배정밀도)의 상태를 3차원 모델에 옮긴다 (y로 균일, axis 'y'면 x로 균일하게 돌려서) */
export function from2d(s2, g, axis = 'x') {
  const { nx, ny, nz } = g, NH = nx * ny, NF = NH * (nz + 1), o = new Float32Array(8 * NF), b = g.base, along = axis === 'x', m = along ? ny : nx;
  for (let k = 0; k <= nz; k++) for (let a = 0; a < 192; a++) {
    const c2 = s2.id(a, k), V = s2.vol[c2] ?? s2.vol[s2.id(a, nz - 1)];
    for (let q = 0; q < m; q++) {
      const c = along ? a + nx * q + NH * k : q + nx * a + NH * k;
      if (k < nz) {
        o[c] = s2.R[c2] / V - b.rho[k]; o[NF + c] = s2.T[c2] / V - b.rho[k] * b.thm[k];
        o[(along ? 2 : 3) * NF + c] = s2.U[c2] / V;
        for (let w = 0; w < 3; w++) o[(5 + w) * NF + c] = s2.Q[w][c2] / V;
      }
      if (k > 0 && k < nz) o[4 * NF + c] = s2.W[c2] / V;
    }
  }
  return o;
}

/**
 * S1 (나): 2차원 해를 T초까지 진행한 상태에서 두 모델을 한 스텝 진행해 변화량을 비교한다 (구름과 난류가 활발한 시기).
 * w, θ_m′, q_c의 변화량 차이 / 2차원 변화량의 최댓값, 그리고 K > 0인 셀 수
 */
export async function oneStep(T = 1800, axis = 'x', m = 4, steps = 1) {
  const p = { Us: 30, shape: 'straight' }, along = axis === 'x', g = setup(p, along ? { nx: 192, ny: m } : { nx: m, ny: 192 });
  if (!along) { [g.base.u0, g.base.v0] = [g.base.v0, g.base.u0]; }
  // 출발 상태: 난류 없이 T초 진행한 2차원 해 (대류와 구름이 활발). 그다음 두 모델 모두 난류를 켜고 진행한다
  const s0 = solver2d(p, 192e3, 192, false); for (let i = 0; i < Math.round(T / 6); i++) s0.step();
  const s2 = solver2d(p); for (const k of ['R', 'T', 'U', 'W']) s2[k].set(s0[k]); for (let w = 0; w < 3; w++) s2.Q[w].set(s0.Q[w]); s2.rainTotal = s0.rainTotal; s2._prim();
  const s3 = await storm(g); s3.load(from2d(s2, g, axis));
  const [t0, w0, c0] = await s3.read('P', [0, 4, 6]).then(a => a.map(x => Float64Array.from(x)));
  const b2 = { th: Float64Array.from(s2.th), w: Float64Array.from(s2.w) }; s2._qprim(); const q0 = Float64Array.from(s2.qx[s2.ic]);
  s3.step(steps); for (let i = 0; i < steps; i++) s2.step(); s2._qprim();
  const [t1, w1, c1] = await s3.read('P', [0, 4, 6]), [K] = await s3.read('T', [7]); await check();
  const { NH } = s3, nx = g.nx, e = { w: 0, th: 0, qc: 0 }, mx = { w: 0, th: 0, qc: 0 }; let nk = 0;
  for (let k = 0; k < 40; k++) for (let a = 0; a < 192; a++) {
    const c = along ? a + NH * k : nx * a + NH * k, c2 = s2.id(a, k);
    const d = { th: [t1[c] - t0[c], s2.th[c2] - b2.th[c2]], qc: [c1[c] - c0[c], s2.qx[s2.ic][c2] - q0[c2]] };
    if (k > 0) d.w = [w1[c] - w0[c], s2.w[c2] - b2.w[c2]];
    for (const [key, [x, y]] of Object.entries(d)) { e[key] = Math.max(e[key], Math.abs(x - y)); mx[key] = Math.max(mx[key], Math.abs(y)); }
    if (K[c] > 0) nk++;
  }
  s3.destroy();
  return { w: e.w / mx.w, th: e.th / mx.th, qc: e.qc / mx.qc, nK: nk, dwmax: mx.w, wmax: Math.max(...Array.from(b2.w).map(Math.abs)) };
}

/** S2: 기포 없음, T초. 최대 |w|, |u − ū|, |v − v̄| [m/s]와 최대 K [m²/s] */
export async function rest(shape = 'straight', Us = 40, T = 3600, size = 32) {
  const g = setup({ Us, shape }, { nx: size, ny: size }), s = await storm(g); s.load(initial(g, () => 0));
  for (let i = 0; i < Math.round(T / 6); i += 100) s.step(Math.min(100, Math.round(T / 6) - i));
  const [u, v, w] = await s.read('P', [2, 3, 4]), [K] = await s.read('T', [7]); await check();
  const { NH } = s; let a = 0, b = 0, c = 0, km = 0;
  for (let k = 0; k < g.nz; k++) for (let q = 0; q < NH; q++) { const o = q + NH * k; a = Math.max(a, Math.abs(w[o])); b = Math.max(b, Math.abs(u[o] - g.base.u0[k])); c = Math.max(c, Math.abs(v[o] - g.base.v0[k])); km = Math.max(km, K[o]); }
  s.destroy(); return { w: a, u: b, v: c, K: km };
}

/**
 * S11: z와 무관한 수평 정현파 장 (w = 0, 파장 48Δx)에서 경향을 한 번 구해 해석값과 비교. 셀(면)마다 차이 / 해석값 최댓값
 * (가) 운동량 이류, (나) D² (두 장), (다) 수평 응력 발산 (K = K₀(1 + 0.5 sin kx))
 */
export async function analytic(n = 96, lam = 48) {
  const g = setup({ Us: 0 }, { nx: n, ny: n }), s = await storm(g), { NH, NF } = s, nz = g.nz, d = g.dx, k = 2 * Math.PI / (lam * d), A = 10, K0 = 50;
  const xc = center(n, d), xf = xc.map(x => x - d / 2), { sin, cos } = Math;
  const put = (uf, vf) => { // 상태: ρ′ = 0, Θ′ = 0, U = ρ̄u, V = ρ̄v, W = 0, Q_v = ρ̄q̄_v
    const o = new Float32Array(8 * NF);
    for (let z = 0; z < nz; z++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = i + n * (j + n * z), r = g.base.rho[z]; o[2 * NF + c] = r * uf(xf[i], xc[j]); o[3 * NF + c] = r * vf(xc[i], xf[j]); o[5 * NF + c] = r * g.base.qv[z]; }
    s.load(o);
  };
  const err = (got, want, z0 = 0) => { let e = 0, m = 0; for (let z = z0; z < nz; z++) for (let q = 0; q < NH; q++) { const a = want(q % n, (q / n) | 0, z); e = Math.max(e, Math.abs(got[q + NH * z] - a)); m = Math.max(m, Math.abs(a)); } return e / m; };
  // (가) u = A cos kx cos ky, v = A sin kx sin ky + A cos kx
  const u = (x, y) => A * cos(k * x) * cos(k * y), v = (x, y) => A * sin(k * x) * sin(k * y) + A * cos(k * x);
  const ux = (x, y) => -A * k * sin(k * x) * cos(k * y), uy = (x, y) => -A * k * cos(k * x) * sin(k * y);
  const vx = (x, y) => A * k * cos(k * x) * sin(k * y) - A * k * sin(k * x), vy = (x, y) => A * k * sin(k * x) * cos(k * y);
  put(u, v); s.pass(r => r('slow')); let [FU, FV] = await s.read('F', [2, 3]); await check();
  const adv = Math.max(
    err(FU, (i, j, z) => { const x = xf[i], y = xc[j]; return -g.base.rho[z] * (2 * u(x, y) * ux(x, y) + u(x, y) * vy(x, y) + v(x, y) * uy(x, y)); }),
    err(FV, (i, j, z) => { const x = xc[i], y = xf[j]; return -g.base.rho[z] * (ux(x, y) * v(x, y) + u(x, y) * vx(x, y) + 2 * v(x, y) * vy(x, y)); }));
  // (나) D² = S₁₂² (w면. 맨 아래 면은 K = 0이라 구하지 않는다)
  const d2 = [];
  for (const sg of [-1, 1]) {
    put((x, y) => sg * A * sin(k * y), (x, y) => A * sin(k * x)); s.pass(r => r('turbK')); const [D2] = await s.read('M', [3]); await check();
    d2.push(err(D2, (i, j) => (A * k * (sg * cos(k * xc[j]) + cos(k * xc[i]))) ** 2, 1));
  }
  // (다) 응력 발산: K = K₀(1 + 0.5 sin kx) (w면 모두)
  put(u, v); const Kf = new Float32Array(NF); for (let z = 0; z <= nz; z++) for (let q = 0; q < NH; q++) Kf[q + NH * z] = K0 * (1 + 0.5 * sin(k * xc[q % n]));
  s.write('T', 7, Kf); s.pass(r => r('turbT')); const [tU, tV] = await s.read('T', [0, 1]); await check();
  const Kx = x => K0 * (1 + 0.5 * sin(k * x)), Kp = x => 0.5 * K0 * k * cos(k * x);
  const uxx = (x, y) => -A * k * k * cos(k * x) * cos(k * y), uyy = uxx, uxy = (x, y) => A * k * k * sin(k * x) * sin(k * y);
  const vxy = (x, y) => A * k * k * cos(k * x) * cos(k * y), vxx = (x, y) => -A * k * k * sin(k * x) * sin(k * y) - A * k * k * cos(k * x), vyy = (x, y) => -A * k * k * sin(k * x) * sin(k * y);
  const str = Math.max(
    err(tU, (i, j, z) => { const x = xf[i], y = xc[j]; return g.base.rho[z] * (2 * Kp(x) * ux(x, y) + 2 * Kx(x) * uxx(x, y) + Kx(x) * (uyy(x, y) + vxy(x, y))); }),
    err(tV, (i, j, z) => { const x = xc[i], y = xf[j]; return g.base.rho[z] * (Kp(x) * (uy(x, y) + vx(x, y)) + Kx(x) * (uxy(x, y) + vxx(x, y)) + 2 * Kx(x) * vyy(x, y)); }));
  s.destroy();
  return { adv, d2: Math.max(...d2), d2s: d2, str };
}

export { diagnose, setup, initial };

/**
 * 2시간(T초) 계산 하나. p: { Us, shape, q0 }. opt: { T, damp (흡수층, 기본 true), still (기포 없음) }.
 * 5분마다 명세 11의 진단, 처음과 끝의 총량(질량, 물, 수평 운동량), 60분의 대칭 오차, 계산 상태를 돌려준다
 */
export async function simulate(p, { T = 7200, damp = true, still = false } = {}) {
  const g = setup(p); if (!damp) { g.base.alc = g.base.alc.map(() => 0); g.base.alw = g.base.alw.map(() => 0); }
  const s = await storm(g); s.load(initial(g, still ? () => 0 : undefined)); const { NH, NF } = s, nz = g.nz, vol = g.dx * g.dy * g.dz, area = g.dx * g.dy;
  const totals = async () => {
    const S = await s.read('S', [0, 2, 3, 5, 6, 7]); let mass = 0, water = 0, U = 0, V = 0, mag = 0, neg = 0;
    for (let k = 0; k < nz; k++) for (let q = 0; q < NH; q++) {
      const c = q + NH * k; mass += S[0][c] + g.base.rho[k]; water += S[3][c] + S[4][c] + S[5][c]; U += S[1][c]; V += S[2][c]; mag += Math.hypot(S[1][c], S[2][c]);
      if (S[3][c] < 0 || S[4][c] < 0 || S[5][c] < 0) neg++;
    }
    const d = await s.diag(false); let rain = 0, made = 0; for (let q = 0; q < NH; q++) { rain += d.rain[q]; made += d.made[q]; }
    return { mass: mass * vol, water: water * vol, rain: rain * area, made: made * area, U: U * vol, V: V * vol, mag: mag * vol, neg };
  };
  const t0 = await totals(), series = [], straight = (p.shape || 'straight') === 'straight'; let kdiff = 0, sym = null, ok = true;
  const look = async () => {
    const P = await s.read('P', [0, 1, 2, 3, 4, 5, 6, 7]), d = await s.diag(false); kdiff = Math.max(kdiff, d.kdiff); s.dev.queue.writeBuffer(s.b.D, 0, new Uint32Array([0]));
    for (const v of P[4]) if (!Number.isFinite(v)) { ok = false; break; }
    const r = diagnose(g, P, d.rain, straight); r.t = s.t; series.push(r);
    if (s.t === 3600 && straight) { // 대칭: w(x, y)와 w(x, −y) (셀 중심)
      const w = P[4], { nx, ny } = g; let e = 0, m = 0;
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const a = i + nx * j + NH * k, b = i + nx * (ny - 1 - j) + NH * k, wa = 0.5 * (w[a] + w[a + NH]), wb = 0.5 * (w[b] + w[b + NH]);
        e = Math.max(e, Math.abs(wa - wb)); m = Math.max(m, Math.abs(wa));
      }
      sym = e / m;
    }
  };
  await look();
  for (let n = 0; n < Math.round(T / 300) && ok; n++) { s.step(50); await look(); if (kdiff > 1) { ok = false; break; } }
  const t1 = await totals(); await check(); s.destroy();
  return {
    series, sym, ok, kdiff, made: t1.made, neg: t1.neg,
    mass: Math.abs(t1.mass - t0.mass) / t0.mass, water: Math.abs(t1.water + t1.rain - t0.water) / t0.water,
    momU: Math.abs(t1.U - t0.U) / t0.mag, momV: Math.abs(t1.V - t0.V) / t0.mag,
  };
}

