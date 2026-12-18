// 적도 가열 반응 탭의 설명 (초안). 명세 docs/specs/17-equatorial-heating.md. 숫자는 검증 보고서(docs/verification/equatorial-heating.md)의 이 모델 결과만 쓴다.
export default {
  title: '적도 가열에 대한 대기 반응', time: 'day',
  lead: '적도 부근에 고정된 가열(깊은 대류의 잠열 방출)에 대해 열대 대기가 만드는 순환을 적도 β평면의 선형 천수 방정식으로 모의합니다. 가열 동쪽에는 켈빈파가 만든 동풍이, 서쪽에는 로스비파가 만든 서풍과 적도 양쪽의 저기압 쌍이 나타납니다 (Gill 1980).',
  rates: [3600, 3 * 3600, 6 * 3600, 12 * 3600], rate0: 2, vscale: () => 6, particles: null, arrowLabel: '하층 바람 벡터',
  contour: { key: 'h', step: 5, label: '하층 지오퍼텐셜 고도 섭동 (5 m 간격)' },
  figcap: '적도 부근의 하층 지도 (정지 상태에 대한 섭동)',
  fields: [
    { key: 'h', label: '하층 지오퍼텐셜 고도 섭동 φ/g', unit: 'm', group: '하층', max: 40, say: '음(파란색)은 기압이 낮은 곳입니다. 가열 서쪽에서는 적도 양쪽에 저기압 쌍이, 동쪽에서는 적도를 따라 저기압 골이 나타납니다.' },
    { key: 'conv', label: '하층 수렴', unit: '10⁻⁶ s⁻¹', group: '하층', max: 5, say: '양(빨간색)은 하층 수렴, 곧 중층 상승 운동이 있는 곳입니다.' },
    { key: 'u', label: '하층 동서바람 u', unit: 'm/s', group: '하층', max: 10, say: '양(빨간색)은 서풍, 음(파란색)은 동풍입니다.' },
    { key: 'v', label: '하층 남북바람 v', unit: 'm/s', group: '하층', max: 3, say: '양(빨간색)은 남풍(북쪽으로 부는 바람), 음(파란색)은 북풍입니다.' },
    { key: 'Q', label: '가열 Q', unit: '10⁻⁶ s⁻¹', group: '강제', max: 5, say: '모델에 주는 가열의 분포입니다. 시간에 따라 변하지 않습니다.' },
  ],
  charts: [
    { title: '적도의 동서바람 극값', unit: 'm/s', lines: [{ key: 'umax', label: '서풍 최대' }, { key: 'umin', label: '동풍 최대 (음수)', dash: 1 }] },
    { title: '가열 중심의 하층 수렴', unit: '10⁻⁶ s⁻¹', lines: [{ key: 'conv', label: '하층 수렴' }] },
  ],
  lessons: [],
  why: [],
  trust: '',
  limits: [],
  refs: [],
};
