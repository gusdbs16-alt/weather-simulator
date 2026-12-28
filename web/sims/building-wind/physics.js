// 빌딩풍(명세 docs/specs/22-building-wind.md)의 격자, 건물 배치, 막힌 셀, 혼합 길이, 이류 차수, 다중격자 단계.
// 계산은 gpu.js (그래픽카드)가 한다. 이 파일은 계산에 쓸 표를 배정밀도로 만든다.
// 셀 번호 c = i + nx (j + ny k). 속도 u, v, w는 셀의 서쪽·남쪽·아래 면의 값이다.

export const KAPPA = 0.4, CS = 0.1, Z0G = 0.03, Z0B = 0.01, US0 = 0.5, DT = 0.1, D = 40, ZE = 2.5, T_ADJ = 300, T_AVG = 1200;
/** 지면 부근 보조 응력의 꼴과 계수 (명세 22b의 결정, 2026-12-27) */
export const NW = Object.freeze({ form: 'V', C: 0.5, zm: 0.5 });
export const H_LIST = [20, 40, 60, 80, 100, 120], W_LIST = [40, 56, 72], S_LIST = [16, 24, 40, 64];

const geo = (n, r, cap, d0 = 4) => { const a = []; let d = d0; for (let i = 0; i < n; i++) { d = Math.min(d * r, cap); a.push(d); } return a; };
const sum = a => a.reduce((s, x) => s + x, 0), fill = (n, v) => Array(n).fill(v);
const split = (d, m) => d.flatMap(x => fill(m, x / m));

/**
 * 본 영역의 격자 간격 [m]. m: 모든 간격을 1/m로 (B8), far: 옆·위·하류의 칸 수를 늘리는 배수 (B9), up: 상류의 칸 수 (B7은 줄인다)
 * 상류는 선행 영역과 같은 4 m 균일이다 (명세 22b의 결정): 유입면에서 격자가 바뀌지 않는다
 * 반환: { dx, dy, dz, x0, y0 } — x0, y0는 영역의 서쪽·남쪽 끝 좌표. 건물 중심이 (0, 0)
 */
export function mainGrid({ m = 1, far = 1, up = 92 } = {}) {
  const us = fill(up, 4), dn = geo(Math.round(40 * far), 1.08, 16), ny = 2 * Math.round(96 * far);
  const dz = [1, 1, 1, 1.1, 1.3, 1.5, 1.8, 2.2, 2.6, 3.0, 3.5, ...fill(29, 4), ...geo(Math.round(24 * far), 1.1, 16)];
  return { dx: split([...us, ...fill(104, 4), ...dn], m), dy: fill(ny * m, 4 / m), dz: split(dz, m), x0: -160 - sum(us), y0: -2 * ny };
}
/** 선행 영역: x는 ddx [m] 균일 (길이 512 m), y와 z는 본 영역과 같다 */
export function driverGrid(main, ddx = 4) { return { dx: fill(512 / ddx, ddx), dy: main.dy, dz: main.dz, x0: 0, y0: main.y0 }; }

/** 건물 상자 목록 [{ x0, x1, y0, y1, h }]. p: { layout: 'single' | 'two' | 'podium' | 'array', H, W, S } */
export function boxes(p) {
  const { layout = 'single', H = 80, W = 40, S = 24 } = p, b = (xc, yc, wx, wy, h) => ({ x0: xc - wx / 2, x1: xc + wx / 2, y0: yc - wy / 2, y1: yc + wy / 2, h });
  if (layout === 'none') return [];
  if (layout === 'single') return [b(0, 0, D, W, H)];
  if (layout === 'two') return [b(0, (S + W) / 2, D, W, H), b(0, -(S + W) / 2, D, W, H)];
  if (layout === 'podium') return [b(0, 0, D + 40, W + 40, 20), b(0, 0, D, W, H)];
  if (layout === 'array') { const a = []; for (const m of [-1, 0, 1]) for (const n of [-1, 0, 1]) a.push(b(32 + m * (W + S), n * (W + S), W, W, H)); return a; }
  throw new Error(`배치 ${layout}`);
}

const faces = (d, o) => { const f = [o]; for (const x of d) f.push(f[f.length - 1] + x); return f; };

