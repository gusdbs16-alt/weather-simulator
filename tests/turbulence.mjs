// 난류(명세 08) 시험 사례. 빠른 시험(turbulence.test.mjs)과 검증 표(verify/turbulence.mjs)가 함께 쓴다.
// 웹과 같은 WGSL 코드를 Node의 WebGPU(Dawn)로 돌린다. 맥은 Metal, 그래픽카드를 쓰지 않는 서버는 CPU 구현(llvmpipe)을 쓴다.
import { create, globals } from 'webgpu';
import { Box, device } from '../web/sims/turbulence/gpu.js';
import { initial, N, DT } from '../web/sims/turbulence/physics.js';
import { FFT } from '../web/core/fft.js';
Object.assign(globalThis, globals);
const gpu = create([]); let dev, failed = null; // gpu를 잡아 두지 않으면 Dawn이 장치를 거둬 간다
export async function open() { if (!dev) { dev = await device(gpu); if (!dev) throw new Error('WebGPU 어댑터가 없습니다'); dev.onuncapturederror = e => { failed = e.error.message; console.error('WebGPU 오류:', failed); }; } return dev; }
export const adapter = async () => { const a = await gpu.requestAdapter(); return `${a.info.vendor} ${a.info.description || a.info.architecture}`.trim(); };

/** kind 초기장을 Re로 T까지 적분한다. 매 단계의 {t, E, Z}와, at에 적은 시각마다 hook(box, t)의 결과를 돌려준다 */
export async function run({ kind = 'tg', Re = 200, T = 15, at = [], hook = null }) {
  const box = new Box(await open(), { Re }); box.load(initial(kind)); const s = [], got = {}, take = r => r.series.forEach(q => s.push({ t: s.length * DT, ...q }));
  take(await box.read(false)); const stops = [...new Set([...at, T])].sort((a, b) => a - b);
  for (const T1 of stops) { let n = Math.round(T1 / DT) - box.n; while (n > 0) { const m = Math.min(n, 100); box.step(m); n -= m; take(await box.read(false)); } if (hook && at.includes(T1)) got[T1] = await hook(box, T1); }
  box.destroy(); await dev.queue.onSubmittedWorkDone(); if (failed) throw new Error('WebGPU 오류: ' + failed); return { s, got };
}
const at = (s, t) => s[Math.round(t / DT)];

/** U1 ABC 흐름: t에서 max|u − u(0)e^(−t/Re)| / max|정확해| */
export async function abc(T = 5, Re = 50) {
  const u0 = initial('abc'), M = N ** 3, f = Math.exp(-T / Re);
  const { got } = await run({ kind: 'abc', Re, T, at: [T], hook: async b => { const w = await b.physical(); let e = 0, m = 0; for (let i = 0; i < 3 * M; i++) { e = Math.max(e, Math.abs(w[2 * i] - u0[i] * f)); m = Math.max(m, Math.abs(u0[i] * f)); } return e / m; } });
  return got[T];
}

/** 스펙트럼 계수의 발산 ik·û를 물리 공간으로 바꾼 최대값 × Δx/V₀ */
async function divergence(b) {
  const U = await b.spectral(), M = N ** 3, re = new Float64Array(M), im = new Float64Array(M), wn = i => i < N / 2 ? i : i - N, f = new FFT(N);
  for (let c = 0; c < M; c++) { const k = [wn(c % N), wn((c / N | 0) % N), wn(c / N / N | 0)]; let a = 0, d = 0; for (let j = 0; j < 3; j++) { a += k[j] * U[2 * (j * M + c)]; d += k[j] * U[2 * (j * M + c) + 1]; } re[c] = -d; im[c] = a; } // i(a + id)
  const line = new Float64Array(2 * N); // 세 방향으로 역변환 (나누지 않음: u = Σ û e^{ikx})
  for (const [st, base] of [[1, (p, q) => N * (p + N * q)], [N, (p, q) => p + N * N * q], [N * N, (p, q) => p + N * q]]) for (let q = 0; q < N; q++) for (let p = 0; p < N; p++) {
    const o = base(p, q), r = line.subarray(0, N), m = line.subarray(N); for (let e = 0; e < N; e++) { r[e] = re[o + e * st]; m[e] = im[o + e * st]; } f.run(r, m, 0, true); for (let e = 0; e < N; e++) { re[o + e * st] = r[e]; im[o + e * st] = m[e]; } }
  let v = 0; for (let c = 0; c < M; c++) v = Math.max(v, Math.abs(re[c])); return v * 2 * Math.PI / N;
}

/** U6: 테일러–그린 흐름이 x, y, z = 0, π 면을 지나는 법선 속도의 최대 */
async function faces(b) {
  const w = await b.physical(), M = N ** 3, h = N / 2; let v = 0;
  for (let q = 0; q < N; q++) for (let p = 0; p < N; p++) for (const s of [0, h]) v = Math.max(v, Math.abs(w[2 * (s + N * (p + N * q))]), Math.abs(w[2 * (M + p + N * (s + N * q))]), Math.abs(w[2 * (2 * M + p + N * (q + N * s))]));
  return v;
}

/** 테일러–그린 기본 실험 하나에서 U2, U3, U6을 모두 잰다 */
export async function taylorGreen(Re = 200, T = 15) {
  const times = [5, 10, 15].filter(t => t <= T), { s, got } = await run({ Re, T, at: times, hook: async b => ({ div: await divergence(b), face: await faces(b) }) });
  let diss = 0; for (let i = 0; i + 1 < s.length; i++) diss += DT * (s[i].Z + s[i + 1].Z) / Re; const dE = s[0].E - s.at(-1).E;
  return { s, budget: Math.abs(dE - diss) / dE, div: Math.max(...times.map(t => got[t].div)), face: Math.max(...times.map(t => got[t].face)), times };
}

/** U5: z와 무관한 흐름. 1마다 잰 Z의 증가량의 최대 / Z(0) */
export async function flat(T = 15, Re = 200) {
  const { s } = await run({ kind: 'flat', Re, T }); let v = -Infinity; for (let t = 0; t + 1 <= T + 1e-9; t++) v = Math.max(v, at(s, t + 1).Z - at(s, t).Z); return v / s[0].Z;
}

/** 1마다 E(t)/E(0)과 Z(t)/max Z, 최대 소산율 2Z/Re와 그 시각 */
export function summary(s, Re, T = 15) {
  const zm = Math.max(...s.map(q => q.Z)), i = s.findIndex(q => q.Z === zm), t = Array.from({ length: T + 1 }, (_, n) => n);
  return { e: t.map(n => at(s, n).E / s[0].E), z: t.map(n => at(s, n).Z / zm), peak: 2 * zm / Re, when: s[i].t };
}
