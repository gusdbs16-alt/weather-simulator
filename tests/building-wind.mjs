// 빌딩풍(명세 22) 시험 사례. 빠른 시험(building-wind.test.mjs)과 검증 표(verify/building-wind.mjs)가 함께 쓴다.
// 웹과 같은 WGSL 코드를 Node의 WebGPU(Dawn)로 돌린다.
import fs from 'node:fs';
import { create, globals } from 'webgpu';
import { Flow, device, advance } from '../web/sims/building-wind/gpu.js';
import * as P from '../web/sims/building-wind/physics.js';
Object.assign(globalThis, globals);
let gpu = create([]), dev, failed = null;
async function retry(f) { for (let i = 0; ; i++) { const r = await f(gpu); if (r || i === 4) return r; await new Promise(ok => setTimeout(ok, 2000)); gpu = create([]); } }
export async function open() {
  if (!dev) { dev = await retry(device); if (!dev) throw new Error('WebGPU 어댑터가 없습니다'); dev.onuncapturederror = e => { failed = e.error.message; console.error('WebGPU 오류:', failed); }; }
  return dev;
}
export async function close() { if (dev) { await dev.queue.onSubmittedWorkDone(); dev.destroy(); dev = undefined; await new Promise(ok => setTimeout(ok, 100)); } }
export const adapter = async () => { const a = await retry(g => g.requestAdapter({ powerPreference: 'high-performance' })); if (!a) throw new Error('WebGPU 어댑터가 없습니다'); return `${a.info.vendor} ${a.info.description || a.info.architecture}`.trim(); };
export const check = async () => { await dev.queue.onSubmittedWorkDone(); if (failed) throw new Error('WebGPU 오류: ' + failed); };
export async function flow(s, opt) { const f = new Flow(await open(), s, opt); await check(); return f; }
const fill = (n, v) => Array(n).fill(v);

const geo = (n, r, cap, d0 = 4) => { const a = []; let d = d0; for (let i = 0; i < n; i++) { d = Math.min(d * r, cap); a.push(d); } return a; };
/** B1b의 늘인 격자: 비 1.08로 4 m에서 8 m까지 늘었다 줄어드는 주기 격자, 본 영역 아래 11칸의 간격 꼴을 양 끝에 둔 z 격자 */
export const STRETCH = { ratio: [...fill(8, 4), ...geo(9, 1.08, 8), ...fill(14, 8), ...geo(9, 1.08, 8).reverse(), ...fill(8, 4)],
  low: (() => { const b = [1, 1, 1, 1.1, 1.3, 1.5, 1.8, 2.2, 2.6, 3.0, 3.5]; return [...b, ...fill(54, 4), ...b.slice().reverse()]; })() };

/**
 * B1: 테일러–그린 소용돌이 u_a = U₀ sin(k_a x_a) cos(k_b x_b), u_b = −U₀ (k_a/k_b) cos(k_a x_a) sin(k_b x_b), 감쇠 exp[−ν(k_a² + k_b²)t].
 * plane: 'xy' | 'yz' | 'zx', n: 한 변의 칸 수 (균일 격자, 한 변 256 m), da·db: 두 방향의 격자 간격 배열 (늘인 격자, B1b), dtf: 시간 간격의 배수.
 * 반환: 운동에너지가 1/e일 때 max|u − 정확해| / 정확해의 최대 속도
 */
export async function taylorGreen(plane = 'xy', n = 64, da = null, db = null, dtf = 1, nit = 2) {
  const uni = fill(n, 256 / n), thin = fill(8, 4), a = 'xyz'.indexOf(plane[0]), b = 'xyz'.indexOf(plane[1]);
  const d = [thin, thin, thin]; d[a] = da ?? uni; d[b] = db ?? uni;
  const sum = x => x.reduce((p, q) => p + q, 0), ka = 2 * Math.PI / sum(d[a]), kb = 2 * Math.PI / sum(d[b]), U0 = 1, nu = U0 / (100 * (2 * Math.PI / 256));
  const dt = dtf * 64 / n, T = 1 / (2 * nu * (ka * ka + kb * kb)), steps = Math.round(T / dt);
  const s = P.setup({ dx: d[0], dy: d[1], dz: d[2] }, { perx: true, wall: 0, cs: 0 }), f = await flow(s, { dt, nu, les: false, nit });
  const { N, nx, ny, nz } = s, cen = [s.xc, s.yc, s.zc], fac = [s.xf, s.yf, s.zf], vel = [0, 1, 2].map(() => new Float32Array(N));
  const exact = (q, i, j, m) => { // 성분 q (a 또는 b), 셀 (i, j, m)의 낮은 쪽 면
    const id = [i, j, m], xa = q === a ? fac[a][id[a]] : cen[a][id[a]], xb = q === b ? fac[b][id[b]] : cen[b][id[b]];
    return q === a ? U0 * Math.sin(ka * xa) * Math.cos(kb * xb) : -U0 * ka / kb * Math.cos(ka * xa) * Math.sin(kb * xb);
  };
  for (let m = 0; m < nz; m++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = i + nx * (j + ny * m); vel[a][c] = exact(a, i, j, m); vel[b][c] = exact(b, i, j, m); }
  f.load(...vel);
  for (let i = 0; i < steps; i += 50) { f.step(Math.min(50, steps - i)); await check(); }
  const out = await f.velocity(), dec = Math.exp(-nu * (ka * ka + kb * kb) * steps * dt), dg = await f.diag(), vmax = dec * U0 * Math.max(1, ka / kb); let err = 0, third = 0;
  for (let m = 0; m < nz; m++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * (j + ny * m);
    for (const q of [a, b]) err = Math.max(err, Math.abs(out[q][c] - dec * exact(q, i, j, m)));
    third = Math.max(third, Math.abs(out[3 - a - b][c]));
  }
  f.destroy();
  return { err: err / vmax, third: third / vmax, div: dg.div, cfl: dg.cfl, diff: dg.diff, steps };
}

