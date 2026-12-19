// 해륙풍: f평면 정역학 Boussinesq 방정식의 x–z 단면. 명세 docs/specs/20-sea-breeze.md
// 격자  Arakawa C (u는 x면, w는 z면, v와 b는 셀 중심). x < 0 바다, x > 0 육지
// 시간  RK3 (이류, 기압, 전향력, 수평 확산) + 후진 오일러 (연직 혼합, 흡수층)
export const G = 9.81, TH0 = 290, OMEGA = 2 * Math.PI / 86400, RHOCP = 1.2 * 1004, L = 3000e3, HT = 10e3, XS = 600e3;
const H = 2;
export const coriolis = lat => 2 * 7.292e-5 * Math.sin(lat * Math.PI / 180);

/** 등간격 d로 [0, a], 그 밖은 [a, b]까지 최대 dm의 간격으로 일정 비율(q0 이하)로 넓어지는 면 좌표 */
function faces(a, b, d, dm, q0 = 1.08) {
  const n0 = Math.round(a / d), sum = (q, n) => { let s = 0, e = d; for (let i = 0; i < n; i++) { e = Math.min(e * q, dm); s += e; } return s; };
  let n = 1; while (sum(q0, n) < b - a) n++;
  let lo = 1, hi = q0; for (let i = 0; i < 80; i++) { const m = 0.5 * (lo + hi); sum(m, n) < b - a ? lo = m : hi = m; }
  const f = Array.from({ length: n0 + 1 }, (_, i) => i * d); let e = d; for (let i = 0; i < n; i++) { e = Math.min(e * lo, dm); f.push(f.at(-1) + e); } f[f.length - 1] = b; return f;
}
export const xfaces = (dx, l = L) => { const r = faces(150e3, l, dx, 40 * dx, 1.06); return Float64Array.from([...r.slice(1).reverse().map(v => -v), ...r]); };
export const zfaces = dz => Float64Array.from(faces(100, HT, dz, 25 * dz));

export class SeaBreeze {
  /** p: {dT [K], lat [°], N [1/s]}, o: {f 세분 배수, K0, A, linf, side(옆 흡수층), L(옆 벽까지의 거리), F(x), xw} */
  constructor(p, o = {}) {
    const r = o.f || 1; this.o = { K0: 5, A: 2000, linf: 1000, side: true, xw: 2000, L, ...o };
    const xf = this.xf = o.xf || xfaces(1000 / r, this.o.L), zf = this.zf = o.zf || zfaces(20 / r), nx = this.nx = xf.length - 1, nz = this.nz = zf.length - 1;
    const NX = this.NX = nx + 2 * H + 1, n = this.n = NX * nz;
    this.cfg = { dt: o.dt || 10 / r }; this.t = 0; this.N2 = p.N * p.N; this.f = coriolis(p.lat); this.bs0 = G / TH0 * p.dT; this.heat = 0; this.heatAbs = 0; this.lost = 0;
    this.xc = Float64Array.from({ length: nx }, (_, i) => 0.5 * (xf[i] + xf[i + 1])); this.zc = Float64Array.from({ length: nz }, (_, k) => 0.5 * (zf[k] + zf[k + 1]));
    this.dz = Float64Array.from({ length: nz }, (_, k) => zf[k + 1] - zf[k]); this.Zw = Float64Array.from({ length: nz + 1 }, (_, k) => k && k < nz ? this.zc[k] - this.zc[k - 1] : 0.5 * this.dz[k ? nz - 1 : 0]);
    this.dx = new Float64Array(NX); this.Xu = new Float64Array(NX);
    for (let j = 0; j < NX; j++) { const i = Math.min(Math.max(j - H, 0), nx - 1); this.dx[j] = xf[i + 1] - xf[i]; }
    for (let j = 1; j < NX; j++) this.Xu[j] = 0.5 * (this.dx[j] + this.dx[j - 1]);
    const F = o.F || (x => 0.5 * (1 + Math.tanh(x / this.o.xw))); this.F = Float64Array.from(this.xc, F);
    const A = m => new Float64Array(m); for (const q of ['u', 'v', 'b', 'u0', 'v0', 'b0', 'uu', 'vv', 'bb', 'ph', 'du', 'dv', 'db']) this[q] = A(n);
    this.w = A(NX * (nz + 1)); this.K = A(NX * (nz + 1)); this.fz = A(NX * (nz + 1)); this.fx = A(n);
    const c = v => v <= 0 ? 0 : 0.5 * (1 - Math.cos(Math.PI * Math.min(v, 1))), a0 = 1 / 3000;
    this.az = Float64Array.from(this.zc, z => a0 * c((z - 6000) / (HT - 6000)));
    const ax = x => this.o.side ? c((Math.abs(x) - XS) / (this.o.L - XS)) / 20000 : 0; this.axu = Float64Array.from(xf, ax); this.axc = Float64Array.from(this.xc, ax);
    this.len2 = Float64Array.from({ length: nz + 1 }, (_, k) => { const l = this.o.linf ? zf[k] / (1 + zf[k] / this.o.linf) : 0; return l * l; });
    for (const q of ['ca', 'cb', 'cg', 'r1', 'r2']) this[q] = A(nz);
  }
  id(i, k) { return k * this.NX + i + H; }
  bsurf(t) { return this.bs0 * Math.sin(OMEGA * t); }

