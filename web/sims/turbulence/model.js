// 난류 탭의 조절값과 화면 설정. 계산은 그래픽카드에서 하며 worker.js가 맡는다 (core/worker.js를 쓰지 않는다)
import { L0, T0, TEND } from './physics.js';
const B = 2 * Math.PI * L0; // 상자 한 변 [m]
export default {
  id: 'turbulence', kind: 'map', gpu: true,
  params: [{ key: 'Re', label: '레이놀즈수 Re = V₀L₀/ν', unit: '', fmt: v => `${v}`, sub: p => `동점성계수 ν = ${(20 / p.Re).toFixed(2)} m²/s`, min: 50, max: 200, step: 10, def: 200 }],
  view: { x: [0, B], z: [0, B], unit: 1, wrap: true, vec: ['u', 'v'], gap: 30, xlabel: 'x (m)', zlabel: 'y (m)', where: (x, y) => `x ${x.toFixed(0)} m, y ${y.toFixed(0)} m` },
  tMax: TEND * T0,
};