/**
 * B3: 두 점착 벽 사이의 층류 채널 (폭 64 m). normal: 'y' (막힌 셀 두 층씩, 지면은 미끄럼) | 'z' (아래는 지면, 위는 막힌 셀 두 층).
 * dn: 폭 방향의 격자 간격 (합 64 m). 반환: max|u − 푸아죄유 해| / 중심 속도, 두 벽의 응력 [m² s⁻²], f h
 */
export async function poiseuille(normal = 'y', dn = fill(16, 4)) {
  const h = 64, nu = 5, uc = 1, fx = 8 * nu * uc / (h * h), dt = 0.25 * (Math.min(...dn) / 4) ** 2 * (Math.min(...dn) < 4 ? 2 : 1), steps = Math.round(1200 / dt), m = dn.length;
  const wallc = [dn[0], dn[0]], g = normal === 'y' ? { dx: fill(8, 4), dy: [...wallc, ...dn, ...wallc], dz: fill(8, 4) } : { dx: fill(8, 4), dy: fill(8, 4), dz: [...dn, ...wallc, ...fill(6 - (m % 2 ? 1 : 0), dn[0])] };
  const solid = normal === 'y' ? (i, j) => j < 2 || j >= m + 2 : (i, j, k) => k >= m;
  const s = P.setup(g, { perx: true, wall: 1, cs: 0, solid }), f = await flow(s, { dt, nu, les: false, fx, gwall: normal === 'y' ? 0 : 1, nit: 2 });
  f.load(new Float32Array(s.N), new Float32Array(s.N), new Float32Array(s.N));
  for (let i = 0; i < steps; i += 200) { f.step(Math.min(200, steps - i)); await check(); }
  const [u] = await f.velocity(), dg = await f.diag(), { nx, ny } = s; let err = 0; const prof = [];
  for (let q = 0; q < m; q++) {
    const c = normal === 'y' ? 3 + nx * ((q + 2) + ny * 3) : 3 + nx * (3 + ny * q), y = normal === 'y' ? s.yc[q + 2] - s.yf[2] : s.zc[q];
    prof.push(u[c]); err = Math.max(err, Math.abs(u[c] - fx * y * (h - y) / (2 * nu)));
  }
  f.destroy();
  return { err: err / uc, lo: nu * prof[0] / (dn[0] / 2), hi: nu * prof[m - 1] / (dn[m - 1] / 2), fh: fx * h, cfl: dg.cfl, diff: dg.diff, div: dg.div };
}
/** 난수 (시험용, 씨앗 고정) */
export function rng(seed = 1) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/**
 * B2b: 압력 풀이의 수렴. s: setup()의 결과, kind: 'smooth' (cos(πx/L_x)) | 'random' | { init: [u, v, w], uc } (이 상태에서 RK 첫 단계의 예측까지 계산해 얻은 운용 중의 우변).
 * 시험용 우변은 부피 적분 꼴이고 유체 셀 합이 0이다.
 * 반환: 되풀이마다의 잔차 2-노름(켤레기울기법이 갱신해 가는 잔차), 5~15번째 되풀이의 감소 비의 기하평균 rate,
 * 마지막 해로 배정밀도에서 다시 계산한 잔차 ‖b − Aφ‖/‖b‖ (fin)와 후방 오차 ‖b − Aφ‖/‖|A||φ|‖ (back; 단정밀도 해가 실제로 닿은 정확도)
 */
