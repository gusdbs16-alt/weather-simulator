// 준2년 진동 탭의 설명 (초안). 명세 docs/specs/18-qbo.md. 숫자는 검증 보고서(docs/verification/qbo.md)의 이 모델 결과만 쓴다.
export default {
  title: '준2년 진동', time: 'year',
  lead: '적도 하부 성층권의 동서 바람은 약 2년 주기로 동풍과 서풍이 번갈아 나타나며, 바람의 방향이 바뀌는 층이 위에서 아래로 내려옵니다. 대류권에서 올라오는 동진파와 서진파가 바람에 운동량을 내려놓는 과정을 Plumb (1977)의 1차원 모형으로 모의합니다.',
  rates: [0.25, 0.5, 1, 2].map(y => y * 365 * 86400), rate0: 2, vscale: () => 1, particles: null, arrows: false,
  figcap: '적도 동서 평균 바람의 시간–고도 단면 (매월 끝의 값)',
  fields: [
    { key: 'u', label: '동서 평균 동서바람 ū', unit: 'm/s', group: '바람', max: 20, say: '양(빨간색)은 서풍, 음(파란색)은 동풍입니다.' },
  ],
  charts: [
    { title: '고도별 동서바람', unit: 'm/s', lines: [{ key: 'u30', label: '30 km' }, { key: 'u25', label: '25 km', dash: 1 }, { key: 'u20', label: '20 km', dash: 2 }] },
    { title: '맨 위(35 km)로 빠져나가는 파 운동량 플럭스의 비율', unit: '%', lines: [{ key: 'leak', label: '비율' }] },
  ],
  lessons: [],
  why: [],
  trust: '',
  limits: [],
  refs: [],
};
