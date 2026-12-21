// 슈퍼셀의 물리 설정과 진단. 명세 docs/specs/11-supercell.md (방정식은 12-moist.md, 사운딩과 기포는 13-convective-cell.md)
// 계산은 gpu.js (그래픽카드)가 한다. 기본장은 공통 습윤 솔버(moist.js)의 것을 그대로 읽어 2차원 탭과 같은 값을 쓴다.
import { MoistSolver, MC } from '../../core/moist.js';
import { uniform } from '../../core/solver.js';
import { sounding, interp } from '../convective-cell/physics.js';

export const NX = 192, NY = 192, NZ = 40, DX = 1000, DZ = 500, DT = 6, TEND = 7200, TOP = 20e3, ZD = 15e3, ALPHA = 1 / 300;

/**
 * 지면에 대한 바람과 좌표의 속도 [m/s]. Us: 시어의 세기, shape: 'straight' | 'curved'.
 * 직선: ū = U_s tanh(z/3 km), v̄ = 0, 좌표 (U_s/2, 0). 곡선: 2 km까지 1/4 원 (반지름 7 m/s·U_s/30), 2~6 km에서 ū가 31 m/s·U_s/30까지, 좌표 (12.5, 3)·U_s/30
 */
export function hodograph(Us, shape = 'straight') {
  if (shape === 'straight') return { u: z => Us * Math.tanh(z / 3000), v: () => 0, cx: Us / 2, cy: 0 };
  const f = Us / 30, a = 7 * f;
  return {
    u: z => { const ph = Math.PI / 2 * Math.min(z / 2000, 1); return a * (1 - Math.cos(ph)) + 24 * f * Math.min(Math.max(z - 2000, 0) / 4000, 1); },
    v: z => a * Math.sin(Math.PI / 2 * Math.min(z / 2000, 1)), cx: 12.5 * f, cy: 3 * f,
  };
}

/** 초기 기포 θ′ [K] (CM1 iinit = 1): 1 K, 수평 반지름 10 km, 연직 반지름·중심 고도 1.4 km. r: 기포 중심에서의 수평 거리 */
export const bubble = (r, z) => { const b = Math.hypot(r / 10e3, (z - 1400) / 1400); return b < 1 ? Math.cos(0.5 * Math.PI * b) ** 2 : 0; };

/** 흡수층의 모양 (moist.js _alpha와 같음) */
const damp = z => z > ZD ? ALPHA * 0.5 * (1 - Math.cos(Math.PI * (z - ZD) / (TOP - ZD))) : 0;

/**
 * 층마다의 기본장. 작은 주기 MoistSolver를 만들어 그 값을 읽는다 (2차원 탭·검증과 같은 값).
 * p: { Us, shape, q0 [g/kg] }. 반환: gpu.js Storm의 base와 격자 정보
 */
export function setup(p, opt = {}) {
  const nz = opt.nz || NZ, dz = TOP / nz, snd = sounding((p.q0 ?? 14) / 1000), th = interp(snd, 'th'), qv = interp(snd, 'qv');
  const s = new MoistSolver({ geom: 'slab', xf: uniform(4 * DX, 4), zf: uniform(TOP, nz), dt: DT, ns: 6, periodic: true, theta0: th, qv0: qv, water: ['v', 'c', 'r'], micro: 'kessler' });
  const h = hodograph(p.Us ?? 30, p.shape || 'straight'), col = k => s.id(0, k);
  const zc = Array.from({ length: nz }, (_, k) => (k + 0.5) * dz), zf = Array.from({ length: nz + 1 }, (_, k) => k * dz);
  const rho = zc.map((_, k) => s.Rb[col(k)] / s.vol[col(k)]), qvb = zc.map((_, k) => s.qvb[col(k)]);
  const base = {
    rho, thm: zc.map((_, k) => s.thb[col(k)]), thd: zc.map((_, k) => s.thdb[col(k)]), qv: qvb, p: zc.map((_, k) => s.pb[col(k)]),
    qt: zc.map((_, k) => rho[k] * qvb[k]), u0: zc.map(z => h.u(z) - h.cx), v0: zc.map(z => h.v(z) - h.cy),
    thmw: zf.map((_, k) => s.thbw[col(k)]), alc: zc.map(damp), alw: zf.map(damp),
  };
  return { nx: opt.nx || NX, ny: opt.ny || NY, nz, dx: DX, dy: DX, dz, dt: opt.dt || DT, base, zc, zf, hodo: h, solver2d: s };
}

/** 셀 중심 좌표 [m] (영역 −L/2 ~ L/2) */
export const center = (n, d) => Float64Array.from({ length: n }, (_, i) => (i - n / 2 + 0.5) * d);

/**
 * 초기 상태 (gpu.js load의 입력). 기압은 기본장과 같고 밀도로 θ′를 준다 (moist.js setMoist와 같은 식).
 * th(x, y, z): 건조 온위 섭동 [K] (기본: 영역 중심의 기포). 길이 8·NF의 Float32Array
 */
export function initial(g, th = (x, y, z) => bubble(Math.hypot(x, y), z)) {
  const { nx, ny, nz, dx, dy, base, zc } = g, NH = nx * ny, NF = NH * (nz + 1), o = new Float32Array(8 * NF);
  const x = center(nx, dx), y = center(ny, dy), r = new Float64Array(NH * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * (j + ny * k), Th = base.rho[k] * base.thm[k], t = base.thd[k] + th(x[i], y[j], zc[k]);
    r[c] = Th / (t * (1 + MC.er * base.qv[k]));
  }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * (j + ny * k), w = (i + nx - 1) % nx + nx * (j + ny * k), s = i + nx * ((j + ny - 1) % ny + ny * k);
    o[c] = r[c] - base.rho[k];
    o[2 * NF + c] = 0.5 * (r[c] + r[w]) * base.u0[k]; o[3 * NF + c] = 0.5 * (r[c] + r[s]) * base.v0[k];
    o[5 * NF + c] = r[c] * base.qv[k];
  }
  return o;
}