/**
 * 계산에 쓸 표를 만든다.
 * g: { dx, dy, dz, x0, y0 }, opt: { boxes, perx (x 주기), wall: 0 미끄럼 | 1 점착 | 2 로그 법칙, cs, delta ('geo': 격자 척도를 세 간격의 기하평균으로. 검토 기록 5절의 비교를 다시 할 때만 쓴다), z0g, z0b, solid(i, j, k) (시험용 막힌 셀), nw ({ form: 'V' | 'F', C, zm }: 지면 부근의 보조 응력, 명세 22b. 없으면 넣지 않는다. 운용 계산은 mainSetup, driverSetup이 NW를 넣는다) }
 * 반환: { nx, ny, nz, dx, dy, dz, xf, yf, zf, xc, yc, zc, perx, mask (Uint8Array, 1 = 유체), l2 (혼합 길이², Float32Array), flags (Uint32Array), levels }
 */
export function setup(g, opt = {}) {
  const { dx, dy, dz } = g, nx = dx.length, ny = dy.length, nz = dz.length, N = nx * ny * nz, perx = !!opt.perx, bx = opt.boxes || [];
  const xf = faces(dx, g.x0 || 0), yf = faces(dy, g.y0 || 0), zf = faces(dz, 0), mid = f => f.slice(1).map((x, i) => 0.5 * (x + f[i]));
  const xc = mid(xf), yc = mid(yf), zc = mid(zf), cs = opt.cs ?? CS, z0g = opt.z0g ?? Z0G, z0b = opt.z0b ?? Z0B, wall = opt.wall ?? 2;
  const mask = new Uint8Array(N).fill(1), id = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (bx.some(b => xc[i] > b.x0 && xc[i] < b.x1 && yc[j] > b.y0 && yc[j] < b.y1 && zc[k] < b.h) || opt.solid?.(i, j, k)) mask[id(i, j, k)] = 0;
  }
  for (const b of bx) for (const [f, v] of [[xf, b.x0], [xf, b.x1], [yf, b.y0], [yf, b.y1], [zf, b.h]]) if (!f.some(x => Math.abs(x - v) < 1e-6)) throw new Error(`건물 면 ${v} m가 격자 면과 맞지 않습니다`);
  // 셀이 유체인가. 영역 밖: z는 벽(막힘), y는 주기, x는 주기이거나 열린 경계(밖 = 2)
  const cell = (i, j, k) => {
    if (k < 0 || k >= nz) return 0;
    if (i < 0 || i >= nx) { if (!perx) return 2; i = (i + nx) % nx; }
    return mask[id(i, (j + ny) % ny, k)];
  };
  // 혼합 길이: 1/l² = 1/(c_s Δ)² + 1/[κ(d + z₀)]², Δ = max(Δx, Δy, Δz). 미끄럼 벽(wall 0)과 해석해 시험에서는 벽 거리를 쓰지 않는다
  const l2 = new Float32Array(N);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = id(i, j, k); if (!mask[c]) continue;
    const del = opt.delta === 'geo' ? Math.cbrt(dx[i] * dy[j] * dz[k]) : Math.max(dx[i], dy[j], dz[k]); let inv = 1 / (cs * del) ** 2;
    if (wall === 2) {
      let d = zc[k], z0 = z0g;
      for (const b of bx) { const e = Math.hypot(Math.max(b.x0 - xc[i], 0, xc[i] - b.x1), Math.max(b.y0 - yc[j], 0, yc[j] - b.y1), Math.max(zc[k] - b.h, 0)); if (e < d) { d = e; z0 = z0b; } }
      inv += 1 / (KAPPA * (d + z0)) ** 2;
    }
    l2[c] = cs > 0 ? 1 / inv : 0;
  }
  // 면의 상태. 0: 닫힘(법선 속도 0), 1: 열림, 2: 경계에서 주어지는 값. a: 방향 (0 x, 1 y, 2 z). 셀 (i, j, k)의 낮은 쪽 면
  const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const face = (a, i, j, k) => { const p = cell(i - E[a][0], j - E[a][1], k - E[a][2]), q = cell(i, j, k); return p === 2 ? (q === 1 ? 2 : 0) : q === 2 ? (p === 1 ? 2 : 0) : p && q ? 1 : 0; };
  // 보간에 쓸 수 있는 값인가: 양쪽 셀이 모두 막혔거나 영역 밖이면 쓰지 않는다
  const valid = (a, i, j, k) => { const p = cell(i - E[a][0], j - E[a][1], k - E[a][2]), q = cell(i, j, k); return (p === 1 || q === 1); };
  // flags: 비트 0~17 이류 플럭스의 차수, 18 유체 셀, 19~21 낮은 쪽 x·y·z면이 열림 (2²⁴보다 작아 단정밀도 실수로 정확히 담긴다)
  // 이류 플럭스의 차수 (0 없음, 1 두 점, 2 네 점, 3 여섯 점). 성분 a를 방향 b로 나르는 플럭스 번호 3a + b, 2비트씩.
  // b = a: 셀 중심 (q0 = 셀의 낮은 쪽 면, q1 = 높은 쪽 면). b ≠ a: 셀의 낮은 쪽 모서리 (q0 = b 방향 앞 셀의 값, q1 = 이 셀의 값)
  const flags = new Uint32Array(N);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let f = mask[id(i, j, k)] << 18;
    for (let a = 0; a < 3; a++) {
      f |= (face(a, i, j, k) === 1 ? 1 : 0) << (19 + a);
      for (let b = 0; b < 3; b++) {
        const e = E[b], o = a === b ? 1 : 0, at = m => [a, i + (m + o) * e[0], j + (m + o) * e[1], k + (m + o) * e[2]]; // m = −1이 q0, 0이 q1
        // 나르는 속도가 구조적으로 0이면 플럭스가 없다
        let mov;
        if (a === b) mov = face(a, i, j, k) || face(a, i + e[0], j + e[1], k + e[2]);
        else mov = face(b, i, j, k) || face(b, i - E[a][0], j - E[a][1], k - E[a][2]);
        let ord = 0;
        if (mov && valid(...at(-1)) && valid(...at(0))) {
          ord = 1;
          if (valid(...at(-2)) && valid(...at(1))) { ord = 2; if (valid(...at(-3)) && valid(...at(2))) ord = 3; }
        }
        f |= ord << (2 * (3 * a + b));
      }
    }
    flags[id(i, j, k)] = f;
  }
  // 압력 연산자: 낮은 쪽 면의 열린 넓이. 주어지는 경계면(유입·유출)은 노이만이므로 0
  const ar = [0, 1, 2].map(() => new Float64Array(N)), dd = [dx, dy, dz];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = id(i, j, k), A = [dy[j] * dz[k], dx[i] * dz[k], dx[i] * dy[j]];
    for (let a = 0; a < 3; a++) if (face(a, i, j, k) === 1) ar[a][c] = A[a];
  }
  const shift = perx ? opt.shift || 0 : 0; if (shift && mask.some(m => !m)) throw new Error('어긋난 주기 경계는 건물이 없는 영역에서만 쓴다');
  const levels = multigrid({ n: [nx, ny, nz], d: dd, ar, per: [perx, true, false] });
  for (const l of levels) { const sh = shift * l.n[1] / ny; l.shift = Number.isInteger(sh) && sh % 2 === 0 ? sh : 0; }
  const per = [perx, true, false], wts = [0, 1, 2].map(a => [weights(dd[a], per[a], false), weights(dd[a], per[a], true)]);
  const out = { nx, ny, nz, N, dx, dy, dz, xf, yf, zf, xc, yc, zc, perx, shift, wall, cs, z0g, z0b, mask, l2, flags, levels, wts, boxes: bx };
  if (opt.nw) out.nw = { ...opt.nw, ...wallStress(out, opt.nw) };
  return out;
}

