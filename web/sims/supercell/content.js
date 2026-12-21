// 슈퍼셀 탭의 설명. 명세 docs/specs/11-supercell.md. 숫자는 검증 보고서(docs/verification/supercell.md)의 이 모델 결과만 쓴다.
import { CM1 } from '../cm1.js';
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
export default {
  title: '슈퍼셀과 연직 시어', worker: true, particles: null, arrowLabel: '고도 1 km 바람 벡터',
  figcap: '수평 단면 (영역과 함께 움직이는 좌표)', figsub: '바람과 위치는 영역과 함께 움직이는 좌표의 값입니다. 영역은 직선 호도그래프에서 동쪽으로 U_s/2의 속도로 움직입니다.',
  lead: '연직 시어가 있는 불안정한 대기에서 상승류가 수평 와도를 기울여 회전을 얻고, 폭풍이 둘로 갈라져 시어 벡터의 오른쪽과 왼쪽으로 이동하는 과정을 3차원 습윤 모델로 모의합니다. 계산은 방문자의 그래픽카드에서 수행됩니다.',
  time: 'min', rates: [30, 60, 120], rate0: 1, vscale: () => 15,
  volume: { max: 0.004, side: '가로·세로 128 km, 높이 16 km (높이 8배 확대), 끌어서 회전', cap: '구름물과 빗물 혼합비의 합 (4 g/kg 이상은 같은 색)' },
  fields: [
    { key: 'qr', label: '빗물 혼합비 q_r (고도 1 km)', unit: 'g/kg', scale: 1000, kind: 'seq', group: '물', max: 0.006, say: '' },
    { key: 'rain', label: '누적 강수량', unit: 'mm', kind: 'seq', group: '물', max: 40, say: '움직이는 좌표의 같은 지점에 쌓인 양입니다.' },
    { key: 'w', label: '연직 속도 w (고도 5 km)', unit: 'm/s', group: '바람과 회전', max: 30, say: '' },
    { key: 'zeta', label: '연직 와도 ζ (고도 5 km)', unit: '10⁻³ s⁻¹', scale: 1000, group: '바람과 회전', max: 0.02, say: '양은 반시계 방향(저기압성), 음은 시계 방향(고기압성) 회전입니다.' },
    { key: 'uh', label: '상승류 헬리시티 UH (고도 2~5 km)', unit: 'm²/s²', group: '바람과 회전', max: 600, say: '양은 반시계 방향, 음은 시계 방향으로 회전하는 상승류입니다.' },
    { key: 'th', label: '온위 섭동 θ′ (최하층, 고도 250 m)', unit: 'K', group: '냉기풀', max: 6, say: '강수의 증발로 냉각된 공기가 지면 부근에 퍼진 냉기풀이 음의 영역입니다.' },
  ],
  charts: [
    { title: '최대 상승 속도', unit: 'm/s', lines: [{ key: 'wmax', label: '영역 최대 w' }] },
    { title: '중층의 최대 연직 와도 (고도 3~6 km)', unit: '10⁻³ s⁻¹', lines: [{ key: 'zmax', label: 'ζ의 최댓값' }] },
    { title: '폭풍 UH (5 km × 5 km 평균의 극값)', unit: 'm²/s²', lines: [{ key: 'uhp', label: '반시계 방향 폭풍 UH_s₊' }, { key: 'uhm', label: '시계 방향 폭풍 |UH_s₋|', dash: 1 }] },
    { title: '누적 강수 (영역 전체)', unit: 'Mt', lines: [{ key: 'rain', label: '누적 강수' }] },
  ],
  lessons: [
    { title: '기본 실험: 직선 호도그래프 (U_s = 30 m/s)', text: '', set: {}, btn: '기본 실험 실행' },
  ],
  why: [],
  trust: CM1,
  limits: ['얼음 과정을 포함하지 않는 Kessler 미세물리를 사용하므로 우박을 다루지 못합니다. 모루에서도 빗물이 만들어져 빠르게 떨어지므로, 모루의 구조와 강수 분포가 사실적이지 않습니다.', '수평 격자 간격이 1 km이므로 토네이도는 표현하지 못합니다. 냉기풀 경계에서 생기는 하층의 회전도 정량적으로 다루지 않습니다.', '전향력, 지면 마찰, 지면 열·수분 플럭스, 복사를 포함하지 않습니다. 중층의 회전은 주로 배경 시어의 수평 와도에서 나옵니다.', '동서와 남북이 이어지는 192 km × 192 km의 영역이므로, 폭풍이 영역의 폭만큼 떨어져 되풀이되는 셈입니다.', '그래픽카드에서 단정밀도로 계산하므로 마지막 자릿수는 기기에 따라 다를 수 있습니다. WebGPU를 지원하지 않는 브라우저에서는 서버에서 같은 코드로 미리 계산한 기본 실험을 재생합니다.'],
  refs: ['Kessler, E., 1969: On the distribution and continuity of water substance in atmospheric circulations. <i>Meteor. Monogr.</i>, No. 32, Amer. Meteor. Soc., 84 pp.', 'Weisman, M. L., and J. B. Klemp, 1982: The dependence of numerically simulated convective storms on vertical wind shear and buoyancy. <i>Mon. Wea. Rev.</i>, 110, 504–520. <a href="https://doi.org/10.1175/1520-0493(1982)110<0504:TDONSC>2.0.CO;2">doi</a>', 'Bryan, G. H., and J. M. Fritsch, 2002: A benchmark simulation for moist nonhydrostatic numerical models. <i>Mon. Wea. Rev.</i>, 130, 2917–2928. <a href="https://doi.org/10.1175/1520-0493(2002)130<2917:ABSFMN>2.0.CO;2">doi</a>'],
  figure: { shape: 'side', set: {}, t: 7200, field: 'qr', max: 0.006, view: { x: [-40, 70], z: [-55, 55] }, bar: [20000, '20 km', 20 / 110], text: '', cap: '직선 호도그래프, 시어의 세기 30 m/s, 적분 2시간의 고도 1 km 빗물 혼합비' },
};