export async function pressure(s, kind = 'smooth', nmax = 15, opt = {}) {
  const op = typeof kind === 'object', f = await flow(s, { nit: 1, ...(op ? { dt: P.DT, ...force(s, 0, P.US0), uc: kind.uc } : {}), ...opt }), { N, nx, ny, nz } = s, rnd = rng(7), Lx = s.xf[nx] - s.xf[0]; let sum = 0, cnt = 0, b = new Float32Array(N);
  if (!op) for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * (j + ny * k); if (!s.mask[c]) continue;
    b[c] = s.dx[i] * s.dy[j] * s.dz[k] * (kind === 'smooth' ? Math.cos(Math.PI * (s.xc[i] - s.xf[0]) / Lx) : rnd() - 0.5); sum += b[c]; cnt++;
  }
  let vol = 0; if (!op) for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (s.mask[i + nx * (j + ny * k)]) vol += s.dx[i] * s.dy[j] * s.dz[k];
  if (!op) for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = i + nx * (j + ny * k); if (s.mask[c]) b[c] -= sum * s.dx[i] * s.dy[j] * s.dz[k] / vol; }
  if (op) f.load(...kind.init); else f.load(new Float32Array(N), new Float32Array(N), new Float32Array(N));
  const r = await f.convergence(nmax, op ? null : b); if (op) b = f.rhs0;
  const ph = await f.readBuf('A', 2 * N, N); await check(); f.destroy();
  const [cx, cy, cz] = s.levels[0].c, sh = s.levels[0].shift || 0, nb = (i, j, k) => {
    if (k < 0 || k >= nz) return -1; if (i < 0) { if (!s.perx) return -1; i += nx; j -= sh; } else if (i >= nx) { if (!s.perx) return -1; i -= nx; j += sh; }
    return i + nx * (((j % ny) + ny) % ny + ny * k);
  };
  let rr = 0, bb = 0, aa = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * (j + ny * k); if (!s.mask[c]) continue; let a = b[c], m = 0;
    const lo = [nb(i - 1, j, k), nb(i, j - 1, k), nb(i, j, k - 1)], hi = [nb(i + 1, j, k), nb(i, j + 1, k), nb(i, j, k + 1)], cc = [cx, cy, cz];
    for (let q = 0; q < 3; q++) {
      if (lo[q] >= 0) { a -= cc[q][c] * (ph[c] - ph[lo[q]]); m += cc[q][c] * (Math.abs(ph[c]) + Math.abs(ph[lo[q]])); }
      if (hi[q] >= 0) { a -= cc[q][hi[q]] * (ph[c] - ph[hi[q]]); m += cc[q][hi[q]] * (Math.abs(ph[c]) + Math.abs(ph[hi[q]])); }
    }
    rr += a * a; bb += b[c] * b[c]; aa += m * m;
  }
  return { r, rate: (r[15] / r[5]) ** 0.1, first: r[1] / r[0], fin: Math.sqrt(rr / bb), back: Math.sqrt(rr / aa) };
}

// ── 난류 경계층: 선행 영역과 본 영역 ─────────────────────────────────────────────────
const rad = d => d * Math.PI / 180, { force, fillMain, bulk, profileAt } = P;
export const driver = P.driverSetup;
export { fillMain, bulk, profileAt };
/** 수평 평균 (층마다) */
const layers = (a, s) => { const nh = s.nx * s.ny, o = new Float64Array(s.nz); for (let k = 0; k < s.nz; k++) { let m = 0; for (let q = 0; q < nh; q++) m += a[q + nh * k]; o[k] = m / nh; } return o; };
/** 초기조건: 풍향 dir의 로그 법칙 분포에 풍속의 amp배 크기의 무작위 섭동 */
export function logInit(s, dir = 0, us = P.US0, amp = 0.03, seed = 3) {
  const { nx, ny, nz, N } = s, u = new Float32Array(N), v = new Float32Array(N), w = new Float32Array(N), rnd = rng(seed), c0 = Math.cos(rad(dir)), s0 = Math.sin(rad(dir));
  for (let k = 0; k < nz; k++) { const U = P.logwind(s.zc[k], us, s.z0g); for (let q = 0; q < nx * ny; q++) { const c = q + nx * ny * k; u[c] = U * (c0 + amp * (2 * rnd() - 1)); v[c] = U * (s0 + amp * (2 * rnd() - 1)); w[c] = k > 0 ? U * amp * (2 * rnd() - 1) : 0; } }
  return [u, v, w];
}
export const readState = (file, N) => { const b = fs.readFileSync(file), a = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); if (a.length !== 3 * N) throw new Error(`${file}: 길이 ${a.length} ≠ ${3 * N}`); return [0, 1, 2].map(q => a.slice(q * N, (q + 1) * N)); };
const writeState = (file, uvw) => { const N = uvw[0].length, a = new Float32Array(3 * N); uvw.forEach((x, q) => a.set(x, q * N)); fs.writeFileSync(file, Buffer.from(a.buffer)); };
/** 쿠랑 수나 확산 수가 1을 넘으면 멈춘다 (명세의 설정 표) */
async function guard(f, worst, what, limit = 1) {
  await check(); const d = await f.diag(); for (const k of ['cfl', 'diff', 'div']) worst[k] = Math.max(worst[k] ?? 0, d[k]);
  if (!(d.cfl <= limit) || !(d.diff <= limit)) throw new Error(`${what}: t = ${f.t.toFixed(1)} s에서 쿠랑 수 ${d.cfl}, 확산 수 ${d.diff}`);
  return d;
}

/**
 * 선행 영역 (B3b, B3c). T초 적분한 상태를 state에 저장하고(from이 있으면 거기서 이어서), 이어서 avg초 동안 평균한다.
 * 반환: 층별 평균 { z, zf, U, V (m/s), res (분해된 응력 −⟨u_s w⟩, 셀 중심), sgs (아격자·벽 응력, 아랫면), su, sv, sw (표준편차) }, s는 풍향 성분,
 *       wall (평균 지면 응력 ÷ u*₀²), first (첫 칸 풍속 ÷ 로그 법칙), ymax (고도 40 m 평균 풍속의 y 방향 최대 편차 비), 감시값 worst, 단계당 시간 ms. sgs: 선행 영역의 표에 더 줄 인자 (nw: null이면 보조 응력을 끈다)
 */