/**
 * 검사체적 평균 ū_j (폭 w_j, j = 0..k−1)에서 f번째 모서리(0..k)의 값을 재구성하는 가중값.
 * 원시함수 V(e_m) = Σ_{j<m} ū_j w_j의 라그랑주 보간을 미분한 것. 균일 격자의 다섯 칸에서는 (2, −13, 47, 27, −3)/60
 */
export function recon(w, f) {
  const k = w.length, e = [0]; for (const x of w) e.push(e[e.length - 1] + x);
  const dl = m => {
    let s = 0, den = 1;
    for (let l = 0; l <= k; l++) { if (l === m) continue; let p = 1; for (let q = 0; q <= k; q++) if (q !== m && q !== l) p *= e[f] - e[q]; s += p; }
    for (let q = 0; q <= k; q++) if (q !== m) den *= e[m] - e[q];
    return s / den;
  };
  return w.map((x, j) => { let s = 0; for (let m = j + 1; m <= k; m++) s += dl(m); return s * x; });
}

/**
 * 한 방향의 이류 재구성 가중값 표. 면마다 22개: 풍상이 낮은 쪽일 때의 다섯 칸(칸 −3..1, 여섯 자리), 높은 쪽일 때(−2..2),
 * 세 칸(−2..0, 네 자리), 세 칸(−1..1), 두 칸(−1, 0). 칸 −1과 0 사이의 면이다.
 * stag = false: 셀 중심 값(검사체적 = 셀), 표의 번호 m은 칸 0의 셀 번호. stag = true: 면의 값(검사체적 = 셀 중심 사이), 번호 i의 면은 셀 i의 중심, 칸 0은 면 i + 1
 */
