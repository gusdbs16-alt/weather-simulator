// 준2년 진동 탭의 설명. 명세 docs/specs/18-qbo.md. 숫자는 검증 보고서(docs/verification/qbo.md)의 이 모델 결과만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
const YR = 365 * 86400;
export default {
  title: '준2년 진동', time: 'year',
  lead: '적도 하부 성층권의 동서 바람은 약 2년 주기로 동풍과 서풍이 번갈아 나타나며, 바람의 방향이 바뀌는 층이 위에서 아래로 내려옵니다. 대류권에서 올라오는 동진파와 서진파가 바람에 운동량을 내려놓는 과정을 Plumb (1977)의 1차원 모형으로 모의합니다.',
  rates: [0.25, 0.5, 1, 2].map(y => y * YR), rate0: 2, vscale: () => 1, particles: null, arrows: false,
  figcap: '적도 동서 평균 바람의 시간–고도 단면 (매월 끝의 값)',
  fields: [
    { key: 'u', label: '동서 평균 동서바람 ū', unit: 'm/s', group: '바람', max: 20, say: '양(빨간색)은 서풍, 음(파란색)은 동풍입니다.' },
  ],
  charts: [
    { title: '고도별 동서바람', unit: 'm/s', lines: [{ key: 'u30', label: '30 km' }, { key: 'u25', label: '25 km', dash: 1 }, { key: 'u20', label: '20 km', dash: 2 }] },
    { title: '맨 위(35 km)로 빠져나가는 파 운동량 플럭스의 비율', unit: '%', lines: [{ key: 'leak', label: '비율' }] },
  ],
  lessons: [
    { title: '기준 실험: 위에서 아래로 내려오는 바람의 교대', text: '정지에 가까운 상태에서 시작하면 처음 몇 년 동안 진동이 자라고, 그 뒤에는 25 km의 바람이 최대 15.0 m/s의 서풍과 −15.0 m/s의 동풍 사이를 27.6개월 주기로 오갑니다. 바람의 방향이 바뀌는 층은 22~28 km에서 한 달에 약 1.6 km씩 내려옵니다. 파의 운동량 플럭스 A는 이 주기가 관측의 약 28개월에 가깝도록 고른 값입니다.', set: {}, field: 'u', btn: '기준 실험 실행' },
    { title: '강한 파 강제', text: '파의 운동량 플럭스를 기본값의 2배로 늘립니다. 바람을 바꾸는 데 필요한 운동량이 더 빨리 공급되므로 주기가 13.0개월로 짧아집니다. 25 km의 최대 바람은 14.5 m/s로 기준 실험과 비슷합니다.', set: { Ar: 2 }, field: 'u' },
    { title: '약한 파 강제', text: '파의 운동량 플럭스를 기본값의 0.5배로 줄입니다. 주기가 68.8개월로 길어집니다. 0.75배에서는 39.3개월, 1.5배에서는 17.6개월이며, 강제가 클수록 주기가 짧아집니다.', set: { Ar: 0.5 }, field: 'u' },
    { title: '빠른 파', text: '두 파의 위상속도를 35 m/s로 높입니다. 바람은 파의 위상속도에 가까워질 때까지 가속될 수 있으므로 25 km의 최대 바람이 ±23.0 m/s로 커지고, 바꾸어야 할 바람이 커진 만큼 주기도 42.7개월로 길어집니다.', set: { c: 35 }, field: 'u' },
    { title: '동진파만 있는 경우', text: '서진파를 끄면 동진파의 운동량만 쌓여 서풍이 자라고, 동풍으로 바뀌지 않은 채 일정한 상태로 다가갑니다. 진동에는 반대 방향으로 진행하는 두 파가 모두 필요합니다.', set: { west: false }, field: 'u' },
  ],
  why: [
    { title: '파의 감쇠와 운동량 전달', html: `${m('<mrow><mfrac><mrow><mo>∂</mo><mover><mi>u</mi><mo>‾</mo></mover></mrow><mrow><mo>∂</mo><mi>t</mi></mrow></mfrac><mo>=</mo><mo>−</mo><mfrac><mrow><mo>∂</mo><mi>F</mi></mrow><mrow><mo>∂</mo><mi>z</mi></mrow></mfrac><mo>+</mo><mi>ν</mi><mfrac><mrow><msup><mo>∂</mo><mn>2</mn></msup><mover><mi>u</mi><mo>‾</mo></mover></mrow><mrow><mo>∂</mo><msup><mi>z</mi><mn>2</mn></msup></mrow></mfrac><mo>,</mo><mspace width="1em"></mspace><msub><mi>F</mi><mi>i</mi></msub><mo>=</mo><msub><mi>A</mi><mi>i</mi></msub><mi>exp</mi><mrow><mo>(</mo><mo>−</mo><msubsup><mo>∫</mo><mn>0</mn><mi>z</mi></msubsup><mfrac><mrow><mi>N</mi><mi>α</mi></mrow><mrow><mi>k</mi><msup><mrow><mo>(</mo><msub><mi>c</mi><mi>i</mi></msub><mo>−</mo><mover><mi>u</mi><mo>‾</mo></mover><mo>)</mo></mrow><mn>2</mn></msup></mrow></mfrac><mi>d</mi><msup><mi>z</mi><mo>′</mo></msup><mo>)</mo></mrow></mrow>')}<p>F<sub>i</sub>는 파 i가 위로 나르는 단위 질량당 동서 운동량의 플럭스입니다. 파는 복사 냉각(감쇠율 α)으로 약해지면서 운동량을 그 고도의 바람에 내려놓습니다. 위상속도 c<sub>i</sub>와 바람의 차이가 작을수록 파의 연직 파장이 짧아지고 연직 군속도가 작아져 같은 높이를 오르는 동안 더 많이 감쇠합니다. 따라서 동진파(c > 0)는 서풍 속에서, 서진파(c < 0)는 동풍 속에서 빨리 흡수됩니다. 이 감쇠식은 감쇠가 약한 경우의 근사입니다.</p>` },
    { title: '시어층이 내려오는 이유', html: '<p>서풍 영역의 아래쪽 경계에서는 동진파가 서풍 속으로 들어가며 흡수되어 그 바로 아래를 서풍으로 가속합니다. 그래서 서풍 영역은 아래로 자랍니다. 그동안 동진파는 서풍 영역 위로 거의 올라가지 못하고, 서진파는 서풍 영역을 지나 위쪽에서 동풍을 만듭니다. 이 동풍이 다시 아래로 자라면서 서풍을 밀어내므로, 동풍과 서풍이 번갈아 위에서 아래로 내려옵니다. 내려온 바람은 바닥(대류권계면)에서 확산으로 사라집니다.</p>' },
    { title: '주기를 정하는 것', html: '<p>한 번의 교대에는 바람을 동풍에서 서풍으로, 다시 동풍으로 바꿀 만큼의 운동량이 필요합니다. 파가 운동량을 공급하는 속도(A)가 클수록 주기가 짧아지며, 이 모델에서 A가 기본값의 0.5, 1, 2배일 때 주기는 68.8, 27.6, 13.0개월입니다. 위상속도가 크면 바람이 더 크게 가속될 수 있어 바꾸어야 할 운동량도 커지므로 주기가 길어집니다. 이 진동은 계절이나 외부의 주기적 강제 없이 파와 평균류의 상호작용만으로 생깁니다.</p>' },
  ],
  trust: '방정식의 운동량 수지가 반올림 오차(8.8×10⁻¹⁵) 안에서 맞고, 파 하나의 정상 상태가 SciPy로 따로 구한 해와 0.001 % 안에서 같습니다. 격자 간격을 25 m로, 시간 간격을 1,800 s로 줄여도 주기는 0.11 % 이내로 같습니다. 주기 27.6개월은 관측의 약 28개월(Baldwin et al. 2001, 원문 미확인)에 맞추어 파의 운동량 플럭스를 고른 결과이므로 독립된 검증이 아닙니다. 22~28 km의 하강 속도는 한 달에 약 1.6 km로, 관측으로 알려진 약 1 km보다 빠릅니다.',
  limits: [
    '위상속도가 하나씩인 두 파만 넣었습니다. 실제 준2년 진동은 켈빈파, 혼합 로스비–중력파, 넓은 위상속도 스펙트럼의 중력파가 함께 일으킵니다. 서진파를 동진파의 거울상으로 두었으므로 동풍과 서풍의 세기가 같게 나타나지만, 관측에서는 동풍 단계가 서풍 단계보다 강합니다 (Baldwin et al. 2001, 원문 미확인).',
    '적도 상승류(브루어–돕슨 순환)에 의한 연직 이류를 계산하지 않습니다. 실제로는 상승류가 시어층의 하강을 늦추므로, 이 모델의 하강 속도가 관측보다 빠른 원인의 하나로 볼 수 있습니다.',
    '공기 밀도를 고도에 일정하게 둔 부시네스크 근사입니다. 고도에 따라 밀도가 줄면서 파의 진폭이 커지는 효과, 파의 깨짐, 남북 구조와 반년 진동은 포함하지 않습니다.',
    '감쇠식은 감쇠가 약한 경우의 근사이므로 바람이 위상속도에 가까운 흡수층 안(기본 설정에서 |c − ū| < 7.4 m/s)의 분포는 정확하지 않습니다. 파의 운동량 플럭스도 계절과 무관하게 일정하게 두었습니다.',
  ],
  refs: [
    'Lindzen, R. S., and J. R. Holton, 1968: A theory of the quasi-biennial oscillation. <i>J. Atmos. Sci.</i>, 25, 1095–1107. <a href="https://doi.org/10.1175/1520-0469(1968)025%3C1095:ATOTQB%3E2.0.CO;2">doi</a>',
    'Holton, J. R., and R. S. Lindzen, 1972: An updated theory for the quasi-biennial cycle of the tropical stratosphere. <i>J. Atmos. Sci.</i>, 29, 1076–1080. <a href="https://doi.org/10.1175/1520-0469(1972)029%3C1076:AUTFTQ%3E2.0.CO;2">doi</a>',
    'Plumb, R. A., 1977: The interaction of two internal waves with the mean flow: Implications for the theory of the quasi-biennial oscillation. <i>J. Atmos. Sci.</i>, 34, 1847–1858. <a href="https://doi.org/10.1175/1520-0469(1977)034%3C1847:TIOTIW%3E2.0.CO;2">doi</a>',
    'Baldwin, M. P., and Coauthors, 2001: The quasi-biennial oscillation. <i>Rev. Geophys.</i>, 39, 179–229. <a href="https://doi.org/10.1029/1999RG000073">doi</a>',
  ],
  figure: { shape: 'wide', set: {}, t: 20 * YR, field: 'u', max: 20, view: {}, bar: [2, '2년', 2 / 20], text: '동풍(파란색)과 서풍(빨간색)이 약 2.3년 주기로 번갈아 나타나고, 바람의 방향이 바뀌는 층이 위에서 아래로 내려옵니다. 동진파와 서진파가 바람에 운동량을 내려놓는 고도가 바람에 따라 바뀌면서 생기는 진동입니다.', cap: '기본 설정, 20년 동안 매월 끝의 적도 동서 평균 바람' },
};