export async function precursor({ dir = 0, T = 30000, avg = P.T_AVG, state = null, from = null, far = 1, us = P.US0, dt = P.DT, nit, sgs = {}, ddx, end = null, note = () => {} } = {}) {
  const g = P.mainGrid({ far }), s = driver(g, { ddx, dir, ...sgs }), { nx, ny, nz, N } = s, f = await flow(s, { dt, ...force(s, dir, us), nit }), worst = {}, c0 = Math.cos(rad(dir)), s0 = Math.sin(rad(dir));
  f.load(...(from ? readState(from, N) : logInit(s, dir, us)));
  const t0 = Date.now(), run = async (sec, stat) => {
    const n = Math.round(sec / dt);
    for (let i = 0; i < n; i += 200) { f.step(Math.min(200, n - i), stat); if ((i / 200) % 5 === 4 || i + 200 >= n) { const d = await guard(f, worst, '선행 영역'); if ((i / 200) % 50 === 49) note(`t ${f.t.toFixed(0)} s cfl ${d.cfl.toFixed(2)} diff ${d.diff.toFixed(2)} ${((Date.now() - t0) / f.n).toFixed(1)} ms/단계`); } }
  };
  await run(T, false); const ms = (Date.now() - t0) / Math.max(f.n, 1);
  if (state) writeState(state, await f.velocity());
  let out = { ms, worst, t: f.t };
  if (avg > 0) {
    f.resetStats(); await run(avg, true); const m = await f.mean(), L = k => layers(m[k], s), U = L('u'), V = L('v'), W = L('w');
    const al = (a, b) => a.map((x, k) => c0 * x + s0 * b[k]), Us = al(U, V), uw = L('uw'), vw = L('vw'), tx = L('tx'), ty = L('ty'), uu = L('uu'), vv = L('vv'), ww = L('ww');
    const res = al(uw, vw).map((x, k) => -(x - Us[k] * 0.5 * (W[k] + (W[k + 1] ?? 0)))), sgs = al(tx, ty), sd = (q, mean) => Array.from(q, (x, k) => Math.sqrt(Math.max(x - mean[k] ** 2, 0)));
    // 고도 40 m (38 m와 42 m 칸의 평균)의 시간·x 평균 풍속의 y 분포
    const ks = [...s.zc.keys()].sort((a, b) => Math.abs(s.zc[a] - 40) - Math.abs(s.zc[b] - 40)).slice(0, 2), uy = new Float64Array(ny);
    for (const k of ks) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = i + nx * (j + ny * k); uy[j] += (c0 * m.u[c] + s0 * m.v[c]) / (2 * nx); }
    const ym = uy.reduce((a, b) => a + b) / ny;
    // 고정된 x에서의 y 편차 (명세 22b): x마다 구한 최댓값과 표준편차의 x 평균. x로도 평균한 uy는 비스듬한 줄무늬를 지운다
    const yfix = [0, 0]; for (let i = 0; i < nx; i++) { const q = Array.from({ length: ny }, (_, j) => ks.reduce((a, k) => a + 0.5 * (c0 * m.u[i + nx * (j + ny * k)] + s0 * m.v[i + nx * (j + ny * k)]), 0)), qm = q.reduce((a, b) => a + b) / ny, d = q.map(x => x / qm - 1); yfix[0] += Math.max(...d.map(Math.abs)) / nx; yfix[1] += Math.sqrt(d.reduce((a, x) => a + x * x, 0) / ny) / nx; }
    out = { ...out, yfix, z: s.zc, zf: s.zf, U: [...U], V: [...V], Us: [...Us], res: [...res], sgs: [...sgs], su: sd(uu, U), sv: sd(vv, V), sw: sd(ww, W.map(() => 0)),
      wall: sgs[0] / us ** 2, first: Us[0] / P.logwind(s.zc[0], us, s.z0g), ymax: Math.max(...uy.map(x => Math.abs(x / ym - 1))), uy: [...uy] };
  }
  if (end) writeState(end, await f.velocity()); // 평균까지 마친 상태 (이어서 평균할 때)
  f.destroy(); return out;
}

/**
 * 선행 영역이 내보내는 면(본 영역의 유입)의 시간열을 파일에 쓴다 (OpenFOAM 비교의 유입, B6). 결합 계산과 같은 상태·같은 코드이므로 같은 값이다.
 * every 단계마다 한 번, u, v, w 각 NY·NZ개 (Float32). 처음(t = 0) 값도 쓴다. 반환: 표본 수
 */
export async function planes({ dir = 0, state, T = P.T_ADJ + P.T_AVG, every = 5, file, far = 1, nit, emit = 0 }) {
  const g = P.mainGrid({ far }), s = driver(g, { dir }), f = await flow(s, { dt: P.DT, ...force(s, dir, P.US0), nit, emit }), NP = s.ny * s.nz, n = Math.round(T / P.DT / every), fd = fs.openSync(file, 'w');
  const st = readState(state, s.N); f.load(...st);
  { const a = await f.face(); fs.writeSync(fd, Buffer.from(a.buffer, a.byteOffset, a.byteLength)); }
  for (let i = 0; i < n; i++) { f.step(every); const a = await f.face(); fs.writeSync(fd, Buffer.from(a.buffer, a.byteOffset, a.byteLength)); if (i % 200 === 199) await guard(f, {}, '선행 영역'); }
  fs.closeSync(fd); f.destroy(); return { n: n + 1, dt: every * P.DT };
}

