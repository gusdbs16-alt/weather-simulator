// 첫 화면 그림 하나를 계산한다. 같은 모델(model.js)과 같은 요구 w면 결과가 같다 → 이전 계산을 다시 쓸 수 있다 (scripts/snapshots.mjs)
// w: { set: 조절값, t: 시각 [s], keys: 저장할 필드, movie: 여러 시각의 필드 }
const pack = (a, b) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = +m.toPrecision(6) * (1 + 1e-5) || 1; const q = (b === 16 ? Int16Array : Int8Array).from(a, v => Math.round(v / m * (b === 16 ? 32767 : 127))); return { m, b, d: Buffer.from(q.buffer).toString('base64') }; };
export function snapshot(id, m, w) {
  const p = { ...Object.fromEntries(m.params.map(q => [q.key, q.def])), ...w.set }, s = m.make(p), to = t => { while (s.t < t - 1e-6) s.step(); if (!s.health().ok) throw new Error(id + ': 발산'); };
  const r = x => +x.toPrecision(7), G = s.grid ? s.grid() : { nx: s.nx, nz: s.nz, xc: s.xc.slice(3, 3 + s.nx), zc: s.zc1.slice(3, 3 + s.nz) }, grid = { nx: G.nx, nz: G.nz, xc: [...G.xc].map(r), zc: [...G.zc].map(r) }, out = { id, t: w.t, params: p, grid };
  if (w.movie) { const v = w.movie, u = m.view.unit, k0 = grid.zc.findIndex(z => z >= v.z[0] * u) - 1, k1 = grid.zc.findIndex(z => z > v.z[1] * u); out.rows = grid.zc.slice(k0, k1 + 1); out.movie = [];
    for (let d = v.from; d <= v.to + 1e-9; d += v.every) { to(d * 86400); out.movie.push({ t: s.t, f: Object.fromEntries(v.fields.map(k => [k, pack(s.field(k).slice(k0 * grid.nx, (k1 + 1) * grid.nx), k === v.contour ? 16 : 8)])) }); } }
  to(w.t); out.t = s.t;  out.f = Object.fromEntries(w.keys.map(k => [k, pack(s.field(k), 16)]));
  return out;
}
