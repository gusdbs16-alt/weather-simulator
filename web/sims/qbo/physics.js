// 준2년 진동: Plumb (1977)의 1차원 부시네스크 파동–평균류 모형. 명세 docs/specs/18-qbo.md
// ∂ū/∂t = ν∂²ū/∂z² − ∂F/∂z,  F = Σ A_i exp(−∫g̃_i dz),  g̃_i = min(Nα/(k(c_i − ū)²), g_max)
// 유한 체적(ū는 칸 중심, F와 확산 플럭스는 칸 면), 확산은 Crank–Nicolson, 파 강제는 AB2 (첫 단계 전진 오일러).
export const DAY = 86400, YEAR = 365 * DAY, MONTH = YEAR / 12;
export const N = 0.02, ALPHA = 1 / (10 * DAY), KW = 2 * Math.PI / 4e7, NU = 0.3, Z0 = 17e3; // 부력 진동수 [s⁻¹], 뉴턴 냉각 [s⁻¹], 동서 파수 [m⁻¹], 확산 [m² s⁻¹], 바닥 고도 [m]
export const A0 = 1.75e-2; // 기본 바닥 플럭스 A [m² s⁻²]. 주기 약 28개월이 되도록 서버 시험 계산으로 고름 (docs/reviews/20261218_qbo.md)

export class Qbo {
  /**
   * @param {{A?: number, c?: number, west?: boolean, dz?: number, dt?: number, ztop?: number, sign?: number, months?: number}} o
   *   A: 바닥 플럭스 크기 [m² s⁻²], c: 위상속도 크기 [m/s], west: 서진파 켬, sign: 처음 섭동의 부호, months: 화면 기록 길이
   */
  constructor({ A = A0, c = 30, west = true, dz = 100, dt = 3600, ztop = 18e3, sign = 1, months = 240 } = {}) {
    const K = Math.round(ztop / dz);
    Object.assign(this, { A, c, west, dz, ztop, K, t: 0, n: 0, gmax: 30 / dz });
    this.cfg = { dt };
    this.waves = [{ A, c }, ...(west ? [{ A: -A, c: -c }] : [])];
    this.zc = Float64Array.from({ length: K }, (_, k) => (k + 0.5) * dz); // 칸 중심 (대류권계면 위 높이) [m]
    this.u = Float64Array.from(this.zc, z => sign * 0.1 * Math.sin(Math.PI * z / (2 * ztop)));
    this.F = this.waves.map(() => new Float64Array(K + 1)); // 파별 면 플럭스 [m² s⁻²]
    this.D = new Float64Array(K); this.Dold = new Float64Array(K); // 파 강제 −∂F/∂z [m s⁻²]
    this.dF = 0; this.dFold = 0; // 바닥으로 들어오고 맨 위로 나가는 플럭스의 차 F(0) − F(z_top)
    this.M0 = this.mom(); this.B = 0; this.Fin = 0; // 운동량 수지 (명세 Q1)
    // Crank–Nicolson 삼중대각 계수: (I − Δt/2 L)ūⁿ⁺¹ = (I + Δt/2 L)ūⁿ + Δt·AB2(D)
    const r = NU * dt / (2 * dz * dz);
    this.a = new Float64Array(K); this.b = new Float64Array(K); this.cc = new Float64Array(K); this.cp = new Float64Array(K); this.dp = new Float64Array(K);
    for (let k = 0; k < K; k++) { const lo = k === 0 ? 0 : r, hi = k === K - 1 ? 0 : r, self = k === 0 ? 3 * r : k === K - 1 ? r : 2 * r; this.a[k] = -lo; this.b[k] = 1 + self; this.cc[k] = -hi; }
    this.r = r;
    this.months = months; this.hist = new Float32Array(months * K); this.col = 0; // 시간–고도 단면 (매월 끝의 ū)
    this.forcing();
  }
  /** 감쇠율 g̃ [m⁻¹] (명세: 상한 g_max = 30/Δz, 위상속도를 넘은 칸도 g_max) */
  g(c, u) { const d = c - u; return d * c <= 0 ? this.gmax : Math.min(N * ALPHA / (KW * d * d), this.gmax); }
  /** 현재 ū로 면 플럭스와 칸별 파 강제를 계산 */
  forcing() {
    const { K, dz, u, D } = this; D.fill(0); let top = 0, bot = 0;
    this.waves.forEach((w, i) => {
      const F = this.F[i]; F[0] = w.A;
      for (let k = 0; k < K; k++) F[k + 1] = F[k] * Math.exp(-this.g(w.c, u[k]) * dz);
      for (let k = 0; k < K; k++) D[k] -= (F[k + 1] - F[k]) / dz;
      bot += F[0]; top += F[K];
    });
    this.dF = bot - top;
  }
  /** 바닥 확산 플럭스 G₀ = ν·2ū_{½}/Δz */
  G0() { return NU * 2 * this.u[0] / this.dz; }
  mom() { let m = 0; for (let k = 0; k < this.K; k++) m += this.u[k] * this.dz; return m; }
  step() {
    const { K, u, D, Dold, a, b, cc, cp, dp, r } = this, dt = this.cfg.dt, first = this.n === 0;
    const g0 = this.G0(), w = first ? this.dF : 1.5 * this.dF - 0.5 * this.dFold;
    // 오른쪽: (I + Δt/2 L)ūⁿ + Δt·AB2(D)
    for (let k = 0; k < K; k++) {
      const lu = k === 0 ? (u[1] - 3 * u[0]) : k === K - 1 ? (u[K - 2] - u[K - 1]) : (u[k + 1] - 2 * u[k] + u[k - 1]);
      dp[k] = u[k] + r * lu + dt * (first ? D[k] : 1.5 * D[k] - 0.5 * Dold[k]);
    }
    // Thomas 알고리즘
    cp[0] = cc[0] / b[0]; dp[0] = dp[0] / b[0];
    for (let k = 1; k < K; k++) { const m = b[k] - a[k] * cp[k - 1]; cp[k] = cc[k] / m; dp[k] = (dp[k] - a[k] * dp[k - 1]) / m; }
    u[K - 1] = dp[K - 1]; for (let k = K - 2; k >= 0; k--) u[k] = dp[k] - cp[k] * u[k + 1];
    this.B += dt * (-0.5 * (g0 + this.G0()) + w);
    this.Fin += dt * this.waves.reduce((s, q) => s + Math.abs(q.A), 0);
    Dold.set(D); this.dFold = this.dF; this.forcing();
    this.n++; this.t += dt;
    if (this.t >= (this.col + 1) * MONTH - 1e-6 && this.col < this.months) { const c = this.col++; for (let k = 0; k < K; k++) this.hist[k * this.months + c] = u[k]; }
  }
  /** 운동량 수지의 상대 잔차 (명세 Q1) */
  budget() { return Math.abs(this.mom() - this.M0 - this.B) / this.Fin; }
  /** 대류권계면 위 높이 z [m]의 ū (이웃 칸 중심의 선형 보간) */
  at(z) { const x = z / this.dz - 0.5, k = Math.max(0, Math.min(this.K - 2, Math.floor(x))), f = x - k; return this.u[k] * (1 - f) + this.u[k + 1] * f; }
  /** 맨 위로 나가는 플럭스의 비율 (Σ|F_i(z_top)|)/(Σ|A_i|) */
  leak() { return this.F.reduce((s, F) => s + Math.abs(F[this.K]), 0) / this.waves.reduce((s, w) => s + Math.abs(w.A), 0); }
  health() { let ok = true; for (const v of this.u) if (!Number.isFinite(v)) { ok = false; break; } return { ok, cfl: 0 }; }
}
