// 공통 솔버: 2차원 비정역학 완전 압축성 방정식 (x–z 단면 또는 축대칭 r–z)
//
// 형태   유한체적 보존형. 셀이 갖는 질량 R, 온위 질량 T(=R·θ), 각운동량 질량 M(=R·r·v)이 예측 변수
// 격자   Arakawa C. 스칼라는 셀 중심, u는 x면, w는 z면. 간격이 변해도 됨
// 시간   RK3 + 음파 분할 (Klemp, Skamarock & Dudhia 2007, doi:10.1175/MWR3440.1 의 높이좌표 형태)
//        수평 음파는 전진-후진, 연직 음파는 음해(삼중대각)
// 이류   5차 풍상 플럭스
// 단위   SI. p'와 rho'는 정역학 기본장에서 벗어난 값
//
// 이 파일은 화면 코드를 모른다. Node 시험과 Web Worker가 같은 파일을 쓴다.

export const CONST = { g: 9.81, cp: 1004, Rd: 287, cv: 717, p0: 1e5 };
const H = 3; // 헤일로 두께

// 5차 풍상 면 값: 면은 q[c]와 q[c+s] 사이, v는 면을 지나는 흐름
function f5(q, c, s, v) {
  const a = q[c - 2 * s], b = q[c - s], d = q[c], e = q[c + s], f = q[c + 2 * s], g = q[c + 3 * s];
  const cen = 37 * (d + e) - 8 * (b + f) + a + g;
  const up = g - a - 5 * (f - b) + 10 * (e - d);
  return (v >= 0 ? cen - up : cen + up) / 60;
}

// 점착 벽 옆 면 값. 확산용 가상 셀(-u)을 이류 보간에 쓰면 벽 쪽에서 오는 흐름의 면 값이 부풀려진다(일정한 u에서 1.37배).
// 벽에서 첫 면은 2차 중앙, 둘째 면은 3차 풍상으로 낮춰 영역 안의 셀만 쓴다. d: 벽에서 센 면 번호(1, 2, …)
export function fWall(q, c, s, v, d) {
  if (d > 2) return f5(q, c, s, v);
  const m = q[c], e = q[c + s]; if (d < 2) return 0.5 * (m + e);
  const b = q[c - s], f = q[c + 2 * s], cen = 7 * (m + e) - b - f, up = f - b - 3 * (e - m);
  return (v >= 0 ? cen + up : cen - up) / 12;
}

export class Solver {
  /**
   * cfg: {
   *   xf, zf        면 좌표 배열 (길이 nx+1, nz+1) [m]
   *   dt, ns        큰 시간 간격 [s], 음파 소단계 수 (짝수)
   *   geom          'slab' | 'cyl'
   *   g, theta0     중력 [m/s2], 기본 온위 θ̄(z) [K]
   *   uniform       true면 기본장의 밀도·기압이 균일 (g = 0일 때)
   *   K, diffForm   점성 [m2/s], 'conservative' | 'straka'(ρK∇²φ)
   *   Kz            높이에 따른 점성 배율 함수 (선택)
   *   bc            {bottom, top, right}: 'free' | 'noslip'
   *   periodic      true면 x 방향 주기 경계 (평평한 x–z, 등간격 x만)
   *   swirl, wallOmega  각운동량 사용 여부, 벽의 각속도 [1/s]
   *   force         연직 단위질량 힘 b(x, z) [m/s2] (선택)
   *   terrain       지표 높이 h(x) [m] (선택, 평평한 면 좌표 zf를 위로 갈수록 펴지게 변형)
   * }
   */
  constructor(cfg) {
    const c0 = { geom: 'slab', g: CONST.g, theta0: () => 300, K: 0, diffForm: 'conservative', ns: 6, beta: 0.55, divDamp: 0.1, swirl: false, wallOmega: 0 };
    this.cfg = { ...c0, ...cfg, bc: { bottom: 'free', top: 'free', right: 'free', ...(cfg.bc || {}) } };
    const { xf, zf } = this.cfg;
    this.per = !!this.cfg.periodic; this.i0 = this.per ? 0 : 1; // 푸는 첫 u면 (주기 경계에서는 면 0도 풀고 면 nx에 베낀다)
    if (this.per && (this.cfg.geom !== 'slab' || this.cfg.terrain || this.cfg.K || this.cfg.swirl)) throw new Error('주기 경계는 평평한 x–z, K = 0, 회전 없음에서만 쓴다');
    const nx = this.nx = xf.length - 1, nz = this.nz = zf.length - 1;
    const NX = this.NX = nx + 2 * H + 1, NZ = this.NZ = nz + 2 * H + 1;
    this.N = NX * NZ;
    this.t = 0; this.steps = 0;
    // 수평 음파(양해법)의 안정 조건. 발산 감쇠 γ가 있으면 특성식 λ² − (2 − s(1+γ))λ + (1 − sγ) = 0, s = 4C² 에서
    // C·√(1+2γ) ≤ 1 이다. 확산 등 느린 항이 여유를 더 줄이므로 0.75를 넘으면 거부한다 (docs/reviews/20261217_stage1.md)
    this.n1 = Math.ceil(this.cfg.ns / 3);
    let dmin = Infinity; for (let i = 0; i < nx; i++) dmin = Math.min(dmin, xf[i + 1] - xf[i]);
    this.acoustic = 350 * this.cfg.dt * Math.max(1 / 3 / this.n1, 1 / this.cfg.ns) / dmin * Math.sqrt(1 + 2 * this.cfg.divDamp);
    if (this.acoustic > 0.75) throw new Error(`음파 쿠랑 수 ${this.acoustic.toFixed(2)}: dt를 줄이거나 ns를 늘려야 함`);
    const A = () => new Float64Array(this.N);
    for (const n of ['R', 'U', 'W', 'T', 'M', 'R0', 'U0', 'W0', 'T0', 'M0', 'u', 'w', 'th', 'm', 'mr', 'p', 'Uf', 'Om',
      'FR', 'FT', 'FU', 'FW', 'FM', 'rr', 'rt', 'ru', 'rw', 'rom', 'S', 'Rs', 'Ts', 'dp', 'dpd', 'Uavg', 'Oavg', 'cT',
      'fx', 'fz', 'thx', 'thz', 'low', 'dia', 'upp', 'gam', 'vol', 'Gu', 'Gw', 'Rb', 'pb', 'thb', 'thbu', 'thbw', 'rhob', 'bf', 'wt', 'zc'])
      this[n] = A();
    this._grid();
    this._base();
    this.R.set(this.Rb);
    for (let c = 0; c < this.N; c++) this.T[c] = this.Rb[c] * this.thb[c];
    this._prim();
  }

