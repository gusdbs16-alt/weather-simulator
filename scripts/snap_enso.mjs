// 엘니뇨의 첫 화면 그림을 계산한다 (scripts/snapshots.mjs가 부른다). 계산은 snapshot_one.mjs와 같고, 그림에 보이는 열과 줄만 잘라 저장한다.
import { pack } from '../web/ui/pack.js';
import { DEG } from '../web/sims/enso/physics.js';
const r = x => +x.toPrecision(7), X = [98, 292], Z = 22; // 저장할 경도 [°E]와 위도 [°]. content.js의 figure.view보다 조금 넓다
export function snapshot(m, w) {
  const p = { ...Object.fromEntries(m.params.map(q => [q.key, q.def])), ...w.set }, s = m.make(p); while (s.t < w.t - 1e-6) s.step(); if (!s.health().ok) throw new Error('enso: 발산');
  const G = s.grid(), I = [...G.xc.keys()].filter(i => G.xc[i] > X[0] * DEG && G.xc[i] < X[1] * DEG), J = [...G.zc.keys()].filter(j => Math.abs(G.zc[j]) < Z * DEG);
  return { id: 'enso', t: s.t, params: p, grid: { nx: I.length, nz: J.length, xc: I.map(i => r(G.xc[i])), zc: J.map(j => r(G.zc[j])) }, f: Object.fromEntries(w.keys.map(k => { const a = s.field(k); return [k, pack(Float32Array.from(J.flatMap(j => I.map(i => a[j * G.nx + i]))), 16)]; })) };
}