export function weights(d, per, stag) {
  const n = d.length, T = new Float32Array(22 * n);
  const wid = q => { // 검사체적 q의 폭. 없으면 undefined
    if (!stag) return per ? d[((q % n) + n) % n] : d[q];
    if (per) return 0.5 * (d[(((q - 1) % n) + n) % n] + d[((q % n) + n) % n]);
    return q < 0 || q > n ? undefined : q === 0 ? d[0] / 2 : q === n ? d[n - 1] / 2 : 0.5 * (d[q - 1] + d[q]);
  };
  for (let m = 0; m < n; m++) {
    const z = stag ? m + 1 : m, put = (off, lo, hi, pad) => { // 칸 lo..hi를 쓰는 가중값을 off부터, 칸 pad가 첫 자리
      const w = []; for (let l = lo; l <= hi; l++) w.push(wid(z + l)); if (w.some(x => x === undefined)) return;
      recon(w, -lo).forEach((c, q) => { T[22 * m + off + (lo - pad) + q] = c; });
    };
    put(0, -3, 1, -3); put(6, -2, 2, -3); put(12, -2, 0, -2); put(16, -1, 1, -2); put(20, -1, 0, -1);
  }
  return T;
}

/**
 * 다중격자 단계. 각 방향에서 이웃 두 칸의 폭 합이 그 단계의 목표 간격(가장 고운 수평 간격 × 2^단계)의 1.3배 이하인 곳만 합친다.
 * 단계마다 { n, d, per, c: [cx, cy, cz] (낮은 쪽 면의 전도도 = 열린 넓이 ÷ 중심 거리, Float32Array), par: [px, py, pz] (부모 번호), st: [sx, sy, sz] (자식의 시작 번호) }
 */
export function multigrid(L0, maxLevels = 12) {
  const out = [], h0 = Math.min(...L0.d[0], ...L0.d[1]); let L = L0;
  for (let lev = 0; lev < maxLevels; lev++) {
    const { n, d, ar, per } = L, [nx, ny, nz] = n, N = nx * ny * nz;
    const dist = a => d[a].map((x, i) => i > 0 ? 0.5 * (x + d[a][i - 1]) : per[a] ? 0.5 * (x + d[a][n[a] - 1]) : x);
    const ds = [0, 1, 2].map(dist), c = [0, 1, 2].map(() => new Float32Array(N));
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = i + nx * (j + ny * k); c[0][q] = ar[0][q] / ds[0][i]; c[1][q] = ar[1][q] / ds[1][j]; c[2][q] = ar[2][q] / ds[2][k];
    }
    const lv = { n, d, per, c }; out.push(lv);
    if (N <= 512) break;
    const target = h0 * 2 ** (lev + 1);
    const merge = a => { // 부모 번호와 자식의 시작 번호. 주기 방향은 칸 수를 짝수로 유지한다 (평활의 두 색 나눔)
      const m = n[a], grp = [];
      if (per[a] && (m % 2 || m <= 2)) for (let i = 0; i < m; i++) grp.push(1);
      else {
        for (let i = 0; i < m;) { const two = i + 1 < m && d[a][i] + d[a][i + 1] <= 1.3 * target; grp.push(two ? 2 : 1); i += two ? 2 : 1; }
        if (per[a] && grp.length % 2) {
          let best = -1, w = Infinity;
          for (let q = 0, i = 0; q + 1 < grp.length; i += grp[q++]) if (grp[q] === 1 && grp[q + 1] === 1 && d[a][i] + d[a][i + 1] < w) { w = d[a][i] + d[a][i + 1]; best = q; }
          if (best >= 0) grp.splice(best, 2, 2); else grp.splice(grp.indexOf(2), 1, 1, 1);
        }
      }
      const par = new Int32Array(m), st = []; let i = 0;
      grp.forEach((len, I) => { st.push(i); for (let q = 0; q < len; q++) par[i++] = I; });
      st.push(m); return { par, st };
    };
    const mg = [0, 1, 2].map(merge), nc = mg.map(x => x.st.length - 1);
    if (nc[0] === nx && nc[1] === ny && nc[2] === nz) break;
    lv.par = mg.map(x => x.par); lv.st = mg.map(x => Int32Array.from(x.st)); lv.nc = nc;
    const Nc = nc[0] * nc[1] * nc[2], arc = [0, 1, 2].map(() => new Float64Array(Nc)), dc = mg.map((x, a) => Array.from({ length: nc[a] }, (_, I) => { let s = 0; for (let i = x.st[I]; i < x.st[I + 1]; i++) s += d[a][i]; return s; }));
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = i + nx * (j + ny * k), I = lv.par[0][i], J = lv.par[1][j], K = lv.par[2][k], Q = I + nc[0] * (J + nc[1] * K);
      if (i === lv.st[0][I]) arc[0][Q] += ar[0][q]; if (j === lv.st[1][J]) arc[1][Q] += ar[1][q]; if (k === lv.st[2][K]) arc[2][Q] += ar[2][q];
    }
    L = { n: nc, d: dc, ar: arc, per };
  }
  return out;
}

