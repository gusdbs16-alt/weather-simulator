// 검증 결과 재사용: 입력이 하나라도 다르면 다시 계산해야 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { memo, closure } from '../scripts/cache.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-')), f = n => path.join(dir, n); test.after(() => fs.rmSync(dir, { recursive: true }));
fs.writeFileSync(f('b.mjs'), 'export const k = 1;\n'); fs.writeFileSync(f('a.mjs'), "import {\n  k,\n} from './b.mjs';\nexport default k;\n");

test('입력이 같으면 다시 쓰고, 파일·딸린 파일·인자·환경이 바뀌면 다시 계산한다', async () => {
  let n = 0; const go = (args = 1, env = 'x', fresh = false) => memo('t', { files: [f('a.mjs')], args, env }, () => ({ n: ++n }), { dir: f('c'), fresh });
  assert.equal((await go()).n, 1); assert.equal((await go()).n, 1);
  assert.equal((await go(2)).n, 2); assert.equal((await go(1, 'y')).n, 3);
  fs.writeFileSync(f('b.mjs'), 'export const k = 2;\n'); assert.equal((await go()).n, 4);
  fs.writeFileSync(f('b.mjs'), 'export const k = 1;\n'); assert.equal((await go()).n, 1); // 되돌리면 처음 결과
  assert.equal((await go(1, 'x', true)).n, 5); assert.equal((await go()).n, 5);
});
test('실패한 계산과 깨진 파일은 다시 쓰지 않는다', async () => {
  let n = 0; const o = { dir: f('d'), fresh: false }, need = { files: [f('a.mjs')] };
  await assert.rejects(memo('x', need, () => { throw new Error('발산'); }, o)); assert.equal(await memo('x', need, () => ++n, o), 1);
  for (const q of fs.readdirSync(f('d'))) fs.writeFileSync(path.join(f('d'), q), '{"inp'); assert.equal(await memo('x', need, () => ++n, o), 2);
});
test('토네이도 계산의 입력에 솔버와 물리 설정은 들어가고 화면 문구는 빠진다', () => {
  const c = closure(['verify/fiedler_run.mjs']);
  assert.deepEqual(c, ['tests/fiedler.mjs', 'verify/fiedler_run.mjs', 'web/core/solver.js', 'web/sims/tornado/physics.js']);
});
