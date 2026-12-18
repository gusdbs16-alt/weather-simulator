// 전선 형성 탭의 설명. 숫자는 명세(docs/specs/16)의 검증 계산과 이 모델의 실행에서 확인한 것만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
export default {
  title: '전선 형성', time: 'day',
  lead: '남북 온도 경도가 있는 대기에서 자라는 경압파는 지표와 대류권계면에 좁은 온도 경도대, 즉 전선을 만듭니다. 전선을 좁히는 것은 지균풍이 아니라 경압파에 동반된 비지균 2차 순환이며, 경도가 좁아질수록 그 순환이 강해져 전선은 짧은 시간에 급격히 좁아집니다. 이 과정을 남북으로 변하지 않는 2차원 비정역학 Boussinesq 모델로 모의합니다.',
  rates: [3600, 10800, 21600], rate0: 1, vscale: () => 1, particles: null, arrows: false,
  contour: { key: 'thtot', step: 2, label: '온위 (2 K 간격, 기본 성층 포함)' },
  fields: [
    { key: 'th', label: '온위 섭동 θ′', unit: 'K', group: '온도', max: 16, say: '기본 상태(남북 경도와 연직 성층)로부터의 온위 편차입니다. 빨간색은 따뜻한 공기, 파란색은 찬 공기입니다. 등치선은 기본 성층을 더한 온위이며, 등온위선이 모인 곳이 전선입니다.' },
    { key: 'v', label: '남북 바람 v′', unit: 'm/s', group: '바람', max: 40, say: '전선과 나란한 남북 방향의 바람입니다. 빨간색은 남풍, 파란색은 북풍입니다. 지표 전선을 사이에 두고 남풍과 북풍이 맞서며, 그 사이의 연직 와도가 커집니다.' },
    { key: 'w', label: '연직 속도 w', unit: 'cm/s', scale: 100, group: '바람', max: 0.03, say: '비지균 2차 순환의 상승(빨간색)과 하강(파란색)입니다. 따뜻한 공기가 전선 위로 올라가고 찬 공기가 내려가며, 이 순환이 지표 부근의 수렴으로 전선을 좁힙니다.' },
    { key: 'zeta', label: '연직 와도와 f의 비 ζ/f', unit: '', group: '바람', max: 5, say: '남북 바람의 동서 변화(∂v′/∂x)를 코리올리 매개변수 f로 나눈 값으로, 국지 로스비 수에 해당합니다. 1을 넘으면 준지균 근사가 성립하지 않습니다.' },
  ],
  charts: [
    { title: '전선 강도 G', unit: '사인파 = 1', lines: [{ key: 'G', label: '지표' }, { key: 'Gt', label: '고도 10 km', dash: 1 }] },
    { title: '연직 와도의 최댓값', unit: 'f의 배수', lines: [{ key: 'z', label: '지표' }, { key: 'zt', label: '고도 10 km', dash: 1 }] },
    { title: '지표 전선의 폭', unit: 'km', lines: [{ key: 'width', label: '경도가 최댓값의 절반 이상인 폭' }] },
  ],
  lessons: [],
  why: [],
  trust: '',
  limits: [],
  refs: [],
};
