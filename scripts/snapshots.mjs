// 첫 화면의 그림에 쓸 계산 결과를 저장한다 → web/data/snap/<현상>.json
// 사용: node scripts/snapshots.mjs [현상 …]. 설정과 시각은 web/sims/<현상>/content.js의 figure, movie에 있다.
import fs from 'node:fs';
import { SIMS, loadModel, loadContent } from '../web/sims/registry.js';
process.chdir(new URL('..', import.meta.url).pathname); fs.mkdirSync('web/data/snap', { recursive: true });
const want = process.argv.slice(2), num = (v, p) => typeof v === 'function' ? v(p) : v;
const pack = (a, b) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = +m.toPrecision(6) * (1 + 1e-5) || 1; const q = (b === 16 ? Int16Array : Int8Array).from(a, v => Math.round(v / m * (b === 16 ? 32767 : 127))); return { m, b, d: Buffer.from(q.buffer).toString('base64') }; };
for (const { id } of SIMS.filter(s => fs.existsSync(`web/sims/${s.id}/model.js`) && (!want.length || want.includes(s.id)))) {
  const m = await loadModel(id), c = await loadContent(id), g = c.figure; if (!g) continue;
  const p = { ...Object.fromEntries(m.params.map(q => [q.key, q.def])), ...g.set }, s = m.make(p), to = t => { while (s.t < t - 1e-6) s.step(); if (!s.health().ok) throw new Error(id + ': 발산'); };
  const r = x => +x.toPrecision(7), G = s.grid ? s.grid() : { nx: s.nx, nz: s.nz, xc: s.xc.slice(3, 3 + s.nx), zc: s.zc1.slice(3, 3 + s.nz) }, grid = { nx: G.nx, nz: G.nz, xc: [...G.xc].map(r), zc: [...G.zc].map(r) }, out = { id, t: g.t, params: p, grid };
  if (c.movie) { const v = c.movie, u = m.view.unit, k0 = grid.zc.findIndex(z => z >= v.z[0] * u) - 1, k1 = grid.zc.findIndex(z => z > v.z[1] * u); out.rows = grid.zc.slice(k0, k1 + 1); out.movie = [];
    for (let d = v.from; d <= v.to + 1e-9; d += v.every) { to(d * 86400); out.movie.push({ t: s.t, f: Object.fromEntries(v.fields.map(k => [k, pack(s.field(k).slice(k0 * grid.nx, (k1 + 1) * grid.nx), k === v.contour ? 16 : 8)])) }); } }
  to(num(g.t, p)); out.t = s.t; const keys = new Set([...(g.fields ? g.fields.map(f => f[0]) : [g.field]), ...(c.contour ? [c.contour.key] : [])]); out.f = Object.fromEntries([...keys].map(k => [k, pack(s.field(k), 16)]));
  const j = JSON.stringify(out); fs.writeFileSync(`web/data/snap/${id}.json`, j + '\n'); console.log(id, `${(j.length / 1024).toFixed(0)} KB, t = ${s.t} s`);
}
