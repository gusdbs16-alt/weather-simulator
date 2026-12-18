// 난류의 첫 화면 그림과, WebGPU가 없는 브라우저에서 재생할 기본 실험을 계산한다 (scripts/snapshots.mjs가 부른다).
// 계산은 웹과 같은 WGSL 코드를 Node의 WebGPU(Dawn)로 실행한다. 재생 파일: web/data/snap/turbulence-replay.json
import { Box } from '../web/sims/turbulence/gpu.js';
import { initial, keta, N, K, DT, L0, V0, T0, TEND } from '../web/sims/turbulence/physics.js';
import { open } from '../tests/turbulence.mjs';
const NN = N * N, M = N ** 3, W = V0 / L0, EVERY = 0.5, n = N / 2; // 재생 장면의 간격(무차원), 3차원 장의 격자 수
const b64 = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64'), r = x => +x.toPrecision(5);
const u8 = (a, signed) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = m || 1; return { m: r(m * 1.0001), s: signed ? 1 : 0, d: b64(Uint8Array.from(a, v => Math.round(signed ? v / m * 127.5 + 127.5 : v / m * 255))) }; };
const pack16 = a => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = +m.toPrecision(6) * (1 + 1e-5) || 1; return { m, b: 16, d: b64(Int16Array.from(a, v => Math.round(v / m * 32767))) }; };
/** 64³ → 32³: 2×2×2 칸의 최댓값 (얇은 와도 판이 흐려지지 않게) */
const pool = v => { const o = new Float32Array(n ** 3); for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (i >> 1) + n * ((j >> 1) + n * (k >> 1)); o[q] = Math.max(o[q], v[i + N * (j + N * k)]); } return o; };
const slices = s => ({ u: s.slice(0, NN).map(v => v * V0), v: s.slice(NN, 2 * NN).map(v => v * V0), w: s.slice(2 * NN, 3 * NN).map(v => v * V0), oz: s.slice(5 * NN, 6 * NN).map(v => v * W), om: Float32Array.from({ length: NN }, (_, i) => Math.hypot(s[3 * NN + i], s[4 * NN + i], s[5 * NN + i]) * W) });

export async function snapshot(m, w) {
  const Re = { ...Object.fromEntries(m.params.map(q => [q.key, q.def])), ...w.set }.Re, box = new Box(await open(), { N, K, Re, dt: DT, zs: N / 8 }); box.load(initial('tg'));
  const rec = [], frames = []; let home = null, cfl = 0; const tf = w.t / T0;
  for (let t = 0; t <= TEND + 1e-9; t += EVERY) {
    const steps = Math.round(t / DT) - box.n; if (steps > 0) box.step(steps); const q = await box.read(); rec.push(...q.series); if (!Number.isFinite(rec.at(-1).E)) throw new Error('turbulence: 발산');
    const last = rec.at(-1), f = slices(q.slice); cfl = Math.max(cfl, q.umax * DT / (2 * Math.PI / N));
    frames.push({ t: r(t), diag: { E: r(last.E * V0 ** 2), eps: r(2 * last.Z / Re * V0 ** 3 / L0 * 1e4), ke: r(keta(last.Z, Re)) }, spec: Array.from(q.spec, v => r(v * V0 ** 2)),
      f: { vol: u8(pool(q.vol.map(v => v * W))), ...Object.fromEntries(Object.entries(f).map(([k, a]) => [k, u8(a, k !== 'om')])) } });
    if (Math.abs(t - tf) < 1e-9) home = f;
  }
  box.destroy(); if (!home) throw new Error('turbulence: 그림 시각이 재생 간격과 맞지 않습니다');
  let d = 0; for (let i = 0; i + 1 < rec.length; i++) d += DT * (rec[i].Z + rec[i + 1].Z) / Re; const dE = rec[0].E - rec.at(-1).E;
  const x = Array.from({ length: N }, (_, i) => r(2 * Math.PI * i / N * L0));
  return { id: 'turbulence', t: w.t, params: { Re }, grid: { nx: N, nz: N, xc: x, zc: x }, f: Object.fromEntries(w.keys.map(k => [k, pack16(home[k])])),
    files: { 'web/data/snap/turbulence-replay.json': { Re, n, every: EVERY, cfl: r(cfl), budget: (Math.abs(dE - d) / dE * 100).toFixed(3), frames } } };
}
