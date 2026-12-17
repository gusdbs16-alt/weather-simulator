// 계산 전용 작업자. 화면이 요청한 만큼만 적분하고 결과를 보낸다.
// 모델이 돌려주는 s에는 t, cfg.dt, step(), field(이름), health()가 있어야 한다. 지도형 모델은 grid()와 move(입자, dt)도 갖는다.
import { loadModel } from '../sims/registry.js';
import { moveSection } from './particles.js';

let model, s, p, st, parts, rnd, dead;
const NP = 1600;
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const grid = () => s.grid ? s.grid() : { nx: s.nx, nz: s.nz, xc: Float64Array.from(s.xc.slice(3, 3 + s.nx)), zc: Float64Array.from(s.zc1.slice(3, 3 + s.nz)) };
const move = dt => s.move ? s.move(parts, dt) : moveSection(s, parts, dt, () => model.seed(s, p, rnd));
/** 계산이 끝났을 때 보여 줄 보존 확인 문장 */
const note = () => model.note ? model.note(s, st, p) : `건조 공기 질량의 상대 오차 ${(s.totals().mass / st.m0 - 1).toExponential(1)}`;

/** 발산, 시간 간격 한계, 모델이 정한 적용 범위를 확인해 dead에 멈춘 이유를 적는다 */
function check() {
  const h = s.health();
  if (!h.ok) dead = '수치해가 발산하여 적분을 중단했습니다. 이 설정의 결과는 유효하지 않습니다.';
  else if (h.cfl > (h.limit || 1.4)) dead = `쿠랑 수가 안정 한계를 초과하여 적분을 중단했습니다 (${h.cfl.toFixed(2)}).`;
  else dead = model.stop(s, p);
}
function frame(extra = {}) {
  const f = {}, tr = []; for (const n of new Set([...extra.fields || [], ...model.view.vec || ['u', 'w']])) { f[n] = s.field(n); tr.push(f[n].buffer); }
  const P = new Float32Array(parts.length * 4); parts.forEach((q, i) => { P[4 * i] = q.x; P[4 * i + 1] = q.z; P[4 * i + 2] = q.phi || 0; P[4 * i + 3] = q.tag; }); tr.push(P.buffer);
  postMessage({ type: 'frame', t: s.t, f, P, diag: model.diag(s, st, p), health: s.health(), note: note(), ...extra.msg }, tr);
}

onmessage = async ({ data: d }) => {
  if (d.type === 'init') {
    model = await loadModel(d.id); p = d.params; rnd = rng(7); st = {}; dead = null;
    s = model.make(p); if (!model.note) st.m0 = s.totals().mass;
    parts = Array.from({ length: NP }, () => model.seed(s, p, rnd));
    postMessage({ type: 'grid', ...grid(), dt: s.cfg.dt, run: d.run });
    frame({ fields: d.fields, msg: { run: d.run } });
  } else if (d.type === 'advance' && s) {
    const t0 = performance.now(), end = s.t + d.dt; let n = 0;
    while (!dead && s.t < end - 1e-9 && s.t < d.tMax - 1e-9 && (n === 0 || performance.now() - t0 < d.budget)) {
      s.step(); move(s.cfg.dt); n++;
      if (n % 10 === 0) check();
    }
    if (!dead) check(); // 느려서 10단계를 못 채운 때에도 반드시 확인한다
    frame({ fields: d.fields, msg: { run: d.run, dead, wall: performance.now() - t0, adv: n * s.cfg.dt } });
  } else if (d.type === 'redraw' && s) frame({ fields: d.fields, msg: { run: d.run, dead, wall: 0, adv: 0, still: true } });
};
