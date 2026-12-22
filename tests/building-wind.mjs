// 빌딩풍(명세 22) 시험 사례. 빠른 시험(building-wind.test.mjs)과 검증 표(verify/building-wind.mjs)가 함께 쓴다.
// 웹과 같은 WGSL 코드를 Node의 WebGPU(Dawn)로 돌린다.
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
 * B2b: 압력 풀이의 수렴. s: setup()의 결과, kind: 'smooth' (cos(πx/L_x)) | 'random'. 우변은 부피 적분 꼴이고 유체 셀 합이 0이다.
 * 반환: 되풀이마다의 잔차 2-노름(켤레기울기법이 갱신해 가는 잔차), 5~15번째 되풀이의 감소 비의 기하평균 rate,
 * 마지막 해로 배정밀도에서 다시 계산한 잔차 ‖b − Aφ‖/‖b‖ (fin)와 후방 오차 ‖b − Aφ‖/‖|A||φ|‖ (back; 단정밀도 해가 실제로 닿은 정확도)
 */
export async function pressure(s, kind = 'smooth', nmax = 15, opt = {}) {
  const f = await flow(s, { nit: 1, ...opt }), { N, nx, ny, nz } = s, b = new Float32Array(N), rnd = rng(7), Lx = s.xf[nx] - s.xf[0]; let sum = 0, cnt = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * (j + ny * k); if (!s.mask[c]) continue;
    b[c] = s.dx[i] * s.dy[j] * s.dz[k] * (kind === 'smooth' ? Math.cos(Math.PI * (s.xc[i] - s.xf[0]) / Lx) : rnd() - 0.5); sum += b[c]; cnt++;
  }
  let vol = 0; for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (s.mask[i + nx * (j + ny * k)]) vol += s.dx[i] * s.dy[j] * s.dz[k];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = i + nx * (j + ny * k); if (s.mask[c]) b[c] -= sum * s.dx[i] * s.dy[j] * s.dz[k] / vol; }
  f.load(new Float32Array(N), new Float32Array(N), new Float32Array(N));
  const r = await f.convergence(nmax, b), ph = await f.readBuf('A', 2 * N, N); await check(); f.destroy();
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
export { P, advance };
