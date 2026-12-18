// 지균 조절 시험 (명세 docs/specs/14-geostrophic-adjustment.md). 빠른 것은 geostrophic-adjustment.test.mjs, 전체 표는 verify/geostrophic-adjustment.mjs
import { ShallowWater, make, DAY } from '../web/sims/geostrophic-adjustment/physics.js';

/** G1: 동쪽으로 진행하는 관성중력파 고유 모드 하나의 진동수. lam: 동서 파장 [m]. { omega 모의, exact √(f² + c²k²) } */
export function dispersion(lam, { lat = 45, days = 2 } = {}) {
  const s = new ShallowWater({ lat, sponge: null }), { n, C, xc, f, c, H } = s, k = 2 * Math.PI / lam, w = Math.sqrt(f * f + c * c * k * k), A = 1e-6 * H;
  const u = new Float64Array(C), v = new Float64Array(C), e = new Float64Array(C);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * n + i, x = xc[i]; e[p] = A * Math.cos(k * x); u[p] = w / (k * H) * A * Math.cos(k * x); v[p] = f / (k * H) * A * Math.sin(k * x); }
  s.set(u, v, e);
  const m = Math.round(k * s.L / (2 * Math.PI)); // η̂의 (m, 0) 성분: A/2·e^{i(k·x₀ − ωt)}의 위상이 −ωt로 줄어든다
  const ph = () => Math.atan2(s.S[5][m], s.S[4][m]);
  const ts = [0], ps = [ph()];
  while (s.t < days * DAY - 1e-6) { s.step(); let a = ph(); while (a - ps.at(-1) > Math.PI) a -= 2 * Math.PI; while (a - ps.at(-1) < -Math.PI) a += 2 * Math.PI; ts.push(s.t); ps.push(a); }
  // 최소제곱 기울기
  const N = ts.length, mt = ts.reduce((a, b) => a + b) / N, mp = ps.reduce((a, b) => a + b) / N; let sxy = 0, sxx = 0;
  for (let i = 0; i < N; i++) { sxy += (ts[i] - mt) * (ps[i] - mp); sxx += (ts[i] - mt) ** 2; }
  return { omega: -sxy / sxx, exact: w, ok: s.health().ok };
}

/** G2: 흡수층·초점성 없음, 높이 혹 A = 10 m, L = 1,000 km, 45°, 2일. 질량과 E_NL의 상대 변화 */
export function conserve(days = 2) {
  const s = make({ wind: false, L: 1000, lat: 45 }, { sponge: null, nuHours: 0, A: 10 }), a = s.energy();
  while (s.t < days * DAY - 1e-6) s.step();
  const b = s.energy(); return { mass: Math.abs(b.mass / a.mass - 1), energy: Math.abs(b.nl / a.nl - 1), ok: s.health().ok };
}

/**
 * G3~G9: 5일 적분 뒤, 5일에서 끝나는 관성 주기 한 번의 시간 평균장을 선형 이론의 최종 상태와 비교.
 * p: { wind, L [km], lat }. o: make의 선택 (A, Ro, vm, n, L(영역) …)
 * 결과: eta, wind (R_c 안 상대 L2 오차), ratio (시간 평균장의 E/E₀), theory (이론의 E∞/E₀), cfl 최대, ok
 */
export function adjust(p, o = {}, days = 5) {
  const s = make(p, o), { C, n, xc, yc, f, Rc } = s, T = 2 * Math.PI / f, end = days * DAY;
  const mu = new Float64Array(C), mv = new Float64Array(C), me = new Float64Array(C); let cnt = 0, cfl = 0, ok = true;
  while (s.t < end - 1e-6) {
    s.step(); const h = s.health(); cfl = Math.max(cfl, h.cfl); ok &&= h.ok;
    if (s.t > end - T - 1e-6) { s.fresh(); const { u, v, e } = s.g; for (let q = 0; q < C; q++) { mu[q] += u[q]; mv[q] += v[q]; me[q] += e[q]; } cnt++; }
  }
  for (let q = 0; q < C; q++) { mu[q] /= cnt; mv[q] /= cnt; me[q] /= cnt; }
  const F = s.final; let de = 0, ne = 0, dw = 0, nw = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { if (xc[i] ** 2 + yc[j] ** 2 > Rc * Rc) continue; const q = j * n + i; de += (me[q] - F.eta[q]) ** 2; ne += F.eta[q] ** 2; dw += (mu[q] - F.u[q]) ** 2 + (mv[q] - F.v[q]) ** 2; nw += F.u[q] ** 2 + F.v[q] ** 2; }
  const mean = { u: mu, v: mv, eta: me };
  return { eta: Math.sqrt(de / ne), wind: Math.sqrt(dw / nw), ratio: s.energy(Rc, mean).lin / s.E0, theory: s.Einf / s.E0, eta0: me[n / 2 * n + n / 2], eta0th: F.eta[n / 2 * n + n / 2], cfl, ok, samples: cnt };
}
