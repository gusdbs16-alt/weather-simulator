// 명세 22b의 계산 (서버 GPU). 사용: node verify/bw_wall.mjs w3 | cal <꼴:C:ζ_m:Δx,…>. 끝난 계산은 tmp/cal/에 있으면 다시 하지 않는다 (코드나 설정을 바꾸면 폴더를 비운다)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const [, , what, list = ''] = process.argv, D = 'tmp/cal/', ST = '../wt-bw/tmp/verify-cache/bw-state-', sub = q => JSON.parse(execFileSync(process.execPath, ['verify/building-wind_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }));
const once = (name, q) => { const f = `${D}${name}.json`; if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f)).out; const t = Date.now(), out = sub(q); fs.writeFileSync(f, JSON.stringify({ q, sec: Math.round((Date.now() - t) / 1000), out })); console.log(new Date().toISOString(), name, Math.round((Date.now() - t) / 1000), 's'); return out; };
if (what === 'w3') for (const form of ['V', 'F']) {
  const nw = { form, C: 0.5, zm: 0.5 }, s = once(`w3-sym-${form}`, { kind: 'sym', nit: 8, nw }), a = once(`w3-a-${form}`, { kind: 'scale', a: 0.5, b: 2, steps: 200, state: ST + '0.bin', nit: 2, nw }), b = once(`w3-b-${form}`, { kind: 'scale', a: 1, b: 3, steps: 50, state: ST + '0.bin', nit: 2, nw });
  console.log(form, 'B5', Math.max(s.du, s.dv, s.dw), 'B11가', a.err, 'B11나', b.err);
}
if (what === 'cal') for (const x of list.split(',')) {
  const [form, C, zm, ddx] = x.split(':'), n = x.replaceAll(':', '_'), q = { kind: 'spin', dir: 0, nit: 2, sgs: { nw: { form, C: +C, zm: +zm } }, ddx: +ddx };
  once(n + '-1', { ...q, from: `${ST}0${ddx === '4' ? '-ddx4' : ''}.bin`, T: 6000, avg: 3000, end: `${D}${n}.bin` }); once(n + '-2', { ...q, from: `${D}${n}.bin`, T: 0, avg: 3000 });
}
