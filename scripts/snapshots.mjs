// 첫 화면의 그림에 쓸 계산 결과를 저장한다 → web/data/snap/<현상>.json
// 사용: node scripts/snapshots.mjs [--fresh] [현상 …]. 모델과 그림 설정이 같으면 이전 계산을 다시 쓴다. 설정과 시각은 web/sims/<현상>/content.js의 figure, movie에 있다.
import fs from 'node:fs';
import { SIMS, loadModel, loadContent } from '../web/sims/registry.js';
import { memo, log } from './cache.mjs';
import { snapshot } from './snapshot_one.mjs';
process.chdir(new URL('..', import.meta.url).pathname); fs.mkdirSync('web/data/snap', { recursive: true });
const want = process.argv.slice(2).filter(a => a !== '--fresh'), num = (v, p) => typeof v === 'function' ? v(p) : v;
for (const { id } of SIMS.filter(s => fs.existsSync(`web/sims/${s.id}/model.js`) && (!want.length || want.includes(s.id)))) {
  const m = await loadModel(id), c = await loadContent(id), g = c.figure; if (!g) continue;
  const p = { ...Object.fromEntries(m.params.map(q => [q.key, q.def])), ...g.set }, keys = [...new Set([...(g.fields ? g.fields.map(f => f[0]) : [g.field]), ...(c.contour ? [c.contour.key] : [])])];
  const v = c.movie, w = { set: g.set, t: num(g.t, p), keys, movie: v ? { from: v.from, to: v.to, every: v.every, fields: v.fields, contour: v.contour, z: v.z } : null };
  const out = await memo(`snap-${id}`, { files: [`web/sims/${id}/model.js`, 'scripts/snapshot_one.mjs'], args: { id, w } }, () => snapshot(id, m, w));
  const j = JSON.stringify(out); fs.writeFileSync(`web/data/snap/${id}.json`, j + '\n'); console.log(id, `${(j.length / 1024).toFixed(0)} KB, t = ${out.t} s${log.used.some(q => q.name === `snap-${id}`) ? ', 이전 계산을 다시 씀' : ''}`);
}
