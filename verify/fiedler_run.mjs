// 토네이도 실험통 계산 한 건을 돌려 JSON 한 줄로 낸다. 사용: node verify/fiedler_run.mjs f94 <2Ω> <ν₀> <점착> | edge <Ω> <점착> | chamber <Ω> <점착>
import { fiedler } from '../tests/fiedler.mjs';
import { GRID } from '../web/sims/tornado/physics.js';
const [kind, ...a] = process.argv.slice(2);
const r = {
  f94: () => { const { s, hist, ...o } = fiedler({ Om: +a[0] / 2, Re: 1 / +a[1], noslip: a[2] === '1', W: 20, grid: { ...GRID, dt: 0.35 } }, 100, 20); return o; },
  edge: () => { const { hist, cfl } = fiedler({ Om: +a[0], W: 30, Re: 4000, noslip: a[1] === '1' }, 40, 1), top = j => Math.max(...hist.map(q => q[j])); return { cfl, vpeak: top(1), wpeak: top(2) }; },
  chamber: () => { const { s, hist, ...o } = fiedler({ Om: +a[0], noslip: a[1] === '1', rot: true }, 60, 10); return o; },
}[kind]();
console.log(JSON.stringify(r));
