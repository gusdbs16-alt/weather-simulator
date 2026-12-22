// 엘니뇨의 첫 화면 그림을 계산한다 (scripts/snapshots.mjs가 부른다).
// 해양 장은 대양 밖이 NaN이고, 첫 화면 그림은 대양만 보여 준다. 저장할 열을 대양으로 잘라 파일을 줄인다 (적도 한 바퀴 400열 → 174열, 약 380 KB → 165 KB).
// 계산은 snapshot_one.mjs와 같다.
const r = x => +x.toPrecision(7);
const pack16 = a => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = +m.toPrecision(6) * (1 + 1e-5) || 1; return { m, b: 16, d: Buffer.from(Int16Array.from(a, v => Math.round(v / m * 32767)).buffer).toString('base64') }; };
export function snapshot(m, w) {
  const p = { ...Object.fromEntries(m.params.map(q => [q.key, q.def])), ...w.set }, s = m.make(p);
  while (s.t < w.t - 1e-6) s.step(); if (!s.health().ok) throw new Error('enso: 발산');
  const G = s.grid(), { i0, nx } = s, crop = a => { const o = new Float32Array(nx * G.nz); for (let j = 0; j < G.nz; j++) for (let i = 0; i < nx; i++) o[j * nx + i] = a[j * G.nx + i0 + i]; return o; };
  const grid = { nx, nz: G.nz, xc: [...G.xc.slice(i0, i0 + nx)].map(r), zc: [...G.zc].map(r) };
  const f = Object.fromEntries(w.keys.map(k => { const a = crop(s.field(k)); if (a.some(v => v !== v)) throw new Error(`enso: ${k}에 NaN`); return [k, pack16(a)]; }));
  return { id: 'enso', t: s.t, params: p, grid, f };
}