/**
 * 보조 응력(명세 22b)의 표. q: { form, C, zm }. 셀 (·, ·, k)의 아랫면 z_f = zf[k] (k ≥ 1)에서 τ_i = A_i(기둥, k) × (꼴에 따른 속도의 곱)
 * 층마다 lay: [z_f, 꼴 F의 Λ² 또는 꼴 V의 Λκ/ln(z_k/z_{k−1})], 기둥마다 gu, gv: C × g (u면, v면. g = min(1, d_h/2Δ_h), 건물 위는 0), hu, hv: 1/(ζ_m Δ_h) (x의 칸마다)
 */
export function wallStress(s, q) {
  const { nx, ny, nz, dx, dy, xf, yf, xc, yc, zc, zf, z0g, boxes: bx, perx } = s, lay = new Float32Array(2 * nz), gu = new Float32Array(nx * ny), gv = new Float32Array(nx * ny), hu = new Float32Array(nx), hv = new Float32Array(nx);
  for (let k = 1; k < nz; k++) { const L = KAPPA / (0.5 * (Math.log(zc[k - 1]) + Math.log(zc[k])) - Math.log(z0g)); lay[2 * k] = zf[k]; lay[2 * k + 1] = q.form === 'F' ? L * L : L * KAPPA / Math.log(zc[k] / zc[k - 1]); }
  const du = i => i > 0 ? 0.5 * (dx[i - 1] + dx[i]) : perx ? 0.5 * (dx[nx - 1] + dx[0]) : dx[0], ly = yf[ny] - yf[0];
  const away = (x, y) => { let d = Infinity; for (const b of bx) for (const o of [-ly, 0, ly]) d = Math.min(d, Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y - o, 0, y + o - b.y1))); return d; }; // 건물 평면까지의 수평 거리 (y는 주기)
  for (let i = 0; i < nx; i++) {
    const a = Math.max(du(i), dy[0]), b = Math.max(dx[i], dy[0]); hu[i] = 1 / (q.zm * a); hv[i] = 1 / (q.zm * b);
    for (let j = 0; j < ny; j++) { gu[i + nx * j] = q.C * Math.min(1, away(xf[i], yc[j]) / (2 * a)); gv[i + nx * j] = q.C * Math.min(1, away(xc[i], yf[j]) / (2 * b)); }
  }
  return { lay, gu, gv, hu, hv };
}

/** 중립 로그 법칙의 풍속 [m/s] */
export const logwind = (z, us = US0, z0 = Z0G) => us / KAPPA * Math.log(z / z0);

