// 태풍의 베타 표류: β평면 비발산 순압 와도 방정식. 명세 docs/specs/15-beta-drift.md
// 솔버(physics.js)는 검증한 그대로 쓰고, 화면용 장(풍속, β 자이어)과 중심 경로 기록만 여기서 더한다.
import { make as build, center, displacement, wind, HOUR, RM } from './physics.js';

const OMEGA = 7.292e-5, A = 6.371e6, beta = lat => 2 * OMEGA * Math.cos(lat * Math.PI / 180) / A;

/** β 자이어: 소용돌이 중심 기준 유선함수의 방위각 파수 1 성분 [m²/s].
 *  반지름 고리(폭 Δ)마다 ψ ≈ c₀ + c₁(r − r̄) + a cos θ + b sin θ를 최소제곱으로 맞추고, a·b를 반지름에 대해 선형 보간한다.
 *  중심에서 L/2(3,072 km) 밖은 고리가 주기 경계에 잘리므로 0으로 둔다.
 *  고리 안에서 대칭 성분이 반지름에 따라 변하는 부분(c₁)을 함께 맞추므로 격자 묶음에 따른 가짜 비대칭이 남지 않는다. */
function gyre(s, P) {
  const { n, Lx, C } = s, d = Lx / n, c = center(s), nb = Math.ceil(n / Math.SQRT2) + 2;
  const R = new Float64Array(C), T = new Float64Array(C), K = new Int32Array(C), cnt = new Float64Array(nb), rb = new Float64Array(nb);
  for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++, p++) {
    let x = i * d - c.x, y = j * d - c.y; x -= Lx * Math.round(x / Lx); y -= Lx * Math.round(y / Lx);
    const r = Math.hypot(x, y), k = Math.min(nb - 1, Math.floor(r / d)); R[p] = r; T[p] = Math.atan2(y, x); K[p] = k; cnt[k]++; rb[k] += r;
  }
  for (let k = 0; k < nb; k++) rb[k] = cnt[k] ? rb[k] / cnt[k] : (k + 0.5) * d;
  const M = Array.from({ length: nb }, () => new Float64Array(25)), V = Array.from({ length: nb }, () => new Float64Array(5));
  for (let p = 0; p < C; p++) { const k = K[p], f = [1, R[p] - rb[k], Math.cos(T[p]), Math.sin(T[p]), 0], m = M[k], v = V[k]; for (let a = 0; a < 4; a++) { v[a] += f[a] * P[p]; for (let b = 0; b < 4; b++) m[5 * a + b] += f[a] * f[b]; } }
  const ca = new Float64Array(nb), sa = new Float64Array(nb);
  for (let k = 0; k < nb; k++) { if (cnt[k] < 8) continue; const x = solve4(M[k], V[k]); if (x) { ca[k] = x[2]; sa[k] = x[3]; } }
  const o = new Float32Array(C);
  for (let p = 0; p < C; p++) {
    if (R[p] > Lx / 2) continue; // 고리가 영역 안에 온전히 들어가는 반지름(L/2)까지만 계산한다
    const r = R[p], k0 = K[p], k = r < rb[k0] ? Math.max(0, k0 - 1) : Math.min(nb - 2, k0), w = Math.min(1, Math.max(0, (r - rb[k]) / (rb[k + 1] - rb[k])));
    o[p] = ((1 - w) * ca[k] + w * ca[k + 1]) * Math.cos(T[p]) + ((1 - w) * sa[k] + w * sa[k + 1]) * Math.sin(T[p]);
  }
  return o;
}
/** 자이어 바람: β 자이어 유선함수가 만드는 바람(u = −∂ψ/∂y, v = ∂ψ/∂x, 중앙 차분)을 소용돌이 중심 300 km 안에서 평균한 값 [m/s] */
function vent(s, g) {
  const { n, Lx } = s, d = Lx / n, c = center(s), R = Math.ceil(3 * RM / d), i0 = Math.round(c.x / d), j0 = Math.round(c.y / d), at = (i, j) => g[((j % n + n) % n) * n + (i % n + n) % n];
  let U = 0, V = 0, N = 0;
  for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) {
    if (Math.hypot(i * d - c.x, j * d - c.y) > 3 * RM) continue;
    U -= (at(i, j + 1) - at(i, j - 1)) / (2 * d); V += (at(i + 1, j) - at(i - 1, j)) / (2 * d); N++;
  }
  return { u: U / N, v: V / N };
}
/** 4×4 연립방정식 (가우스 소거, 부분 피벗). m은 5열 간격으로 저장 */
function solve4(m0, v0) {
  const a = Array.from({ length: 4 }, (_, i) => [m0[5 * i], m0[5 * i + 1], m0[5 * i + 2], m0[5 * i + 3], v0[i]]);
  for (let c = 0; c < 4; c++) {
    let q = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[q][c])) q = r;
    if (Math.abs(a[q][c]) < 1e-12 * Math.abs(a[0][0])) return null; [a[c], a[q]] = [a[q], a[c]];
    for (let r = c + 1; r < 4; r++) { const f = a[r][c] / a[c][c]; for (let k = c; k < 5; k++) a[r][k] -= f * a[c][k]; }
  }
  const x = [0, 0, 0, 0]; for (let c = 3; c >= 0; c--) { let s = a[c][4]; for (let k = c + 1; k < 4; k++) s -= a[c][k] * x[k]; x[c] = s / a[c][c]; } return x;
}