/**
 * 폭풍 UH의 세포 (명세 11 '두 폭풍의 위치'): sign·UH_s ≥ 50 m²/s²인 격자점을 강한 순서로 보며, 앞서 고른 곳에서 8 km 이상 떨어진 것만 최대 4개 고른다.
 * s: UH_s(i + nx j), x, y: 셀 중심 좌표 [m]. half: 직선 호도그래프면 sign = +1은 y < 0, sign = −1은 y > 0에서만 찾는다. 돌려주는 값은 [x, y, UH_s]의 목록
 */
export function cells(s, x, y, sign, half) {
  const nx = x.length, ny = y.length, Lx = nx * (x[1] - x[0]), Ly = ny * (y[1] - y[0]), c = [], got = [];
  const wrap = (d, L) => { d = Math.abs(d) % L; return Math.min(d, L - d); };
  for (let j = 0; j < ny; j++) { if (half && sign * y[j] >= 0) continue; for (let i = 0; i < nx; i++) { const b = s[i + nx * j]; if (sign * b >= 50) c.push([x[i], y[j], b]); } }
  c.sort((p, q) => sign * (q[2] - p[2]));
  for (const r of c) { if (got.every(h => Math.hypot(wrap(h[0] - r[0], Lx), wrap(h[1] - r[1], Ly)) >= 8000)) got.push(r); if (got.length === 4) break; }
  return got;
}

/**
 * 명세 11의 진단 (5분마다). P: 원시 변수 [θ_m′, p′, u, v, w, q_v, q_c, q_r] (gpu.js read('P', …)), rain: 기둥의 누적 강수 [kg/m²].
 * straight: 직선 호도그래프면 반시계 방향 폭풍을 y < 0, 시계 방향 폭풍을 y > 0에서 찾는다
 */
export function diagnose(g, P, rain, straight = true) {
  const { nx, ny, nz, dx, dy, dz, zc } = g, NH = nx * ny, u = P[2], v = P[3], w = P[4], y = center(ny, dy), x = center(nx, dx);
  const at = (i, j) => ((i + nx) % nx) + nx * ((j + ny) % ny);
  const ks = zc.map((z, k) => [z > 2e3 && z < 5e3, z > 3e3 && z < 6e3, k]);
  const uh = new Float64Array(NH); let wmax = -Infinity, wmin = Infinity, zmax = -Infinity, zmin = Infinity;
  const sw = [], sz = []; // r(t)용
  for (let k = 0; k < nz; k++) {
    const [inUH, inMid] = ks[k], o = NH * k;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = o + at(i, j), wc = 0.5 * (w[c] + w[c + NH]);
      if (wc > wmax) wmax = wc; if (wc < wmin) wmin = wc;
      if (!inUH && !inMid) continue;
      const vc = q => 0.5 * (v[o + at(q, j)] + v[o + at(q, j + 1)]), ucn = q => 0.5 * (u[o + at(i, q)] + u[o + at(i + 1, q)]);
      const ze = (vc(i + 1) - vc(i - 1)) / (2 * dx) - (ucn(j + 1) - ucn(j - 1)) / (2 * dy);
      if (inUH) uh[at(i, j)] += Math.max(wc, 0) * ze * dz;
      if (inMid) { if (ze > zmax) zmax = ze; if (ze < zmin) zmin = ze; if (wc > 5 && y[j] < 0) { sw.push(wc); sz.push(ze); } }
    }
  }
  const s = new Float64Array(NH); // 5 × 5 km 평균 (주기)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let a = 0; for (let q = -2; q <= 2; q++) for (let m = -2; m <= 2; m++) a += uh[at(i + m, j + q)]; s[at(i, j)] = a / 25; }
  let uhmax = -Infinity, uhmin = Infinity, cyc = [0, 0, -Infinity], anti = [0, 0, Infinity];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = uh[at(i, j)], b = s[at(i, j)]; if (a > uhmax) uhmax = a; if (a < uhmin) uhmin = a;
    if ((!straight || y[j] < 0) && b > cyc[2]) cyc = [x[i], y[j], b];
    if ((!straight || y[j] > 0) && b < anti[2]) anti = [x[i], y[j], b];
  }
  let corr = null;
  if (sw.length > 20) { const n = sw.length, mw = sw.reduce((a, b) => a + b) / n, mz = sz.reduce((a, b) => a + b) / n; let a = 0, b = 0, c = 0; for (let m = 0; m < n; m++) { a += (sw[m] - mw) * (sz[m] - mz); b += (sw[m] - mw) ** 2; c += (sz[m] - mz) ** 2; } corr = a / Math.sqrt(b * c); }
  let rt = 0; for (const r of rain) rt += r;
  return { wmax, wmin, zmax, zmin, uhmax, uhmin, cyc: cyc.slice(0, 2), anti: anti.slice(0, 2), scyc: cyc[2], santi: anti[2], cycs: cells(s, x, y, 1, straight), antis: cells(s, x, y, -1, straight), corr, n: sw.length, rain: rt * dx * dy };
}