// ── 선행 영역과 본 영역의 결합 (검증 계산과 브라우저의 순간 계산이 함께 쓴다) ───────────────────
/** 구동력 [m/s²]: 크기 u*²/L_z, 풍향 dir [도] */
export const force = (s, dir, us = US0) => { const f = us * us / s.zf[s.nz], a = dir * Math.PI / 180; return { fx: f * Math.cos(a), fy: f * Math.sin(a) }; };
/** 바람을 따라간 줄무늬가 선행 영역을 n바퀴 돈 뒤 바람에 수직으로 벗어난 거리 [m] (g: 본 영역의 격자, y는 균일, shift: 주기 경계를 넘을 때의 옮김 [칸]) */
export const drift = (g, dir, shift, n = 1) => { const a = dir * Math.PI / 180, ny = g.dy.length, d = Math.round(n * (512 * Math.tan(a) / g.dy[0] + shift)), r = ((d % ny) + ny) % ny; return Math.min(r, ny - r) * g.dy[0] * Math.cos(a); };
/**
 * 선행 영역의 x 주기 경계를 넘을 때 y로 어긋나는 칸 수: 영역 폭의 ±1/3 가운데 한 바퀴 뒤에 더 멀리 벗어나는 쪽 (같으면 +).
 * 45°에서 +256 m면 바람이 나아간 512 m와 더해 768 m = 영역의 폭이 되어 줄무늬가 제자리에 머문다 (명세 22b)
 */
export const driverShift = (g, dir = 0) => { const s = g.dy.length / 3; return drift(g, dir, -s) > drift(g, dir, s) + 1e-6 ? -s : s; };
/** 선행 영역의 표: 본 영역 격자 g와 같은 y, z. x는 주기이다 */
export const driverSetup = (g, { ddx, dir = 0, ...opt } = {}) => setup(driverGrid(g, ddx), { perx: true, shift: driverShift(g, dir), nw: NW, ...opt });
/** 바람을 따라간 줄무늬가 선행 영역에서 제자리로 돌아오는 바퀴 수 (g: 본 영역의 격자, y는 균일) */
export const laps = (g, dir, shift = driverShift(g, dir)) => { let n = 1; while (drift(g, dir, shift, n) > 1e-6) n++; return n; };
/** 본 영역의 표 (운용 설정: 지면 부근의 보조 응력을 넣는다) */
export const mainSetup = (g, opt = {}) => setup(g, { nw: NW, ...opt });
/** 수평 평균 (층마다) */
const layers = (a, s) => { const nh = s.nx * s.ny, o = new Float64Array(s.nz); for (let k = 0; k < s.nz; k++) { let m = 0; for (let q = 0; q < nh; q++) m += a[q + nh * k]; o[k] = m / nh; } return o; };
/** 선행 영역의 상태를 x 방향으로 되풀이해 본 영역을 채운다 (x 주기 경계를 넘을 때마다 y로 shift칸 어긋남). 닫힌 면은 0. m: 본 영역의 간격이 선행 영역의 1/m (고운 칸은 자기를 품은 거친 칸의 값) */
export function fillMain(sm, sd, st, emit = 0, m = 1) {
  const { nx, ny, nz, N } = sm, out = [0, 1, 2].map(() => new Float32Array(N)), h = sd.dx[0];
  for (let a = 0; a < 3; a++) for (let i = 0; i < nx; i++) {
    const idx = emit + (a === 0 ? Math.round((sm.xf[i] - sm.xf[0]) / h) : Math.floor((sm.xc[i] - sm.xf[0]) / h)), n = Math.floor(idx / sd.nx), ii = idx - n * sd.nx;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) {
      const c = i + nx * (j + ny * k), fl = sm.flags[c], open = a === 0 && i === 0 ? (fl >> 18) & 1 : (fl >> (19 + a)) & 1;
      if (open) out[a][c] = st[a][ii + sd.nx * (((Math.floor(j / m) + n * sd.shift) % sd.ny + sd.ny) % sd.ny + sd.ny * Math.floor(k / m))];
    }
  }
  return out;
}
/** 분포 (zs, Us)의 고도 z 값: 사이는 선형 보간, 가장 낮은 점 아래는 로그 법칙(z₀), 가장 높은 점 위는 일정 */
export const profileAt = (zs, Us, z, z0) => { const n = zs.length; if (z <= zs[0]) return Us[0] * Math.log(z / z0) / Math.log(zs[0] / z0); if (z >= zs[n - 1]) return Us[n - 1]; const i = zs.findIndex(x => x > z); return Us[i - 1] + (Us[i] - Us[i - 1]) * (z - zs[i - 1]) / (zs[i] - zs[i - 1]); };
/** 영역 평균 풍속의 x 성분 (유출면의 대류 속도 U_c) */
export const bulk = (u, s) => { const m = layers(u, s); let q = 0; for (let k = 0; k < s.nz; k++) q += m[k] * s.dz[k]; return q / s.zf[s.nz]; };

