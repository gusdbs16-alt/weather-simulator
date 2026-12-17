// 구면 비발산 순압 와도방정식. 구면조화 의사스펙트럴(삼각 절단 T) + RK4. 명세 docs/specs/02-rossby-wave.md
//   ∂ζ/∂t = −∇·[v(ζ + f + f h/H)] − r(ζ − ζ̄) − ν∇⁴(ζ − ζ̄),  ζ̄ = 2α sin φ
// 계수: 정규화 ∫P²dμ = 1, F(λ) = F_0 + 2 Re Σ_m>0 F_m e^{imλ}
import { FFT } from './fft.js';
export const A = 6.371e6, OMEGA = 7.292e-5;

/** 가우스 절점과 가중치 (μ 오름차순) */
export function gauss(n) {
  const x = new Float64Array(n), w = new Float64Array(n);
  for (let i = 0; i < n; i++) { let z = -Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), d = 0;
    for (let it = 0; it < 50; it++) { let p = 1, q = 0; for (let j = 1; j <= n; j++) { const t = ((2 * j - 1) * z * p - (j - 1) * q) / j; q = p; p = t; } d = n * (z * p - q) / (z * z - 1); const dz = p / d; z -= dz; if (Math.abs(dz) < 1e-16) break; }
    x[i] = z; w[i] = 2 / ((1 - z * z) * d * d); }
  return { x, w };
}

export class Sphere {
  constructor({ T = 42, nlon = 128, nlat = 64, dt = 1800, spin = 1, U = 0, r = 0, nu = 0, H = 1e4 } = {}) {
    Object.assign(this, { T, nlon, nlat, spin, U, r, nu, H, t: 0, nx: nlon, nz: nlat }); this.cfg = { dt }; this.Om = OMEGA * spin; this.al = U / A;
    const g = gauss(nlat); this.mu = g.x; this.w = g.w; this.cos = g.x.map(m => Math.sqrt(1 - m * m)); this.fft = new FFT(nlon);
    this.at = new Int32Array(T + 2); for (let m = 0; m <= T; m++) this.at[m + 1] = this.at[m] + T - m + 1; const nc = this.nc = this.at[T + 1], half = this.half = nlat / 2;
    this.P = new Float64Array(nc * half); this.D = new Float64Array(nc * half); this.N = new Float64Array(nc); this.mm = new Int32Array(nc); this.nn = new Int32Array(nc);
    const eps = (n, m) => Math.sqrt((n * n - m * m) / (4 * n * n - 1)), q = new Float64Array(T + 3); // P̄ₙᵐ과 (1−μ²)dP̄/dμ
    for (let j = 0; j < half; j++) { const x = g.x[j], c = this.cos[j]; let pmm = Math.SQRT1_2;
      for (let m = 0; m <= T; m++) { if (m) pmm *= c * Math.sqrt((2 * m + 1) / (2 * m)); q[m] = pmm; q[m + 1] = x * pmm * Math.sqrt(2 * m + 3); for (let n = m + 2; n <= T + 1; n++) q[n] = (x * q[n - 1] - eps(n - 1, m) * q[n - 2]) / eps(n, m);
        for (let n = m; n <= T; n++) { const i = this.at[m] + n - m; this.P[i * half + j] = q[n]; this.D[i * half + j] = (n + 1) * eps(n, m) * (n > m ? q[n - 1] : 0) - n * eps(n + 1, m) * q[n + 1]; this.N[i] = n * (n + 1); this.mm[i] = m; this.nn[i] = n; } } }
    const z = () => [new Float64Array(nc), new Float64Array(nc)], G = () => new Float64Array(nlon * nlat); this.z = z(); this.zb = z(); this.zb[0][this.id(0, 1)] = 2 * this.al * Math.sqrt(2 / 3); // μ = √(2/3) P̄₁
    this.z[0].set(this.zb[0]); this.k = [z(), z(), z(), z()]; this.y = z(); this.psi = z(); this.gu = G(); this.gv = G(); this.gz = G(); this.f = G(); this.mt = null; for (let j = 0; j < nlat; j++) for (let i = 0; i < nlon; i++) this.f[j * nlon + i] = 2 * this.Om * this.mu[j];
    this.setDt(dt); this.lon = Float64Array.from({ length: nlon }, (_, i) => 360 * i / nlon); this.lat = g.x.map(m => Math.asin(m) * 180 / Math.PI); this.xc = this.lon;
    this.R = new Float64Array(nlon); this.I = new Float64Array(nlon); const L = nlat * (T + 1); this.F = [0, 1, 2, 3].map(() => new Float64Array(L)); this.dirty = true;
  }
  setDt(dt) { this.cfg.dt = dt; this.e = this.N.map(N => Math.exp(-(this.r + this.nu * (N / A / A) ** 2) * dt / 2)); }
  id(m, n) { return this.at[m] + n - m; }

