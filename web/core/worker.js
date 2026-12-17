// 계산 전용 작업자. 화면이 요청한 만큼만 적분하고 결과를 보낸다.
import { loadModel } from '../sims/registry.js';

let model, s, p, st, parts, rnd, dead;
const NP = 1600;
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// 엇갈린 격자의 바람을 (x, z)로 보간
const find = (f, x, n) => { let a = 0, b = n; while (b - a > 1) { const m = a + b >> 1; f[m] <= x ? a = m : b = m; } return a; };
function wind(x, z) {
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
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function moveParticles(dt) {
  const X = s.xf[s.nx] * 0.9999, Z = s.zf[s.nz] * 0.9999;
  for (const q of parts) { // 중점법
    const [u1, w1] = wind(q.x, q.z), xm = clamp(Math.abs(q.x + 0.5 * dt * u1), 0, X), zm = clamp(q.z + 0.5 * dt * w1, 0, Z), [u2, w2, o2] = wind(xm, zm);
    q.x = clamp(Math.abs(q.x + dt * u2), 0, X); q.z = clamp(q.z + dt * w2, 0, Z);
    if (q.phi !== undefined) { q.phi += dt * o2; q.life -= dt; if (q.life < 0 || q.z > 0.97 * Z) Object.assign(q, model.seed(s, p, rnd)); }
  }
}

function frame(extra = {}) {
  const names = extra.fields || [], f = {}, tr = [];
  for (const n of new Set([...names, 'u', 'w'])) { f[n] = s.field(n); tr.push(f[n].buffer); }
  const P = new Float32Array(parts.length * 4); parts.forEach((q, i) => { P[4 * i] = q.x; P[4 * i + 1] = q.z; P[4 * i + 2] = q.phi || 0; P[4 * i + 3] = q.tag; }); tr.push(P.buffer);
  const tot = s.totals(), h = s.health();
  postMessage({ type: 'frame', t: s.t, f, P, diag: model.diag(s, st, p), health: { ...h, mass: tot.mass / st.m0 - 1 }, ...extra.msg }, tr);
}

onmessage = async ({ data: d }) => {
  if (d.type === 'init') {
    model = await loadModel(d.id); p = d.params; rnd = rng(7); st = {}; dead = null;
    s = model.make(p); st.m0 = s.totals().mass;
    parts = Array.from({ length: NP }, () => model.seed(s, p, rnd));
    postMessage({ type: 'grid', nx: s.nx, nz: s.nz, xc: Float64Array.from(s.xc.slice(3, 3 + s.nx)), zc: Float64Array.from(s.zc1.slice(3, 3 + s.nz)), dt: s.cfg.dt, run: d.run });
    frame({ fields: d.fields, msg: { run: d.run } });
  } else if (d.type === 'advance' && s) {
    const t0 = performance.now(), end = s.t + d.dt; let n = 0;
    while (!dead && s.t < end - 1e-9 && s.t < d.tMax - 1e-9 && (n === 0 || performance.now() - t0 < d.budget)) {
      s.step(); moveParticles(s.cfg.dt); n++;
      if (n % 10 === 0 || s.t >= end - 1e-9) {
        const h = s.health();
        if (!h.ok) dead = '계산이 발산해 멈췄습니다. 이 설정의 결과는 쓸 수 없습니다.';
        else if (h.cfl > 1.4) dead = `바람이 시간 간격에 비해 너무 강해 멈췄습니다 (쿠랑 수 ${h.cfl.toFixed(2)}).`;
        else dead = model.stop(s, p);
      }
    }
    frame({ fields: d.fields, msg: { run: d.run, dead, wall: performance.now() - t0, adv: n * s.cfg.dt } });
  } else if (d.type === 'redraw' && s) frame({ fields: d.fields, msg: { run: d.run, dead, wall: 0, adv: 0, still: true } });
};
