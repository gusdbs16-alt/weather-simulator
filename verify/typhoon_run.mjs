// 태풍 한 경우를 계산해 JSON으로 낸다 (verify/typhoon.mjs가 여러 개를 따로 프로세스로 돌린다)
// 사용: node verify/typhoon_run.mjs <sst °C> <C_K/C_D> <days> [dt] [ns] [ck0]
import * as T from '../tests/typhoon.mjs';
const [sst, ck, days, dt, ns, ck0] = process.argv.slice(2).map(Number);
const opt = { days, avg: [8, 12].map(d => Math.min(d, days)) }; // 9~12일째 = t 8~12일
if (dt) Object.assign(opt, { dt, ns });
if (ck0) opt.ck = 0;
const r = T.run({ sst, ck }, opt);
console.log(JSON.stringify({ rows: r.rows, ok: r.ok, structure: T.structure(r.s, r.mean),
  sounding: Array.from({ length: r.s.nz }, (_, k) => { const c = r.s.id(r.s.nx - 1, k); return [r.s.pb[c], r.s.thdb[c] * Math.pow(r.s.pb[c] / 1e5, 287 / 1004), r.s.qvb[c]]; }) }));
