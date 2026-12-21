// 슈퍼셀 탭의 조절값과 화면 설정. 계산은 그래픽카드에서 하며 worker.js가 맡는다 (core/worker.js를 쓰지 않는다)
import { TEND } from './physics.js';
export default {
  id: 'supercell', kind: 'map', gpu: true,
  params: [
    { key: 'Us', label: '시어의 세기 U_s', unit: 'm/s', fmt: v => `${v}`, min: 0, max: 40, step: 10, def: 30 },
    { key: 'curved', label: '곡선 호도그래프 (해제하면 직선)', type: 'bool', def: false },
  ],
  view: { x: [-48, 80], z: [-64, 64], unit: 1000, vec: ['u', 'v'], gap: 30, xlabel: 'x (km)', zlabel: 'y (km)', where: (x, y) => `x ${x.toFixed(0)} km, y ${y.toFixed(0)} km` },
  tMax: TEND,
};
