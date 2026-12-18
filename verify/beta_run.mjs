// 베타 표류 한 경우를 계산해 JSON으로 낸다 (verify/beta-drift.mjs가 여러 개를 따로 프로세스로 돌린다)
// 사용: node verify/beta_run.mjs '<JSON: {"what":"run","p":{...},"o":{...},"hours":72} | {"what":"conserve"} | {"what":"vent","p":{...},"hours":48}>'
import * as T from '../tests/beta-drift.mjs';
import M, { gyre, vent } from '../web/sims/beta-drift/model.js';
import { center } from '../web/sims/beta-drift/physics.js';
const a = JSON.parse(process.argv[2]);
if (a.what === 'conserve') console.log(JSON.stringify(T.conserve()));
else if (a.what === 'vent') { // 화면 모델로 a.hours시간 적분한 뒤 β 자이어 바람(중심 300 km 평균)의 동서·남북 성분 [m/s]
  // 함께 β 자이어의 최댓값(고기압성)·최솟값(저기압성) 위치를 중심에서의 거리 [km]와 방위 [°]로 낸다
  const s = M.make(a.p); while (s.t < a.hours * 3600 - 1e-6) s.step();
  const g = gyre(s, s.psi()[0]), c = center(s), { n, Lx } = s, d = Lx / n; let hi = 0, lo = 0;
  for (let p = 0; p < g.length; p++) { if (g[p] > g[hi]) hi = p; if (g[p] < g[lo]) lo = p; }
  const at = p => { let x = (p % n) * d - c.x, y = Math.floor(p / n) * d - c.y; x -= Lx * Math.round(x / Lx); y -= Lx * Math.round(y / Lx); return { r: Math.hypot(x, y) / 1e3, dir: (Math.atan2(x, y) * 180 / Math.PI + 360) % 360 }; };
  console.log(JSON.stringify({ ...vent(s, g), hi: at(hi), lo: at(lo) })); }
else { const { s, ...r } = T.run(a.p, a.o || {}, a.hours || 72); console.log(JSON.stringify(r)); }
