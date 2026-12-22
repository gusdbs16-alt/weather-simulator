// 평가 고도의 시간 평균 바람장을 화면용으로 줄여 담고(서버) 다시 푼다(작업자). 영역은 건물 둘레 −160 ≤ x ≤ 256 m, |y| ≤ 192 m (4 m 간격 104 × 96칸)
export const VIEW = { x: [-160, 256], y: [-192, 192] };
const RMAX = 3, b64 = a => { let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); }, raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/** 조합의 파일 이름. q: { layout, H, W, S, dir } */
export const fileOf = q => `${q.layout}-h${q.H}-w${q.W}${q.layout === 'two' || q.layout === 'array' ? `-s${q.S}` : ''}-d${q.dir}`;
/**
 * plane: { spd, u, v } (본 영역 평가 고도의 nx × ny 값, m/s), xc, yc: 셀 중심, s0: 건물이 없을 때의 평균 수평 풍속 [m/s].
 * 풍속비 R = spd/s0은 0~3을 8비트로(간격 0.012), 평균 바람 u/s0, v/s0은 ±3을 8비트로 담는다
 */
export function pack(plane, xc, yc, s0, extra = {}) {
  const I = [...xc.keys()].filter(i => xc[i] > VIEW.x[0] && xc[i] < VIEW.x[1]), J = [...yc.keys()].filter(j => yc[j] > VIEW.y[0] && yc[j] < VIEW.y[1]), nx = I.length, ny = J.length, n0 = xc.length;
  const R = new Uint8Array(nx * ny), u = new Uint8Array(nx * ny), v = new Uint8Array(nx * ny), q = x => Math.round(Math.min(Math.max(x, 0), 1) * 255);
  J.forEach((j, b) => I.forEach((i, a) => { const c = i + n0 * j, o = a + nx * b; R[o] = q(plane.spd[c] / s0 / RMAX); u[o] = q(plane.u[c] / s0 / (2 * RMAX) + 0.5); v[o] = q(plane.v[c] / s0 / (2 * RMAX) + 0.5); }));
  return { nx, ny, x0: xc[I[0]], y0: yc[J[0]], h: xc[I[1]] - xc[I[0]], s0: +s0.toFixed(4), R: b64(R), u: b64(u), v: b64(v), ...extra };
}
/** pack()의 결과 → { nx, ny, xc, yc, R (풍속비), u, v (m/s, 기준 유입에서의 값) } */
export function unpack(j) {
  const n = j.nx * j.ny, R = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n), a = raw(j.R), b = raw(j.u), c = raw(j.v);
  for (let i = 0; i < n; i++) { R[i] = a[i] / 255 * RMAX; u[i] = (b[i] / 255 - 0.5) * 2 * RMAX * j.s0; v[i] = (c[i] / 255 - 0.5) * 2 * RMAX * j.s0; }
  return { nx: j.nx, ny: j.ny, xc: Float64Array.from({ length: j.nx }, (_, i) => j.x0 + i * j.h), yc: Float64Array.from({ length: j.ny }, (_, i) => j.y0 + i * j.h), R, u, v };
}