/**
 * 선행 영역과 본 영역을 함께 적분한다. p: 건물 배치 ({ layout, H, W, S }, null이면 건물 없음), state: 선행 영역의 저장된 상태.
 * adj초 뒤 avg초 동안 본 영역을 평균한다. steps를 주면 그 단계만 적분한다 (every 단계마다 감시값을 잰다). scale: 속도의 배수 (B11; Δt는 1/scale배, 구동력은 scale²배). dt0: 시간 간격 (쿠랑 수가 1을 넘는 배치는 줄여서 다시 계산한다). m: 본 영역의 모든 간격을 1/m로 (B8; Δt도 1/m배, 선행 영역은 그대로 두고 같은 Δt로 적분).
 * 풍동 실험 비교(B7): up (상류의 칸 수), z0g (지면 거칠기), mix ({ z, U (측정한 평균 풍속 분포), s }: 유입 = U(z) + s × 선행 영역의 변동, 구동력 0).
 * 반환: { s (본 영역의 표), mean (시간 평균, avg > 0일 때), half (평균 시간의 앞 절반만의 평균 ⟨u⟩, 건물이 없을 때), vel (마지막 순간 속도, keep일 때), worst, ms, uc }
 */
export async function coupled({ p = null, dir = 0, state, adj = P.T_ADJ, avg = P.T_AVG, far = 1, m = 1, up = null, z0g = null, mix = null, nit, scale = 1, dt0 = P.DT, steps = null, keep = false, emit = 0, every = 100, limit = 1, ddx, nw = P.NW, note = () => {} } = {}) {
  const ex = { nw }, g = P.mainGrid({ far }), sd = driver(g, { ddx, dir, ...ex }), sm = P.setup(m > 1 || up != null ? P.mainGrid({ far, m, ...(up != null ? { up } : {}) }) : g, { boxes: p ? P.boxes(p) : [], ...(z0g != null ? { z0g } : {}), ...ex }), us = P.US0 * scale, dt = dt0 / scale / m;
  const st = readState(state, sd.N).map(a => scale === 1 ? a : a.map(x => x * scale));
  // 유입 합성(B7): 평균 풍속은 주어진 분포, 구동력 0, 처음에는 그 분포로 채운다
  const mU = mix ? Float32Array.from(sm.zc, z => profileAt(mix.z, mix.U, z, sm.z0g)) : null, uc = mix ? mU.reduce((a, x, k) => a + x * sm.dz[k], 0) / sm.zf[sm.nz] : bulk(st[0], sd);
  const drv = await flow(sd, { dt, ...force(sd, dir, us), nit, emit }), mn = await flow(sm, { dt, ...(mix ? {} : force(sm, dir, us)), nit, uc, refine: m, ...(mix ? { mix: { U: mU, s: mix.s } } : {}) }), worst = {}; let half = null;
  drv.load(...st);
  if (mix) { const u = new Float32Array(sm.N); for (let c = 0; c < sm.N; c++) { const i = c % sm.nx; if (i === 0 ? (sm.flags[c] >> 18) & 1 : (sm.flags[c] >> 19) & 1) u[c] = mU[Math.floor(c / (sm.nx * sm.ny))]; } mn.load(u, new Float32Array(sm.N), new Float32Array(sm.N)); }
  else mn.load(...fillMain(sm, sd, st, emit, m));
  const t0 = Date.now(), run = async (n, stat) => {
    for (let i = 0; i < n; i += 100) { advance(drv, mn, Math.min(100, n - i), stat); if ((i + 100) % every === 0 || i + 100 >= n) { const d = await guard(mn, worst, '본 영역', limit); await guard(drv, {}, '선행 영역', limit); if ((i + 100) % 5000 === 0) note(`t ${mn.t.toFixed(0)} s cfl ${d.cfl.toFixed(2)} diff ${d.diff.toFixed(2)} div ${d.div.toExponential(1)} ${((Date.now() - t0) / mn.n).toFixed(1)} ms/단계`); } }
  };
  if (steps != null) await run(steps, false); else { await run(Math.round(adj / dt), false); worst.div = 0; if (avg > 0) { mn.resetStats(); await run(Math.round(avg / dt / 2), true); if (!p) half = { u: (await mn.mean()).u.slice() }; await run(Math.round(avg / dt) - Math.round(avg / dt / 2), true); } }
  const out = { s: sm, sd, worst, ms: (Date.now() - t0) / Math.max(mn.n, 1), uc, t: mn.t, dt };
  if (steps == null && avg > 0) { out.mean = await mn.mean(); out.half = half; }
  if (keep) out.vel = await mn.velocity();
  drv.destroy(); mn.destroy(); return out;
}

/**
 * B5: 거울 대칭. 단독 건물, 난류 없는 로그 분포 유입(시간에 일정), steps 단계. 반환: 세 성분의 비대칭 최댓값 ÷ U_r (고도 100 m의 유입 풍속)
 */
