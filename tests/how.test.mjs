// 「계산 방법과 해석」과 「역학적 해석」의 식의 쓰임이 모든 탭에 있고, 본문이 가리키는 필드·그래프 이름이 화면에 실제로 있는지 본다
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMS, loadModel, loadContent } from '../web/sims/registry.js';
import { row } from '../web/sims/eq.js';

const flat = s => s.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
for (const s of SIMS.filter(s => s.ready)) test(`${s.id}: 계산 방법과 해석`, async () => {
  const c = await loadContent(s.id), m = await loadModel(s.id), h = c.how;
  assert.ok(h, 'content.js에 how가 없음'); assert.match(h.eq, /<math/); assert.ok(h.given && h.found && h.read.length >= 3);
  const names = [...c.fields.flatMap(f => [f.label, f.group]), ...c.charts.flatMap(g => [g.title, ...g.lines.map(l => l.label)]), c.spectrum?.title || '', '실험 변수'].map(flat);
  for (const t of [h.found, ...h.read]) for (const [, q] of t.matchAll(/‘([^’]+)’/g)) assert.ok(names.some(n => n.includes(flat(q))), `화면에 없는 이름: ${q}`);
  for (const w of c.why) assert.equal(/class="eq"/.test(w.html), !!w.use, `${w.title}: 식이 있으면 use를 적고, 없으면 적지 않는다`);
  assert.ok(m.params.length);
});

test('식 표기를 MathML로 바꾼다', () => {
  assert.equal(row('{∂u|∂t}=f v_i^2'), '<mrow><mfrac><mrow><mo rspace="0">∂</mo><mi>u</mi></mrow><mrow><mo rspace="0">∂</mo><mi>t</mi></mrow></mfrac><mo>=</mo><mi>f</mi><msubsup><mi>v</mi><mi>i</mi><mn>2</mn></msubsup></mrow>');
  assert.match(row('u̅′'), /^<mrow><mrow><mover/); assert.throws(() => row('{a|b')); assert.throws(() => row('a#b'));
});
