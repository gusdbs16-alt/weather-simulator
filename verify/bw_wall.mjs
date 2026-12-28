// 명세 22b의 관문 계산 (서버 GPU). 사용: node verify/bw_wall.mjs gates | cal <꼴:C:ζ_m:Δx,…>
// gates (G1, G2)는 검증 표와 같은 계산이며 끝난 토막은 tmp/verify-cache/의 것을 다시 쓴다. cal은 계수 정하기(2026-12-27에 끝남)로 tmp/cal/에 있으면 다시 하지 않는다
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { log } from '../scripts/cache.mjs';
import { adapter, spin, equilibrium, main, s0of, tMain, DT_MAP } from './building-wind_jobs.mjs';
import { equilRows, gridRow, emptyRows } from './building-wind_eq.mjs';
const [, , what, list = ''] = process.argv, D = 'tmp/cal/', ST = '../wt-bw/tmp/verify-cache/bw-state-', sub = q => JSON.parse(execFileSync(process.execPath, ['verify/building-wind_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }));
const once = (name, q) => { const f = `${D}${name}.json`; if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f)).out; const t = Date.now(), out = sub(q); fs.writeFileSync(f, JSON.stringify({ q, sec: Math.round((Date.now() - t) / 1000), out })); console.log(new Date().toISOString(), name, Math.round((Date.now() - t) / 1000), 's'); return out; };
const say = m => console.log(new Date().toISOString(), m, `(새로 계산 ${log.made.length}건, 다시 씀 ${log.used.length}건)`);
const show = rows => { for (const r of rows) console.log(r.pass === null ? '비교' : r.pass ? '통과' : '미달', '|', r.name, '|', r.got, '|', r.tol); };
if (what === 'cal') for (const x of list.split(',')) {
  const [form, C, zm, ddx] = x.split(':'), n = x.replaceAll(':', '_'), q = { kind: 'spin', dir: 0, nit: 2, sgs: { nw: { form, C: +C, zm: +zm } }, ddx: +ddx };
  once(n + '-1', { ...q, from: `${ST}0${ddx === '4' ? '-ddx4' : ''}.bin`, T: 6000, avg: 3000, end: `${D}${n}.bin` }); once(n + '-2', { ...q, from: `${D}${n}.bin`, T: 0, avg: 3000 });
}
if (what === 'gates') { // 명세 22b '판정의 순서' 1~3. 멈출 미달이 있으면 거기서 끝낸다
  console.log('GPU', await adapter()); const eq = {}, rows = [], put = (r, stop = true) => { rows.push(...r); show(r); fs.writeFileSync('tmp/gates.json', JSON.stringify(rows, null, 1)); return stop && r.some(x => x.pass === false && !known.some(k => k.test(x.name)) && !(/^G1c 분해된 응력.*z = Δx/.test(x.name) && +x.got >= 0.5)); };
  const halt = m => { console.log('멈춤:', m); process.exit(3); };
  // 2026-12-28 사용자 결정 (명세 22b): 선행 4 m의 이 세 미달은 미달로 적되 멈추지 않는다
  const known = [/^B3c 고도 40 m .*풍향 0°, 선행 Δx 4 m/, /^G1c 무차원 전단.*풍향 45°, 선행 Δx 4 m/, /^G1c 분해된 응력.*풍향 45°, 선행 Δx 4 m, z = Δx/];
  const g1 = async ddx => { let bad = false; for (const dir of [0, 45]) { const sp = await spin(dir, 1, ddx); say(`평형 ${dir}° ${ddx} m`); const q = eq[`${dir}-${ddx}`] = await equilibrium(sp, dir, ddx); say(`평균 ${dir}° ${ddx} m`); bad = put(equilRows(sp, q, dir, ddx)) || bad; } return bad; };
  if (await g1(4)) halt('선행 4 m의 G1 미달');
  let bad = false; for (const dir of [0, 45]) { const r = await main(await spin(dir), { p: null, dir, dt0: DT_MAP }); say(`본 영역 ${dir}°, S₀ ${s0of(r).toFixed(3)} m/s, ${r.ms.toFixed(1)} ms/단계`); bad = put(emptyRows(r, dir, tMain(dir))) || bad; }
  if (bad) halt('G2 미달');
  bad = await g1(8); if (put([0, 45].map(dir => gridRow(eq[`${dir}-8`], eq[`${dir}-4`], dir))) || bad) halt('선행 8 m의 G1 또는 G1b 미달');
  console.log('G1, G2를 모두 지남');
}