export async function symmetry({ p = {}, steps = 300, nit, far = 1, nw = P.NW } = {}) {
  const g = P.mainGrid({ far }), s = P.mainSetup(g, { boxes: P.boxes(p), nw }), { nx, ny, nz, N } = s, init = [0, 1, 2].map(() => new Float32Array(N));
  for (let c = 0; c < N; c++) { const i = c % nx, k = Math.floor(c / (nx * ny)); if (i === 0 ? (s.flags[c] >> 18) & 1 : (s.flags[c] >> 19) & 1) init[0][c] = P.logwind(s.zc[k]); }
  let uc = 0; for (let k = 0; k < nz; k++) uc += P.logwind(s.zc[k]) * s.dz[k] / s.zf[nz];
  const f = await flow(s, { dt: P.DT, ...force(s, 0, P.US0), nit, uc }), worst = {};
  f.load(...init); for (let i = 0; i < steps; i += 100) { f.step(Math.min(100, steps - i)); await guard(f, worst, '대칭 시험'); }
  const [u, v, w] = await f.velocity(), d = [0, 0, 0]; f.destroy();
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * (j + ny * k), m = i + nx * ((ny - 1 - j) + ny * k), mv = i + nx * (((ny - j) % ny) + ny * k);
    d[0] = Math.max(d[0], Math.abs(u[c] - u[m])); d[1] = Math.max(d[1], Math.abs(v[c] + v[mv])); d[2] = Math.max(d[2], Math.abs(w[c] - w[m]));
  }
  const ur = P.logwind(100); let vmax = 0; for (let c = 0; c < N; c++) vmax = Math.max(vmax, Math.abs(v[c]));
  return { du: d[0] / ur, dv: d[1] / ur, dw: d[2] / ur, vmax: vmax / ur, worst };
}

/** B11: 기준 풍속 불변. 같은 상태의 a배와 b배에서 시작해 steps 단계 뒤 본 영역 속도를 견준다. 반환: max|(b/a)u_a − u_b| / max|u_b| */
export async function scaling({ a, b, steps, state, p = {}, nit, nw = P.NW }) {
  const ra = await coupled({ p, state, scale: a, steps, keep: true, nit, nw }), rb = await coupled({ p, state, scale: b, steps, keep: true, nit, nw }); let d = 0, m = 0;
  for (let q = 0; q < 3; q++) for (let c = 0; c < ra.vel[q].length; c++) { d = Math.max(d, Math.abs(b / a * ra.vel[q][c] - rb.vel[q][c])); m = Math.max(m, Math.abs(rb.vel[q][c])); }
  return { err: d / m, max: m };
}
/**
 * W2 (명세 22b): 보조 응력만의 가속도를 배정밀도로 따로 쓴 식과 견준다. 다른 응력은 끈다(점성 0, 미끄럼 벽).
 * kind: 'random' (무작위 속도) | 'log' (풍향 dir의 로그 분포). 반환: err (최대 차 ÷ 최댓값), mom (기둥 합의 최댓값 ÷ 크기 합의 최댓값), diss (Στ_iΔu_i가 음수인 면의 수), log (면의 응력 ÷ (g C b u*²) − 1의 최댓값), roof (건물 위 기둥의 최댓값)
 */
