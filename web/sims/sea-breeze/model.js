// 해륙풍 탭의 조절값과 진단. 물리 설정은 physics.js (명세 docs/specs/20-sea-breeze.md)
import { SeaBreeze, TH0, G, RHOCP } from './physics.js';

const X = 100e3, ZT = 3000, HO = 2;
const find = (f, x, n) => { let a = 0, b = n; while (b - a > 1) { const m = a + b >> 1; f[m] <= x ? a = m : b = m; } return a; };

class Screen extends SeaBreeze {
  wind(x, z) {
    const { xf, xc, zf, zc, nx, nz, NX, u, w } = this, i = find(xf, x, nx), k = find(zf, z, nz), fx = (x - xf[i]) / (xf[i + 1] - xf[i]), fz = (z - zf[k]) / (zf[k + 1] - zf[k]);
    const kc = Math.min(z < zc[k] ? k - 1 : k, nz - 2), ic = Math.min(Math.max(x < xc[i] ? i - 1 : i, 0), nx - 2), gx = (x - xc[ic]) / (xc[ic + 1] - xc[ic]), at = kk => { const c = this.id(i, kk); return (1 - fx) * u[c] + fx * u[c + 1]; };
    const uu = kc < 0 ? at(0) * z / zc[0] : (1 - (z - zc[kc]) / (zc[kc + 1] - zc[kc])) * at(kc) + (z - zc[kc]) / (zc[kc + 1] - zc[kc]) * at(kc + 1); // 지면에서 0
    const c = this.id(ic, k), ww = (1 - fz) * ((1 - gx) * w[c] + gx * w[c + 1]) + fz * ((1 - gx) * w[c + NX] + gx * w[c + NX + 1]); return [uu, ww];
  }
  move(parts, dt) { const B = 400e3; for (const q of parts) { const [u1, w1] = this.wind(q.x, q.z), c = (v, a, b) => v < a ? a : v > b ? b : v, [u2, w2] = this.wind(c(q.x + 0.5 * dt * u1, -B, B), c(q.z + 0.5 * dt * w1, 0, 9990)); q.x = c(q.x + dt * u2, -B, B); q.z = c(q.z + dt * w2, 0, 9990); } }
  /** 해안(x = 0)의 바람을 고도 z로 보간. u는 x = 0의 면, v는 양쪽 셀의 평균 */
  coast(z) { const i = this.i0 ??= this.xc.findIndex(x => x > 0), at = k => [this.u[this.id(i, k)], 0.5 * (this.v[this.id(i, k)] + this.v[this.id(i - 1, k)])], k = Math.max(find(this.zc, z, this.nz - 1), 0), a = (z - this.zc[k]) / (this.zc[k + 1] - this.zc[k]), p = at(k), q = at(k + 1); return p.map((v, n) => (1 - a) * v + a * q[n]); }
}

export default {
  id: 'sea-breeze',
  params: [
    { key: 'dT', label: '육지 지표 온도의 진폭 ΔT', unit: 'K', min: 2, max: 8, step: 1, def: 6 },
    { key: 'lat', label: '위도', unit: '°', min: 0, max: 60, step: 5, def: 35 },
    { key: 'N', label: '대기 안정도 N', unit: '× 10⁻² s⁻¹', min: 1, max: 1.6, step: 0.2, def: 1 },
  ],
  view: { x: [-X / 1e3, X / 1e3], z: [0, ZT / 1e3], unit: 1000, ratio: 0.36, shore: true, xlabel: '해안에서의 거리 (km, 왼쪽 바다, 오른쪽 육지)', zstep: 1, where: (x, z) => `해안에서 ${x < 0 ? '바다' : '육지'} 쪽 ${Math.abs(x).toFixed(1)} km, 고도 ${z.toFixed(2)} km` },
  tMax: 48 * 3600,
  make(p) { return new Screen({ dT: p.dT, lat: p.lat, N: p.N / 100 }); },
  seed(s, p, rnd) { const x = (2 * rnd() - 1) * 1.3 * X; return { x, z: rnd() * ZT, tag: x < 0 ? 1 : 0 }; },
  diag(s) {
    const { nx, nz, xc, zc, xf } = s, [u, v] = s.coast(100); let on = 0, off = 0, wm = 0, hf = 0, depth = NaN;
    for (let k = 0; k < nz && zc[k] <= 1000; k++) for (let i = 1; i < nx; i++) { if (Math.abs(xf[i]) > 150e3) continue; const c = s.id(i, k); if (s.u[c] > on) on = s.u[c]; if (s.u[c] < off) off = s.u[c]; }
    for (let k = 0; k < nz && zc[k] <= ZT; k++) for (let i = 0; i < nx; i++) if (Math.abs(xc[i]) <= X) wm = Math.max(wm, s.w[s.id(i, k)]);
    for (let i = 0; i < nx; i++) if (xc[i] > 0 && xc[i] < 150e3) { const q = s.o.K0 * (s.bsurf(s.t) * s.F[i] - s.b[s.id(i, 0)]) / s.Zw[0] * RHOCP * TH0 / G; if (Math.abs(q) > Math.abs(hf)) hf = q; }
    if (Math.abs(u) > 0.1) for (let k = 1, a = s.coast(zc[0])[0]; k < nz - 1 && zc[k] < 5000; k++) { const b = s.coast(zc[k])[0]; if (a * b < 0) { depth = (zc[k - 1] + (zc[k] - zc[k - 1]) * a / (a - b)) / 1e3; break; } a = b; }
    return { land: s.bsurf(s.t) * TH0 / G, u, v, on, off: -off, depth, front: u > 0.3 && s.t <= 12 * 3600 + 1 ? s.front() / 1e3 : NaN, wmax: wm, flux: hf };
  },
  note(s) { return `열 수지의 상대 오차 ${((s.total() - s.heat + s.lost) / (s.heatAbs || 1)).toExponential(1)}`; },
  stop() { return null; },
};
