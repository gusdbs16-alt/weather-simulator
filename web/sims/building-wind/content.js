// 빌딩풍 탭의 설명. 명세 docs/specs/22-building-wind.md. 숫자는 검증 보고서(docs/verification/building-wind.md)의 이 모델 결과만 쓴다.
import { VIEW, ZTOP } from './frame.js';
export default {
  title: '빌딩풍', worker: true, iso: true, particles: null, arrowLabel: '유선',
  figcap: '보행자 고도(2.5 m)의 바람',
  figsub: '처음 장면은 1,200초 평균 바람이며, 시작을 누르면 이 기기에서 계산한 순간 바람으로 바뀝니다. 유선은 그 바람을 따라 움직이는 입자의 자취입니다.',
  lead: '중립 대기경계층의 바람이 건물을 만나 지면 부근에서 강해지거나 약해지는 과정을 3차원 큰에디모사(LES)로 모의합니다. 건물의 높이, 폭, 간격과 풍향을 바꾸어 보행자 고도의 풍속비를 비교합니다.',
  time: 'min', rates: [0.5, 1, 2], rate0: 1, vscale: () => 1,
  fields: [{ key: 'R', label: '풍속비 R (건물이 없을 때의 같은 고도 풍속에 대한 비)', unit: '', kind: 'wind', group: '바람', max: 2, say: '' }],
  hov: { key: 'sW', max: 1, arrows: true, vscale: 1.5, cap: 'y = 0 연직 단면의 1,200초 평균 바람', sub: '색은 연직 속도 w/S₀(±1, 붉은색 상승, 푸른색 하강), 화살표는 단면 안의 바람 (u, w)입니다. S₀는 건물이 없을 때의 2.5 m 고도 풍속입니다.',
    view: { x: VIEW.x, z: [0, ZTOP], unit: 1, vec: ['su', 'sw'], xlabel: 'x (m)', zlabel: '높이 (m)', xstep: 50, zstep: 50 }, grid: d => d.sec },
  charts: [{ title: '그림 영역의 순간 풍속비 최댓값', unit: '무차원', zero: true, lines: [{ key: 'rmax', label: 'max S/S₀' }] }],
  figure: { shape: 'iso', set: {}, t: 1200, field: 'R', max: 2, text: '건물의 바람받이 모서리를 돌아 나가는 흐름은 빨라지고, 건물 뒤에는 풍속이 약한 후류가 생깁니다.', cap: '단독 건물(높이 80 m, 폭 40 m), 건물 면에 수직인 풍향, 고도 2.5 m의 1,200초 평균 풍속비와 유선' },
  lessons: [],
  why: [],
  limits: [],
  refs: [],
  trust: '',
};
