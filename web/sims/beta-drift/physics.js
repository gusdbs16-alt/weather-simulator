// 태풍의 베타 표류: β평면 비발산 순압 와도 방정식. 명세 docs/specs/15-beta-drift.md
// 검증된 두 층 준지균 솔버(core/qg.js)를 고치지 않고, 기본류 0·마찰 0·층 결합 F = 0(N = ∞)·두 층에 같은 유선함수를 주어 순압 상태로 푼다.
import { TwoLayer } from '../../core/qg.js';

export const HOUR = 3600, L = 6.144e6, RM = 100e3;

/** 소용돌이의 접선풍 V(r) [m/s]와 상대 와도 ζ(r) [1/s]. Vm [m/s], b (바깥 감소 지수), rm [m] */
export const wind = (r, Vm, b, rm = RM) => { const s = r / rm; return Vm * s * Math.exp((1 - s ** b) / b); };
export const vort = (r, Vm, b, rm = RM) => { const s = r / rm; return Vm / rm * Math.exp((1 - s ** b) / b) * (2 - s ** b); };

/** 유선함수 ψ(r) = ∫₀^r V dr′ [m²/s]의 표. 누적 사다리꼴 Δr = 10 m, r ≤ rmax. 선형 보간 함수를 돌려준다 */
export function psiTable(Vm, b, rmax = 0.75 * L, rm = RM) {
  const dr = 10, m = Math.ceil(rmax / dr), T = new Float64Array(m + 1); let prev = 0;
  for (let k = 1; k <= m; k++) { const v = wind(k * dr, Vm, b, rm); T[k] = T[k - 1] + 0.5 * (prev + v) * dr; prev = v; }
  return r => { const x = r / dr, k = Math.min(Math.floor(x), m - 1), a = x - k; return (1 - a) * T[k] + a * T[k + 1]; };
}

/** 소용돌이 중심 [m]: 와도 최대 격자점에서 2r_m 안, 무게 max(ζ − ζ_max/2, 0)의 와도 무게중심. 주기 영역의 가장 가까운 상 */
export function center(s) {
  s.fresh(); const { n, g, Lx } = s, q = g.q1, d = Lx / n; let m = 0;
  for (let p = 1; p < n * n; p++) if (q[p] > q[m]) m = p;
  const i0 = m % n, j0 = (m - i0) / n, half = 0.5 * q[m], R = Math.ceil(2 * RM / d);
  let W = 0, X = 0, Y = 0;
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    if ((i * i + j * j) * d * d > 4 * RM * RM) continue;
    const w = q[((j0 + j + n) % n) * n + (i0 + i + n) % n] - half; if (w <= 0) continue;
    W += w; X += w * i; Y += w * j;
  }
  const fold = x => x - Lx * Math.floor(x / Lx);
  return { x: fold((i0 + X / W) * d), y: fold((j0 + Y / W) * d) };
}

/** 순압 소용돌이 모델. field에 유선함수, 비대칭 유선함수(β 자이어)를 더한다 */
export class BetaDrift extends TwoLayer {
  field(name) {
    if (name === 'psi' || name === 'gyre') {
      const P = this.psi()[0], o = new Float32Array(this.C); if (name === 'psi') { o.set(P); return o; }
      const { n, Lx } = this, d = Lx / n, c = center(this), nb = n, sum = new Float64Array(nb), cnt = new Float64Array(nb), bin = new Int32Array(this.C);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let x = i * d - c.x, y = j * d - c.y; x -= Lx * Math.round(x / Lx); y -= Lx * Math.round(y / Lx); const k = Math.min(nb - 1, Math.round(Math.hypot(x, y) / d)), p = j * n + i; bin[p] = k; sum[k] += P[p]; cnt[k]++; }
      for (let p = 0; p < this.C; p++) o[p] = P[p] - sum[bin[p]] / cnt[bin[p]];
      return o;
    }
    if (name === 'zeta') { const o = super.field('zeta2'); return o; }
    return super.field(name);
  }
}

/** p: { Vm [m/s], b, lat [°] }. o: { n, Lx(영역 길이), dt, beta, nuHours, shift: [Δx, Δy] (격자 간격 단위, 격자점에서 옮김) }.
 *  처음 중심: 영역 중심에서 동쪽 768 km, 남쪽 768 km (영역 크기와 무관). ψ(r)를 격자에 놓는다 (명세 15) */
export function make(p, o = {}) {
  const Lx = o.Lx || L, n = o.n || 256, d = Lx / n, s = new BetaDrift({ n, Lx, Ly: Lx, lat: p.lat, dU: 0, r: 0, N: Infinity, dt: o.dt || 180 * d / (L / 256), beta: o.beta, nuHours: o.nuHours ?? 3 });
  const off = Math.round(L / 8 / d), [sx, sy] = o.shift || [0, 0], x0 = (n / 2 + off + sx) * d, y0 = (n / 2 - off + sy) * d, psi = psiTable(p.Vm, p.b, 0.75 * Lx), P = new Float64Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let x = i * d - x0, y = j * d - y0; x -= Lx * Math.round(x / Lx); y -= Lx * Math.round(y / Lx); P[j * n + i] = psi(Math.hypot(x, y)); }
  s.setPsi(P, P); s.dirty = true; // ψ₁ = ψ₂ (순압)
  s.c0 = center(s); s.track = [{ t: 0, ...s.c0 }];
  return s;
}

/** 두 층 유선함수 차이의 상대 크기 max|ψ₁ − ψ₂| / max|ψ₁| (명세 15 B10) */
export function split(s) { const [a, b] = s.psi(); let m = 0, M = 0; for (let p = 0; p < s.C; p++) { m = Math.max(m, Math.abs(a[p] - b[p])); M = Math.max(M, Math.abs(a[p])); } return m / M; }

/** 처음 최대 풍속 [m/s] */
export function vmax0(s) { s.fresh(); let m = 0; for (let p = 0; p < s.C; p++) m = Math.max(m, Math.hypot(s.g.u1[p], s.g.v1[p])); return m; }

/** 처음 중심에서의 변위 [m] (주기 영역의 가장 가까운 상) */
export function displacement(s, c) { const Lx = s.Lx; let dx = c.x - s.c0.x, dy = c.y - s.c0.y; dx -= Lx * Math.round(dx / Lx); dy -= Lx * Math.round(dy / Lx); return { dx, dy, dist: Math.hypot(dx, dy), heading: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360 }; }

/** 순압 에너지 ½∫|∇ψ|² dA와 엔스트로피 ½∫ζ² dA (한 층 값) */
export function invariants(s) {
  s.fresh(); const { g, C, Lx, n } = s, A = (Lx / n) ** 2; let E = 0, Z = 0;
  for (let p = 0; p < C; p++) { E += 0.5 * (g.u1[p] ** 2 + g.v1[p] ** 2) * A; Z += 0.5 * g.q1[p] ** 2 * A; }
  return { E, Z };
}
