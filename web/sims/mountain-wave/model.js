// 산악파 탭의 조절값과 진단. 물리 설정은 physics.js (명세 docs/specs/19-mountain-wave.md)
import { Flow, M0, N, XL, XR } from './physics.js';

const X0 = -30e3, X1 = 70e3, ZT = 12e3, XS = Array.from({ length: 201 }, (_, i) => X0 + 500 * i), ZS = Array.from({ length: 97 }, (_, k) => 125 * k);

/** 화면용: 지형 좌표의 결과를 규칙 격자로 보간하고, 공기 입자를 지형 위로 옮긴다 */
class Screen extends Flow {
  grid() { return { nx: XS.length, nz: ZS.length, xc: Float64Array.from(XS), zc: Float64Array.from(ZS), ground: Float64Array.from(XS, this.cfg.terrain) }; }
  field(name) { return Float32Array.from(this.sample(this.q(name), XS, ZS)); }
  wind(x, z) {
    const { xc, nx, nz, NX, zc } = this; let a = 0, b = nx - 1; while (b - a > 1) { const m = a + b >> 1; xc[m + 3] <= x ? a = m : b = m; }
    const f = (x - xc[a + 3]) / (xc[a + 4] - xc[a + 3]), o = [0, 0];
    for (const [i, g] of [[a, 1 - f], [a + 1, f]]) { let lo = 0, hi = nz - 1; while (hi - lo > 1) { const m = lo + hi >> 1; zc[this.id(i, m)] <= z ? lo = m : hi = m; }
      const c = this.id(i, lo), d = c + NX, h = Math.max((z - zc[c]) / (zc[d] - zc[c]), 0); o[0] += g * ((1 - h) * 0.5 * (this.u[c] + this.u[c + 1]) + h * 0.5 * (this.u[d] + this.u[d + 1])); o[1] += g * ((1 - h) * 0.5 * (this.w[c] + this.w[d]) + h * 0.5 * (this.w[d] + this.w[d + NX < this.N ? d + NX : d])); }
    return o;
  }
  move(parts, dt) { // 중점법. 화면 오른쪽으로 나간 입자는 왼쪽에서 다시 들어온다
    const g = this.cfg.terrain;
    for (const q of parts) {
      const [u1, w1] = this.wind(q.x, q.z), xm = q.x + 0.5 * dt * u1, zm = Math.max(q.z + 0.5 * dt * w1, g(xm)), [u2, w2] = this.wind(xm, zm);
      q.x += dt * u2; q.z = Math.max(q.z + dt * w2, g(q.x));
      if (q.x > X1 || q.x < XL || q.x > XR) { q.x = X0; q.z = q.z0 + g(X0); }
    }
  }
}

export default {
  id: 'mountain-wave',
  params: [
    { key: 'U0', label: '지상 풍속 U₀', unit: 'm/s', min: 5, max: 25, step: 2.5, def: 10 },
    { key: 'h', label: '산 높이 h_m', unit: 'm', min: 100, max: 2000, step: 100, def: 500, sub: p => `무차원 산 높이 Nh_m/U₀ = ${(N * p.h / p.U0).toFixed(2)}` },
    { key: 'S', label: '풍속의 연직 시어', unit: 'm/s/km', min: 0, max: 4, step: 0.5, def: 0 },
  ],
  view: { x: [X0 / 1e3, X1 / 1e3], z: [0, ZT / 1e3], unit: 1000, ratio: 0.42, xlabel: '산 정상에서의 수평 거리 (km)' },
  tMax: 6 * 3600,
  make(p) { return new Screen({ U0: p.U0, h: p.h, S: p.S / 1000 }); },
  // 입자: 산 위를 지나는 층(1.5 km 이하)과 그 위의 공기를 나누어 칠한다
  seed(s, p, rnd) { const z0 = rnd() * ZT, x = X0 + rnd() * (X1 - X0); return { x, z: z0 + s.cfg.terrain(x), z0, tag: z0 < 1500 ? 1 : 0 }; },
  diag(s, st, p) {
    if (st.m0 === undefined) st.m0 = s.totals().mass;
    const f = s.surface(), w = s.field('w'); let wm = 0, wn = 0; for (const v of w) { if (v > wm) wm = v; if (v < wn) wn = v; }
    return { umax: f.umax, xmax: f.x / 1e3, wmax: wm, wmin: wn, flux: p.S === 0 ? s.flux(3000) / M0(p) : NaN, thz: s.overturn(1e3, 1e4) * 1e3 };
  },
  note(s, st) { return `건조 공기 질량의 상대 오차 ${(s.totals().mass / st.m0 - 1).toExponential(1)}`; },
  stop() { return null; },
};