  _halo(u, v, b) {
    const { nx, nz } = this;
    for (let k = 0; k < nz; k++) { const a = this.id(0, k), e = a + nx; u[a] = 0; u[e] = 0;
      for (let m = 1; m <= H; m++) { u[a - m] = -u[a + m]; if (m <= H) u[e + m] = -u[e - m]; for (const q of [v, b]) { q[a - m] = q[a + m - 1]; q[e + m - 1] = q[e - m]; } }
      for (const q of [v, b]) q[e + H] = q[e - H - 1]; }
  }
  _w(u) { // 연속방정식을 아래에서 위로
    const { nx, nz, NX, w, dx, dz } = this;
    for (let k = 0; k < nz; k++) for (let i = -1; i <= nx; i++) { const c = this.id(i, k); w[c + NX] = k === nz - 1 ? 0 : w[c] - (u[c + 1] - u[c]) / dx[i + H] * dz[k]; }
  }

  /** 연직 혼합을 뺀 경향 */
  _tend(u, v, b) {
    const { nx, nz, NX, w, ph, dx, Xu, dz, fx, fz, du, dv, db, N2, f, o: { A } } = this;
    this._halo(u, v, b); this._w(u);
    for (let i = -1; i <= nx; i++) { let c = this.id(i, nz - 1); ph[c] = -0.5 * b[c] * dz[nz - 1]; for (let k = nz - 2; k >= 0; k--) { c -= NX; ph[c] = ph[c + NX] - 0.5 * (b[c] * dz[k] + b[c + NX] * dz[k + 1]); } }
    const fl = (q, c, s, F, lo, hi) => { // 3차 풍상 면 값. 바닥·꼭대기 옆 면(lo, hi)은 2차 중앙
      const m = q[c - s], e = q[c]; if (lo || hi) return F * 0.5 * (m + e);
      const a = q[c - 2 * s], g = q[c + s], cen = 7 * (m + e) - a - g, up = g - a - 3 * (e - m); return F * (F >= 0 ? cen + up : cen - up) / 12;
    };
    const { advect } = this.o, on = advect === false ? 0 : 1;
    for (const [q, d] of [[v, dv], [b, db]]) {
      for (let k = 0; k < nz; k++) for (let i = 0; i <= nx; i++) { const c = this.id(i, k); fx[c] = (on ? fl(q, c, 1, u[c]) : 0) - A * (q[c] - q[c - 1]) / Xu[i + H]; }
      for (let k = 0; k <= nz; k++) for (let i = 0; i < nx; i++) { const c = this.id(i, k); fz[c] = k && k < nz && on ? fl(q, c, NX, w[c], k === 1, k === nz - 1) : 0; }
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = this.id(i, k); d[c] = -(fx[c + 1] - fx[c]) / dx[i + H] - (fz[c + NX] - fz[c]) / dz[k]; }
    }
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = this.id(i, k);
      dv[c] -= f * 0.5 * (u[c] + u[c + 1]); db[c] -= N2 * 0.5 * (w[c] + w[c + NX]);
      const a = 0.5 * (u[c] + u[c + 1]); fx[c] = (on ? fl(u, c + 1, 1, a) : 0) - A * (u[c + 1] - u[c]) / dx[i + H]; }
    for (let k = 0; k <= nz; k++) for (let i = 1; i < nx; i++) { const c = this.id(i, k), W = k && k < nz ? 0.5 * (w[c] + w[c - 1]) : 0; fz[c] = W && on ? fl(u, c, NX, W, k === 1, k === nz - 1) : 0; }
    for (let i = 1; i < nx; i++) { let s = 0; const X = Xu[i + H];
      for (let k = 0; k < nz; k++) { const c = this.id(i, k), fv = f * 0.5 * (v[c] * dx[i + H] + v[c - 1] * dx[i + H - 1]) / X; // 에너지를 보존하는 전향력 평균
        du[c] = fv - (ph[c] - ph[c - 1]) / X - (fx[c] - fx[c - 1]) / X - (fz[c + NX] - fz[c]) / dz[k]; s += du[c] * dz[k]; }
      s /= HT; for (let k = 0; k < nz; k++) du[this.id(i, k)] -= s; } // 지면 기압: ∫u dz = 0
  }

  /** 후진 오일러 기둥 풀이. Kf(k): 면의 K, sp(k): 흡수율, qs: 지면 값, con: ∫q dz = 0 조건 (지면 기압 경도를 함께 푼다),
   *  G: 기본장의 연직 경도 (대류 혼합 K − K₀는 q의 경도가 아니라 전체 경도 ∂q/∂z + G에 비례한다) */
  _column(q, c0, Kf, sp, qs, con, G = 0) {
    const { nz, NX, dz, Zw, cfg: { dt }, cb, cg, r1, r2 } = this;
    for (let k = 0; k < nz; k++) {
      const lo = dt * Kf(k) / (Zw[k] * dz[k]), up = k === nz - 1 ? 0 : dt * Kf(k + 1) / (Zw[k + 1] * dz[k]);
      const d = 1 + lo + up + dt * sp(k), m = k ? lo : 0, den = d - (k ? m * cg[k - 1] : 0);
      cg[k] = up / den; r1[k] = (q[c0 + k * NX] + (G ? dt * G * ((k < nz - 1 ? Kf(k + 1) - this.o.K0 : 0) - (k ? Kf(k) - this.o.K0 : 0)) / dz[k] : 0) + (k ? m * r1[k - 1] : lo * qs)) / den; if (con) r2[k] = (1 + (k ? m * r2[k - 1] : 0)) / den; cb[k] = den;
    }
    for (let k = nz - 2; k >= 0; k--) { r1[k] += cg[k] * r1[k + 1]; if (con) r2[k] += cg[k] * r2[k + 1]; }
    let a = 0; if (con) { let s1 = 0, s2 = 0; for (let k = 0; k < nz; k++) { s1 += r1[k] * dz[k]; s2 += r2[k] * dz[k]; } a = -s1 / s2; }
    for (let k = 0; k < nz; k++) q[c0 + k * NX] = r1[k] + (con ? a * r2[k] : 0);
  }

  step() {
    const { nx, nz, NX, n, u, v, b, u0, v0, b0, uu, vv, bb, du, dv, db, K, Zw, dz, dx, N2, az, axu, axc, len2, F, cfg: { dt }, o: { K0 } } = this;
    u0.set(u); v0.set(v); b0.set(b);
    for (let k = 1; k < nz; k++) for (let i = -1; i <= nx; i++) { const c = this.id(i, k), ii = Math.min(Math.max(i, 0), nx - 1), e = this.id(ii, k); K[c] = K0 + len2[k] * Math.sqrt(Math.max(-(N2 + (b[e] - b[e - NX]) / Zw[k]), 0)); }
    for (let i = -1; i <= nx; i++) K[this.id(i, 0)] = K0;
    let [pu, pv, pb] = [u, v, b];
    for (const h of [dt / 3, dt / 2, dt]) { this._tend(pu, pv, pb); for (let c = 0; c < n; c++) { uu[c] = u0[c] + h * du[c]; vv[c] = v0[c] + h * dv[c]; bb[c] = b0[c] + h * db[c]; } pu = uu; pv = vv; pb = bb; }
    u.set(uu); v.set(vv); b.set(bb); this.t += dt;
    const bs = this.bsurf(this.t);
    for (let i = 1; i < nx; i++) { const c = this.id(i, 0); this._column(u, c, k => 0.5 * (K[c + k * NX] + K[c - 1 + k * NX]), k => Math.max(az[k], axu[i]), 0, true); }
    let hf = 0, ha = 0, sp = 0;
    for (let i = 0; i < nx; i++) { const c = this.id(i, 0), Kf = k => K[c + k * NX]; this._column(v, c, Kf, k => Math.max(az[k], axc[i]), 0, false); this._column(b, c, Kf, k => az[k], bs * F[i], false, N2);
      const q = K0 * (bs * F[i] - b[c]) / Zw[0] * dx[i + H]; hf += q; ha += Math.abs(q); for (let k = 0; k < nz; k++) if (az[k]) sp += az[k] * b[c + k * NX] * dz[k] * dx[i + H]; }
    this.heat += dt * hf; this.heatAbs += dt * ha; this.lost += dt * sp;
    this._halo(u, v, b); this._w(u);
  }

  total() { let s = 0; for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) s += this.b[this.id(i, k)] * this.dz[k] * this.dx[i + H]; return s; }
  /** 이류 쿠랑 수 |u|Δt/Δx + |w|Δt/Δz. 중력파 쿠랑 수 (NH/π)Δt/Δx는 설정으로 정해지며 gw()가 준다 */
  health() {
    const { nx, nz, NX, u, w, dx, dz, cfg: { dt } } = this; let m = 0, ok = true;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = this.id(i, k), a = Math.abs(u[c]) / dx[i + H] + Math.abs(w[c] + w[c + NX]) / 2 / dz[k]; if (!(a < 1e6)) ok = false; else if (a > m) m = a; }
    return { ok, cfl: m * dt, limit: 1 };
  }
  gw() { let d = Infinity; for (const x of this.dx) d = Math.min(d, x); return Math.sqrt(this.N2) * HT / Math.PI * this.cfg.dt / d; }
  grid() { return { nx: this.nx, nz: this.nz, xc: this.xc, zc: this.zc }; }
  at(name) { const { u, v, w, b, NX, zc, N2 } = this; return { u: c => 0.5 * (u[c] + u[c + 1]), v: c => v[c], w: c => 0.5 * (w[c] + w[c + NX]), b: c => b[c], th: c => b[c] * TH0 / G, theta: (c, k) => TH0 + (b[c] + N2 * zc[k]) * TH0 / G }[name]; }
  field(name) { const { nx, nz } = this, f = this.at(name), o = new Float32Array(nx * nz); for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) o[k * nx + i] = f(this.id(i, k), k); return o; }
  /** 해풍 전선: 고도 100 m에서 수평 수렴 −∂u/∂x가 가장 큰 육지 쪽(0~150 km) 위치 [m] */
  front(z = 100) {
    const { nx, xc, zc, xf, u } = this; let k = 0; while (zc[k + 1] < z) k++; const a = (z - zc[k]) / (zc[k + 1] - zc[k]); let m = 0, x = 0;
    for (let i = 0; i < nx; i++) { if (xc[i] < 0 || xc[i] > 150e3) continue; const c = this.id(i, k), d = c + this.NX, g = -((1 - a) * (u[c + 1] - u[c]) + a * (u[d + 1] - u[d])) / (xf[i + 1] - xf[i]); if (g > m) { m = g; x = xc[i]; } } return x;
  }
}
