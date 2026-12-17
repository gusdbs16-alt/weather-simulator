// 타당성 시험 (제품 코드 아님): Straka et al. (1993) 밀도류를 순수 JS로 풀어
// (1) 문헌 범위의 해가 나오는지, (2) 실시간보다 얼마나 빠른지 잰다.
// 2D 준압축성(Klemp-Wilhelmson 형), C-격자, RK3 + 음파 분할, 5차 풍상 이류, nu = 75 m2/s
// 실행: node spikes/20261217_straka_spike.mjs [dx ...]
const G = 9.81, CP = 1004, RD = 287, P0 = 1e5, TH0 = 300, NU = 75, CV = CP - RD;
const H = 3; // halo

function run(dx, tEnd = 900, Lx = 25600, Lz = 6400) {
  const dz = dx, nx = Math.round(Lx / dx), nz = Math.round(Lz / dz);
  const NX = nx + 2 * H + 1, NZ = nz + 2 * H + 1, N = NX * NZ;
  const id = (i, k) => (k + H) * NX + i + H;
  const A = () => new Float64Array(N);
  const u = A(), w = A(), p = A(), t = A();
  const us = A(), ws = A(), ts = A(), ps = A(), pOld = A();
  const Fu = A(), Fw = A(), Ft = A();
  const u0 = A(), w0 = A(), t0 = A(), p0 = A();
  // 기본장: 등온위 300 K, 정역학 평형
  const rc = new Float64Array(NZ), rf = new Float64Array(NZ), exc = new Float64Array(NZ);
  const ex = z => 1 - G * z / (CP * TH0);
  const rho = z => P0 * Math.pow(ex(z), CV / RD) / (RD * TH0);
  for (let k = 0; k < NZ; k++) {
    const zc = Math.abs((k - H + 0.5) * dz), zf = Math.abs((k - H) * dz);
    rc[k] = rho(zc); rf[k] = rho(zf); exc[k] = ex(zc);
  }
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const L = Math.hypot((i + 0.5) * dx / 4000, ((k + 0.5) * dz - 3000) / 2000);
    if (L <= 1) t[id(i, k)] = -15 * (Math.cos(Math.PI * L) + 1) / 2 / exc[k + H];
  }
  // 네 벽 모두 자유활강 (x=0은 대칭면)
  const bcS = s => {
    for (let k = 0; k < nz; k++) for (let m = 0; m < H; m++) {
      s[id(-1 - m, k)] = s[id(m, k)]; s[id(nx + m, k)] = s[id(nx - 1 - m, k)];
    }
    for (let i = -H; i < nx + H; i++) for (let m = 0; m < H; m++) {
      s[id(i, -1 - m)] = s[id(i, m)]; s[id(i, nz + m)] = s[id(i, nz - 1 - m)];
    }
  };
  const bcU = s => {
    for (let k = 0; k < nz; k++) {
      s[id(0, k)] = 0; s[id(nx, k)] = 0;
      for (let m = 1; m <= H; m++) { s[id(-m, k)] = -s[id(m, k)]; s[id(nx + m, k)] = -s[id(nx - m, k)]; }
    }
    for (let i = -H; i <= nx + H; i++) for (let m = 0; m < H; m++) {
      s[id(i, -1 - m)] = s[id(i, m)]; s[id(i, nz + m)] = s[id(i, nz - 1 - m)];
    }
  };
  const bcW = s => {
    for (let i = 0; i < nx; i++) {
      s[id(i, 0)] = 0; s[id(i, nz)] = 0;
      for (let m = 1; m <= H; m++) { s[id(i, -m)] = -s[id(i, m)]; s[id(i, nz + m)] = -s[id(i, nz - m)]; }
    }
    for (let k = -H; k <= nz + H; k++) for (let m = 0; m < H; m++) {
      s[id(-1 - m, k)] = s[id(m, k)]; s[id(nx + m, k)] = s[id(nx - 1 - m, k)];
    }
  };
  // 5차 풍상 면 값. 면은 q[c]와 q[c+s] 사이
  const f5 = (q, c, s, v) => {
    const a = q[c - 2 * s], b = q[c - s], d = q[c], e = q[c + s], f = q[c + 2 * s], g = q[c + 3 * s];
    return (37 * (d + e) - 8 * (b + f) + (a + g)) / 60
      - Math.sign(v) * ((g - a) - 5 * (f - b) + 10 * (e - d)) / 60;
  };
  const lap = (q, c) => (q[c + 1] + q[c - 1] + q[c + NX] + q[c - NX] - 4 * q[c]) / (dx * dx);
  function slow() {
    for (let k = 0; k < nz; k++) {
      const r = rc[k + H], rb = rf[k + H], rt = rf[k + H + 1];
      for (let i = 0; i < nx; i++) { // theta'
        const c = id(i, k);
        const uE = us[c + 1], uW = us[c], wT = rt * ws[c + NX], wB = rb * ws[c];
        const div = r * (uE - uW) + (wT - wB);
        Ft[c] = -(r * (uE * f5(ts, c, 1, uE) - uW * f5(ts, c - 1, 1, uW))
          + wT * f5(ts, c, NX, wT) - wB * f5(ts, c - NX, NX, wB) - ts[c] * div) / (r * dx) + NU * lap(ts, c);
      }
      for (let i = 1; i < nx; i++) { // u
        const c = id(i, k);
        const uE = 0.5 * (us[c] + us[c + 1]), uW = 0.5 * (us[c] + us[c - 1]);
        const wT = rt * 0.5 * (ws[c + NX] + ws[c + NX - 1]), wB = rb * 0.5 * (ws[c] + ws[c - 1]);
        const div = r * (uE - uW) + (wT - wB);
        Fu[c] = -(r * (uE * f5(us, c, 1, uE) - uW * f5(us, c - 1, 1, uW))
          + wT * f5(us, c, NX, wT) - wB * f5(us, c - NX, NX, wB) - us[c] * div) / (r * dx) + NU * lap(us, c);
      }
    }
    for (let k = 1; k < nz; k++) {
      const r = rf[k + H], rt = rc[k + H], rb = rc[k + H - 1];
      for (let i = 0; i < nx; i++) { // w
        const c = id(i, k);
        const uE = 0.5 * (us[c + 1] + us[c + 1 - NX]), uW = 0.5 * (us[c] + us[c - NX]);
        const wT = rt * 0.5 * (ws[c] + ws[c + NX]), wB = rb * 0.5 * (ws[c] + ws[c - NX]);
        const div = r * (uE - uW) + (wT - wB);
        Fw[c] = -(r * (uE * f5(ws, c, 1, uE) - uW * f5(ws, c - 1, 1, uW))
          + wT * f5(ws, c, NX, wT) - wB * f5(ws, c - NX, NX, wB) - ws[c] * div) / (r * dx)
          + NU * lap(ws, c) + G * 0.5 * (ts[c] + ts[c - NX]) / TH0;
      }
    }
  }
  const dt = dx / 100, ns = 6;
  function stage(frac, n) {
    slow();
    const DT = dt * frac, dts = DT / n;
    u.set(u0); w.set(w0); p.set(p0); pOld.set(p0);
    for (let s = 0; s < n; s++) {
      for (let c = 0; c < N; c++) ps[c] = p[c] + 0.1 * (p[c] - pOld[c]); // 발산 감쇠
      pOld.set(p);
      for (let k = 0; k < nz; k++) for (let i = 1; i < nx; i++) {
        const c = id(i, k);
        u[c] += dts * (Fu[c] - CP * (TH0 + 0.5 * (ts[c] + ts[c - 1])) * (ps[c] - ps[c - 1]) / dx);
      }
      for (let k = 1; k < nz; k++) for (let i = 0; i < nx; i++) {
        const c = id(i, k);
        w[c] += dts * (Fw[c] - CP * (TH0 + 0.5 * (ts[c] + ts[c - NX])) * (ps[c] - ps[c - NX]) / dz);
      }
      for (let k = 0; k < nz; k++) {
        const r = rc[k + H], rb = rf[k + H], rt = rf[k + H + 1];
        const c2 = CP / CV * RD * TH0 * exc[k + H], a = dts * c2 / (CP * r * TH0);
        for (let i = 0; i < nx; i++) {
          const c = id(i, k);
          p[c] -= a * (r * (u[c + 1] - u[c]) + rt * w[c + NX] - rb * w[c]) / dx;
        }
      }
    }
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = id(i, k); t[c] = t0[c] + DT * Ft[c]; }
    bcU(u); bcW(w); bcS(t);
    us.set(u); ws.set(w); ts.set(t);
  }
  const mass = () => { let m = 0; for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) m += rc[k + H] * t[id(i, k)]; return m; };
  bcS(t); const m0 = mass();
  const steps = Math.round(tEnd / dt), T0 = performance.now();
  for (let n = 0; n < steps; n++) {
    u0.set(u); w0.set(w); t0.set(t); p0.set(p); us.set(u); ws.set(w); ts.set(t);
    stage(1 / 3, 2); stage(1 / 2, 3); stage(1, ns);
  }
  const wall = (performance.now() - T0) / 1000;
  let tmin = 0, tmax = 0, umax = 0, wmax = 0, front = 0;
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const c = id(i, k);
    tmin = Math.min(tmin, t[c]); tmax = Math.max(tmax, t[c]); umax = Math.max(umax, Math.abs(u[c])); wmax = Math.max(wmax, Math.abs(w[c]));
  }
  for (let i = nx - 1; i > 0 && !front; i--) { // 최하층 -1 K 위치 (선형 보간)
    const a = t[id(i - 1, 0)], b = t[id(i, 0)];
    if (a <= -1 && b > -1) front = ((i - 0.5) + (-1 - a) / (b - a)) * dx;
  }
  return { dx, grid: `${nx}x${nz}`, dt, front_km: +(front / 1000).toFixed(3), thmin: +tmin.toFixed(2), thmax: +tmax.toFixed(3),
    umax: +umax.toFixed(1), wmax: +wmax.toFixed(1), theta_mass_drift: ((mass() - m0) / m0).toExponential(1),
    wall_s: +wall.toFixed(2), realtime_x: Math.round(tEnd / wall), ms_per_step: +(wall * 1000 / steps).toFixed(2) };
}
const list = process.argv.slice(2).map(Number);
console.table((list.length ? list : [400, 200, 100, 50]).map(d => run(d)));