  /** 계수 → 격자 두 장을 한 번에. da, db가 참이면 (1−μ²)d/dμ 를 합성 */
  synth(a, b, ga, gb, da, db) {
    const { T, half, nlat, nlon, P, D, at, F: [ar, ai, br, bi], R, I } = this, M = T + 1;
    for (const [c, r, i, d] of [[a, ar, ai, da], [b, br, bi, db]]) { const K = d ? D : P; r.fill(0); i.fill(0);
      for (let m = 0; m <= T; m++) for (let j = 0; j < half; j++) { let er = 0, ei = 0, or = 0, oi = 0; // 짝·홀 대칭
        for (let q = at[m], e = at[m + 1]; q < e; q += 2) { const p = K[q * half + j]; er += p * c[0][q]; ei += p * c[1][q]; } for (let q = at[m] + 1, e = at[m + 1]; q < e; q += 2) { const p = K[q * half + j]; or += p * c[0][q]; oi += p * c[1][q]; }
        const s = d ? -1 : 1, J = (nlat - 1 - j) * M + m; r[j * M + m] = er + or; i[j * M + m] = ei + oi; r[J] = s * (er - or); i[J] = s * (ei - oi); } }
    for (let j = 0; j < nlat; j++) { R.fill(0); I.fill(0); const o = j * M; R[0] = ar[o]; I[0] = br[o]; // a + i b
      for (let m = 1; m <= T; m++) { const p = ar[o + m], q = ai[o + m], s = br[o + m], t = bi[o + m]; R[m] = p - t; I[m] = q + s; R[nlon - m] = p + t; I[nlon - m] = s - q; }
      this.fft.run(R, I, 0, true); ga.set(R, j * nlon); gb.set(I, j * nlon); }
  }
  /** 격자 두 장 → 위도별 푸리에 계수 */
  rows(ga, gb) {
    const { T, nlat, nlon, F: [ar, ai, br, bi], R, I } = this, M = T + 1, q = 0.5 / nlon;
    for (let j = 0; j < nlat; j++) { const o = j * M; for (let i = 0; i < nlon; i++) { R[i] = ga[j * nlon + i]; I[i] = gb[j * nlon + i]; } this.fft.run(R, I, 0, false);
      for (let m = 0; m <= T; m++) { const l = m ? nlon - m : 0; ar[o + m] = q * (R[m] + R[l]); ai[o + m] = q * (I[m] - I[l]); br[o + m] = q * (I[m] + I[l]); bi[o + m] = q * (R[l] - R[m]); } }
  }
  /** 격자 → 계수 */
  analyse(g, out = [new Float64Array(this.nc), new Float64Array(this.nc)]) {
    this.rows(g, g); const { T, half, nlat, P, at, w, F: [r, i] } = this, M = T + 1;
    for (let m = 0; m <= T; m++) for (let q = at[m]; q < at[m + 1]; q++) { const s = (q - at[m]) & 1 ? -1 : 1; let x = 0, y = 0; for (let j = 0; j < half; j++) { const p = w[j] * P[q * half + j], a = j * M + m, b = (nlat - 1 - j) * M + m; x += p * (r[a] + s * r[b]); y += p * (i[a] + s * i[b]); } out[0][q] = x; out[1][q] = y; }
    return out;
  }
  /** ζ 계수에서 U = u cos φ, V = v cos φ, ζ 격자값 */
  winds(z) {
    const { psi, nc, N, mm, y } = this; for (let q = 0; q < nc; q++) { const c = N[q] ? -A * A / N[q] : 0; psi[0][q] = c * z[0][q]; psi[1][q] = c * z[1][q]; }
    const s = [new Float64Array(nc), new Float64Array(nc)], v = [new Float64Array(nc), new Float64Array(nc)]; for (let q = 0; q < nc; q++) { s[0][q] = -psi[0][q] / A; s[1][q] = -psi[1][q] / A; v[0][q] = -mm[q] * psi[1][q] / A; v[1][q] = mm[q] * psi[0][q] / A; }
    this.synth(s, v, this.gu, this.gv, true, false); this.synth(z, z, this.gz, this.gz, false, false);
  }
  tend(z, out) {
    this.winds(z); const { T, half, nlat, nlon, P, D, at, w, mu, gu, gv, gz, f, mt, F: [ar, ai, br, bi] } = this, n = nlon * nlat, M = T + 1;
    for (let i = 0; i < n; i++) { const q = gz[i] + f[i] + (mt ? mt[i] : 0); gu[i] *= q; gv[i] *= q; } this.rows(gu, gv); this.dirty = true;
    for (let m = 0; m <= T; m++) for (let q = at[m]; q < at[m + 1]; q++) { const s = (q - at[m]) & 1 ? -1 : 1; let x = 0, y = 0;
      for (let j = 0; j < half; j++) { const c = w[j] / (1 - mu[j] * mu[j]) / A, p = c * m * P[q * half + j], d = c * D[q * half + j], a = j * M + m, b = (nlat - 1 - j) * M + m;
        x += p * (ai[a] + s * ai[b]) + d * (br[a] - s * br[b]); y += -p * (ar[a] + s * ar[b]) + d * (bi[a] - s * bi[b]); }
      out[0][q] = x; out[1][q] = y; }
  }
  /** 감쇠는 ζ − ζ̄에만 적분인자로 정확히 적용하는 RK4 */
  step() {
    const { nc, z, zb, k, y, e } = this, dt = this.cfg.dt;
    this.tend(z, k[0]); for (const c of [0, 1]) for (let q = 0; q < nc; q++) y[c][q] = zb[c][q] + e[q] * (z[c][q] - zb[c][q] + 0.5 * dt * k[0][c][q]);
    this.tend(y, k[1]); for (const c of [0, 1]) for (let q = 0; q < nc; q++) y[c][q] = zb[c][q] + e[q] * (z[c][q] - zb[c][q]) + 0.5 * dt * k[1][c][q];
    this.tend(y, k[2]); for (const c of [0, 1]) for (let q = 0; q < nc; q++) y[c][q] = zb[c][q] + e[q] * (e[q] * (z[c][q] - zb[c][q]) + dt * k[2][c][q]);
    this.tend(y, k[3]); for (const c of [0, 1]) for (let q = 0; q < nc; q++) { const E = e[q]; z[c][q] = zb[c][q] + E * E * (z[c][q] - zb[c][q]) + dt / 6 * (E * E * k[0][c][q] + 2 * E * (k[1][c][q] + k[2][c][q]) + k[3][c][q]); }
    this.t += dt; this.dirty = true;
  }
  /** 산 높이 h(경도°, 위도°) [m] */
  setMountain(h) { const m = new Float64Array(this.nlon * this.nlat); this.h = m.slice(); for (let j = 0; j < this.nlat; j++) for (let i = 0; i < this.nlon; i++) { const q = j * this.nlon + i; this.h[q] = h(this.lon[i], this.lat[j]); m[q] = this.f[q] * this.h[q] / this.H; } const c = this.analyse(m); this.synth(c, c, m, m); this.mt = m; this.dirty = true; }
  fresh() { if (!this.dirty) return; this.winds(this.z); this.dirty = false; }