  id(i, k) { return (k + H) * this.NX + i + H; }

  _grid() {
    const { nx, nz, NX, cfg } = this, { xf, zf } = cfg;
    // 1차원 간격과 좌표를 헤일로까지 (벽에서 거울 대칭)
    const ext = (f, n) => {
      const d = new Float64Array(n + 2 * H + 1), x = new Float64Array(n + 2 * H + 1);
      const at = i => f[i + 1] - f[i];
      for (let i = -H; i <= n + H; i++) d[i + H] = at(i < 0 ? -1 - i : i >= n ? 2 * n - 1 - i : i);
      for (let i = 0; i < n; i++) x[i + H] = 0.5 * (f[i] + f[i + 1]);
      for (let m = 0; m < H; m++) { x[H - 1 - m] = 2 * f[0] - x[H + m]; x[H + n + m] = 2 * f[n] - x[H + n - 1 - m]; }
      x[n + 2 * H] = x[n + 2 * H - 1] + d[n + 2 * H - 1];
      return [d, x];
    };
    const [dx, xc] = ext(xf, nx), [dz, zc] = ext(zf, nz);
    this.dx = dx; this.xc = xc; this.dz = dz; this.zc1 = zc; this.xf = xf; this.zf = zf;
    const cyl = this.cyl = cfg.geom === 'cyl';
    this.Ac = new Float64Array(NX); this.Au = new Float64Array(NX); this.Xu = new Float64Array(NX); this.az = new Float64Array(NX);
    for (let j = 0; j < NX; j++) {
      const i = j - H;
      this.Ac[j] = cyl ? Math.abs(xc[j]) : 1;
      this.Xu[j] = j ? 0.5 * (dx[j - 1] + dx[j]) : dx[j];
      this.Au[j] = cyl ? (i >= 0 && i <= nx ? xf[i] : Math.abs(xc[j])) : 1;
      this.az[j] = this.Ac[j] * dx[j];
    }
    // 연직 좌표: 지형이 있으면 위로 갈수록 펴지는 좌표
    const h = cfg.terrain, top = zf[nz];
    const zfe = k => k < 0 ? 2 * zf[0] - zf[-k] : k > nz ? 2 * zf[nz] - zf[2 * nz - k] : zf[k];
    const ht = h ? Array.from({ length: NX }, (_, j) => h(xc[j])) : null;
    const zw = (j, k) => { const z = zfe(k); return ht ? z + ht[j] * (1 - Math.min(Math.max(z, 0), top) / top) : z; };
    this.terrain = !!h;
    this.Dz = h ? new Float64Array(this.N) : null; // u면·w면 모서리에서 (z_i − z_{i−1})
    for (let k = -H; k <= nz + H; k++) for (let j = 0; j < NX; j++) {
      const c = (k + H) * NX + j, G = h ? zw(j, k + 1) - zw(j, k) : dz[k + H];
      this.vol[c] = this.Ac[j] * dx[j] * G;
      this.zc[c] = h ? 0.5 * (zw(j, k) + zw(j, k + 1)) : zc[k + H];
      this.rhob[c] = G; // 잠시 셀 두께 보관
    }
    for (let c = 1; c < this.N; c++) {
      const G = this.rhob;
      this.Gu[c] = 0.5 * (G[c] + G[c - 1]);
      this.Gw[c] = c >= NX ? 0.5 * (G[c] + G[c - NX]) : G[c];
    }
    if (h) for (let k = -H; k <= nz + H; k++) for (let j = 1; j < NX; j++) this.Dz[(k + H) * NX + j] = zw(j, k) - zw(j - 1, k);
    this._zw = zw;
    this.Kc = new Float64Array(this.NZ); this.Kf = new Float64Array(this.NZ);
    for (let k = 0; k < this.NZ; k++) {
      const z = Math.min(Math.max(zc[k], zf[0]), top), z2 = Math.min(Math.max(zfe(k - H), zf[0]), top), q = cfg.Kz || (() => 1);
      this.Kc[k] = cfg.K * q(z); this.Kf[k] = cfg.K * q(z2);
    }
  }

