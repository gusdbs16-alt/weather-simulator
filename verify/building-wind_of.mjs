// OpenFOAM 비교 사례 하나 (명세 22의 B6): 사례 쓰기 → 유입 자료 → 격자와 실행 → 표본 평균. 결과는 tmp/openfoam/<이름>/result.json
// 사용: node verify/building-wind_of.mjs '{"name":"base","p":{},"dir":0,"planes":"<유입면 시간열>","dtS":0.5,"np":28}'
import fs from 'node:fs';
import * as P from '../web/sims/building-wind/physics.js';
import * as OF from './openfoam.mjs';
import { python } from './util.mjs';
import { levels3 } from './building-wind_levels.mjs';
const q = JSON.parse(process.argv[2]), dir = `${OF.ROOT}/${q.name}`, s = P.setup(P.mainGrid(), { boxes: q.p ? P.boxes(q.p) : [] }), { nx, ny, nz } = s;
const th = (q.dir || 0) * Math.PI / 180, f = P.US0 ** 2 / s.zf[nz], tEnd = q.tEnd ?? P.T_ADJ + P.T_AVG, t0 = q.t0 ?? P.T_ADJ, h = 4;
let uc = 0; for (let k = 0; k < nz; k++) uc += P.logwind(s.zc[k]) * s.dz[k] / s.zf[nz];
// 표본점: B6 영역(−80 ≤ x ≤ 200 m, |y| ≤ 120 m)의 이 모델 셀마다 네 점 (중심에서 ±1 m), 고도 2.5 m. 건물 안의 셀은 뺀다
const pts = [], k0 = 2;
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
  if (s.xc[i] < -80 || s.xc[i] > 200 || Math.abs(s.yc[j]) > 120 || !s.mask[i + nx * (j + ny * k0)]) continue;
  for (const a of [-1, 1]) for (const b of [-1, 1]) pts.push([s.xc[i] + a * h / 4, s.yc[j] + b * h / 4, P.ZE]);
}
// 건물 없는 계산(명세 22b의 순서 4): x = 0 옆 칸의 중심에서 고도 60 m까지의 연직 분포도 잰다
if (!q.p) { const ix = s.xf.findIndex(x => Math.abs(x) < 1e-6); for (let k = k0 + 1; k < nz && s.zc[k] <= 60; k++) for (let j = 0; j < ny; j++) if (Math.abs(s.yc[j]) <= 120) pts.push([s.xc[ix], s.yc[j], s.zc[k]]); }
// 다른 고도의 평균 바람 (명세 22d): 다섯 층과 지붕에 닿은 층의 셀마다 네 점, y = 0 단면 양옆 두 칸의 고도 200 m까지의 모든 층
const L3 = q.p && levels3(Array.from(s.zc), Math.max(...P.boxes(q.p).map(b => b.h))), lay = q.p ? [...L3.test, L3.roof] : [], pts3 = q.p ? [] : null;
if (q.p) for (let k = k0; k < nz && s.zc[k] < 200; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
  if (s.xc[i] < -80 || s.xc[i] > 200 || Math.abs(s.yc[j]) > 120 || !(lay.includes(k) || Math.abs(s.yc[j]) < h) || !s.mask[i + nx * (j + ny * k)]) continue;
  for (const a of [-1, 1]) for (const b of [-1, 1]) pts3.push([s.xc[i] + a * h / 4, s.yc[j] + b * h / 4, s.zc[k]]);
}
if (!fs.existsSync(`${dir}/done`) && !fs.existsSync(`${dir}/processor0`)) {
  fs.rmSync(dir, { recursive: true, force: true });
  OF.writeCase(dir, s, { fx: +(f * Math.cos(th)).toExponential(6), fy: +(f * Math.sin(th)).toExponential(6), uc: +uc.toFixed(3), box: [-100, -140, 220, 140, 136], tEnd, t0, dtMax: 0.05, pts, pts3, sample: q.sample ?? 1, np: q.np ?? 28 });
  const n = OF.inflow(dir, q.planes, s, q.dtS ?? 0.5); if ((n - 1) * (q.dtS ?? 0.5) < tEnd - 1e-6) throw new Error(`유입 자료가 ${(n - 1) * (q.dtS ?? 0.5)} s까지뿐이다`);
}
const a = (P.US0 / P.KAPPA).toFixed(6), z0 = s.z0g, prof = `${a}*log(max(pos().z(),${z0})/${z0})`;
await OF.run(dir, q.np ?? 28, `vector(${prof}*${Math.cos(th).toFixed(6)},${prof}*${Math.sin(th).toFixed(6)},0)`);
const out = JSON.parse(await python(['verify/openfoam_post.py', dir, t0, h])); out.version = await OF.version(); out.cells = +(fs.readFileSync(`${dir}/log.checkMesh`, 'utf8').match(/cells:\s+(\d+)/)?.[1] ?? 0);
fs.writeFileSync(`${dir}/result.json`, JSON.stringify(out)); process.stdout.write(JSON.stringify(out));
