// 전선 형성: 2차원(x–z) 비정역학 Boussinesq Eady 문제. 명세 docs/specs/16-frontogenesis.md
// x는 푸리에 의사 스펙트럴(2/3 규칙), z는 균일 격자의 2차 차분. 상태는 x 스펙트럼으로 저장한다.
// η, ψ: 내부 면 j = 1..nz−2 (경계 0), v′, b′: 모든 면 j = 0..nz−1. 시간 적분은 Lawson 적분 인자 RK4 (초점성).
import { FFT } from '../../core/fft.js';

export const DAY = 86400, G = 9.81, THETA0 = 300;

export class Front {
  /** UH: 상단 기본 바람 [m/s], th0: 처음 지표 온위 섭동 진폭 [K], mode: mode.json의 해당 U_H 항목 (129면) */
  constructor({ UH = 20, th0 = 1, mode, nx = 256, nz = 65, Lx = 4e6, H = 1e4, f = 1e-4, N = 0.01, kappa = 5, dt = 100, nuHours = 3, nu } = {}) {
    Object.assign(this, { UH, nx, nz, Lx, H, f, N, kappa, lam: UH / H, dz: H / (nz - 1), t: 0 }); this.cfg = { dt };
    const C = nx * nz, Z = () => new Float64Array(C);
    this.C = C; this.fft = new FFT(nx);
    this.k = Float64Array.from({ length: nx }, (_, i) => 2 * Math.PI * (i < nx / 2 ? i : i - nx) / Lx);
    const cut = Math.floor((nx - 1) / 3); this.keep = Uint8Array.from({ length: nx }, (_, i) => (i < nx / 2 ? i : nx - i) <= cut ? 1 : 0); this.kmax = 2 * Math.PI * cut / Lx;
    this.nu = nu ?? (nuHours ? 1 / (nuHours * 3600) / this.kmax ** 8 : 0);
    this.xc = Float64Array.from({ length: nx }, (_, i) => i * Lx / nx); this.zc = Float64Array.from({ length: nz }, (_, j) => j * this.dz);
    this.U = this.zc.map(z => this.lam * z);
    // 상태 [ηr, ηi, vr, vi, br, bi] (스펙트럼, 행 j마다 nx개)
    const S = () => [Z(), Z(), Z(), Z(), Z(), Z()];
    this.q = S(); this.y = S(); this.kk = [S(), S(), S(), S()];
    this.ps = [Z(), Z()]; // ψ 스펙트럼
    this.g = { u: Z(), w: Z(), ex: Z(), ez: Z(), vx: Z(), vz: Z(), bx: Z(), bz: Z(), v: Z(), b: Z(), psi: Z(), eta: Z() }; // 격자 값
    this.wr = new Float64Array(nx); this.wi = new Float64Array(nx); this.wr2 = new Float64Array(nx); this.wi2 = new Float64Array(nx);
    this.tri(); this.setDt(dt);
    if (mode) this.seed(mode, th0);
    this.dirty = true;
  }
  setDt(dt) { this.cfg.dt = dt; this.e = this.k.map(k => Math.exp(-this.nu * k ** 8 * dt / 2)); }
  /** ∇²ψ = η의 삼중대각 행렬 (파수마다, 내부 면 nz−2개)을 미리 분해한다 (Thomas) */
  tri() {
    const { nx, nz, dz } = this, m = nz - 2, a = 1 / dz ** 2; this.cp = []; this.den = [];
    for (let i = 0; i < nx; i++) {
      const b = -2 * a - this.k[i] ** 2, cp = new Float64Array(m), den = new Float64Array(m);
      for (let j = 0; j < m; j++) { den[j] = b - (j ? a * cp[j - 1] : 0); cp[j] = a / den[j]; }
      this.cp.push(cp); this.den.push(den);
    }
  }
  /** 스펙트럼 η에서 ψ (경계 0) */
  invert(er, ei, pr, pi) {
    const { nx, nz, dz } = this, a = 1 / dz ** 2, m = nz - 2;
    for (let i = 0; i < nx; i++) {
      const cp = this.cp[i], den = this.den[i]; let r0 = 0, i0 = 0;
      for (let j = 0; j < m; j++) { const p = (j + 1) * nx + i; r0 = (er[p] - (j ? a * r0 : 0)) / den[j]; i0 = (ei[p] - (j ? a * i0 : 0)) / den[j]; pr[p] = r0; pi[p] = i0; }
      for (let j = m - 2; j >= 0; j--) { const p = (j + 1) * nx + i, q = p + nx; pr[p] -= cp[j] * pr[q]; pi[p] -= cp[j] * pi[q]; }
      pr[i] = pi[i] = pr[(nz - 1) * nx + i] = pi[(nz - 1) * nx + i] = 0;
    }
  }
  /** 행 j의 두 실수장 스펙트럼 (A, B)를 격자로: 복소 A + iB를 역변환 */
  toGrid2(Ar, Ai, Br, Bi, j, a, b) {
    const { nx, wr, wi } = this, o = j * nx;
    for (let i = 0; i < nx; i++) { wr[i] = Ar[o + i] - Bi[o + i]; wi[i] = Ai[o + i] + Br[o + i]; }
    this.fft.run(wr, wi, 0, true); for (let i = 0; i < nx; i++) { a[o + i] = wr[i]; b[o + i] = wi[i]; }
  }
  /** 행 j의 두 실수장 (a, b)를 스펙트럼으로 (nx로 나누고 2/3 마스크) */
  toSpec2(a, b, j, Ar, Ai, Br, Bi) {
    const { nx, wr, wi, keep } = this, o = j * nx, s = 1 / nx;
    for (let i = 0; i < nx; i++) { wr[i] = a[o + i]; wi[i] = b[o + i]; }
    this.fft.run(wr, wi, 0, false);
    for (let i = 0; i < nx; i++) { const m = (nx - i) % nx, cr = wr[i], ci = wi[i], dr = wr[m], di = -wi[m], K = keep[i] * s * 0.5; Ar[o + i] = K * (cr + dr); Ai[o + i] = K * (ci + di); Br[o + i] = K * (ci - di); Bi[o + i] = -K * (cr - dr); }
  }
  /** 우변 R(q): 이류, 선형 교환 항, 연직 확산 (초점성 제외). o = [dηr, dηi, dvr, dvi, dbr, dbi] */
  tend(q, o) {
    const { nx, nz, dz, f, N, lam, kappa, U, k, g, ps } = this, [er, ei, vr, vi, br, bi] = q, [pr, pi] = ps, J = nz - 1, h2 = 1 / (2 * dz), d2 = kappa / dz ** 2;
    this.invert(er, ei, pr, pi);
    // 스펙트럼 도함수 → 격자. 임시로 o를 작업 공간으로 쓴다
    const [tr, ti, sr, si, xr, xi] = o;
    for (let j = 0; j <= J; j++) {
      const P = j * nx;
      for (let i = 0; i < nx; i++) {
        const p = P + i; let ur, ui;
        if (j === 0) { ur = (4 * pr[p + nx] - pr[p + 2 * nx]) * h2; ui = (4 * pi[p + nx] - pi[p + 2 * nx]) * h2; }
        else if (j === J) { ur = (pr[p - 2 * nx] - 4 * pr[p - nx]) * h2; ui = (pi[p - 2 * nx] - 4 * pi[p - nx]) * h2; }
        else { ur = (pr[p + nx] - pr[p - nx]) * h2; ui = (pi[p + nx] - pi[p - nx]) * h2; }
        tr[p] = ur; ti[p] = ui; sr[p] = k[i] * pi[p]; si[p] = -k[i] * pr[p]; // u′ = ψ_z, w = −ikψ
      }
      this.toGrid2(tr, ti, sr, si, j, g.u, g.w);
      for (let i = 0; i < nx; i++) { const p = P + i; tr[p] = -k[i] * vi[p]; ti[p] = k[i] * vr[p]; sr[p] = -k[i] * bi[p]; si[p] = k[i] * br[p]; } // v_x, b_x
      this.toGrid2(tr, ti, sr, si, j, g.vx, g.bx);
      if (j > 0 && j < J) {
        for (let i = 0; i < nx; i++) { const p = P + i; tr[p] = (vr[p + nx] - vr[p - nx]) * h2; ti[p] = (vi[p + nx] - vi[p - nx]) * h2; sr[p] = (br[p + nx] - br[p - nx]) * h2; si[p] = (bi[p + nx] - bi[p - nx]) * h2; }
        this.toGrid2(tr, ti, sr, si, j, g.vz, g.bz);
        const up = j + 1 < J, dn = j - 1 > 0;
        for (let i = 0; i < nx; i++) { const p = P + i; tr[p] = -k[i] * ei[p]; ti[p] = k[i] * er[p]; sr[p] = ((up ? er[p + nx] : 0) - (dn ? er[p - nx] : 0)) * h2; si[p] = ((up ? ei[p + nx] : 0) - (dn ? ei[p - nx] : 0)) * h2; }
        this.toGrid2(tr, ti, sr, si, j, g.ex, g.ez);
      }
    }
    // 비선형 이류 (격자) → 스펙트럼
    const nv = g.ex, nb = g.ez, ne = g.vz; // 다 쓴 배열을 다시 쓴다
    for (let j = 0; j <= J; j++) {
      const P = j * nx, inner = j > 0 && j < J;
      for (let i = 0; i < nx; i++) {
        const p = P + i, u = g.u[p], w = inner ? g.w[p] : 0;
        const a = inner ? -(u * g.ex[p] + w * g.ez[p]) : 0;
        nv[p] = -(u * g.vx[p] + w * (inner ? g.vz[p] : 0)); nb[p] = -(u * g.bx[p] + w * (inner ? g.bz[p] : 0)); ne[p] = a;
      }
    }
    const Ner = this.wbuf ??= [new Float64Array(this.C), new Float64Array(this.C), new Float64Array(this.C), new Float64Array(this.C), new Float64Array(this.C), new Float64Array(this.C)];
    const zero = this.zero ??= new Float64Array(this.C), junk = this.junk ??= [new Float64Array(this.C), new Float64Array(this.C)];
    for (let j = 0; j <= J; j++) { this.toSpec2(ne, nv, j, Ner[0], Ner[1], Ner[2], Ner[3]); this.toSpec2(nb, zero, j, Ner[4], Ner[5], junk[0], junk[1]); }
    // 선형 항과 확산 (스펙트럼)
    const [oer, oei, ovr, ovi, obr, obi] = o;
    for (let j = 0; j <= J; j++) {
      const P = j * nx, Uj = U[j], inner = j > 0 && j < J;
      for (let i = 0; i < nx; i++) {
        const p = P + i, kx = k[i];
        // u′ 스펙트럼 (ψ_z)
        let ur, ui;
        if (j === 0) { ur = (4 * pr[p + nx] - pr[p + 2 * nx]) * h2; ui = (4 * pi[p + nx] - pi[p + 2 * nx]) * h2; }
        else if (j === J) { ur = (pr[p - 2 * nx] - 4 * pr[p - nx]) * h2; ui = (pi[p - 2 * nx] - 4 * pi[p - nx]) * h2; }
        else { ur = (pr[p + nx] - pr[p - nx]) * h2; ui = (pi[p + nx] - pi[p - nx]) * h2; }
        // v′, b′의 연직 확산 (경계는 가상점 q₋₁ = q₁)
        const lap = (a) => j === 0 ? 2 * (a[p + nx] - a[p]) : j === J ? 2 * (a[p - nx] - a[p]) : a[p + nx] - 2 * a[p] + a[p - nx];
        const dvr = Ner[2][p] + kx * Uj * vi[p] - f * ur + d2 * lap(vr), dvi = Ner[3][p] - kx * Uj * vr[p] - f * ui + d2 * lap(vi);
        // −N²w = ikN²ψ
        const dbr = Ner[4][p] + kx * Uj * bi[p] + f * lam * vr[p] - kx * N * N * pi[p] + d2 * lap(br), dbi = Ner[5][p] - kx * Uj * br[p] + f * lam * vi[p] + kx * N * N * pr[p] + d2 * lap(bi);
        let der = 0, dei = 0;
        if (inner) {
          const eu = j + 1 < J ? 1 : 0, ed = j - 1 > 0 ? 1 : 0;
          der = Ner[0][p] + kx * Uj * ei[p] + f * (vr[p + nx] - vr[p - nx]) * h2 + kx * bi[p] + d2 * (eu * er[p + nx] - 2 * er[p] + ed * er[p - nx]);
          dei = Ner[1][p] - kx * Uj * er[p] + f * (vi[p + nx] - vi[p - nx]) * h2 - kx * br[p] + d2 * (eu * ei[p + nx] - 2 * ei[p] + ed * ei[p - nx]);
        }
        const K = this.keep[i];
        oer[p] = K * der; oei[p] = K * dei; ovr[p] = K * dvr; ovi[p] = K * dvi; obr[p] = K * dbr; obi[p] = K * dbi;
      }
    }
  }
  /** Lawson 적분 인자 RK4 (명세 16 수치 방법) */
  step() {
    const { C, q, kk, y, e, nx } = this, dt = this.cfg.dt, L = [0, 1, 2, 3, 4, 5], E = p => e[p % nx];
    this.tend(q, kk[0]); for (const c of L) { const a = q[c], b = kk[0][c], o = y[c]; for (let p = 0; p < C; p++) o[p] = E(p) * (a[p] + 0.5 * dt * b[p]); }
    this.tend(y, kk[1]); for (const c of L) { const a = q[c], b = kk[1][c], o = y[c]; for (let p = 0; p < C; p++) o[p] = E(p) * a[p] + 0.5 * dt * b[p]; }
    this.tend(y, kk[2]); for (const c of L) { const a = q[c], b = kk[2][c], o = y[c]; for (let p = 0; p < C; p++) { const x = E(p); o[p] = x * (x * a[p] + dt * b[p]); } }
    this.tend(y, kk[3]); for (const c of L) { const a = q[c], k0 = kk[0][c], k1 = kk[1][c], k2 = kk[2][c], k3 = kk[3][c]; for (let p = 0; p < C; p++) { const x = E(p); a[p] = x * x * a[p] + dt / 6 * (x * x * k0[p] + 2 * x * (k1[p] + k2[p]) + k3[p]); } }
    this.t += dt; this.dirty = true;
  }
  /** 처음 상태: 지표 b′ = (gθ′₀/θ₀) cos k₁x인 선형 모드 (mode.json, 129면에서 보간 없이 골라 씀) */
  seed(mode, th0) {
    const { nx, nz } = this, A = G * th0 / THETA0, s = (mode.nz - 1) / (nz - 1);
    if (!Number.isInteger(s)) throw new Error('모드 파일의 면 수가 격자와 맞지 않음');
    const [er, ei, vr, vi, br, bi] = this.q, [pr, pi] = this.ps;
    for (const a of [...this.q, pr, pi]) a.fill(0);
    for (let j = 0; j < nz; j++) {
      const m = j * s, p1 = j * nx + 1, pm = j * nx + nx - 1;
      const set = (Ar, Ai, src) => { const re = 0.5 * A * src[0][m], im = 0.5 * A * src[1][m]; Ar[p1] = re; Ai[p1] = im; Ar[pm] = re; Ai[pm] = -im; };
      set(vr, vi, mode.v); set(br, bi, mode.b); set(pr, pi, mode.psi);
    }
    // η = 이 모델의 이산 라플라시안(ψ) — 역변환과 일치하게
    const { dz, k } = this, a = 1 / dz ** 2;
    for (let j = 1; j < nz - 1; j++) for (const i of [1, nx - 1]) { const p = j * nx + i; er[p] = a * (pr[p + nx] - 2 * pr[p] + pr[p - nx]) - k[i] ** 2 * pr[p]; ei[p] = a * (pi[p + nx] - 2 * pi[p] + pi[p - nx]) - k[i] ** 2 * pi[p]; }
    this.dirty = true;
  }
  /** 격자 값 갱신: ψ, η, u′, w, v′, b′ (모든 면) */
  fresh() {
    if (!this.dirty) return; const { nx, nz, dz, k, g, ps } = this, [er, ei, vr, vi, br, bi] = this.q, [pr, pi] = ps, J = nz - 1, h2 = 1 / (2 * dz);
    this.invert(er, ei, pr, pi); const tr = new Float64Array(nx * nz), ti = new Float64Array(nx * nz), sr = new Float64Array(nx * nz), si = new Float64Array(nx * nz);
    for (let j = 0; j <= J; j++) {
      const P = j * nx;
      for (let i = 0; i < nx; i++) { const p = P + i; let ur, ui; if (j === 0) { ur = (4 * pr[p + nx] - pr[p + 2 * nx]) * h2; ui = (4 * pi[p + nx] - pi[p + 2 * nx]) * h2; } else if (j === J) { ur = (pr[p - 2 * nx] - 4 * pr[p - nx]) * h2; ui = (pi[p - 2 * nx] - 4 * pi[p - nx]) * h2; } else { ur = (pr[p + nx] - pr[p - nx]) * h2; ui = (pi[p + nx] - pi[p - nx]) * h2; } tr[p] = ur; ti[p] = ui; sr[p] = k[i] * pi[p]; si[p] = -k[i] * pr[p]; }
      this.toGrid2(tr, ti, sr, si, j, g.u, g.w);
      this.toGrid2(vr, vi, br, bi, j, g.v, g.b);
      this.toGrid2(pr, pi, er, ei, j, g.psi, g.eta);
      for (let i = 0; i < nx; i++) { const p = P + i; tr[p] = -k[i] * vi[p]; ti[p] = k[i] * vr[p]; sr[p] = -k[i] * bi[p]; si[p] = k[i] * br[p]; }
      this.toGrid2(tr, ti, sr, si, j, g.vx, g.bx);
    }
    for (let i = 0; i < nx; i++) { g.eta[i] = g.eta[J * nx + i] = 0; g.w[i] = g.w[J * nx + i] = 0; }
    this.dirty = false;
  }
  /** 행 j의 두 스펙트럼 내적 (1/nx)Σᵢ aᵢbᵢ (파스발) */
  dot(ar, ai, br, bi, j) { const { nx } = this, o = j * nx; let s = 0; for (let i = 0; i < nx; i++) s += ar[o + i] * br[o + i] + ai[o + i] * bi[o + i]; return s; }
  /** u′ = ∂ψ/∂z 스펙트럼 (행 j) */
  uSpec(j, i) { const { nx, nz, dz } = this, [pr, pi] = this.ps, p = j * nx + i, h2 = 1 / (2 * dz), J = nz - 1;
    if (j === 0) return [(4 * pr[p + nx] - pr[p + 2 * nx]) * h2, (4 * pi[p + nx] - pi[p + 2 * nx]) * h2];
    if (j === J) return [(pr[p - 2 * nx] - 4 * pr[p - nx]) * h2, (pi[p - 2 * nx] - 4 * pi[p - nx]) * h2];
    return [(pr[p + nx] - pr[p - nx]) * h2, (pi[p + nx] - pi[p - nx]) * h2]; }
  /** 에너지 수지 (명세 16 F3): E [m⁴ s⁻²], C·D [m⁴ s⁻³] (단위 길이 y당). 스펙트럼에서 파스발로 계산 */
  budget() {
    const { nx, nz, dz, N, f, lam, kappa, nu, k, Lx } = this, [er, ei, vr, vi, br, bi] = this.q, [pr, pi] = this.ps, J = nz - 1, d2 = kappa / dz ** 2;
    this.invert(er, ei, pr, pi);
    let E = 0, C = 0, D = 0;
    for (let j = 0; j <= J; j++) {
      const wt = j === 0 || j === J ? 0.5 : 1, P = j * nx; let ek = 0, ev = 0, eb = 0, c1 = 0, c2 = 0, dv = 0, db = 0, de = 0;
      for (let i = 0; i < nx; i++) {
        const p = P + i, hv = nu * k[i] ** 8;
        ev += vr[p] ** 2 + vi[p] ** 2; eb += br[p] ** 2 + bi[p] ** 2; c2 += vr[p] * br[p] + vi[p] * bi[p];
        const lap = a => j === 0 ? 2 * (a[p + nx] - a[p]) : j === J ? 2 * (a[p - nx] - a[p]) : a[p + nx] - 2 * a[p] + a[p - nx];
        dv += vr[p] * (d2 * lap(vr) - hv * vr[p]) + vi[p] * (d2 * lap(vi) - hv * vi[p]);
        db += br[p] * (d2 * lap(br) - hv * br[p]) + bi[p] * (d2 * lap(bi) - hv * bi[p]);
        if (j > 0 && j < J) {
          ek += pr[p] * er[p] + pi[p] * ei[p];
          const [ur, ui] = this.uSpec(j, i), wr = k[i] * pi[p], wi = -k[i] * pr[p]; c1 += ur * wr + ui * wi;
          const eu = j + 1 < J ? 1 : 0, ed = j - 1 > 0 ? 1 : 0, le = q => d2 * (eu * q[p + nx] - 2 * q[p] + ed * q[p - nx]);
          de += pr[p] * (le(er) - hv * er[p]) + pi[p] * (le(ei) - hv * ei[p]);
        }
      }
      E += dz * (-0.5 * ek + wt * (0.5 * ev + 0.5 * eb / N ** 2)); C += dz * (-lam * c1 + wt * f * lam / N ** 2 * c2); D += dz * (-de + wt * (dv + db / N ** 2));
    }
    return { E: E * Lx, C: C * Lx, D: D * Lx };
  }
  /** 화면·검증 진단 (명세 16): 경계 면의 전선 강도 G, 와도/f, 전선 폭, 진동 지수 R, 국지 q_b·Ri의 최솟값, ∫∫wb′ */
  diag() {
    this.fresh(); const { nx, nz, dz, f, N, lam, Lx, g, k } = this, J = nz - 1, k1 = 2 * Math.PI / Lx, d = Lx / nx;
    const edge = j => {
      const o = j * nx; let mean = 0, sd = 0, m = 0, im = 0, zmax = 0, tv = 0, hi = -Infinity, lo = Infinity;
      for (let i = 0; i < nx; i++) { const bx = g.bx[o + i]; mean += g.b[o + i] / nx; if (Math.abs(bx) > m) { m = Math.abs(bx); im = i; } zmax = Math.max(zmax, g.vx[o + i]); tv += Math.abs(g.bx[o + (i + 1) % nx] - bx); hi = Math.max(hi, bx); lo = Math.min(lo, bx); }
      for (let i = 0; i < nx; i++) sd += (g.b[o + i] - mean) ** 2 / nx;
      let a = 0, b = 0; while (a < nx / 2 && Math.abs(g.bx[o + (im - a - 1 + nx) % nx]) >= m / 2) a++; while (b < nx / 2 && Math.abs(g.bx[o + (im + b + 1) % nx]) >= m / 2) b++;
      return { G: m / (Math.SQRT2 * k1 * Math.sqrt(sd)), z: zmax / f, width: (a + b + 1) * d, R: hi > lo ? tv / (2 * (hi - lo)) : 1, sd };
    };
    // w_x (격자): 스펙트럼 −ik(ikψ) = k²ψ
    const [pr, pi] = this.ps, wx = this.wx ??= new Float64Array(this.C), tmp = this.tmp ??= [new Float64Array(this.C), new Float64Array(this.C)];
    for (let j = 0; j <= J; j++) { const P = j * nx; for (let i = 0; i < nx; i++) { tmp[0][P + i] = k[i] ** 2 * pr[P + i]; tmp[1][P + i] = k[i] ** 2 * pi[P + i]; } this.toGrid2(tmp[0], tmp[1], this.zero ??= new Float64Array(this.C), this.zero, j, wx, this.junkg ??= new Float64Array(this.C)); }
    let qmin = Infinity, rxz = Infinity, rloc = Infinity, wb = 0;
    for (let j = 0; j <= J; j++) for (let i = 0; i < nx; i++) {
      const p = j * nx + i, inner = j > 0 && j < J, vz = inner ? (g.v[p + nx] - g.v[p - nx]) / (2 * dz) : 0, bz = inner ? (g.b[p + nx] - g.b[p - nx]) / (2 * dz) : 0;
      const eta = inner ? g.eta[p] : 0, uz = eta + (inner ? wx[p] : 0), n2 = N * N + bz, sh = (lam + uz) ** 2;
      qmin = Math.min(qmin, (f + g.vx[p]) * n2 - vz * g.bx[p] - f * lam * (lam + eta));
      rxz = Math.min(rxz, n2 / sh); rloc = Math.min(rloc, n2 / (sh + vz * vz));
      if (inner) wb += g.w[p] * g.b[p];
    }
    return { sfc: edge(0), top: edge(J), qmin, rixz: rxz, riloc: rloc, wb: wb * d * dz, q0: f * (N * N - lam * lam) };
  }
  /** 쿠랑 수 (명세 16): Δt(max|U + u′|k_max + max|w|/Δz + ω_g)/2√2 */
  health() {
    this.fresh(); const { g, C, nx, U, N, H, kmax, dz } = this; let a = 0, b = 0;
    for (let p = 0; p < C; p++) { const j = (p / nx) | 0, s = Math.abs(U[j] + g.u[p]); if (!(s <= a)) a = s; const w = Math.abs(g.w[p]); if (!(w <= b)) b = w; }
    const og = N * kmax / Math.hypot(kmax, Math.PI / H), cfl = this.cfg.dt * (a * kmax + b / dz + og) / (2 * Math.SQRT2);
    return { ok: Number.isFinite(a) && Number.isFinite(b) && a < 400, cfl, limit: 1, wind: a };
  }
}