export { gyre, vent }; // 검증 표 B12(참고)에서 쓴다

export default {
  id: 'beta-drift', kind: 'map',
  params: [
    { key: 'Vm', label: '최대 풍속 V_m', unit: 'm/s', sub: () => '최대풍속반경 100 km. 바깥 바람도 같은 비율로 바뀜', min: 20, max: 50, step: 5, def: 40 },
    { key: 'b', label: '바깥 바람의 감소 지수 b', fmt: v => v.toFixed(2), sub: p => `반지름 500 km의 바람 ${wind(5e5, p.Vm, p.b).toFixed(1)} m/s (b가 작을수록 바깥 바람이 강함)`, min: 0.75, max: 1.25, step: 0.25, def: 1 },
    { key: 'lat', label: '위도', unit: '°', fmt: v => `북위 ${v}°`, sub: p => `β = ${(beta(p.lat) * 1e11).toFixed(2)}×10⁻¹¹ m⁻¹ s⁻¹`, min: 10, max: 35, step: 5, def: 20 },
  ],
  view: { x: [0, 6.144], z: [0, 6.144], unit: 1e6, vec: ['u', 'v'], gap: 34, xlabel: '동서 거리 (천 km)', zlabel: '남북 거리 (천 km)', where: (x, z) => `처음 중심에서 동쪽 ${((x - 3.84) * 1000).toFixed(0)} km, 북쪽 ${((z - 2.304) * 1000).toFixed(0)} km` },
  tMax: 72 * HOUR,
  make(p, o = {}) {
    const s = build(p, o), step = s.step.bind(s), field = s.field.bind(s);
    s.step = () => { step(); if (Math.abs(s.t / HOUR - Math.round(s.t / HOUR)) < 1e-9) s.track.push({ t: s.t, ...center(s) }); }; // 1시간마다 중심 기록 (Δt = 180 s)
    s.field = name => {
      if (name === 'speed') { const u = field('u'), v = field('v'); return u.map((a, i) => Math.hypot(a, v[i])); }
      if (name === 'gyre') return gyre(s, s.psi()[0]);
      return field(name);
    };
    return s;
  },
  seed(s, p, rnd) { const x = s.Lx * rnd(), z = s.Lx * rnd(), { c0 } = s; return { x, z, tag: Math.hypot(x - c0.x, z - c0.y) < 3 * RM ? 1 : 0 }; }, // 처음 소용돌이 중심부(300 km 안)에서 출발한 공기를 진하게
  diag(s) {
    const tr = s.track, c = tr[tr.length - 1], d = displacement(s, c), q = tr.length > 1 ? displacement(s, tr[tr.length - 2]) : d;
    const w = s.t > 0 ? vent(s, gyre(s, s.psi()[0])) : { u: 0, v: 0 };
    return { west: -d.dx / 1e3, north: d.dy / 1e3, speed: tr.length > 1 ? Math.hypot(d.dx - q.dx, d.dy - q.dy) / HOUR : 0, vent: Math.hypot(w.u, w.v) };
  },
  note(s) { const tr = s.track, d = displacement(s, tr[tr.length - 1]); return `${Math.round(tr[tr.length - 1].t / HOUR)}시간 동안 중심이 ${(d.dist / 1e3).toFixed(0)} km 이동 (방향 ${d.heading.toFixed(0)}°, 북쪽에서 시계 방향)`; },
  stop() { return null; },
};
