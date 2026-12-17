// 돌풍전선 탭의 설명. 숫자는 명세(docs/specs/01)와 논문에서 확인한 것만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
export default {
  title: '돌풍전선', lead: '하강한 한기가 지표를 따라 밀도류로 확산하면서 돌풍전선을 형성하고, 그 후면에서 켈빈–헬름홀츠 소용돌이가 발달하는 과정을 모의합니다.',
  rates: [10, 20, 40, 80], rate0: 1, vscale: p => 12 + 1.2 * Math.abs(p.dT),
  contour: { key: 'th', step: 1, label: '온위 섭동 등치선 (1 K 간격)' },
  fields: [
    { key: 'th', label: '온위 섭동 θ′', unit: 'K', group: '기본 변수', max: p => Math.max(4, Math.abs(p.dT) * 0.8), say: '음(파란색)의 섭동은 주변보다 온위가 낮은 한기를 나타냅니다.' },
    { key: 'u', label: '수평 바람 u', unit: 'm/s', group: '기본 변수', max: p => 10 + 1.7 * Math.abs(p.dT), say: '양(빨간색)은 오른쪽, 음(파란색)은 왼쪽으로 향하는 바람입니다.' },
    { key: 'w', label: '연직 속도 w', unit: 'm/s', group: '기본 변수', max: p => 5 + 0.8 * Math.abs(p.dT), say: '양(빨간색)은 상승, 음(파란색)은 하강 운동입니다.' },
    { key: 'p', label: '기압 섭동 p′', unit: 'hPa', scale: 0.01, group: '기본 변수', max: p => 60 + 30 * Math.abs(p.dT), say: '소용돌이 중심에서 낮고, 하강류가 지표에 충돌하는 영역과 전선 선단에서 높습니다.' },
    { key: 'buoy', label: '부력', unit: 'm/s²', group: '힘', max: p => 0.03 * Math.abs(p.dT), say: '주변보다 밀도가 큰 한기에는 하향(파란색) 부력이 작용합니다.' },
    { key: 'pgfz', label: '연직 기압경도력', unit: 'm/s²', group: '힘', max: p => 0.03 * Math.abs(p.dT), say: '대부분의 영역에서 부력과 반대 방향으로 작용하므로, 두 힘의 합과 함께 해석해야 합니다.' },
    { key: 'net', label: '부력과 기압경도력의 합', unit: 'm/s²', group: '힘', max: p => 0.03 * Math.abs(p.dT), say: '점성을 제외한 연직 방향의 알짜 힘(단위 질량당)입니다.' },
    { key: 'vort', label: '수평축 와도 η', unit: '1/s', group: '와도', max: p => 0.02 + 0.005 * Math.abs(p.dT), say: '양(빨간색)은 시계 방향, 음(파란색)은 반시계 방향 회전입니다.' },
    { key: 'baro', label: '경압 와도 생성률', unit: '1/s²', group: '와도', max: p => 1.2e-5 * Math.abs(p.dT), say: '부력의 수평 경도가 큰 영역에서 크며, 단위 시간당 와도 변화량을 나타냅니다.' },
  ],
  charts: [
    { title: '전선 위치', unit: 'km', lines: [{ key: 'front', label: '전선 위치' }] },
    { title: '전선 이동 속도와 냉기풀 강도', unit: 'm/s', lines: [{ key: 'speed', label: '전선 이동 속도' }, { key: 'C', label: '냉기풀 강도 C', dash: 1 }] },
    { title: '지표 최대 풍속', unit: 'm/s', lines: [{ key: 'gust', label: '지표 최대 풍속' }] },
  ],
  lessons: [
    { title: '기준 실험', text: 'Straka et al. (1993)의 벤치마크 설정입니다. 적분 5분, 10분, 15분에 나타나는 소용돌이의 수를 비교할 수 있습니다.', set: {}, btn: '기준 실험 실행' },
    { title: '한기 강도의 영향', text: '초기 온도 섭동을 −5 K로 줄입니다. 밀도류의 이동 속도는 부력의 제곱근에 비례하므로, 한기층의 깊이가 같다면 1/3이 아니라 약 0.58배로 감소할 것으로 예상됩니다. 이 추정값을 모의된 이동 속도와 비교할 수 있습니다.', set: { dT: -5 } },
    { title: '소용돌이를 형성하는 와도의 기원', text: '채색 변수를 경압 와도 생성률로 설정합니다. 와도는 한기의 선단과 같이 부력의 수평 경도가 큰 경계에서 생성되며, 한기 상부 경계를 따라 후방으로 이류되어 소용돌이를 형성합니다.', set: {}, field: 'baro' },
    { title: '점성의 영향', text: '점성·확산 계수를 200 m²/s로 높이면 소규모 소용돌이가 억제되고 전선 선단의 구조가 완만해집니다. 전선 위치의 변화도 함께 비교할 수 있습니다.', set: { K: 200 } },
  ],
  why: [
    { title: '음의 부력과 하강 운동', html: `${m('<mrow><mi>B</mi><mo>=</mo><mo>−</mo><mi>g</mi><mfrac><msup><mi>ρ</mi><mo>′</mo></msup><mi>ρ</mi></mfrac><mo>≈</mo><mi>g</mi><mfrac><msup><mi>θ</mi><mo>′</mo></msup><mover><mi>θ</mi><mo>¯</mo></mover></mfrac></mrow>')}<p>주변보다 온위가 15 K 낮은 공기에는 약 −0.5 m/s²의 부력이 작용합니다. 그러나 주변 공기를 밀어내면서 발생한 기압 섭동이 부력을 일부 상쇄하므로 실제 하강 가속도의 크기는 이보다 작습니다.</p>` },
    { title: '지표 기압 상승과 수평 확산', html: '<p>하강류가 지표에 도달하여 감속하면 지표 기압이 상승하고, 이에 따른 수평 기압경도력이 한기를 바깥쪽으로 가속합니다. 적분 3~5분의 기압 섭동에서 확인할 수 있습니다.</p>' },
    { title: '밀도류의 이동 속도', html: `${m('<mrow><msup><mi>C</mi><mn>2</mn></msup><mo>=</mo><mn>2</mn><msubsup><mo>∫</mo><mn>0</mn><mi>h</mi></msubsup><mo>(</mo><mo>−</mo><mi>B</mi><mo>)</mo><mi>d</mi><mi>z</mi></mrow>')}<p>C는 냉기풀 강도입니다. 마찰과 상부 경계가 없는 경우 전선의 이동 속도는 C와 같습니다. 상부 경계가 있으면 이보다 느리며, Benjamin (1968)의 이론에 따르면 한기층이 전체 깊이의 1/3일 때 약 0.65C, 1/2일 때 0.5C입니다. 이 모델의 상부 경계는 6.4 km이며, 소용돌이와 점성도 이동 속도에 영향을 줍니다.</p>` },
    { title: '경압성에 의한 와도 생성', html: `${m('<mrow><mfrac><mrow><mi>D</mi><mi>η</mi></mrow><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>≈</mo><mo>−</mo><mfrac><mrow><mi>∂</mi><mi>B</mi></mrow><mrow><mi>∂</mi><mi>x</mi></mrow></mfrac></mrow>')}<p>η = ∂u/∂z − ∂w/∂x는 수평축 와도입니다. 한기와 주변 공기의 경계에서는 부력의 수평 경도에 의해 와도가 생성됩니다. 이 와도층이 시어 불안정을 일으키면 켈빈–헬름홀츠 소용돌이가 발달합니다.</p>` },
  ],
  trust: '격자 간격 25 m로 계산한 Straka et al. (1993)의 기준해와 비교했습니다. 화면의 기본 설정은 검증에 사용한 설정과 같으며 격자 간격은 100 m입니다.',
  limits: ['강수의 증발과 우박의 융해를 포함하지 않습니다. 실제 뇌우의 한기는 이러한 과정으로 형성되지만, 이 실험에서는 초기 조건으로 부여합니다.', '2차원 모델이므로 전선이 화면에 수직인 방향으로 균일합니다. 실제 하강돌풍은 3차원으로 발산하여 더 빠르게 약화됩니다.', '지표 마찰과 환경 바람, 연직 시어를 고려하지 않습니다. 실제 지표 풍속은 마찰에 의해 더 약합니다.', '점성 계수 75 m²/s는 실제 공기의 분자 점성이 아니라 벤치마크에서 규정한 값입니다.', '기본값 이외의 설정은 같은 방정식으로 계산하지만 문헌과 직접 비교하지 않았습니다.'],
  refs: ['Benjamin, T. B., 1968: Gravity currents and related phenomena. <i>J. Fluid Mech.</i>, 31, 209–248. <a href="https://doi.org/10.1017/S0022112068000133">doi</a>', 'Straka, J. M., and coauthors, 1993: Numerical solutions of a non-linear density current: A benchmark solution and comparisons. <i>Int. J. Numer. Methods Fluids</i>, 17, 1–22. <a href="https://doi.org/10.1002/fld.1650170103">doi</a>', 'Klemp, J. B., W. C. Skamarock, and J. Dudhia, 2007: Conservative split-explicit time integration methods for the compressible nonhydrostatic equations. <i>Mon. Wea. Rev.</i>, 135, 2897–2913. <a href="https://doi.org/10.1175/MWR3440.1">doi</a>'],
  figure: { shape: 'wide', set: {}, t: 720, field: 'th', max: 9, step: 1, view: { x: [0, 14], z: [0, 4.2] }, bar: [2000, '2 km', 2 / 14], text: '하강한 한기(파란색)가 지표를 따라 밀도류로 전진하고, 전선 후면에 켈빈–헬름홀츠 소용돌이가 형성됩니다.', cap: '초기 온도 섭동 −15 K, 적분 12분의 온위 섭동 연직 단면' },
};