  _base() {
    const { NX, NZ, N, cfg, nz } = this, { g, cp, p0, Rd, cv } = { ...CONST, g: cfg.g };
    const top = this.zf[nz], n = 4000, hz = top / n; // Exner 함수의 정역학 적분 (Simpson)
    const tab = new Float64Array(n + 1); tab[0] = 1;
    const th = z => cfg.theta0(Math.min(Math.max(z, 0), top));
    for (let i = 0; i < n; i++) {
      const z = i * hz;
      tab[i + 1] = tab[i] - g / cp * hz / 6 * (1 / th(z) + 4 / th(z + hz / 2) + 1 / th(z + hz));
    }
    const ex = z => { z = Math.min(Math.max(Math.abs(z), 0), z > top ? Math.max(2 * top - z, 0) : top); const s = Math.min(z / hz, n - 1e-9), i = Math.floor(s); return tab[i] + (s - i) * (tab[i + 1] - tab[i]); };
    this.exner = ex;
    this.gam1 = cp / cv;
    for (let k = 0; k < NZ; k++) for (let j = 0; j < NX; j++) {
      const c = k * NX + j, z = this.zc[c], zr = Math.abs(z) > top ? 2 * top - z : Math.abs(z);
      const t = th(zr), pi = ex(z);
      this.thb[c] = t;
      this.rhob[c] = p0 * Math.pow(pi, cv / Rd) / (Rd * t);
      this.Rb[c] = this.rhob[c] * this.vol[c];
      this.thbu[c] = th(0.5 * (zr + (j ? Math.abs(this.zc[c - 1]) : zr)));
      const zwf = this._zw(j, k - H);
      this.thbw[c] = th(Math.abs(zwf) > top ? 2 * top - zwf : Math.abs(zwf));
      this.bf[c] = cfg.force ? cfg.force(this.xc[j], Math.min(Math.max(zwf, 0), top)) : 0;
      this.pb[c] = this._pres(this.Rb[c] * t, this.vol[c]);
    }
  }

  /** 면 k가 가장 가까운 점착 벽에서 몇 번째인지 (점착 벽이 없으면 큰 값) */
  _wd(k) { const b = this.cfg.bc; return Math.min(b.bottom === 'noslip' ? k : 99, b.top === 'noslip' ? this.nz - k : 99); }

  _pres(T, V) { return CONST.p0 * Math.pow(CONST.Rd * T / (V * CONST.p0), this.gam1); }

