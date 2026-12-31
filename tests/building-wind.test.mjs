// 빌딩풍(명세 22)의 빠른 검사 (작은 격자, 짧은 시간). 전체 기준은 scripts/verify.mjs가 확인한다
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as T from './building-wind.mjs';
import model, { OPEN, LAYOUTS, combo } from '../web/sims/building-wind/model.js';
import { combos, useMirror } from '../scripts/snap_building-wind.mjs';
import { mirrorMean, symmetric } from '../web/sims/building-wind/frame.js';
const P = T.P, below = (v, max, what) => assert.ok(v <= max, `${what}: ${v} > ${max}`), near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} ≠ ${b}`);
after(() => T.close());

test('빌딩풍: 재구성 가중값 (균일 격자의 5·3·2칸, 늘인 격자에서 2차식까지 정확)', () => {
  const u5 = P.recon([4, 4, 4, 4, 4], 3), u3 = P.recon([4, 4, 4], 2), u2 = P.recon([4, 4], 1);
  [2, -13, 47, 27, -3].forEach((c, i) => near(u5[i], c / 60, 1e-12, '다섯 칸'));
  [-1, 5, 2].forEach((c, i) => near(u3[i], c / 6, 1e-12, '세 칸')); [0.5, 0.5].forEach((c, i) => near(u2[i], c, 1e-12, '두 칸'));
  // 폭이 다른 칸의 평균값에서 모서리 값을 되찾는다: f = 1 + 2x + 3x²의 칸 평균은 (F(b) − F(a))/(b − a), F = x + x² + x³
  const w = [1, 1.3, 1.5, 1.8, 2.2], e = [0]; for (const x of w) e.push(e[e.length - 1] + x);
  const F = x => x + x * x + x ** 3, avg = w.map((x, j) => (F(e[j + 1]) - F(e[j])) / x), f = x => 1 + 2 * x + 3 * x * x;
  for (const [lo, n, at] of [[0, 5, 3], [1, 3, 2], [2, 3, 1]]) { const c = P.recon(w.slice(lo, lo + n), at); near(c.reduce((s, x, j) => s + x * avg[lo + j], 0), f(e[lo + at]), 1e-9, `${n}칸`); }
});

test('빌딩풍: 격자와 배치 (영역 크기, 건물 면이 격자 면과 일치, 다중격자 단계)', () => {
  const g = P.mainGrid(), sum = a => a.reduce((s, x) => s + x, 0);
  assert.deepEqual([g.dx.length, g.dy.length, g.dz.length], [236, 192, 64]);
  assert.ok(g.dx.slice(0, 196).every(x => x === 4), '상류와 중심부는 4 m'); near(g.x0, -528, 1e-9, '유입면'); near(g.x0 + sum(g.dx.slice(0, 92)), -160, 1e-9, '중심부의 시작'); assert.ok(P.driverGrid(g).dx.every(x => x === 4) && P.driverGrid(g).dx.length === 128, '선행 영역도 4 m'); near(sum(g.dy), 768, 1e-9, 'L_y'); near(g.dz[2], 1, 0, '셋째 칸'); near(sum(g.dz.slice(0, 2)) + g.dz[2] / 2, P.ZE, 1e-12, '평가 높이');
  const small = P.mainGrid({ far: 0.5, up: 24 });
  for (const layout of ['single', 'two', 'podium', 'array']) for (const W of layout === 'array' ? [40, 56] : P.W_LIST) for (const S of layout === 'array' ? [16, 24, 40] : P.S_LIST) {
    for (const b of P.boxes({ layout, H: 120, W, S })) for (const [d, o, v] of [[g.dx, g.x0, b.x0], [g.dx, g.x0, b.x1], [g.dy, g.y0, b.y0], [g.dy, g.y0, b.y1]]) {
      let x = o, hit = Math.abs(x - v) < 1e-6; for (const w of d) { x += w; hit ||= Math.abs(x - v) < 1e-6; } assert.ok(hit, `${layout} W ${W} S ${S}: ${v} m`);
    }
  }
  assert.throws(() => P.setup(small, { boxes: [{ x0: -21, x1: 20, y0: -20, y1: 20, h: 40 }] }), /격자 면/);
  const s = P.setup(P.driverGrid(small), { perx: true, shift: 32 });
  assert.equal(s.levels[0].shift, 32); assert.ok(s.levels.every(l => l.n[0] % 2 === 0 && l.n[1] % 2 === 0), '주기 방향의 칸 수는 짝수');
  assert.ok(s.levels[s.levels.length - 1].n.reduce((a, b) => a * b) <= 512);
});

test('빌딩풍: 좌우 대칭 평균 (명세 22b의 W7, W7b)', () => {
  const g = P.mainGrid(), nx = 7, ny = g.dy.length, y = []; let e = g.y0; for (const d of g.dy) { y.push(e + d / 2); e += d; }
  const rnd = () => Array.from({ length: nx * ny }, () => 10 * Math.random() - 3), a = { spd: rnd(), u: rnd(), v: rnd(), x: Array.from({ length: nx }, (_, i) => i), y }, m = mirrorMean(a), mm = mirrorMean(m), at = (f, i, j) => f[i + nx * j], tol = 1e-12 * Math.max(...a.spd.map(Math.abs), ...a.u.map(Math.abs), ...a.v.map(Math.abs));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * j, k = ny - 1 - j; near(m.spd[c], 0.5 * (at(a.spd, i, j) + at(a.spd, i, k)), tol, 'S'); near(m.u[c], 0.5 * (at(a.u, i, j) + at(a.u, i, k)), tol, 'u'); near(m.v[c], 0.5 * (at(a.v, i, j) - at(a.v, i, k)), tol, 'v');
    near(m.spd[c], at(m.spd, i, k), tol, 'S 대칭'); near(m.u[c], at(m.u, i, k), tol, 'u 대칭'); near(m.v[c], -at(m.v, i, k), tol, 'v 반대칭'); for (const q of ['spd', 'u', 'v']) near(mm[q][c], m[q][c], tol, '두 번');
  }
  const mean = f => f.reduce((s, v) => s + v, 0) / f.length; near(mean(m.spd), mean(a.spd), tol, 'S₀에 쓰는 합'); assert.deepEqual([m.x, m.y], [a.x, a.y]);
  for (const layout of LAYOUTS.map(l => l[0])) { assert.ok(useMirror({ layout, H: 80, dir: 0 }), layout); assert.ok(!useMirror({ layout, H: 80, dir: 45 }), `${layout} 45°`); } assert.ok(!symmetric([{ x0: -20, x1: 20, y0: -16, y1: 24, h: 80 }]), '치우친 건물'); assert.ok(!symmetric([{ x0: 0, x1: 20, y0: -20, y1: 0, h: 80 }, { x0: 0, x1: 20, y0: 0, y1: 20, h: 40 }]), '높이가 다른 두 건물');
  assert.throws(() => mirrorMean({ ...a, y: y.map(v => v + 1) }), /대칭/);
});

test('빌딩풍: 화면에서 고를 수 있는 조합은 모두 미리 계산하는 조합에 있다 (공개한 배치만)', () => {
  const names = combos(), def = Object.fromEntries(model.params.map(q => [q.key, q.def])); assert.ok(OPEN >= 1 && OPEN <= LAYOUTS.length);
  const open = new Set(LAYOUTS.slice(0, OPEN).map(l => l[0])); for (const c of names.values()) assert.ok(open.has(c.layout), c.layout);
  if (OPEN === 1) { assert.equal(names.size, 36); assert.deepEqual(model.params.map(q => q.key), ['H', 'W', 'oblique']); }
  const has = new Set([...names.values()].map(c => JSON.stringify(c))), go = (i, p) => { if (i === model.params.length) { assert.ok([...has].some(s => { const c = JSON.parse(s), d = combo(p); return c.layout === d.layout && c.H === d.H && c.W === d.W && c.dir === d.dir; }), JSON.stringify(p)); return; }
    const q = model.params[i]; for (const v of q.type === 'bool' ? [false, true] : Array.from({ length: Math.round((q.max - q.min) / q.step) + 1 }, (_, k) => q.min + k * q.step)) go(i + 1, { ...p, [q.key]: v }); };
  go(0, def);
});

test('빌딩풍: 테일러–그린 소용돌이 (B1, 32칸)', async () => {
  const r = await T.taylorGreen('xy', 32); below(r.err, 0.01, '오차'); below(r.div, 1e-6, '발산'); below(r.third, 1e-5, '셋째 성분');
});

test('빌딩풍: 지면 부근의 보조 응력 (명세 22b W2, 줄인 본 영역에 건물 하나)', async () => {
  const grid = { far: 0.5, up: 16 }; assert.deepEqual({ ...P.NW }, { form: 'V', C: 0.5, zm: 0.5 });
  for (const q of [{ kind: 'random' }, { kind: 'log', dir: 45 }]) { const r = await T.auxiliary({ ...q, grid }); below(r.err, 1e-5, '가속도'); below(r.mom, 1e-5, '기둥 합'); assert.equal(r.neg, 0, '소산이 음수인 면'); assert.equal(r.roof, 0, '건물 위'); if (q.kind === 'log') below(r.log, 1e-5, '로그 분포의 응력'); }
});

test('빌딩풍: 유입 (명세 22b W4 유입면의 값의 자리, W5 음수 옮김, W6 줄무늬가 제자리로 돌아오는 바퀴 수)', async () => {
  const grid = { far: 0.5 }; const w = await T.inlet({ grid }); below(w.err, 1e-3, '유입면의 값'); below(w.shift, 1e-3, '옮김'); below(w.pick, 1e-5, '상류 쪽');
  for (const dir of [0, 45]) assert.equal((await T.inletFlux({ dir, grid, steps: 2 })).err, 0, `${dir}° 유입면의 플럭스`);
  below((await T.slide({ grid, ddx: 8, steps: 10 })).err, 1e-4, '민 해');
  below((await T.mirror({ grid, ddx: 8, steps: 10 })).err, 1e-4, '거울 대칭');
  for (const far of [1, 1.5]) for (const dir of [0, 45]) { const g = P.mainGrid({ far }), sh = P.driverShift(g, dir), n = P.laps(g, dir), d = Math.min(...[1, 2].map(m => P.drift(g, dir, sh, m))); assert.ok(n >= 3 && d >= 150, `${dir}°, ${far}배: ${n}바퀴, ${d} m`); }
  assert.equal(P.laps(P.mainGrid(), 45, 64), 1, '고치기 전의 45°는 한 바퀴');
});

test('빌딩풍: 압력 풀이의 수렴 (B2b, 줄인 본 영역에 건물 하나)', async () => {
  const s = P.setup(P.mainGrid({ far: 0.5, up: 24 }), { boxes: P.boxes({}) });
  for (const kind of ['smooth', 'random']) { const r = await T.pressure(s, kind); below(r.rate, 0.3, `${kind} 감소 비`); below(r.back, 1e-6, `${kind} 후방 오차`); }
});