export async function auxiliary({ nw = P.NW, kind = 'random', dir = 0, boxes = P.boxes({ H: 20 }), grid = {} } = {}) {
  const g = P.mainGrid(grid), Ly = -2 * g.y0, s = P.setup(g, { boxes, wall: 0, nw }), { nx, ny, nz, N, zc, zf, dx, dy, dz } = s, U = [0, 1, 2].map(() => new Float32Array(N)), rnd = rng(11), c0 = Math.cos(rad(dir)), s0 = Math.sin(rad(dir)), K = P.KAPPA;
  const id = (i, j, k) => Math.min(Math.max(i, 0), nx - 1) + nx * ((j + ny) % ny + ny * k), open = (a, i, j, k) => ((s.flags[id(i, j, k)] >> (19 + a)) & 1) === 1 && !(a === 0 && i === 0);
  for (let c = 0; c < N; c++) { const k = Math.floor(c / (nx * ny)), Uz = P.logwind(zc[k]); for (const a of [0, 1]) if ((s.flags[c] >> (19 + a)) & 1 || (a === 0 && c % nx === 0)) U[a][c] = kind === 'log' ? Uz * (a ? s0 : c0) : 10 * (2 * rnd() - 1); }
  const f = await flow(s, { dt: 0.1, nu: 0, les: false, uc: 1 }); f.load(...U); f.pass(c => { f.run(c, 'strain'); f.run(c, 'nut'); f.run(c, 'stress'); }); const F = [await f.readBuf('F', 9 * N, N), await f.readBuf('F', 10 * N, N)]; await check(); f.destroy();
  const far = (x, y) => { let d = 1e9; for (const b of boxes) for (const o of [-Ly, 0, Ly]) d = Math.min(d, Math.hypot(Math.max(b.x0 - x, x - b.x1, 0), Math.max(b.y0 - y - o, y + o - b.y1, 0))); return d; };
  const v4 = (a, i, j, k) => a === 0 ? (U[1][id(i, j, k)] + U[1][id(i, j + 1, k)] + U[1][id(i - 1, j, k)] + U[1][id(i - 1, j + 1, k)]) / 4 : (U[0][id(i, j, k)] + (i + 1 < nx ? U[0][id(i + 1, j, k)] : U[0][id(i, j, k)]) + U[0][id(i, j - 1, k)] + (i + 1 < nx ? U[0][id(i + 1, j - 1, k)] : U[0][id(i, j - 1, k)])) / 4;
  let err = 0, top = 0, mom = 0, mag = 0, neg = 0, lg = 0, roof = 0;
  for (const a of [0, 1]) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) {
    const D = Math.max(a === 0 ? (dx[i - 1] + dx[i]) / 2 : dx[i], dy[j]), x = a === 0 ? s.xf[i] : s.xc[i], y = a === 0 ? s.yc[j] : s.yf[j], d = far(x, y), gg = Math.min(1, d / (2 * D)), tau = new Float64Array(nz + 1); let sum = 0, abs = 0;
    for (let k = 1; k < nz; k++) if (open(a, i, j, k) && open(a, i, j, k - 1)) {
      const u1 = U[a][id(i, j, k)], u0 = U[a][id(i, j, k - 1)], m = (u0 + u1) / 2, S = Math.hypot(m, (v4(a, i, j, k) + v4(a, i, j, k - 1)) / 2), r = zf[k] / D / nw.zm, B = nw.C * gg * r * r * Math.exp(2 - 2 * r), La = K / (Math.log(Math.sqrt(zc[k] * zc[k - 1]) / s.z0g));
      tau[k] = nw.form === 'F' ? (m * (u1 - u0) > 0 ? B * La * La * S * m : 0) : B * La * S * K * (u1 - u0) / Math.log(zc[k] / zc[k - 1]);
      if (tau[k] * (u1 - u0) < 0) neg++;
      if (kind === 'log' && gg === 1 && i < nx - 1 && B > 1e-6) lg = Math.max(lg, Math.abs(tau[k] / (B * P.US0 ** 2) - (a ? s0 : c0)));
    }
    for (let k = 0; k < nz; k++) { const c = id(i, j, k), q = open(a, i, j, k) ? (tau[k + 1] - tau[k]) / dz[k] : 0, z = F[a][c]; err = Math.max(err, Math.abs(z - q)); top = Math.max(top, Math.abs(q)); sum += z * dz[k]; abs += Math.abs(z) * dz[k]; if (d === 0) roof = Math.max(roof, Math.abs(z)); }
    mom = Math.max(mom, Math.abs(sum)); mag = Math.max(mag, abs);
  }
  return { err: err / top, mom: mom / mag, neg, log: lg, roof, top };
}
/**
 * W4 (명세 22b): 선행 영역이 내보내는 값의 자리. 셀 평균으로 준 파동을 x = 0의 정확한 값과 견준다. 반환: 최대 차 ÷ 진폭
 * err: x 방향 파장 64 m, u = ±일정. shift: 옮김 경계에서 이어지는 기운 파동 (바람은 (L_x, y)에서 나가 (0, y + 옮김)으로 들어온다: q(x − L_x, y) = q(x, y − 옮김)), 옮김 ±L_y/3. pick: 칸마다 부호가 다른 무작위 속도와 배정밀도로 따로 쓴 식의 차 ÷ 최댓값
 */
