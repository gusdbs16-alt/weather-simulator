// 난류의 빠른 검사 (짧은 시간). 전체 기준은 scripts/verify.mjs가 확인한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './turbulence.mjs';
const below = (v, max, what) => assert.ok(v <= max, `${what}: ${v} > ${max}`);
test('난류: ABC 흐름은 점성으로만 감쇠 (t = 1)', async () => below(await T.abc(1), 1e-4, '상대 오차'));
test('난류: 테일러–그린 흐름의 에너지 수지와 비발산 (t = 5)', async () => { const r = await T.taylorGreen(200, 5); below(r.budget, 5e-3, '에너지 수지'); below(r.div, 1e-5, '발산'); below(r.face, 1e-4, '법선 속도'); });
test('난류: 2차원 흐름의 엔스트로피는 늘지 않음 (t = 3)', async () => below(await T.flat(3), 1e-5, 'Z 증가'));
