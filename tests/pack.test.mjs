// 첫 화면 그림의 저장 형식 (web/ui/pack.js): 값이 없는 칸(NaN)과 1을 넘는 값이 섞여도 되돌아오는지, NaN이 없으면 이전 형식과 같은지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pack, unpack } from '../web/ui/pack.js';

// 이전 형식 (scripts/snapshot_one.mjs와 ui/home.js에 있던 것)
const oldPack = (a, b) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = +m.toPrecision(6) * (1 + 1e-5) || 1; const q = (b === 16 ? Int16Array : Int8Array).from(a, v => Math.round(v / m * (b === 16 ? 32767 : 127))); return { m, b, d: Buffer.from(q.buffer).toString('base64') }; };
const oldOpen = f => { const b = Uint8Array.from(atob(f.d), c => c.charCodeAt(0)), q = f.b === 16 ? new Int16Array(b.buffer) : new Int8Array(b.buffer), o = new Float32Array(q.length), s = f.m / (f.b === 16 ? 32767 : 127); for (let i = 0; i < q.length; i++) o[i] = q[i] * s; return o; };

test('저장 형식: NaN이 없으면 이전 형식과 같다 (16비트, 8비트, 0만 있는 장)', () => {
  let x = 7; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647 - 0.5;
  for (const a of [Float32Array.from({ length: 40000 }, () => 37 * rnd()), Float32Array.from({ length: 999 }, () => 1e-7 * rnd()), new Float32Array(50)])
    for (const b of [16, 8]) assert.deepEqual(pack(a, b), oldPack(a, b));
});

test('저장 형식: NaN은 NaN으로, 1을 넘는 값은 양자화 오차 안에서 되돌아온다', () => {
  const a = Float32Array.from([NaN, 2.46, -3, 0.5, NaN, 0, -1.25]);
  for (const b of [16, 8]) {
    const f = pack(a, b), o = unpack(f), tol = f.m / (b === 16 ? 32767 : 127);
    assert.ok(Math.abs(f.m - 3 * (1 + 1e-5)) < 1e-12, `척도 ${f.m}`);
    a.forEach((v, i) => v !== v ? assert.ok(Number.isNaN(o[i]), `${b}비트 ${i}번 칸`) : assert.ok(Math.abs(o[i] - v) <= tol, `${b}비트 ${i}번 칸: ${o[i]} ≠ ${v}`));
  }
  assert.ok(unpack(pack(new Float32Array([NaN, NaN]))).every(Number.isNaN), '모두 NaN');
});

test('저장 형식: 저장소의 첫 화면 그림 파일을 이전과 같게 읽는다', () => {
  const dir = new URL('../web/data/snap/', import.meta.url); let n = 0, holes = 0; // 값이 없는 칸은 옛 형식으로 읽으면 −m보다 작은 값이 된다. 나머지는 똑같아야 한다
  const walk = v => { if (v && typeof v === 'object') { if (typeof v.d === 'string' && (v.b === 16 || v.b === 8) && typeof v.m === 'number') { const o = unpack(v), q = oldOpen(v); if (o.some(Number.isNaN)) holes++; assert.deepEqual(o, q.map(x => x < -v.m * (1 + 0.5 / (v.b === 16 ? 32767 : 127)) ? NaN : x)); n++; } else Object.values(v).forEach(walk); } };
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json') && !f.includes('replay'))) walk(JSON.parse(fs.readFileSync(new URL(f, dir))));
  assert.ok(n > 10, `읽은 장 ${n}개`); assert.equal(holes, 2, '값이 없는 칸이 있는 장은 엘니뇨의 해수면 온도와 수온약층뿐');
});
