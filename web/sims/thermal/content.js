// 열기포 탭의 설명. 명세 docs/specs/07-thermal.md
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
export default {
  title: '열기포', lead: '주변보다 온위가 높은 공기덩이가 부력으로 상승하면서 소용돌이 고리를 형성하고, 주변 공기를 유입하여 희석되는 과정을 축대칭 모델로 모의합니다.',
  rates: [5, 10, 20], rate0: 2, vscale: p => 1.2 * Math.sqrt(9.81 * p.dT / 300 * 2 * p.a),
  contour: { key: 'th', step: p => p.dT / 10, label: '온위 섭동 등치선 (초기 최댓값의 10 % 간격)' },
  fields: [
    { key: 'th', label: '온위 섭동 θ′', unit: 'K', group: '기본 변수', max: p => 0.5 * p.dT, say: '양(빨간색)은 같은 고도의 주변보다 온위가 높은 공기, 음(파란색)은 낮은 공기입니다.' },
    { key: 'w', label: '연직 속도 w', unit: 'm/s', group: '기본 변수', max: p => Math.sqrt(9.81 * p.dT / 300 * 2 * p.a), say: '양(빨간색)은 상승, 음(파란색)은 하강 운동입니다. 열기포 바깥에는 상승한 공기를 보상하는 하강류가 나타납니다.' },
    { key: 'u', label: '수평 바람 u', unit: 'm/s', odd: true, group: '기본 변수', max: p => 0.5 * Math.sqrt(9.81 * p.dT / 300 * 2 * p.a), say: '양(빨간색)은 오른쪽, 음(파란색)은 왼쪽으로 향하는 바람입니다. 열기포의 하부에서는 양쪽 모두 중심축으로 향합니다.' },
    { key: 'p', label: '기압 섭동 p′', unit: 'Pa', group: '기본 변수', max: p => 1 + 3 * p.dT * p.a / 500, say: '열기포 상단에서 높고, 하단과 소용돌이 고리의 중심에서 낮습니다.' },
    { key: 'buoy', label: '부력', unit: 'm/s²', group: '힘', max: p => 9.81 * p.dT / 300, say: '주변보다 밀도가 작은 공기에는 상향(빨간색) 부력이 작용합니다.' },
    { key: 'net', label: '부력과 기압경도력의 합', unit: 'm/s²', group: '힘', max: p => 9.81 * p.dT / 400, say: '점성을 제외한 연직 방향의 알짜 힘(단위 질량당)입니다.' },
    { key: 'vort', label: '수평축 와도 η', unit: '1/s', odd: true, group: '와도', max: p => 2 * Math.sqrt(9.81 * p.dT / 300 * 2 * p.a) / p.a, say: '연직 단면에 수직인 와도 성분으로, 양(빨간색)은 시계 방향, 음(파란색)은 반시계 방향 회전입니다. 양쪽의 두 영역은 하나의 소용돌이 고리를 자른 모습입니다.' },
    { key: 'baro', label: '경압 와도 생성률', unit: '1/s²', odd: true, group: '와도', max: p => 2.5 * 9.81 * p.dT / 300 / p.a, say: '부력의 수평 경도가 큰 열기포의 옆면에서 크게 나타납니다.' },
  ],
  charts: [
    { title: '상승 고도', unit: 'km', lines: [{ key: 'zc', label: '초기 열기포 공기의 평균 고도' }, { key: 'top', label: '열기포 상단', dash: 1 }] },
    { title: '연직 속도', unit: 'm/s', lines: [{ key: 'wmax', label: '최대 상승 속도' }] },
    { title: '온위 섭동의 최댓값', unit: 'K', lines: [{ key: 'thmax', label: 'θ′ 최댓값' }] },
  ],
  lessons: [
    { title: '기준 실험: 중립 성층', text: '주변 대기의 온위가 고도에 따라 일정한 경우입니다. 구형이던 열기포의 하부로 주변 공기가 유입되면서 온위가 높은 영역이 고리 모양으로 변합니다. 온위 섭동의 최댓값은 혼합에 의해 계속 감소합니다.', set: {}, btn: '기준 실험 실행' },
    { title: '소용돌이 고리의 형성', text: '채색 변수를 수평축 와도로 설정합니다. 와도는 부력의 수평 경도가 큰 옆면에서 생성되며, 중심축에서는 상승, 바깥쪽에서는 하강하는 순환을 이룹니다.', set: {}, field: 'vort' },
    { title: '안정 성층의 영향', text: '온위의 연직 경도를 3 K/km로 설정합니다. 상승하는 공기의 온위는 혼합이 없으면 보존되지만 주변의 온위는 고도에 따라 높아지므로 부력이 감소합니다. 중립 부력 고도를 지난 공기는 음의 부력을 받아 감속하고, 정지한 후 하강합니다.', set: { G: 3 } },
    { title: '초기 온위 섭동과 상승 속도', text: '초기 온위 섭동을 0.5 K로 줄입니다. 속도 규모는 부력의 제곱근에 비례하므로 기준 실험의 약 1/2로 감소할 것으로 예상됩니다. 점성의 상대적 영향도 커지므로 정확히 1/2은 아닙니다.', set: { dT: 0.5 } },
  ],
  why: [
    { title: '부력과 속도 규모', html: `${m('<mrow><mi>B</mi><mo>≈</mo><mi>g</mi><mfrac><msup><mi>θ</mi><mo>′</mo></msup><mover><mi>θ</mi><mo>¯</mo></mover></mfrac><mo>,</mo><mspace width="1em"></mspace><mi>V</mi><mo>=</mo><msqrt><mi>g</mi><mfrac><mrow><mi>Δ</mi><mi>θ</mi></mrow><mover><mi>θ</mi><mo>¯</mo></mover></mfrac><mn>2</mn><mi>a</mi></msqrt></mrow>')}<p>온위 섭동이 2 K, 반지름이 250 m이면 V는 약 5.7 m/s입니다. 기압 섭동과 유입이 부력의 일부를 상쇄하므로 실제 상승 속도는 이보다 작습니다.</p>` },
    { title: '경압성에 의한 와도 생성', html: `${m('<mrow><mfrac><mrow><mi>D</mi></mrow><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>(</mo><mfrac><mi>η</mi><mi>r</mi></mfrac><mo>)</mo><mo>≈</mo><mo>−</mo><mfrac><mn>1</mn><mi>r</mi></mfrac><mfrac><mrow><mi>∂</mi><mi>B</mi></mrow><mrow><mi>∂</mi><mi>r</mi></mrow></mfrac></mrow>')}<p>η = ∂u/∂z − ∂w/∂r는 중심축을 둘러싼 방향의 와도이며, 그림에서는 오른쪽 단면의 값에 해당합니다. 열기포의 옆면에서는 부력이 바깥쪽으로 감소하므로 와도가 생성됩니다. 축대칭 흐름에서는 이 와도가 닫힌 고리를 이룹니다.</p>` },
    { title: '유입과 희석', html: '<p>소용돌이 고리의 순환은 주변 공기를 열기포의 하부 중심으로 끌어들입니다. 유입된 공기와 혼합되면 열기포의 부피는 증가하고 온위 섭동은 감소합니다. 중립 성층에서는 질량으로 가중한 온위 섭동의 총량이 보존되므로, 열기포가 커질수록 단위 질량당 부력은 감소합니다.</p>' },
    { title: '안정 성층과 중립 부력 고도', html: `${m('<mrow><msub><mi>z</mi><mi>n</mi></msub><mo>=</mo><msub><mi>z</mi><mn>0</mn></msub><mo>+</mo><mfrac><mrow><mi>Δ</mi><mi>θ</mi></mrow><mi>Γ</mi></mfrac></mrow>')}<p>혼합이 없는 공기덩이의 중립 부력 고도입니다. z₀는 초기 중심 고도, Γ는 주변 대기의 온위 연직 경도입니다. 실제로는 유입에 의해 온위 섭동이 감소하므로 이보다 낮은 고도에서 부력이 사라집니다. 이후에는 부력 진동이 일어나고 주변으로 중력파가 전파됩니다.</p>` },
  ],
  trust: '같은 문제를 비탄성 방정식으로 푸는 독립 코드의 결과와 비교했습니다. 문헌의 관측이나 실험 자료와는 비교하지 않았습니다.',
  limits: ['축대칭 모델이므로 열기포가 3차원 난류로 부서지는 과정을 모의하지 못합니다. 실제 열기포에서는 난류에 의한 유입이 더 활발하고 모양이 불규칙합니다.', '점성·확산 계수 10 m²/s는 실제 공기의 분자 점성보다 훨씬 큰 값으로, 격자보다 작은 난류의 혼합을 단순화한 것입니다. 속도 규모와 반지름으로 정의한 레이놀즈수는 기본 설정에서 약 140이며, 조절 범위에서는 약 50~350입니다.', '수증기와 구름을 포함하지 않습니다. 응결이 일어나면 잠열에 의해 부력이 증가합니다.', '지표 가열과 연속적인 열 공급을 고려하지 않으며, 하나의 공기덩이를 초기 조건으로 부여합니다.', '주변 바람과 연직 시어가 없는 정지 대기를 가정합니다.'],
  refs: ['Klemp, J. B., W. C. Skamarock, and J. Dudhia, 2007: Conservative split-explicit time integration methods for the compressible nonhydrostatic equations. <i>Mon. Wea. Rev.</i>, 135, 2897–2913. <a href="https://doi.org/10.1175/MWR3440.1">doi</a>'],
  figure: { set: {}, t: 480, field: 'th', max: 0.35, step: 0.06, view: { x: [0, 0.9], z: [0, 1.8] }, bar: [500, '500 m', 0.5 / 1.8], text: '부력으로 상승하는 공기덩이가 주변 공기를 하부로 끌어들이면서 고리 모양의 구조로 변합니다. 고리를 둘러싼 순환이 열기포의 희석을 일으킵니다.', cap: '초기 온위 섭동 2 K, 반지름 250 m, 적분 8분의 온위 섭동 연직 단면' },
};
