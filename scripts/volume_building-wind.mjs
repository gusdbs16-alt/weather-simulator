// 빌딩풍 조합 하나의 3차원 결과를 저장한다 (서버 GPU, 명세 22d). 계산은 검증 표의 본 영역 계산과 같은 코드, 같은 설정이다:
// 저장된 선행 영역 상태에서 시작해 300 s 적응, 이어서 평균(0° 2,400 s, 45° 4,800 s), Δt 0.05 s. 순간 바람은 평균을 쌓는 처음 T초 동안 함께 적는다
// 사용: node scripts/volume_building-wind.mjs <선행 영역 상태 파일> <결과 폴더> '{"H":80,"W":40,"dir":0,"T":120,"vol":1}' (adj, avg: 짧은 시험에만)
// 결과: <조합>.mean.f32 (FIELDS 순서로 본 영역 전체, C 격자의 제자리 값), <조합>.f32 (평가 고도와 y = 0 단면의 순간 바람, 0.25 s마다. pack_building-wind.mjs가 읽는 꼴),
//       vol이 있으면 <조합>.vol.f32 (화면 영역의 셀 중심 u, v, w, 1 s마다), <조합>.json (격자, 설정, 감시값)
import fs from 'node:fs';
import path from 'node:path';
import { combo } from '../web/sims/building-wind/model.js';
import { fileOf, VIEW, ZTOP } from '../web/sims/building-wind/frame.js';
import * as T from '../tests/building-wind.mjs';
import { NIT, DT_MAP, canon, tMain, sha } from '../verify/building-wind_jobs.mjs';
const FIELDS = ['u', 'v', 'w', 'spd', 'uu', 'vv', 'ww', 'uw', 'vw', 'tx', 'ty'], EVERY = 0.25, P = T.P;
const [, , state, out, arg = '{}'] = process.argv, a0 = { H: 80, W: 40, dir: 0, T: 120, vol: 0, adj: P.T_ADJ, ...JSON.parse(arg) }, avg = a0.avg ?? tMain(a0.dir);
if (!P.W_LIST.includes(a0.W) || ![0, 45].includes(a0.dir) || a0.T > avg) throw new Error(`잘못된 인자 ${arg}`);
const c = combo({ layout: 0, H: a0.H, W: P.W_LIST.indexOf(a0.W), oblique: a0.dir === 45 }), name = fileOf(c), dt = DT_MAP, per = Math.round(EVERY / dt);
const g = P.mainGrid(), sd = P.driverSetup(g, { dir: c.dir }), sm = P.mainSetup(g, { boxes: P.boxes(canon(c)) }), { nx, ny, nz } = sm, st = T.readState(state, sd.N), fo = P.force(sd, c.dir), opt = { dt, ...fo, nit: NIT };
const drv = await T.flow(sd, { ...opt, stats: false }), mn = await T.flow(sm, { ...opt, uc: P.bulk(st[0], sd) }); drv.load(...st); mn.load(...P.fillMain(sm, sd, st));
const I = [...sm.xc.keys()].filter(i => sm.xc[i] > VIEW.x[0] && sm.xc[i] < VIEW.x[1]), J = [...sm.yc.keys()].filter(j => sm.yc[j] > VIEW.y[0] && sm.yc[j] < VIEW.y[1]), K = [...sm.zc.keys()].filter(k => sm.zc[k] < ZTOP), K0 = 2, j0 = ny / 2;
const id = (i, j, k) => i + nx * (((j % ny) + ny) % ny + ny * k), worst = { cfl: 0, diff: 0, div: 0 };
const watch = async () => { await T.check(); for (const f of [mn, drv]) { const d = await f.diag(); for (const k in worst) worst[k] = Math.max(worst[k], d[k]); if (!(d.cfl <= 1) || !(d.diff <= 1)) throw new Error(`t = ${f.t} s에서 쿠랑 수 ${d.cfl}, 확산 수 ${d.diff}`); } };
const run = async (n, stat) => { for (let i = 0; i < n; i += 100) { T.advance(drv, mn, Math.min(100, n - i), stat); await watch(); } }, t0 = Date.now();
fs.mkdirSync(out, { recursive: true }); const file = e => path.join(out, name + e), open = e => fs.openSync(file(e) + '.part', 'w'), done = (fd, e) => { fs.closeSync(fd); fs.renameSync(file(e) + '.part', file(e)); }, put = (fd, a) => { if (a.some(x => !Number.isFinite(x))) throw new Error('유한하지 않은 값'); fs.writeSync(fd, Buffer.from(a.buffer, a.byteOffset, a.byteLength)); };
await run(Math.round(a0.adj / dt), false); mn.resetStats();
const plane = (u, v, w) => { const o = []; // record_building-wind.mjs와 같은 순서
  for (const j of J) for (const i of I) o.push(0.5 * (u[id(i, j, K0)] + u[id(i + 1, j, K0)]));
  for (const j of J) for (const i of I) o.push(0.5 * (v[id(i, j, K0)] + v[id(i, j + 1, K0)]));
  for (const k of K) for (const i of I) o.push(0.25 * (u[id(i, j0 - 1, k)] + u[id(i, j0, k)] + u[id(i + 1, j0 - 1, k)] + u[id(i + 1, j0, k)]));
  for (const k of K) for (const i of I) o.push(0.25 * (w[id(i, j0 - 1, k)] + w[id(i, j0, k)] + w[id(i, j0 - 1, k + 1)] + w[id(i, j0, k + 1)]));
  return Float32Array.from(o); };
const box = (u, v, w) => { const o = []; for (const [f, d] of [[u, [1, 0, 0]], [v, [0, 1, 0]], [w, [0, 0, 1]]]) for (const k of K) for (const j of J) for (const i of I) o.push(0.5 * (f[id(i, j, k)] + f[id(i + d[0], j + d[1], k + d[2])])); return Float32Array.from(o); };
const nf = Math.round(a0.T / EVERY) + 1, fp = open('.f32'), fv = a0.vol ? open('.vol.f32') : null;
for (let f = 0; f < nf; f++) { if (f) { T.advance(drv, mn, per, true); if (f % 20 === 0) await watch(); } const q = await mn.velocity(); put(fp, plane(...q)); if (fv && f % 4 === 0) put(fv, box(...q)); }
await run(Math.round(avg / dt) - (nf - 1) * per, true); await T.check(); done(fp, '.f32'); if (fv) done(fv, '.vol.f32');
const m = await mn.mean(), fm = open('.mean.f32'); for (const k of FIELDS) put(fm, m[k]); done(fm, '.mean.f32');
const ls = a => Array.from(a, v => +v.toFixed(4)), info = { c, dt, every: EVERY, nf, from: a0.adj, avg, nstat: mn.nstat, t: mn.t, nx: I.length, ny: J.length, nz: K.length, vol: a0.vol ? { every: 1, n: Math.floor((nf - 1) / 4) + 1 } : null, full: { nx, ny, nz, fields: FIELDS, xf: ls(sm.xf), yc: ls(sm.yc), zf: ls(sm.zf), xc: ls(sm.xc), zc: ls(sm.zc), i0: I[0], j0: J[0] }, state: sha(state), worst, sec: Math.round((Date.now() - t0) / 1000) };
fs.writeFileSync(file('.json'), JSON.stringify(info)); console.log(name, info.sec, 's', mn.nstat, '단계 평균', JSON.stringify(worst)); drv.destroy(); mn.destroy(); await T.close();
