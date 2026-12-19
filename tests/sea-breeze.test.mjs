// 해륙풍의 빠른 검사. 참조 해와의 비교는 scripts/verify.mjs가 한다 (명세 20)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SeaBreeze } from '../web/sims/sea-breeze/physics.js';

test('해륙풍: 온도 차가 없으면 정지 (B1)', () => { const s = new SeaBreeze({ dT: 0, lat: 35, N: 0.01 }); for (let n = 0; n < 30; n++) s.step(); assert.ok(s.u.every(v => v === 0) && s.b.every(v => v === 0)); });
test('해륙풍: ∫u dz = 0, 위 덮개의 w = 0, 열 수지, 낮에 바다에서 육지로 붊', () => {
  const s = new SeaBreeze({ dT: 6, lat: 35, N: 0.01 }); for (let n = 0; n < 720; n++) s.step(); let m = 0, t = 0; // 2시간
  for (let i = 0; i <= s.nx; i++) { let q = 0; for (let k = 0; k < s.nz; k++) q += s.u[s.id(i, k)] * s.dz[k]; m = Math.max(m, Math.abs(q)); if (i < s.nx) { let w = 0; for (let k = 0; k < s.nz; k++) w -= (s.u[s.id(i + 1, k)] - s.u[s.id(i, k)]) / (s.xf[i + 1] - s.xf[i]) * s.dz[k]; t = Math.max(t, Math.abs(w)); } }
  assert.ok(m < 1e-9 && t < 1e-12, `${m}, ${t}`); const e = Math.abs(s.total() - s.heat + s.lost) / s.heatAbs; assert.ok(e < 1e-11, `${e}`);
  const i = s.xc.findIndex(x => x > 0); assert.ok(s.u[s.id(i, 4)] > 0.5, `${s.u[s.id(i, 4)]}`);
});
test('해륙풍: 남북반구에서 해안에 나란한 바람의 부호만 반대', () => {
  const a = new SeaBreeze({ dT: 6, lat: 35, N: 0.01 }), b = new SeaBreeze({ dT: 6, lat: -35, N: 0.01 }); for (let n = 0; n < 60; n++) { a.step(); b.step(); }
  let d = 0, m = 0; for (let c = 0; c < a.v.length; c++) { d = Math.max(d, Math.abs(a.v[c] + b.v[c]), Math.abs(a.u[c] - b.u[c])); m = Math.max(m, Math.abs(a.v[c])); } assert.ok(d <= 1e-15 && m > 0, `${d}`);
});
