// 빌딩풍의 순간 바람을 재생용으로 기록한다 (서버 GPU). 계산은 평균장과 같은 코드, 같은 설정이다: 저장된 선행 영역 상태에서 시작해 300 s 뒤부터 T초, Δt 0.05 s.
// 사용: node scripts/record_building-wind.mjs <선행 영역 상태 파일> <결과 폴더> '{"H":80,"W":40}' [풍향 0|45] [T s] [기록 간격 s]
// 결과: <조합>.f32 (장면마다 평가 고도의 u, v와 y = 0 단면의 u, w, 셀 중심, m/s)와 <조합>.json (격자, 감시값). 화면용으로 줄이는 일은 scripts/pack_building-wind.mjs가 한다
import fs from 'node:fs';
import path from 'node:path';
import { combo } from '../web/sims/building-wind/model.js';
import { fileOf, VIEW, ZTOP } from '../web/sims/building-wind/frame.js';
import * as T from '../tests/building-wind.mjs';
import { NIT, DT_MAP, canon } from '../verify/building-wind_jobs.mjs';
const [, , state, dir0, arg = '{}', dir = '0', T0 = '120', every = '0.25'] = process.argv, P = T.P;
const W = P.W_LIST.indexOf(JSON.parse(arg).W ?? 40), c = combo({ layout: 0, H: 80, ...JSON.parse(arg), W, oblique: dir === '45' }), q = canon(c), dt = DT_MAP, per = Math.round(+every / dt), nf = Math.round(+T0 / +every) + 1;
const g = P.mainGrid(), sd = P.driverSetup(g), sm = P.setup(g, { boxes: P.boxes(q) }), { nx, ny, nz, N } = sm, st = T.readState(state, sd.N), fo = P.force(sd, c.dir), opt = { dt, ...fo, nit: NIT, stats: false };
const drv = await T.flow(sd, opt), mn = await T.flow(sm, { ...opt, uc: P.bulk(st[0], sd) }); drv.load(...st); mn.load(...P.fillMain(sm, sd, st));
const I = [...sm.xc.keys()].filter(i => sm.xc[i] > VIEW.x[0] && sm.xc[i] < VIEW.x[1]), J = [...sm.yc.keys()].filter(j => sm.yc[j] > VIEW.y[0] && sm.yc[j] < VIEW.y[1]), K = [...sm.zc.keys()].filter(k => sm.zc[k] < ZTOP), K0 = 2, j0 = ny / 2;
const id = (i, j, k) => i + nx * (((j % ny) + ny) % ny + ny * k), np = I.length * J.length, ns = I.length * K.length, len = 2 * (np + ns), worst = { cfl: 0, diff: 0, div: 0 };
const watch = async () => { await T.check(); for (const f of [mn, drv]) { const d = await f.diag(); for (const k in worst) worst[k] = Math.max(worst[k], d[k]); if (!(d.cfl <= 1) || !(d.diff <= 1)) throw new Error(`t = ${f.t} s에서 쿠랑 수 ${d.cfl}, 확산 수 ${d.diff}`); } };
const run = async n => { for (let i = 0; i < n; i += 100) { T.advance(drv, mn, Math.min(100, n - i)); await watch(); } }, t0 = Date.now();
await run(Math.round(P.T_ADJ / dt));
fs.mkdirSync(dir0, { recursive: true }); const name = fileOf(c), fd = fs.openSync(path.join(dir0, name + '.f32'), 'w');
for (let f = 0; f < nf; f++) {
  if (f) { T.advance(drv, mn, per); if (f % 20 === 0) await watch(); }
  const [u, v, w] = await mn.velocity(), a = new Float32Array(len); let o = 0;
  for (const j of J) for (const i of I) a[o++] = 0.5 * (u[id(i, j, K0)] + u[id(i + 1, j, K0)]);
  for (const j of J) for (const i of I) a[o++] = 0.5 * (v[id(i, j, K0)] + v[id(i, j + 1, K0)]);
  for (const k of K) for (const i of I) a[o++] = 0.25 * (u[id(i, j0 - 1, k)] + u[id(i, j0, k)] + u[id(i + 1, j0 - 1, k)] + u[id(i + 1, j0, k)]); // 평균 단면과 같이 y = 0 양옆 두 칸의 평균
  for (const k of K) for (const i of I) a[o++] = 0.25 * (w[id(i, j0 - 1, k)] + w[id(i, j0, k)] + w[id(i, j0 - 1, k + 1)] + w[id(i, j0, k + 1)]);
  if (a.some(x => !Number.isFinite(x))) throw new Error('유한하지 않은 값'); fs.writeSync(fd, Buffer.from(a.buffer));
}
await watch(); fs.closeSync(fd);
fs.writeFileSync(path.join(dir0, name + '.json'), JSON.stringify({ c, dt, every: +every, nf, from: P.T_ADJ, nx: I.length, ny: J.length, nz: K.length, worst, sec: Math.round((Date.now() - t0) / 1000) }));
console.log(name, nf, '장면', ((Date.now() - t0) / 1000).toFixed(0), 's', JSON.stringify(worst)); drv.destroy(); mn.destroy(); await T.close();
