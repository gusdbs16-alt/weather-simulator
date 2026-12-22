// 빌딩풍 탭의 작업자. core/worker.js와 같은 메시지(init, advance, redraw → grid, frame)를 주고받는다.
// 서버에서 화면과 같은 코드로 미리 계산한 시간 평균 바람장(조합마다 하나, web/data/bw/)을 읽어 보낸다
import { combo, boxesOf } from './model.js';
import { fileOf, unpack } from './frame.js';
let run, cur = null, q = Promise.resolve();
const post = msg => { const f = { R: cur.R.slice(), u: cur.u.slice(), v: cur.v.slice() }; postMessage({ type: 'frame', t: 0, f, P: new Float32Array(0), diag: cur.diag, health: { ok: true, cfl: cur.cfl }, note: cur.note, run, ...msg }, Object.values(f).map(a => a.buffer)); };
async function init(d) {
  run = d.run; const c = combo(d.params), r = await fetch(new URL(`../../data/bw/${fileOf(c)}.json`, import.meta.url));
  if (!r.ok) throw new Error('이 조합의 계산 결과를 불러오지 못했습니다');
  const j = await r.json(), g = unpack(j); let rmax = 0; for (const v of g.R) rmax = Math.max(rmax, v);
  cur = { ...g, cfl: j.cfl, diag: { rmax }, note: `서버에서 ${j.avg} s 동안 평균한 바람장입니다 (시간 간격 ${j.dt} s)` };
  postMessage({ type: 'grid', run, nx: g.nx, nz: g.ny, xc: g.xc, zc: g.yc, dt: j.dt, boxes: boxesOf(d.params) }); post({});
}
onmessage = ({ data: d }) => { q = q.then(async () => {
  if (d.type === 'init') await init(d);
  else if (d.run !== run || !cur) return;
  else post({ wall: 0, adv: 0, still: d.type === 'redraw' });
}).catch(e => { postMessage({ type: 'frame', run, t: 0, f: {}, P: new Float32Array(0), diag: {}, health: { ok: false, cfl: 0 }, note: '', dead: `계산 결과를 표시하지 못했습니다: ${e.message}` }); console.error(e); }); };