  /** 화면용 격자값. 섭동은 기본류(강체 회전)를 뺀 값 */
  field(name) {
    this.fresh(); const { nlon, nlat, gu, gv, gz, f, cos, mu, al, Om, psi } = this, o = new Float32Array(nlon * nlat), each = g => { for (let j = 0, q = 0; j < nlat; j++) for (let i = 0; i < nlon; i++, q++) o[q] = g(q, j); return o; };
    const syn = (a, d) => { const g = new Float64Array(o.length), h = new Float64Array(o.length); this.synth(a, a, g, h, d, d); return g; };
    const im = a => [a[1].map((v, q) => -v * this.mm[q]), a[0].map((v, q) => v * this.mm[q])];
    switch (name) {
      case 'u': return each((q, j) => gu[q] / cos[j]); case 'v': return each((q, j) => gv[q] / cos[j]); case 'up': return each((q, j) => gu[q] / cos[j] - al * A * cos[j]);
      case 'zeta': return each((q, j) => gz[q] - 2 * al * mu[j]); case 'abs': return each(q => gz[q] + f[q]);
      case 'psi': { const g = syn(psi); return each((q, j) => g[q] + al * A * A * mu[j]); } // ψ̄ = −αa² μ
      case 'psit': return Float32Array.from(syn(psi));
      case 'beta': return each((q, j) => -gv[q] / cos[j] * 2 * (Om + al) * cos[j] / A); // −v d(f+ζ̄)/dy
      case 'adv': { const g = syn(im(this.z)); return each((q, j) => -al * g[q]); } // −ū ∂ζ′/∂x
      case 'sum': { const b = this.field('beta'), a = this.field('adv'); return each(q => a[q] + b[q]); }
      case 'h': return Float32Array.from(this.h || o);
    }
    throw new Error('없는 장: ' + name);
  }
  grid() { return { nx: this.nlon, nz: this.nlat, xc: this.lon, zc: this.lat }; }
  health() { this.fresh(); const { nlon, nlat, gu, gv, cos, T } = this; let m = 0; for (let j = 0, q = 0; j < nlat; j++) for (let i = 0; i < nlon; i++, q++) m = Math.max(m, Math.hypot(gu[q], gv[q]) / cos[j]); return { ok: Number.isFinite(m) && m < 400, cfl: m * this.cfg.dt * T / A / 2.83, limit: 1, wind: m }; }
  /** 면적 평균 에너지 [m²/s²], 엔스트로피 [1/s²], 각운동량에 비례하는 ζ₁⁰ */
  totals() { const { nc, z, N, mm } = this; let e = 0, s = 0; for (let q = 1; q < nc; q++) { const p = (mm[q] ? 2 : 1) * (z[0][q] ** 2 + z[1][q] ** 2) / 4; s += p; if (N[q]) e += p * A * A / N[q]; } return { energy: e, enstrophy: s, am: z[0][this.id(0, 1)] }; }