  /** 온위 섭동을 초기화한다. 기압은 기본장 그대로 두고 밀도를 맞춘다 (p' = 0). */
  setTheta(fn) {
    for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) {
      const c = this.id(i, k), th = this.thb[c] + fn(this.xc[i + H], this.zc[c], this.exner(this.zc[c]));
      this.T[c] = this.Rb[c] * this.thb[c]; this.R[c] = this.T[c] / th;
    }
    this._prim();
  }

  /** 접선풍 v(r, z)와 그에 맞는 기압(선택)을 준다. */
  setSwirl(fn, pfn) {
    for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) {
      const c = this.id(i, k), r = this.xc[i + H], z = this.zc[c];
      if (pfn) {
        const p = this.pb[c] + pfn(r, z);
        this.T[c] = this.vol[c] * CONST.p0 / CONST.Rd * Math.pow(p / CONST.p0, 1 / this.gam1);
        this.R[c] = this.T[c] / this.thb[c];
      }
      this.M[c] = this.R[c] * r * fn(r, z);
    }
    this._prim();
  }

  _haloS(q, sBottom = 1, sTop = 1, surf = null) { // 셀 중심 변수. surf가 있으면 벽 값 2·surf − q
    const { nx, nz, NX } = this;
    for (let k = 0; k < nz; k++) {
      const a = this.id(0, k), b = a + nx;
      if (this.per) { for (let m = 1; m <= H; m++) q[a - m] = q[b - m]; for (let m = 0; m <= H; m++) q[b + m] = q[a + m]; continue; }
      q[a - 1] = q[a]; q[a - 2] = q[a + 1]; q[a - 3] = q[a + 2];
      q[b] = q[b - 1]; q[b + 1] = q[b - 2]; q[b + 2] = q[b - 3]; q[b + 3] = q[b - 4];
    }
    for (let m = 0; m < H; m++) {
      const g1 = (H - 1 - m) * NX, s1 = (H + m) * NX, g2 = (H + nz + m) * NX, s2 = (H + nz - 1 - m) * NX;
      for (let j = 0; j < NX; j++) {
        q[g1 + j] = sBottom > 0 ? q[s1 + j] : (surf ? 2 * surf[j] : 0) - q[s1 + j];
        q[g2 + j] = sTop > 0 ? q[s2 + j] : (surf ? 2 * surf[j] : 0) - q[s2 + j];
      }
    }
  }

  /** 보존 변수 → u, w, θ', m, p', 질량 플럭스 */
  _prim() {
    const { nx, nz, NX, N, R, U, W, T, u, w, th, thb, p, pb, vol, Uf, Om, Xu, Gw, cfg } = this;
    this._haloS(R);
    const nsB = cfg.bc.bottom === 'noslip' ? -1 : 1, nsT = cfg.bc.top === 'noslip' ? -1 : 1;
    for (let k = 0; k < nz; k++) {
      const a = this.id(0, k);
      for (let i = 0; i < nx; i++) {
        const c = a + i;
        th[c] = T[c] / R[c] - thb[c];
        p[c] = this._pres(T[c], vol[c]) - pb[c];
      }
      if (this.per) U[a + nx] = U[a]; else { U[a] = 0; U[a + nx] = 0; }
      for (let i = 0; i <= nx; i++) { const c = a + i; u[c] = U[c] / (0.5 * (R[c] + R[c - 1])); Uf[c] = U[c] / Xu[i + H]; }
      if (this.per) for (let m = 1; m <= H; m++) { u[a - m] = u[a + nx - m]; u[a + nx + m] = u[a + m]; }
      else for (let m = 1; m <= H; m++) { u[a - m] = -u[a + m]; u[a + nx + m] = -u[a + nx - m]; }
    }
    for (let m = 0; m < H; m++) for (let j = 0; j < NX; j++) {
      u[(H - 1 - m) * NX + j] = nsB * u[(H + m) * NX + j]; u[(H + nz + m) * NX + j] = nsT * u[(H + nz - 1 - m) * NX + j];
    }
    this._haloS(th); this._haloS(p);
    if (this.terrain) this._slope(Uf, this.S);
    for (let k = 0; k <= nz; k++) {
      const a = this.id(0, k);
      for (let i = 0; i < nx; i++) {
        const c = a + i, ma = 0.5 * (R[c] + R[c - NX]);
        if (k === 0 || k === nz) { Om[c] = 0; W[c] = this.terrain && k === 0 ? this.S[c] * Gw[c] : 0; }
        else Om[c] = W[c] / Gw[c] - this.S[c];
        w[c] = W[c] / ma;
      }
      if (this.per) for (let m = 0; m < H; m++) { w[a - 1 - m] = w[a + nx - 1 - m]; w[a + nx + m] = w[a + m]; }
      else for (let m = 0; m < H; m++) { w[a - 1 - m] = w[a + m]; w[a + nx + m] = w[a + nx - 1 - m]; }
    }
    for (let m = 1; m <= H; m++) for (let j = 0; j < NX; j++) {
      w[(H - m) * NX + j] = -w[(H + m) * NX + j]; w[(H + nz + m) * NX + j] = -w[(H + nz - m) * NX + j];
    }
    if (cfg.swirl) {
      const { M, m, mr, xc } = this;
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = this.id(i, k); m[c] = M[c] / R[c]; mr[c] = m[c] / (xc[i + H] * xc[i + H]); }
      if (!this.msurf) this.msurf = Float64Array.from(xc, r => cfg.wallOmega * r * r);
      this._haloS(m, nsB, nsT, this.msurf);
    }
  }

  /** 지형 경사에 의한 질량 플럭스 성분 (w면) */
  _slope(Uf, S) {
    const { nx, nz, NX, Gu, Dz } = this;
    for (let k = 0; k <= nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k); let s = 0;
      for (const e of [c, c + 1]) {
        const lo = Uf[e - NX] / Gu[e - NX], hi = Uf[e] / Gu[e];
        s += 0.5 * (k === 0 ? hi : k === nz ? lo : 0.5 * (lo + hi)) * Dz[e];
      }
      S[c] = s;
    }
  }

  /** 기압경도력 (u점, 셀 부피 적분). 지형이 있으면 좌표면 경사 보정 포함 */
  _pgfx(P, c) {
    const { NX, Au, Gu, Dz } = this, j = c % NX;
    if (!this.terrain) return -Au[j] * Gu[c] * (P[c] - P[c - 1]);
    const G = e => this.vol[e] / this.az[e % NX], k = (c - j) / NX - H;
    const row = e => 0.5 * (P[e] + P[e - 1]);
    const bot = k === 0 ? 1.5 * row(c) - 0.5 * row(c + NX) : 0.5 * (row(c) + row(c - NX));
    const topv = k === this.nz - 1 ? 1.5 * row(c) - 0.5 * row(c - NX) : 0.5 * (row(c) + row(c + NX));
    return -Au[j] * (G(c) * P[c] - G(c - 1) * P[c - 1] - Dz[c + NX] * topv + Dz[c] * bot);
  }

  /** 느린 과정의 경향: 이류, 확산, 부력, 원심력, 현재 기압경도력 */
  _slow() {
    const { nx, nz, NX, R, u, w, th, p, Uf, Om, FR, FT, FU, FW, fx, fz, Xu, Gw, dx, thbu, thbw, cfg, Rb, bf, az, Kc, Kf, xc } = this;
    const straka = cfg.diffForm === 'straka', K = cfg.K, g = cfg.g, cyl = this.cyl, swirl = cfg.swirl;
    // θ
    for (let k = 0; k <= nz; k++) { const a = this.id(0, k);
      for (let i = 0; i <= nx; i++) { const c = a + i;
        if (k < nz) fx[c] = Uf[c] * (f5(th, c - 1, 1, Uf[c]) + thbu[c]);
        if (i < nx) fz[c] = Om[c] * (f5(th, c - NX, NX, Om[c]) + thbw[c]);
      } }
    for (let k = 0; k < nz; k++) { const a = this.id(0, k);
      for (let i = 0; i < nx; i++) { const c = a + i;
        FR[c] = -(Uf[c + 1] - Uf[c] + Om[c + NX] - Om[c]);
        FT[c] = -(fx[c + 1] - fx[c] + fz[c + NX] - fz[c]) + (K ? this._diff(th, c, i, k, straka) : 0);
      } }
    // u: 셀 중심의 x 플럭스, 모서리의 z 플럭스
    for (let k = 0; k <= nz; k++) { const a = this.id(0, k);
      for (let i = 0; i <= nx; i++) { const c = a + i;
        if (k < nz && i < nx) { const F = 0.5 * (Uf[c] + Uf[c + 1]); fx[c] = F * f5(u, c, 1, F); }
        if (i >= this.i0 && i < nx) { const F = 0.5 * (Om[c] + (i ? Om[c - 1] : Om[c + nx - 1])); fz[c] = F * fWall(u, c - NX, NX, F, this._wd(k)); }
      }
      if (this.per) fx[a - 1] = fx[a + nx - 1]; }
    for (let k = 0; k < nz; k++) { const a = this.id(0, k), kk = k + H;
      for (let i = this.i0; i < nx; i++) { const c = a + i, j = i + H, mu = 0.5 * (R[c] + R[c - 1]);
        let F = -(fx[c] - fx[c - 1] + fz[c + NX] - fz[c]) + this._pgfx(p, c);
        if (K) {
          const r1 = straka ? mu : R[c], r0 = straka ? mu : R[c - 1];
          const mt = straka ? mu : 0.25 * (R[c] + R[c - 1] + R[c + NX] + R[c + NX - 1]), mb = straka ? mu : 0.25 * (R[c] + R[c - 1] + R[c - NX] + R[c - NX - 1]);
          F += Kc[kk] * (r1 * (u[c + 1] - u[c]) / (dx[j] * dx[j]) - r0 * (u[c] - u[c - 1]) / (dx[j - 1] * dx[j - 1]))
            + Kf[kk + 1] * mt * (u[c + NX] - u[c]) / (Gw[c + NX] * Gw[c + NX]) - Kf[kk] * mb * (u[c] - u[c - NX]) / (Gw[c] * Gw[c]);
          if (cyl) F -= Kc[kk] * mu * u[c] / (this.xf[i] * this.xf[i]);
        }
        if (swirl) { // 원심력 m²/r³를 양쪽 셀에서 구해 평균
          const a1 = this.m[c], a0 = this.m[c - 1], r1 = xc[j], r0 = xc[j - 1];
          F += 0.5 * (R[c] * a1 * a1 / (r1 * r1 * r1) + R[c - 1] * a0 * a0 / (r0 * r0 * r0));
        }
        FU[c] = F;
      } }
    // w
    for (let k = 0; k <= nz; k++) { const a = this.id(0, k);
      for (let i = 0; i <= nx; i++) { const c = a + i;
        if (k > 0 && k < nz) { const F = 0.5 * (Uf[c] + Uf[c - NX]); fx[c] = F * f5(w, c - 1, 1, F); }
        if (k < nz && i < nx) { const F = 0.5 * (Om[c] + Om[c + NX]); fz[c] = F * f5(w, c, NX, F); }
      } }
    for (let k = 1; k < nz; k++) { const a = this.id(0, k), kk = k + H;
      for (let i = 0; i < nx; i++) { const c = a + i, j = i + H, mw = 0.5 * (R[c] + R[c - NX]);
        let F = -(fx[c + 1] - fx[c] + fz[c] - fz[c - NX]) - az[j] * (p[c] - p[c - NX])
          - g * 0.5 * (R[c] - Rb[c] + R[c - NX] - Rb[c - NX]) + mw * bf[c];
        if (K) {
          const m1 = straka ? mw : 0.25 * (R[c] + R[c + 1] + R[c - NX] + R[c - NX + 1]), m0 = straka ? mw : 0.25 * (R[c] + R[c - 1] + R[c - NX] + R[c - NX - 1]);
          const rt = straka ? mw : R[c], rb = straka ? mw : R[c - NX];
          const ax = cyl && i === 0 ? 0 : 1;
          const gt = this.vol[c] / az[j], gb = this.vol[c - NX] / az[j];
          F += Kf[kk] * (m1 * (w[c + 1] - w[c]) / (Xu[j + 1] * Xu[j + 1]) - ax * m0 * (w[c] - w[c - 1]) / (Xu[j] * Xu[j]))
            + Kc[kk] * rt * (w[c + NX] - w[c]) / (gt * gt) - Kc[kk - 1] * rb * (w[c] - w[c - NX]) / (gb * gb);
        }
        FW[c] = F;
      } }
    if (swirl && K) this._diffM();
  }

  /** 스칼라 확산 (셀 부피 적분) */
  _diff(q, c, i, k, straka) {
    const { NX, R, Xu, Gw, Kc, Kf } = this, j = i + H, kk = k + H, r = R[c];
    const me = straka ? r : 0.5 * (r + R[c + 1]), mw = straka ? r : 0.5 * (r + R[c - 1]);
    const mt = straka ? r : 0.5 * (r + R[c + NX]), mb = straka ? r : 0.5 * (r + R[c - NX]);
    return Kc[kk] * (me * (q[c + 1] - q[c]) / (Xu[j + 1] * Xu[j + 1]) - mw * (q[c] - q[c - 1]) / (Xu[j] * Xu[j]))
      + Kf[kk + 1] * mt * (q[c + NX] - q[c]) / (Gw[c + NX] * Gw[c + NX]) - Kf[kk] * mb * (q[c] - q[c - NX]) / (Gw[c] * Gw[c]);
  }

  /** 각운동량의 점성: 반지름 방향 응력은 r³ ∂(M/r²)/∂r 이므로 강체 회전이면 0 */
  _diffM() {
    const { nx, nz, NX, R, m, mr, FM, Xu, Gw, Kc, Kf, xf, xc, dx, cfg } = this;
    const wall = cfg.bc.right === 'noslip';
    for (let k = 0; k < nz; k++) { const a = this.id(0, k), kk = k + H;
      const fr = i => {
        const c = a + i, j = i + H, r2 = xf[i] * xf[i];
        if (i === 0) return 0;
        if (i === nx) return wall ? Kc[kk] * R[c - 1] / dx[j - 1] * r2 * (cfg.wallOmega - mr[c - 1]) / (0.5 * dx[j - 1]) : 0;
        return Kc[kk] * 0.5 * (R[c] + R[c - 1]) / (Xu[j] * Xu[j]) * r2 * (mr[c] - mr[c - 1]);
      };
      let L = 0;
      for (let i = 0; i < nx; i++) { const c = a + i, E = fr(i + 1);
        FM[c] = E - L + Kf[kk + 1] * 0.5 * (R[c] + R[c + NX]) * (m[c + NX] - m[c]) / (Gw[c + NX] * Gw[c + NX])
          - Kf[kk] * 0.5 * (R[c] + R[c - NX]) * (m[c] - m[c - NX]) / (Gw[c] * Gw[c]);
        L = E;
      } }
  }

  /** RK 한 단계: 큰 시간 간격 DT를 음파 소단계 n번으로 적분 */
  _stage(DT, n) {
    const { nx, nz, NX, N, R, U, W, T, R0, U0, W0, T0, FR, FT, FU, FW, rr, rt, ru, rw, rom, S, Rs, Ts, dp, dpd, Uavg, Oavg, cT, Xu, Gw, p, pb, th, thb, thx, thz, az, gam, dia, upp, wt, cfg } = this;
    this._slow();
    const d = DT / n, b = cfg.beta, al = 1 - b, e = d * b, C2 = 0.5 * cfg.g * e * e, gm = this.gam1;
    for (let c = 0; c < N; c++) { rr[c] = R0[c] - R[c]; rt[c] = T0[c] - T[c]; ru[c] = U0[c] - U[c]; rw[c] = W0[c] - W[c]; }
    Uavg.fill(0); Oavg.fill(0);
    const S2 = this.S2 || (this.S2 = new Float64Array(N)), Uf2 = this.Uf2 || (this.Uf2 = new Float64Array(N));
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = this.id(i, k); cT[c] = gm * (p[c] + pb[c]) / T[c]; dp[c] = cT[c] * rt[c]; dpd[c] = dp[c]; }
    for (let k = 0; k < nz; k++) for (let i = 0; i <= nx; i++) { const c = this.id(i, k); thx[c] = 0.5 * (th[c] + thb[c] + th[c - 1] + thb[c - 1]); Uf2[c] = ru[c] / Xu[i + H]; }
    if (this.terrain) this._slope(Uf2, S2);
    for (let k = 0; k <= nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k); thz[c] = k === 0 || k === nz ? 0 : 0.5 * (th[c] + thb[c] + th[c - NX] + thb[c - NX]);
      rom[c] = k === 0 || k === nz ? 0 : rw[c] / Gw[c] - S2[c]; wt[c] = 0;
    }
    // 연직 음해 행렬의 소거 계수 (w̃ = W″/G)
    for (let k = 1; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), C1 = az[i + H] * e * e;
      const lo = -(C1 * cT[c - NX] * thz[c - NX] - C2), up = -(C1 * cT[c] * thz[c + NX] + C2);
      const di = Gw[c] + C1 * (cT[c] + cT[c - NX]) * thz[c];
      const den = k === 1 ? di : di - lo * gam[c - NX];
      dia[c] = den; upp[c] = lo; gam[c] = k === nz - 1 ? 0 : up / den;
    }
    for (let s = 0; s < n; s++) {
      for (let k = 0; k < nz; k++) { const a = this.id(0, k);
        if (this.per) dpd[a - 1] = dpd[a + nx - 1];
        for (let i = this.i0; i < nx; i++) { const c = a + i; ru[c] += d * (FU[c] + this._pgfx(dpd, c)); Uf2[c] = ru[c] / Xu[i + H]; Uavg[c] += Uf2[c]; }
        if (this.per) { const b = a + nx; ru[b] = ru[a]; Uf2[b] = Uf2[a]; Uavg[b] = Uavg[a]; } }
      if (this.terrain) this._slope(Uf2, S2);
      for (let k = 0; k < nz; k++) { const a = this.id(0, k);
        for (let i = 0; i < nx; i++) { const c = a + i, q = c + NX;
          const o1 = k === nz - 1 ? 0 : al * rom[q] - b * S2[q], o0 = k === 0 ? 0 : al * rom[c] - b * S2[c];
          Rs[c] = rr[c] + d * (FR[c] - (Uf2[c + 1] - Uf2[c]) - (o1 - o0));
          Ts[c] = rt[c] + d * (FT[c] - (Uf2[c + 1] * thx[c + 1] - Uf2[c] * thx[c]) - (o1 * thz[q] - o0 * thz[c]));
        } }
      for (let k = 1; k < nz; k++) { const a = this.id(0, k);
        for (let i = 0; i < nx; i++) { const c = a + i, m = c - NX;
          const rhs = rw[c] + d * FW[c] - d * az[i + H] * (b * (cT[c] * Ts[c] - cT[m] * Ts[m]) + al * (dp[c] - dp[m]))
            - d * 0.5 * cfg.g * (b * (Rs[c] + Rs[m]) + al * (rr[c] + rr[m]));
          wt[c] = (rhs - (k === 1 ? 0 : upp[c] * wt[m])) / dia[c];
        } }
      for (let k = nz - 2; k >= 1; k--) { const a = this.id(0, k); for (let i = 0; i < nx; i++) { const c = a + i; wt[c] -= gam[c] * wt[c + NX]; } }
      for (let k = 0; k < nz; k++) { const a = this.id(0, k);
        for (let i = 0; i < nx; i++) { const c = a + i, q = c + NX, w1 = k === nz - 1 ? 0 : wt[q], w0 = k === 0 ? 0 : wt[c];
          rr[c] = Rs[c] - e * (w1 - w0);
          rt[c] = Ts[c] - e * (w1 * thz[q] - w0 * thz[c]);
          const nd = cT[c] * rt[c]; dpd[c] = nd + cfg.divDamp * (nd - dp[c]); dp[c] = nd;
        } }
      for (let k = 1; k < nz; k++) { const a = this.id(0, k);
        for (let i = 0; i < nx; i++) { const c = a + i, on = wt[c] - S2[c]; Oavg[c] += al * rom[c] + b * on; rom[c] = on; rw[c] = wt[c] * Gw[c]; } }
    }
    if (cfg.swirl) { // 소단계 평균 질량 플럭스로 각운동량을 나른다
      const { Uf, Om, m, M, M0, FM, fx, fz } = this;
      for (let k = 0; k <= nz; k++) { const a = this.id(0, k);
        for (let i = 0; i <= nx; i++) { const c = a + i;
          if (k < nz) { const F = Uf[c] + Uavg[c] / n; fx[c] = F * f5(m, c - 1, 1, F); }
          if (i < nx) { const F = Om[c] + Oavg[c] / n; fz[c] = F * fWall(m, c - NX, NX, F, this._wd(k)); }
        } }
      for (let k = 0; k < nz; k++) { const a = this.id(0, k);
        for (let i = 0; i < nx; i++) { const c = a + i; M[c] = M0[c] + DT * (FM[c] - (fx[c + 1] - fx[c] + fz[c + NX] - fz[c])); } }
    }
    for (let c = 0; c < N; c++) { R[c] += rr[c]; T[c] += rt[c]; U[c] += ru[c]; W[c] += rw[c]; }
    this._prim();
  }

  step() {
    const { dt, ns } = this.cfg;
    this.R0.set(this.R); this.U0.set(this.U); this.W0.set(this.W); this.T0.set(this.T); this.M0.set(this.M);
    this._stage(dt / 3, this.n1);
    this._stage(dt / 2, Math.max(1, ns / 2));
    this._stage(dt, ns);
    this.t += dt; this.steps++;
  }

  // ---------- 진단 ----------

  /** 닫힌 영역의 총량 (축대칭은 2π를 뺀 값) */
  totals() {
    let mass = 0, theta = 0, ang = 0, ke = 0;
    for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) {
      const c = this.id(i, k); mass += this.R[c]; theta += this.T[c]; ang += this.M[c];
      const uu = 0.5 * (this.u[c] + this.u[c + 1]), ww = 0.5 * (this.w[c] + this.w[c + this.NX]), vv = this.cfg.swirl ? this.m[c] / this.xc[i + H] : 0;
      ke += 0.5 * this.R[c] * (uu * uu + ww * ww + vv * vv);
    }
    return { mass, theta, ang, ke };
  }

  /** 가장 큰 이류 쿠랑 수와 유효성 */
  health() {
    let cfl = 0, ok = true;
    for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) {
      const c = this.id(i, k), a = Math.abs(this.u[c]) / this.Xu[i + H] + Math.abs(this.w[c]) / this.Gw[c];
      if (!(a < 1e6)) ok = false; else if (a > cfl) cfl = a;
    }
    return { cfl: cfl * this.cfg.dt, ok };
  }

  /** 셀 중심 2차원 필드를 Float32Array(nx*nz)로. k=0이 최하층 */
  field(name) {
    const { nx, nz, NX, cfg } = this, o = new Float32Array(nx * nz), g = cfg.g;
    const get = {
      th: c => this.th[c], p: c => this.p[c],
      u: c => 0.5 * (this.u[c] + this.u[c + 1]), w: c => 0.5 * (this.w[c] + this.w[c + NX]),
      v: (c, i) => this.m[c] / this.xc[i + H], m: c => this.m[c],
      // 연직 가속도 성분 [m/s2]
      buoy: c => -g * (this.R[c] - this.Rb[c]) / this.R[c] + 0.5 * (this.bf[c] + this.bf[c + NX]),
      pgfz: (c, i, k) => { const s = k === 0 ? (this.p[c + NX] - this.p[c]) / this.Gw[c + NX] : k === nz - 1 ? (this.p[c] - this.p[c - NX]) / this.Gw[c] : (this.p[c + NX] - this.p[c - NX]) / (this.Gw[c] + this.Gw[c + NX]); return -s * this.vol[c] / this.R[c]; },
      net: (c, i, k) => get.buoy(c) + get.pgfz(c, i, k),
      // y방향 와도 ∂u/∂z − ∂w/∂x [1/s]
      vort: (c, i, k) => {
        const uz = k === 0 ? (get.u(c + NX) - get.u(c)) / this.Gw[c + NX] : k === nz - 1 ? (get.u(c) - get.u(c - NX)) / this.Gw[c] : (get.u(c + NX) - get.u(c - NX)) / (this.Gw[c] + this.Gw[c + NX]);
        const l = i === 0 ? 0 : get.w(c - 1), r = i === nx - 1 ? get.w(c) : get.w(c + 1);
        return uz - (r - (i === 0 ? get.w(c) : l)) / (i === 0 ? this.Xu[H + 1] : i === nx - 1 ? this.Xu[i + H] : this.Xu[i + H] + this.Xu[i + H + 1]);
      },
      // 부력의 수평 차이가 만드는 와도 생성률 −∂B/∂x [1/s2]
      baro: (c, i, k) => { const l = i === 0 ? c : c - 1, r = i === nx - 1 ? c : c + 1; return -(get.buoy(r) - get.buoy(l)) / (this.xc[(r % NX)] - this.xc[(l % NX)]); },
    };
    const f = get[name];
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) o[k * nx + i] = f(this.id(i, k), i, k);
    return o;
  }

  minmax(name) { const f = this.field(name); let a = Infinity, b = -Infinity; for (const v of f) { if (v < a) a = v; if (v > b) b = v; } return [a, b]; }
}

/** 등간격 면 좌표 */
export const uniform = (L, n) => Float64Array.from({ length: n + 1 }, (_, i) => L * i / n);

/** 0 근처는 간격 d0으로 촘촘하고 바깥으로 일정 비율로 넓어지는 면 좌표 (nFine칸까지 등간격) */
export function stretched(L, n, d0, nFine = 0) {
  const len = q => { let s = 0, d = d0; for (let i = 0; i < n; i++) { if (i >= nFine) d *= q; s += d; } return s; };
  let a = 1, b = 2; if (len(1) > L) throw new Error('stretched: 첫 간격이 너무 큼');
  for (let it = 0; it < 80; it++) { const m = 0.5 * (a + b); len(m) < L ? a = m : b = m; }
  const f = new Float64Array(n + 1); let d = d0;
  for (let i = 0; i < n; i++) { if (i >= nFine) d *= a; f[i + 1] = f[i] + d; }
  f[n] = L; return f;
}
