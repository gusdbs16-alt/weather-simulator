// 평가 고도의 시간 평균 바람장을 화면용으로 줄여 담고(서버) 다시 푼다(작업자). 영역은 건물 둘레 −160 ≤ x ≤ 256 m, |y| ≤ 192 m (4 m 간격 104 × 96칸)
export const VIEW = { x: [-160, 256], y: [-192, 192] };
const RMAX = 3, b64 = a => { let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); }, raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/** 조합의 파일 이름. q: { layout, H, W, S, dir } */
export const fileOf = q => `${q.layout}-h${q.H}-w${q.W}${q.layout === 'two' || q.layout === 'array' ? `-s${q.S}` : ''}-d${q.dir}`;
/** 건물 목록이 y의 뒤집기에 대해 그대로인가 */
export const symmetric = bx => { const k = (b, m) => [b.x0, b.x1, ...(m ? [-b.y1, -b.y0] : [b.y0, b.y1]), b.h].map(v => (v + 0).toFixed(6)).join(), a = bx.map(b => k(b)).sort(); return bx.map(b => k(b, true)).sort().every((v, i) => v === a[i]); };
/**
 * 평가 고도의 평균장을 y와 −y에서 평균한다 (풍향 0°, 대칭인 배치에만. 명세 22b). plane: { spd (풍속의 시간 평균), u, v, x, y }, y가 축인 격자 꼴.
 * v는 뒤집을 때 부호가 바뀐다. y 격자가 0에 대해 대칭이 아니면 오류를 낸다
 */
export function mirrorMean(plane) {
  const { x, y } = plane, nx = x.length, ny = y.length; if (Array.from(y).some((v, j) => Math.abs(v + y[ny - 1 - j]) > 1e-6)) throw new Error('y 격자가 대칭이 아니어서 좌우 대칭 평균을 할 수 없습니다');
  const f = (a, s) => Array.from(a, (v, c) => { const i = c % nx; return 0.5 * (v + s * a[i + nx * (ny - 1 - (c - i) / nx)]); });
  return { ...plane, spd: f(plane.spd, 1), u: f(plane.u, 1), v: f(plane.v, -1) };
}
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
/** 연직 단면의 높이 한계 [m]와 풍속의 한계 (S₀의 배수) */
export const ZTOP = 200, SMAX = 3;
/**
 * y = 0 연직 단면의 평균 바람을 화면용으로 줄여 담는다. u, w: 셀 중심 값 (nx0 × nz0, m/s), xc, zc: 셀 중심, s0: 풍속비의 분모.
 * x는 VIEW의 범위, z는 ZTOP 아래만. u/s0, w/s0은 ±SMAX를 8비트로 (간격 0.024)
 */
export function packSection(u, w, xc, zc, s0) {
  const I = [...xc.keys()].filter(i => xc[i] > VIEW.x[0] && xc[i] < VIEW.x[1]), K = [...zc.keys()].filter(k => zc[k] < ZTOP), nx = I.length, nz = K.length, n0 = xc.length;
  const a = new Uint8Array(nx * nz), b = new Uint8Array(nx * nz), q = x => Math.round(Math.min(Math.max(x / s0 / (2 * SMAX) + 0.5, 0), 1) * 255);
  K.forEach((k, d) => I.forEach((i, c) => { a[c + nx * d] = q(u[i + n0 * k]); b[c + nx * d] = q(w[i + n0 * k]); }));
  return { nz, z: K.map(k => +zc[k].toFixed(2)), u: b64(a), w: b64(b) };
}
/** packSection()의 결과(j.sec)와 평면의 격자 → { nx, nz, xc, zc, u, w (m/s) } */
export function unpackSection(j) {
  const s = j.sec, n = j.nx * s.nz, u = new Float32Array(n), w = new Float32Array(n), a = raw(s.u), b = raw(s.w);
  for (let i = 0; i < n; i++) { u[i] = (a[i] / 255 - 0.5) * 2 * SMAX * j.s0; w[i] = (b[i] / 255 - 0.5) * 2 * SMAX * j.s0; }
  return { nx: j.nx, nz: s.nz, xc: Float64Array.from({ length: j.nx }, (_, i) => j.x0 + i * j.h), zc: Float64Array.from(s.z), u, w };
}
/**
 * 선행 영역의 상태(순간 계산의 처음 상태)를 16비트 정수로 줄인다: 성분마다 최대 절댓값 m으로 나눈다 (간격 약 5 × 10⁻⁴ m/s).
 * uvw: [u, v, w] (Float32Array, 길이 N). 반환: { m: [3], data: Int16Array(3N) }
 */
export function packState(uvw) {
  const N = uvw[0].length, data = new Int16Array(3 * N), m = uvw.map(a => { let x = 0; for (const v of a) x = Math.max(x, Math.abs(v)); return +(x * (1 + 1e-5) || 1).toPrecision(6); });
  uvw.forEach((a, q) => { for (let c = 0; c < N; c++) data[q * N + c] = Math.round(a[c] / m[q] * 32767); });
  return { m, data };
}
/** packState()의 자료(ArrayBuffer)와 m → [u, v, w] */
export function unpackState(buf, m, N) {
  const d = new Int16Array(buf); if (d.length !== 3 * N) throw new Error(`상태 파일의 길이 ${d.length} ≠ ${3 * N}`);
  return [0, 1, 2].map(q => { const a = new Float32Array(N), s = m[q] / 32767; for (let c = 0; c < N; c++) a[c] = d[q * N + c] * s; return a; });
}
