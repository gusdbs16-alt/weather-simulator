// 슈퍼셀의 첫 화면 그림과, WebGPU가 없는 브라우저에서 재생할 기본 실험을 계산한다 (scripts/snapshots.mjs가 부른다).
// 계산은 웹과 같은 WGSL 코드를 Node의 WebGPU(Dawn)로 실행한다. 재생 파일: web/data/snap/supercell-replay.json
import { setup, initial, center, diagnose, DT, DX, DZ, TEND } from '../web/sims/supercell/physics.js';
import { slices, volume, VN } from '../web/sims/supercell/frame.js';
import { storm, close } from '../tests/supercell.mjs';
const EVERY = 600, h = 2; // 재생 장면의 간격 [s], 단면을 줄이는 배수 (192² → 96²)
const b64 = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64'), r = x => +x.toPrecision(5);
const u8 = (a, signed) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = m || 1; return { m: r(m * 1.0001), s: signed ? 1 : 0, d: b64(Uint8Array.from(a, v => Math.round(signed ? v / m * 127.5 + 127.5 : v / m * 255))) }; };
const pack16 = a => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = +m.toPrecision(6) * (1 + 1e-5) || 1; return { m, b: 16, d: b64(Int16Array.from(a, v => Math.round(v / m * 32767))) }; };
/** n × n → (n/h)²: h × h 칸의 평균 */
const shrink = (a, n) => { const m = n / h, o = new Float32Array(m * m); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) o[((i / h) | 0) + m * ((j / h) | 0)] += a[i + n * j] / (h * h); return o; };
/** VN³ → (VN/2)³: 2 × 2 × 2 칸의 최댓값 (작은 구름이 흐려지지 않게) */
const pool = v => { const n = VN / 2, o = new Float32Array(n ** 3); for (let k = 0; k < VN; k++) for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) { const q = (i >> 1) + n * ((j >> 1) + n * (k >> 1)); o[q] = Math.max(o[q], v[i + VN * (j + VN * k)]); } return o; };
const SIGNED = { qr: 0, rain: 0, w: 1, zeta: 1, uh: 1, th: 1, u: 1, v: 1 };

export async function snapshot(m, w) {
  const p = { ...Object.fromEntries(m.params.map(q => [q.key, q.def])), ...w.set }, straight = !p.curved, g = setup({ Us: p.Us, shape: straight ? 'straight' : 'curved' });
  const s = await storm(g); s.load(initial(g)); const frames = []; let home = null, cfl = 0, kdiff = 0;
  for (let t = 0; t <= TEND; t += EVERY) {
    const n = Math.round(t / DT) - s.n; if (n > 0) s.step(n);
    const P = await s.read('P', [0, 1, 2, 3, 4, 5, 6, 7]), d = await s.diag(true); kdiff = Math.max(kdiff, d.kdiff);
    for (const v of P[4]) if (!Number.isFinite(v)) throw new Error('supercell: 발산');
    let um = 0, wm = 0; for (const v of P[2]) um = Math.max(um, Math.abs(v)); for (const v of P[3]) um = Math.max(um, Math.abs(v)); for (const v of P[4]) wm = Math.max(wm, Math.abs(v));
    cfl = Math.max(cfl, um * DT / DX, wm * DT / DZ);
    const f = slices(g, P, d.rain), q = diagnose(g, P, d.rain, straight);
    frames.push({ t, diag: { wmax: r(q.wmax), zmax: r(q.zmax * 1e3), uhp: r(Math.max(0, q.scyc)), uhm: r(Math.max(0, -q.santi)), rain: r(q.rain / 1e9) },
      f: { vol: u8(pool(volume(g, P))), ...Object.fromEntries(Object.entries(f).map(([k, a]) => [k, u8(shrink(a, g.nx), SIGNED[k])])) } });
    if (t === w.t) home = f;
  }
  s.destroy(); await close(); if (kdiff > 1) throw new Error(`supercell: 확산 수 ${kdiff}`); if (!home) throw new Error('supercell: 그림 시각이 재생 간격과 맞지 않습니다');
  const x = Array.from(center(g.nx, g.dx), r);
  return { id: 'supercell', t: w.t, params: p, grid: { nx: g.nx, nz: g.ny, xc: x, zc: x }, f: Object.fromEntries(w.keys.map(k => [k, pack16(home[k])])),
    files: { 'web/data/snap/supercell-replay.json': { Us: p.Us, curved: !!p.curved, n: g.nx / h, dx: g.dx * h, vn: VN / 2, every: EVERY, cfl: r(cfl), kdiff: kdiff.toFixed(2), frames } } };
}