export async function inlet({ grid = {}, ddx } = {}) {
  const g = P.mainGrid(grid), Ly = -2 * g.y0, out = { err: 0, shift: 0, pick: 0 }, rnd = rng(5);
  for (const sign of [1, -1]) {
    const s = driver(g, { ddx, shift: sign * g.dy.length / 3 }), { nx, ny, nz, N } = s, f = await flow(s, { dt: P.DT, emit: 0 }), NP = ny * nz, h = s.dx[0], Lx = s.xf[nx];
    const emit = async U => { f.load(...U); return f.face(); }, ky = 2 * Math.PI / Ly;
    for (const [kind, kx, k2] of [['err', 2 * Math.PI / 64, 0], ['shift', (ky * s.shift * s.dy[0] + 2 * Math.PI * Math.round(Lx / 64)) / Lx, ky]]) for (const u0 of [5, -5]) for (const ph of [0, Math.PI / 2]) {
      const U = [0, 1, 2].map(() => new Float32Array(N)), yv = [null, s.yf, s.yc], q = (a, x, j) => Math.sin(kx * x + k2 * yv[a][j] + ph), av = Math.sin(kx * h / 2) / (kx * h / 2);
      for (let c = 0; c < N; c++) { const i = c % nx, j = Math.floor(c / nx) % ny; U[0][c] = u0; U[1][c] = q(1, s.xc[i], j) * av; if (c >= nx * ny) U[2][c] = q(2, s.xc[i], j) * av; }
      const a = await emit(U); for (let m = 0; m < NP; m++) { const j = m % ny; out[kind] = Math.max(out[kind], Math.abs(a[m] - u0), Math.abs(a[NP + m] - q(1, 0, j)), Math.abs(a[2 * NP + m] - (m < ny ? 0 : q(2, 0, j)))); }
    }
    const U = [0, 1, 2].map(a => Float32Array.from({ length: N }, (_, c) => a === 2 && c < nx * ny ? 0 : 2 * rnd() - 1)), a = await emit(U), C = [2, -13, 47, 27, -3].map(x => x / 60);
    const at = (q, i, j, k) => { if (i < 0) { i += nx; j -= s.shift; } return U[q][i + nx * (((j % ny) + ny) % ny + ny * k)]; };
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (const q of [1, 2]) {
      if (q === 2 && k === 0) continue; const adv = q === 1 ? at(0, 0, j - 1, k) + at(0, 0, j, k) : (s.dz[k - 1] * at(0, 0, j, k - 1) + s.dz[k] * at(0, 0, j, k)), v = C.reduce((t, x, l) => t + x * at(q, adv > 0 ? l - 3 : 2 - l, j, k), 0);
      out.pick = Math.max(out.pick, Math.abs(a[q * NP + j + ny * k] - v));
    }
    await check(); f.destroy();
  }
  return out;
}
/** W5 (명세 22b): 음수 옮김. (45°, +L_y/3)의 해를 y로 뒤집은 것과 (−45°, −L_y/3)의 해. 반환: 최대 차 ÷ U_r. sign: −45°의 옮김의 부호 (대조군은 +1) */
export async function mirror({ grid = {}, ddx, steps = 20, sign = -1 } = {}) {
  const g = P.mainGrid(grid), sh = g.dy.length / 3, go = async (dir, shift, init) => { const s = driver(g, { ddx, shift }), f = await flow(s, { dt: P.DT, ...force(s, dir), nit: 2 }); f.load(...init(s)); f.step(steps); const v = await f.velocity(); await check(); f.destroy(); return [s, v]; };
  const flip = (s, v) => v.map((q, a) => Float32Array.from(q, (_, c) => { const i = c % s.nx, r = Math.floor(c / s.nx), j = r % s.ny, k = Math.floor(r / s.ny); return a === 1 ? -q[i + s.nx * ((s.ny - j) % s.ny + s.ny * k)] : q[i + s.nx * (s.ny - 1 - j + s.ny * k)]; }));
  const init = s => logInit(s, 45, P.US0, 0.1), [s, a] = await go(45, sh, init), [, b] = await go(-45, sign * sh, q => flip(q, init(q))), m = flip(s, a); let err = 0;
  for (let q = 0; q < 3; q++) for (let c = 0; c < s.N; c++) err = Math.max(err, Math.abs(m[q][c] - b[q][c]));
  return { err: err / P.logwind(100) };
}
/** W4d (명세 22b): 결합 계산에서 유입면의 v, w의 이류 플럭스가 선행 영역의 같은 면의 것과 같은가. steps 단계 적분한 뒤 다음 단계의 세 부단계마다 견준다. 반환: err (최대 차 ÷ 최댓값) */
export async function inletFlux({ dir = 0, grid = {}, steps = 5 } = {}) {
  const g = P.mainGrid(grid), sd = driver(g, { dir }), sm = P.mainSetup(g), st = logInit(sd, dir, P.US0, 0.3), o = { dt: P.DT / 2, ...force(sd, dir), nit: 2 }, drv = await flow(sd, o), mn = await flow(sm, { ...o, uc: bulk(st[0], sd) }), F = []; drv.load(...st); mn.load(...fillMain(sm, sd, st)); advance(drv, mn, steps);
  // 마지막 부단계의 플럭스는 버퍼에 남는다. 부단계를 하나씩 돌려 셋 모두 본다
  const cp = () => { const e = drv.dev.createCommandEncoder(); e.copyBufferToBuffer(drv.b.X, 4 * drv.o.EM, mn.b.X, 4 * mn.o.IN, 12 * mn.NP); drv.dev.queue.submit([e.finish()]); }; let err = 0, top = 0;
  for (const f of [drv, mn]) f.pass(c => f.run(c, 'save'));
  for (const s of [0, 1, 2]) { drv.pass(c => drv.stage(c, s)); cp(); mn.pass(c => mn.stage(c, s)); for (const a of [1, 2]) { const A = await drv.readBuf('F', 3 * a * sd.N, sd.N), B = await mn.readBuf('F', 3 * a * sm.N, sm.N); for (let q = 0; q < mn.NP; q++) { err = Math.max(err, Math.abs(A[q * sd.nx] - B[q * sm.nx])); top = Math.max(top, Math.abs(A[q * sd.nx])); } } }
  await check(); drv.destroy(); mn.destroy(); return { err: err / top, top };
}
/** W5b (명세 22b): 옮김의 정의(바람은 (L_x, y)에서 나가 (0, y + 옮김)으로 들어온다)대로 이어서 x로 n칸 민 상태의 해가, 민 해와 같은가. wrong: 다시 맞출 때가 아니라 밀 때 쓰는 옮김의 배수 (대조군은 −1이나 0) */
export async function slide({ dir = 45, grid = {}, ddx, steps = 20, n = 64 / (ddx ?? 4), wrong = 1 } = {}) {
  const g = P.mainGrid(grid), s = driver(g, { ddx, dir }), { nx, ny, N } = s, push = v => v.map(q => Float32Array.from(q, (_, c) => { let i = c % nx - n, r = Math.floor(c / nx), j = r % ny; const k = Math.floor(r / ny); if (i < 0) { i += nx; j -= wrong * s.shift; } return q[i + nx * (((j % ny) + ny) % ny + ny * k)]; }));
  const f = await flow(s, { dt: P.DT, ...force(s, dir), nit: 8 }), go = async U => { f.load(...U); f.step(steps); return (await f.velocity()).map(q => q.slice()); }, U = logInit(s, dir, P.US0, 0.1), A = push(await go(U)), B = await go(push(U)); await check(); f.destroy();
  let err = 0; for (let q = 0; q < 3; q++) for (let c = 0; c < N; c++) err = Math.max(err, Math.abs(A[q][c] - B[q][c])); return { err: err / P.logwind(100) };
}
export { P, advance };
