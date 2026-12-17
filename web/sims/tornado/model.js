// 토네이도 형성 탭의 조절값과 진단. 물리 설정은 physics.js (검증 결과의 재사용 판단이 화면 문구에 영향받지 않도록 나눔)
import { Solver } from '../../core/solver.js';
import { H, config, spinUp } from './physics.js';

export default {
  id: 'tornado',
  params: [
    { key: 'Om', label: '회전비 Ω', unit: '', min: 0, max: 0.1, step: 0.005, def: 0.025 },
    { key: 'W', label: '부력에 의한 속도 규모 W', unit: 'm/s', min: 20, max: 30, step: 5, def: 30 },
    { key: 'Re', label: '레이놀즈수 Re', unit: '', min: 2000, max: 4000, step: 500, def: 4000 },
    { key: 'noslip', label: '지표 마찰', type: 'bool', def: true },
  ],
  view: { x: [0, 5], z: [0, 10], unit: 1000, mirror: true },
  tMax: p => 40 * H / p.W,
  make(p) { const c = config(p), s = new Solver(c); spinUp(s, c.wallOmega); return s; },
  seed(s, p, rnd) { const r = H * (0.1 + 0.9 * Math.sqrt(rnd())), low = rnd(); return { x: r, z: H * (low < 0.7 ? 0.12 * rnd() : 0.5 * rnd()), phi: 2 * Math.PI * rnd(), tag: low < 0.7 ? 1 : 0, life: 600 + 1800 * rnd() }; },
  diag(s, st, p) {
    const v = s.field('v'), w = s.field('w'), om = s.cfg.wallOmega; let vm = 0, zv = 0, rv = 0;
    for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const a = v[k * s.nx + i] - om * s.xc[i + 3]; if (a > vm) { vm = a; zv = s.zc1[k + 3]; rv = s.xc[i + 3]; } }
    let k = 0; while (s.zc1[k + 3] < 0.2 * H) k++;
    const rho = s.rhob[s.id(0, 5)];
    const on = vm > 0.05 * p.W; // 소용돌이가 생기기 전에는 최댓값의 위치가 의미 없다
    return { vmax: vm, limit: p.W * Math.SQRT1_2, zv: on ? zv / 1000 : NaN, rv: on ? rv / 1000 : NaN, pmin: (s.p[s.id(0, 0)] - s.p[s.id(s.nx - 1, 0)] + 0.5 * rho * (om * s.xf[s.nx]) ** 2) / 100, waxis: w[k * s.nx], };
  },
  stop() { return null; },
};
