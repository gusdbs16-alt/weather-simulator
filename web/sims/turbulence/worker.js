// 난류 탭의 계산 작업자. core/worker.js와 같은 메시지(init, advance, redraw → grid, frame)를 주고받는다.
// 그래픽카드(WebGPU)가 있으면 방정식을 직접 풀고, 없으면 서버에서 같은 코드로 미리 계산한 기본 실험을 재생한다.
import { Box, device } from './gpu.js';
import { initial, keta, N, K, DT, L0, V0, T0 } from './physics.js';
const M = N ** 3, NN = N * N, ZS = N / 8; // 수평 단면의 높이: z = π/4 (L₀π/4 ≈ 15.7 m)
const W = V0 / L0, EPS = V0 ** 3 / L0; // 와도 [1/s], 소산율 [m²/s³]로 바꾸는 계수
let dev, box, p, run, play = null, rec = [], warned = false, q = Promise.resolve();

const grid = () => { const x = Float64Array.from({ length: N }, (_, i) => 2 * Math.PI * i / N * L0); return { type: 'grid', nx: N, nz: N, xc: x, zc: x, dt: DT * T0 }; };
const budget = () => { if (rec.length < 2) return 0; let d = 0; for (let i = 0; i + 1 < rec.length; i++) d += DT * (rec[i].Z + rec[i + 1].Z) / p.Re; const dE = rec[0].E - rec.at(-1).E; return dE > 0 ? Math.abs(dE - d) / dE : 0; };
const diag = (E, Z, ke) => ({ E: E * V0 ** 2, eps: 2 * Z / p.Re * EPS * 1e4, ke });

/** GPU 결과 → 화면 한 장면 */
function frame(r, msg) {
  const f = { vol: r.vol.map(v => v * W) }, s = r.slice;
  for (const [k, o, c] of [['u', 0, V0], ['v', 1, V0], ['w', 2, V0], ['oz', 5, W]]) f[k] = s.slice(o * NN, (o + 1) * NN).map(v => v * c);
  f.om = new Float32Array(NN); for (let i = 0; i < NN; i++) f.om[i] = Math.hypot(s[3 * NN + i], s[4 * NN + i], s[5 * NN + i]) * W;
  const last = rec.at(-1), ke = keta(last.Z, p.Re); let warn = null;
  if (ke < 1 && !warned) { warned = true; warn = `해상도 경고: 콜모고로프 길이로 본 해상도 k_max·η가 ${ke.toFixed(2)}로 1보다 작습니다. 가장 작은 소용돌이를 격자가 충분히 표현하지 못합니다.`; }
  postMessage({ type: 'frame', t: box.t * T0, f, P: new Float32Array(0), diag: diag(last.E, last.Z, ke), spec: Array.from(r.spec, v => v * V0 ** 2), health: { ok: Number.isFinite(last.E), cfl: r.umax * DT / (2 * Math.PI / N) },
    note: `에너지 수지 오차 ${(budget() * 100).toFixed(3)} %`, warn, run, ...msg }, Object.values(f).map(a => a.buffer));
}

async function init(d) {
  run = d.run; p = d.params; rec = []; warned = false;
  if (dev === undefined) { try { dev = await device(self.navigator.gpu); } catch { dev = null; } }
  if (!dev) return replay(d);
  if (!box) box = new Box(dev, { N, K, Re: p.Re, dt: DT, zs: ZS }); else box.setRe(p.Re);
  box.load(initial('tg')); postMessage({ ...grid(), run }); const r = await box.read(); rec.push(...r.series); frame(r, {});
}
async function advance(d) {
  if (play) return play.advance(d);
  const n = Math.max(1, Math.min(Math.round(d.dt / (DT * T0)), Math.round(d.tMax / (DT * T0)) - box.n, 200));
  const t0 = performance.now(); if (n > 0) box.step(n); const r = await box.read(); rec.push(...r.series);
  const dead = Number.isFinite(rec.at(-1).E) ? null : '수치해가 발산하여 적분을 중단했습니다. 이 설정의 결과는 유효하지 않습니다.';
  frame(r, { dead, wall: performance.now() - t0, adv: n * DT * T0 });
}

// 재생: 0.5 단위 시간마다 저장한 장면 사이를 선형 보간한다. 와도 크기의 3차원 장은 32³으로 줄여 저장했다
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function replay(d) {
  if (!play) { const j = await (await fetch(new URL('../../data/snap/turbulence-replay.json', import.meta.url))).json(); play = { j, t: 0, advance: a => { play.t = Math.min(play.t + a.dt, a.tMax); show({ wall: 0, adv: a.dt }); } }; }
  play.t = 0; const g = grid(), n = play.j.n; postMessage({ ...g, run, nx: N, nz: N, vn: n });
  const info = d.params.Re !== play.j.Re ? `이 브라우저에서는 WebGPU를 사용할 수 없어 서버에서 계산한 기본 실험(Re = ${play.j.Re})을 재생합니다. 다른 Re는 WebGPU를 지원하는 브라우저에서 계산할 수 있습니다.` : `이 브라우저에서는 WebGPU를 사용할 수 없어 서버에서 같은 코드로 계산한 결과를 재생합니다. 3차원 그림의 격자는 ${n}³으로 줄였습니다.`;
  show({ warn: info });
}
function show(msg) {
  const { j } = play, F = j.frames, x = Math.min(play.t / (j.every * T0), F.length - 1), i = Math.min(Math.floor(x), F.length - 2), a = x - i, A = F[i], B = F[i + 1], f = {};
  for (const k of Object.keys(A.f)) { const p = bytes(A.f[k].d), q = bytes(B.f[k].d), sa = A.f[k].m / 255, sb = B.f[k].m / 255, sg = A.f[k].s ? 2 : 1, off = A.f[k].s ? 127.5 : 0, o = new Float32Array(p.length);
    for (let m = 0; m < o.length; m++) o[m] = (1 - a) * (p[m] - off) * sa * sg + a * (q[m] - off) * sb * sg; f[k] = o; }
  const D = x >= F.length - 1 ? B.diag : Object.fromEntries(Object.keys(A.diag).map(k => [k, (1 - a) * A.diag[k] + a * B.diag[k]])), spec = A.spec.map((v, m) => (1 - a) * v + a * B.spec[m]);
  postMessage({ type: 'frame', t: play.t, f, P: new Float32Array(0), diag: D, spec, health: { ok: true, cfl: j.cfl }, note: `에너지 수지 오차 ${j.budget} % (서버 계산)`, run, ...msg }, Object.values(f).map(v => v.buffer));
}

onmessage = ({ data: d }) => { q = q.then(async () => {
  if (d.type === 'init') await init(d);
  else if (d.run !== run || (!box && !play)) return;
  else if (d.type === 'advance') await advance(d);
  else if (d.type === 'redraw') { if (play) show({ wall: 0, adv: 0, still: true }); else { const r = await box.read(); rec.push(...r.series); frame(r, { wall: 0, adv: 0, still: true }); } }
}).catch(e => { postMessage({ type: 'frame', run, t: 0, f: {}, P: new Float32Array(0), diag: {}, health: { ok: false, cfl: 0 }, note: '', dead: `계산 중 오류가 발생했습니다: ${e.message}` }); console.error(e); }); };
