// 두 층 준지균 모델(β-평면, 이중 주기, 푸리에 의사스펙트럴, RK4). 명세 docs/specs/03-cyclone.md
//   ∂qᵢ/∂t = −J(ψᵢ,qᵢ) − Uᵢ∂qᵢ/∂x − Qᵢ′∂ψᵢ/∂x − δᵢ₂ r∇²ψ₂ − ν∇⁸qᵢ,  U₂ = 0
import { FFT2 } from './fft.js';
const G = 9.81, A = 6.371e6, OMEGA = 7.292e-5;

export class TwoLayer {
  constructor({ n = 128, Lx = 1.2e7, Ly = 8e6, H = 1e4, N = 0.01, lat = 45, dU = 30, Lj = 1.2e6, r = 0, dt = 600, beta, nuHours = 3, nu, theta0 = 300 } = {}) {
    const f0 = 2 * OMEGA * Math.sin(lat * Math.PI / 180), F = 4 * f0 * f0 / (N * N * H * H); Object.assign(this, { n, nx: n, nz: n, Lx, Ly, H, N, lat, f0, F, r, theta0, t: 0, beta: beta ?? 2 * OMEGA * Math.cos(lat * Math.PI / 180) / A }); this.cfg = { dt };
    const C = n * n, Z = () => new Float64Array(C), S = () => [Z(), Z(), Z(), Z()]; this.C = C; this.fft = new FFT2(n); // 상태: [q1r, q1i, q2r, q2i]
    this.q = S(); this.ps = S(); this.y = S(); this.k = [S(), S(), S(), S()]; this.g = { u1: Z(), v1: Z(), u2: Z(), v2: Z(), q1: Z(), q2: Z(), a: Z(), b: Z() };
    this.kx = new Float64Array(n); this.ky = new Float64Array(n); for (let i = 0; i < n; i++) { const m = i < n / 2 ? i : i - n; this.kx[i] = 2 * Math.PI * m / Lx; this.ky[i] = 2 * Math.PI * m / Ly; }
    const cut = Math.floor((n - 1) / 3); this.keep = new Uint8Array(C); this.K2 = Z(); this.kmax = Math.hypot(this.kx[cut], this.ky[cut]);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = i < n / 2 ? i : n - i, b = j < n / 2 ? j : n - j; this.keep[j * n + i] = a <= cut && b <= cut ? 1 : 0; this.K2[j * n + i] = this.kx[i] ** 2 + this.ky[j] ** 2; }
    this.nu = nu ?? (nuHours ? 1 / (nuHours * 3600) / this.kmax ** 8 : 0); this.setDt(dt);
    this.xc = Float64Array.from({ length: n }, (_, i) => i * Lx / n); this.yc = Float64Array.from({ length: n }, (_, i) => i * Ly / n);
    // 기본류. Lj가 무한이면 균일한 시어
    const ka = (Ly / (2 * Math.PI * Lj)) ** 2, w = 2 * Math.PI / Ly; this.U = this.yc.map(y => { const c = w * (y - Ly / 2); return dU * Math.exp(ka * (Math.cos(c) - 1)); });
    const Uyy = this.yc.map((y, j) => { const c = w * (y - Ly / 2); return this.U[j] * w * w * ka * (ka * Math.sin(c) ** 2 - Math.cos(c)); });
    this.Uy = this.U.map((u, j) => -u * ka * w * Math.sin(w * (this.yc[j] - Ly / 2)));
    this.Q1 = this.U.map((u, j) => this.beta - Uyy[j] + F * u); this.Q2 = this.U.map(u => this.beta - F * u);
    this.pb = new Float64Array(n); for (let j = 1; j < n; j++) this.pb[j] = this.pb[j - 1] - 0.5 * (this.U[j] + this.U[j - 1]) * Ly / n; const mid = this.pb[n / 2]; for (let j = 0; j < n; j++) this.pb[j] -= mid; // 위층 기본 유선함수
    this.dirty = true;
  }
  setDt(dt) { this.cfg.dt = dt; this.e = this.K2.map(K => Math.exp(-this.nu * K ** 4 * dt / 2)); }
  /** 격자 두 장(실수) → 스펙트럼 두 벌 */
  toSpec(a, b, o, i1 = 0, i2 = 2) {
    const { n, C } = this, R = this.g.a, I = this.g.b; if (a !== R) R.set(a); if (b !== I) I.set(b); this.fft.run(R, I, false);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * n + i, q = (n - j) % n * n + (n - i) % n, K = this.keep[p]; o[i1][p] = K * 0.5 * (R[p] + R[q]); o[i1 + 1][p] = K * 0.5 * (I[p] - I[q]); o[i2][p] = K * 0.5 * (I[p] + I[q]); o[i2 + 1][p] = K * 0.5 * (R[q] - R[p]); }
  }
  /** 스펙트럼 두 벌 → 격자 두 장 */
  toGrid(ar, ai, br, bi, a, b) { for (let p = 0; p < this.C; p++) { a[p] = ar[p] - bi[p]; b[p] = ai[p] + br[p]; } this.fft.run(a, b, true); }
  invert(q, s = this.ps) { const { C, K2, F } = this; for (let p = 0; p < C; p++) { const K = K2[p]; if (!K) { s[0][p] = s[1][p] = s[2][p] = s[3][p] = 0; continue; } const d = -1 / (K * (K + 2 * F)), a = (K + F) * d, b = F * d; s[0][p] = a * q[0][p] + b * q[2][p]; s[1][p] = a * q[1][p] + b * q[3][p]; s[2][p] = b * q[0][p] + a * q[2][p]; s[3][p] = b * q[1][p] + a * q[3][p]; } }
  /** 유선함수 격자값 [m²/s]으로 초기화 */
  setPsi(p1, p2) { const s = this.ps, { q, K2, F, C } = this; this.toSpec(Float64Array.from(p1), Float64Array.from(p2), s); for (let p = 0; p < C; p++) for (const c of [0, 1]) { const a = s[c][p], b = s[c + 2][p]; q[c][p] = -K2[p] * a - F * (a - b); q[c + 2][p] = -K2[p] * b + F * (a - b); } this.dirty = true; }
  /** 바람(섭동)과 q의 격자값 */
  winds(q) {
    this.invert(q); const { n, C, kx, ky, ps, g } = this;
    for (const l of [0, 1]) { const a = l ? g.u2 : g.u1, b = l ? g.v2 : g.v1, r = ps[2 * l], i = ps[2 * l + 1]; // û = −iℓψ, v̂ = ikψ; a + ib 로 묶는다
      for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { a[p] = ky[y] * i[p] - kx[x] * r[p]; b[p] = -ky[y] * r[p] - kx[x] * i[p]; } this.fft.run(a, b, true); }
    this.toGrid(q[0], q[1], q[2], q[3], g.q1, g.q2);
  }
  tend(q, o) {
    this.winds(q); this.dirty = true; const { n, C, kx, ky, g, U, Q1, Q2, K2, r, ps } = this, t = this.t4 || (this.t4 = [0, 1, 2, 3].map(() => new Float64Array(C)));
    const flux = (u, v, q, Ub, l) => { for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { g.a[p] = (u[p] + (Ub ? Ub[y] : 0)) * q[p]; g.b[p] = v[p] * q[p]; } this.toSpec(g.a, g.b, t);
      for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { o[2 * l][p] = kx[x] * t[1][p] + ky[y] * t[3][p]; o[2 * l + 1][p] = -kx[x] * t[0][p] - ky[y] * t[2][p]; } };
    flux(g.u1, g.v1, g.q1, U, 0); flux(g.u2, g.v2, g.q2, null, 1);
    for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { g.a[p] = g.v1[p] * Q1[y]; g.b[p] = g.v2[p] * Q2[y]; } this.toSpec(g.a, g.b, t);
    for (let p = 0; p < C; p++) { o[0][p] -= t[0][p]; o[1][p] -= t[1][p]; o[2][p] += -t[2][p] + r * K2[p] * ps[2][p]; o[3][p] += -t[3][p] + r * K2[p] * ps[3][p]; }
  }
  step() {
    const { C, q, k, y, e } = this, dt = this.cfg.dt, L = [0, 1, 2, 3];
    this.tend(q, k[0]); for (const c of L) for (let p = 0; p < C; p++) y[c][p] = e[p] * (q[c][p] + 0.5 * dt * k[0][c][p]);
    this.tend(y, k[1]); for (const c of L) for (let p = 0; p < C; p++) y[c][p] = e[p] * q[c][p] + 0.5 * dt * k[1][c][p];
    this.tend(y, k[2]); for (const c of L) for (let p = 0; p < C; p++) y[c][p] = e[p] * (e[p] * q[c][p] + dt * k[2][c][p]);
    this.tend(y, k[3]); for (const c of L) for (let p = 0; p < C; p++) { const E = e[p]; q[c][p] = E * E * q[c][p] + dt / 6 * (E * E * k[0][c][p] + 2 * E * (k[1][c][p] + k[2][c][p]) + k[3][c][p]); }
    this.t += dt; this.dirty = true;
  }
  fresh() { if (this.dirty) { this.winds(this.q); this.dirty = false; } }

  /** 스펙트럼 계수에 실수 곱 f(p)를 하고 격자로 */
  syn(a, b, f1, f2) { const { C } = this, z = [0, 1, 2, 3].map(() => new Float64Array(C)); for (let p = 0; p < C; p++) { z[0][p] = f1(p) * a[0][p]; z[1][p] = f1(p) * a[1][p]; z[2][p] = f2(p) * b[0][p]; z[3][p] = f2(p) * b[1][p]; } const g = [new Float64Array(C), new Float64Array(C)]; this.toGrid(...z, ...g); return g; }
  /** 준지균 오메가 방정식: ∇²w − k_d²w = (2f₀/(N²H)) [A₁ − A₂ − rζ₂ − ∇²J(ψ₂,ψ₁)], Aᵢ = 층 i의 절대와도 이류 v·∇(ζ+f) */
  omega() {
    this.fresh(); const { n, C, g, ps, K2, kx, ky, U, F, f0, N, H, beta, r } = this, [z1, z2] = this.syn([ps[0], ps[1]], [ps[2], ps[3]], p => -K2[p], p => -K2[p]), P = this.psi(), t = [0, 1, 2, 3].map(() => new Float64Array(C)), R = [new Float64Array(C), new Float64Array(C)];
    const Uy2 = U.map((u, j) => beta + F * u - this.Q1[j]); // U″
    const add = (fx, fy, lap) => { for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { g.a[p] = fx(p, y); g.b[p] = fy(p, y); } this.toSpec(g.a, g.b, t); for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { const s = lap ? -lap * K2[p] : 1; R[0][p] += s * -(kx[x] * t[1][p] + ky[y] * t[3][p]); R[1][p] += s * (kx[x] * t[0][p] + ky[y] * t[2][p]); } };
    add((p, y) => (g.u1[p] + U[y]) * z1[p] - g.u2[p] * z2[p], p => g.v1[p] * z1[p] - g.v2[p] * z2[p]); // ∇·(vζ) 차
    for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { g.a[p] = g.v1[p] * (beta - Uy2[y]) - g.v2[p] * beta - r * z2[p]; g.b[p] = 0; } this.toSpec(g.a, g.b, t); for (let p = 0; p < C; p++) { R[0][p] += t[0][p]; R[1][p] += t[1][p]; }
    add((p, y) => g.u2[p] * (P[0][p] - P[1][p]) , p => g.v2[p] * (P[0][p] - P[1][p]), -1); // −∇²[v₂·∇(ψ₁′−ψ₂′)]
    for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { g.a[p] = -g.v2[p] * U[y]; g.b[p] = 0; } this.toSpec(g.a, g.b, t); for (let p = 0; p < C; p++) { R[0][p] += K2[p] * t[0][p]; R[1][p] += K2[p] * t[1][p]; } // 기본 온도 경도의 이류
    const c = 2 * f0 / (N * N * H); for (let p = 0; p < C; p++) { const d = -c / (K2[p] + 2 * F); R[0][p] *= d; R[1][p] *= d; } const w = new Float64Array(C), z = new Float64Array(C); this.toGrid(R[0], R[1], z, z, w, new Float64Array(C)); return w;
  }
  psi() { const a = new Float64Array(this.C), b = new Float64Array(this.C); this.fresh(); this.toGrid(...this.ps, a, b); return [a, b]; }

  field(name) {
    this.fresh(); const { n, C, g, ps, K2, U, pb, f0, H, N, theta0, beta } = this, o = new Float32Array(C), each = f => { for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) o[p] = f(p, y); return o; }, th = theta0 * f0 / G / (H / 2);
    switch (name) {
      case 'u': return each(p => g.u2[p]); case 'v': return each(p => g.v2[p]); case 'u1': return each((p, y) => g.u1[p] + U[y]); case 'v1': return each(p => g.v1[p]);
      case 'z2': { const P = this.psi(); return each(p => f0 / G * P[1][p]); } case 'z1': { const P = this.psi(); return each((p, y) => f0 / G * (P[0][p] + pb[y])); } case 'z1p': { const P = this.psi(); return each(p => f0 / G * P[0][p]); }
      case 'temp': { const P = this.psi(); return each((p, y) => th * (P[0][p] - P[1][p] + pb[y])); } case 'tp': { const P = this.psi(); return each(p => th * (P[0][p] - P[1][p])); }
      case 'w': return Float32Array.from(this.omega());
      case 'zeta1': case 'zeta2': { const s = this.syn([ps[0], ps[1]], [ps[2], ps[3]], p => -K2[p], p => -K2[p]); const a = name === 'zeta1' ? s[0] : s[1]; return each(p => a[p]); }
      case 'tadv': { // 온도 이류 −v·∇θ. 두 층 평균 바람에 의한 이류는 아래층 바람에 의한 이류와 같다 [K/s]
        const { kx, ky } = this, d = [ps[0].map((v, p) => v - ps[2][p]), ps[1].map((v, p) => v - ps[3][p])], z = [0, 1, 2, 3].map(() => new Float64Array(C)); for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { z[0][p] = -kx[x] * d[1][p]; z[1][p] = kx[x] * d[0][p]; z[2][p] = -ky[y] * d[1][p]; z[3][p] = ky[y] * d[0][p]; }
        const a = new Float64Array(C), b = new Float64Array(C); this.toGrid(...z, a, b); return each((p, y) => -th * (g.u2[p] * a[p] + g.v2[p] * (b[p] - U[y]))); }
    }
    throw new Error('없는 장: ' + name);
  }
  grid() { return { nx: this.n, nz: this.n, xc: this.xc, zc: this.yc }; }
  health() { this.fresh(); const { g, C, n, U } = this; let m = 0; for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) m = Math.max(m, Math.hypot(g.u1[p] + U[y], g.v1[p]), Math.hypot(g.u2[p], g.v2[p])); return { ok: Number.isFinite(m) && m < 400, cfl: m * this.cfg.dt * this.kmax / 2.83, limit: 1, wind: m }; }

  /** 영역 평균 섭동 에너지 [m²/s²]와 변환·소산 [m²/s³] */
  budget() {
    this.fresh(); const { n, C, g, ps, K2, F, U, Uy, r, nu, q } = this; let ke1 = 0, ke2 = 0, ape = 0, fr = 0, df = 0;
    for (let p = 0; p < C; p++) { const a = ps[0][p] ** 2 + ps[1][p] ** 2, b = ps[2][p] ** 2 + ps[3][p] ** 2, d = (ps[0][p] - ps[2][p]) ** 2 + (ps[1][p] - ps[3][p]) ** 2; ke1 += 0.25 * K2[p] * a; ke2 += 0.25 * K2[p] * b; ape += 0.25 * F * d; fr += 0.5 * r * K2[p] * b; df -= 0.5 * nu * K2[p] ** 4 * (ps[0][p] * q[0][p] + ps[1][p] * q[1][p] + ps[2][p] * q[2][p] + ps[3][p] * q[3][p]); }
    const P = this.psi(); let bc = 0, bt = 0; for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) { bc += 0.5 * F * U[y] * g.v2[p] * P[0][p]; bt -= 0.5 * g.u1[p] * g.v1[p] * Uy[y]; }
    return { ke1, ke2, ape, energy: ke1 + ke2 + ape, bc: bc / C, bt: bt / C, fric: fr, diff: df };
  }
  /** 로스비 수: 상대와도 최댓값 / f₀ */
  rossby() { this.fresh(); const { ps, K2, U, Uy, f0, n } = this, [a, b] = this.syn([ps[0], ps[1]], [ps[2], ps[3]], p => -K2[p], p => -K2[p]); let m = 0; for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p++) m = Math.max(m, Math.abs(a[p] - Uy[y]), Math.abs(b[p])); return m / f0; }
  wind(x, y) { const { n, Lx, Ly, g } = this; x = ((x / Lx % 1) + 1) % 1 * n; y = ((y / Ly % 1) + 1) % 1 * n; const i = Math.floor(x) % n, j = Math.floor(y) % n, a = x - Math.floor(x), b = y - Math.floor(y), i2 = (i + 1) % n, j2 = (j + 1) % n, at = f => (1 - b) * ((1 - a) * f[j * n + i] + a * f[j * n + i2]) + b * ((1 - a) * f[j2 * n + i] + a * f[j2 * n + i2]); return [at(g.u2), at(g.v2)]; }
  /** 아래층 지균풍을 따라 입자 이동 (중점법) */
  move(parts, dt) { this.fresh(); const { Lx, Ly } = this; for (const q of parts) { const [u, v] = this.wind(q.x, q.z), [a, b] = this.wind(q.x + dt / 2 * u, q.z + dt / 2 * v); q.x = ((q.x + dt * a) % Lx + Lx) % Lx; q.z = ((q.z + dt * b) % Ly + Ly) % Ly; } }
}
