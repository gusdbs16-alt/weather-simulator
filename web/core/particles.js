// 엇갈린 격자(x–z, 축대칭)의 바람으로 공기 입자를 옮긴다. 시각화 전용이며 흐름에 영향을 주지 않는다.
const find = (f, x, n) => { let a = 0, b = n; while (b - a > 1) { const m = a + b >> 1; f[m] <= x ? a = m : b = m; } return a; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export function wind(s, x, z) {
  const { xf, zf, xc, zc1, nx, nz, NX, u, w } = s;
  const i = find(xf, x, nx), k = find(zf, z, nz), fx = (x - xf[i]) / (xf[i + 1] - xf[i]), fz = (z - zf[k]) / (zf[k + 1] - zf[k]);
  const ic = x < xc[i + 3] ? i - 1 : i, kc = z < zc1[k + 3] ? k - 1 : k;
  const gx = (x - xc[ic + 3]) / (xc[ic + 4] - xc[ic + 3]), gz = (z - zc1[kc + 3]) / (zc1[kc + 4] - zc1[kc + 3]);
  const a = s.id(i, kc), b = s.id(ic, k), c = s.id(ic, kc);
  const uu = (1 - gz) * ((1 - fx) * u[a] + fx * u[a + 1]) + gz * ((1 - fx) * u[a + NX] + fx * u[a + NX + 1]);
  const ww = (1 - fz) * ((1 - gx) * w[b] + gx * w[b + 1]) + fz * ((1 - gx) * w[b + NX] + gx * w[b + NX + 1]);
  let om = 0;
  if (s.cfg.swirl) { const m = (1 - gz) * ((1 - gx) * s.m[c] + gx * s.m[c + 1]) + gz * ((1 - gx) * s.m[c + NX] + gx * s.m[c + NX + 1]); om = m / Math.max(x * x, 1) - s.cfg.wallOmega; }
  return [uu, ww, om];
}
export function moveSection(s, parts, dt, reseed) { // 중점법
  const X = s.xf[s.nx] * 0.9999, Z = s.zf[s.nz] * 0.9999;
  for (const q of parts) {
    const [u1, w1] = wind(s, q.x, q.z), xm = clamp(Math.abs(q.x + 0.5 * dt * u1), 0, X), zm = clamp(q.z + 0.5 * dt * w1, 0, Z), [u2, w2, o2] = wind(s, xm, zm);
    q.x = clamp(Math.abs(q.x + dt * u2), 0, X); q.z = clamp(q.z + dt * w2, 0, Z);
    if (q.phi !== undefined) { q.phi += dt * o2; q.life -= dt; if (q.life < 0 || q.z > 0.97 * Z) Object.assign(q, reseed()); }
  }
}