  /** 바람 [m/s]을 (경도°, 위도°)로 쌍선형 보간 */
  wind(lon, lat) {
    const { nlon, nlat, gu, gv, cos } = this, la = this.lat; let x = ((lon % 360) + 360) % 360 / 360 * nlon, i = Math.floor(x), a = x - i, j = 0, b; i %= nlon; const i2 = (i + 1) % nlon;
    j = Math.min(Math.max(Math.floor((lat - la[0]) / (la[nlat - 1] - la[0]) * (nlat - 1)), 0), nlat - 2); while (j > 0 && la[j] > lat) j--; while (j < nlat - 2 && la[j + 1] < lat) j++; b = Math.min(Math.max((lat - la[j]) / (la[j + 1] - la[j]), 0), 1);
    const at = g => (1 - b) * ((1 - a) * g[j * nlon + i] + a * g[j * nlon + i2]) / cos[j] + b * ((1 - a) * g[(j + 1) * nlon + i] + a * g[(j + 1) * nlon + i2]) / cos[j + 1]; return [at(gu), at(gv)];
  }
  /** 입자 이동: 구면 위 중점법. 극을 지나도 되도록 3차원 벡터로 계산한다 */
  move(parts, dt) {
    this.fresh(); const R = Math.PI / 180, go = (l, p, u, v, d) => { const cl = Math.cos(l * R), sl = Math.sin(l * R), cp = Math.cos(p * R), sp = Math.sin(p * R), k = d / A, X = cp * cl + k * (-u * sl - v * sp * cl), Y = cp * sl + k * (u * cl - v * sp * sl), Z = sp + k * v * cp, n = Math.hypot(X, Y, Z); return [(Math.atan2(Y, X) / R + 360) % 360, Math.asin(Z / n) / R, X / n, Y / n, Z / n]; };
    for (const q of parts) { const [u, v] = this.wind(q.x, q.z), m = go(q.x, q.z, u, v, dt / 2), [a, b] = this.wind(m[0], m[1]); // 중간점의 속도 벡터로 처음 위치에서 이동
      const l = m[0] * R, p = m[1] * R, V = [-a * Math.sin(l) - b * Math.sin(p) * Math.cos(l), a * Math.cos(l) - b * Math.sin(p) * Math.sin(l), b * Math.cos(p)], c = Math.cos(q.z * R), X = [c * Math.cos(q.x * R), c * Math.sin(q.x * R), Math.sin(q.z * R)].map((s, i) => s + dt / A * V[i]), n = Math.hypot(...X);
      q.x = (Math.atan2(X[1], X[0]) / R + 360) % 360; q.z = Math.asin(X[2] / n) / R; }
  }
}
