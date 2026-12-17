// 돌풍전선 탭의 설명. 숫자는 명세(docs/specs/01)와 논문에서 확인한 것만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
export default {
  title: '돌풍전선', lead: '찬 공기 덩어리를 공중에 놓으면 가라앉아 땅에 부딪히고, 옆으로 퍼지며 돌풍전선을 만듭니다. 전선 뒤의 소용돌이가 왜 생기는지 계산으로 확인해 보세요.',
  rates: [10, 20, 40, 80], rate0: 1, vscale: p => 12 + 1.2 * Math.abs(p.dT),
  contour: { key: 'th', step: 1, label: '온위 섭동 등치선 (1 K 간격)' },
  fields: [
    { key: 'th', label: '온위 섭동 θ′', unit: 'K', group: '상태', max: p => Math.max(4, Math.abs(p.dT) * 0.8), say: '파란 곳이 주변보다 찬 공기입니다.' },
    { key: 'u', label: '수평 바람 u', unit: 'm/s', group: '상태', max: p => 10 + 1.7 * Math.abs(p.dT), say: '빨강은 오른쪽, 파랑은 왼쪽으로 부는 바람입니다.' },
    { key: 'w', label: '연직 바람 w', unit: 'm/s', group: '상태', max: p => 5 + 0.8 * Math.abs(p.dT), say: '빨강은 상승, 파랑은 하강입니다.' },
    { key: 'p', label: '기압 섭동 p′', unit: 'hPa', scale: 0.01, group: '상태', max: p => 60 + 30 * Math.abs(p.dT), say: '소용돌이 중심은 기압이 낮고, 하강류가 땅에 부딪히는 곳과 전선 앞머리는 높습니다.' },
    { key: 'buoy', label: '부력', unit: 'm/s²', group: '힘', max: p => 0.03 * Math.abs(p.dT), say: '주변보다 무거운 공기는 아래로 힘을 받습니다 (파랑).' },
    { key: 'pgfz', label: '연직 기압경도력', unit: 'm/s²', group: '힘', max: p => 0.03 * Math.abs(p.dT), say: '대부분의 곳에서 부력과 반대 방향입니다. 둘을 따로 보지 말고 합을 함께 보세요.' },
    { key: 'net', label: '부력과 기압경도력의 합', unit: 'm/s²', group: '힘', max: p => 0.03 * Math.abs(p.dT), say: '공기를 실제로 위아래로 가속하는 힘입니다 (점성 제외).' },
    { key: 'vort', label: '수평축 와도', unit: '1/s', group: '회전', max: p => 0.02 + 0.005 * Math.abs(p.dT), say: '빨강은 위로 갈수록 오른쪽 바람이 강해지는 회전, 파랑은 그 반대입니다.' },
    { key: 'baro', label: '부력에 의한 와도 생성률', unit: '1/s²', group: '회전', max: p => 1.2e-5 * Math.abs(p.dT), say: '부력이 옆으로 급하게 바뀌는 곳에서 큽니다. 1초마다 와도가 얼마나 늘거나 주는지 나타냅니다.' },
  ],
  charts: [
    { title: '전선 위치', unit: 'km', lines: [{ key: 'front', label: '전선 위치' }] },
    { title: '전선 속도와 냉기풀 강도', unit: 'm/s', lines: [{ key: 'speed', label: '전선 속도' }, { key: 'C', label: '냉기풀 강도 C', dash: 1 }] },
    { title: '지표 최대 바람', unit: 'm/s', lines: [{ key: 'gust', label: '지표 최대 바람' }] },
  ],
  lessons: [
    { title: '기준 실험을 본다', text: '논문과 같은 설정입니다. 5분, 10분, 15분에 소용돌이가 몇 개인지 세어 보세요.', set: {}, btn: '기준 실험 실행' },
    { title: '냉기를 약하게 한다', text: '온도 섭동을 −5 K로 줄입니다. 전선은 얼마나 느려지나요? 속도는 부력의 제곱근에 비례하므로, 깊이가 같다면 1/3이 아니라 약 0.58배가 되리라 예상할 수 있습니다. 실제 계산과 비교하세요.', set: { dT: -5 } },
    { title: '소용돌이의 근원을 찾는다', text: '와도가 생기는 속도를 봅니다. 찬 공기의 앞면처럼 경계가 기울어진 곳에서 큽니다. 여기서 생긴 와도가 윗면을 따라 뒤로 실려 가며 소용돌이로 말립니다.', set: {}, field: 'baro' },
    { title: '점성을 높인다', text: '점성을 200 m²/s로 올리면 작은 소용돌이가 사라지고 앞머리가 매끈해집니다. 전선 위치도 바뀌는지 비교하세요.', set: { K: 200 } },
  ],
  why: [
    { title: '찬 공기는 무거워서 가라앉는다', html: `${m('<mrow><mi>B</mi><mo>=</mo><mo>−</mo><mi>g</mi><mfrac><msup><mi>ρ</mi><mo>′</mo></msup><mi>ρ</mi></mfrac><mo>≈</mo><mi>g</mi><mfrac><msup><mi>θ</mi><mo>′</mo></msup><mover><mi>θ</mi><mo>¯</mo></mover></mfrac></mrow>')}<p>온위가 주변보다 15 K 낮으면 약 −0.5 m/s²의 부력을 받습니다. 다만 밀려나는 주변 공기가 기압으로 되밀기 때문에 실제 가속은 이보다 작습니다.</p>` },
    { title: '땅에 부딪혀 기압이 오르고 옆으로 퍼진다', html: '<p>하강류가 땅에서 멈추며 지표 기압이 높아지고, 그 수평 기압경도력이 공기를 바깥으로 밉니다. 색을 "기압 섭동"으로 바꾸고 3~5분을 보세요.</p>' },
    { title: '전선 속도는 냉기의 무게와 깊이가 정한다', html: `${m('<mrow><msup><mi>C</mi><mn>2</mn></msup><mo>=</mo><mn>2</mn><msubsup><mo>∫</mo><mn>0</mn><mi>h</mi></msubsup><mo>(</mo><mo>−</mo><mi>B</mi><mo>)</mo><mi>d</mi><mi>z</mi></mrow>')}<p>C는 냉기풀 강도입니다. 마찰이 없고 위가 끝없이 열려 있으면 전선 속도는 C와 같습니다. 천장이 있으면 더 느립니다. Benjamin(1968)의 이론으로는 냉기가 천장 높이의 1/3을 채울 때 약 0.65C, 절반을 채울 때 0.5C입니다. 이 모델의 천장은 6.4 km이고, 소용돌이와 점성도 속도를 바꿉니다.</p>` },
    { title: '경계에서 회전이 생긴다', html: `${m('<mrow><mfrac><mrow><mi>D</mi><mi>η</mi></mrow><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>≈</mo><mo>−</mo><mfrac><mrow><mi>∂</mi><mi>B</mi></mrow><mrow><mi>∂</mi><mi>x</mi></mrow></mfrac></mrow>')}<p>η = ∂u/∂z − ∂w/∂x 는 수평축 와도입니다. 찬 공기와 주변 공기의 경계에서 부력이 옆으로 급하게 바뀌며 와도가 생깁니다. 이 와도층이 불안정해져 말리면 켈빈–헬름홀츠 소용돌이가 됩니다.</p>` },
  ],
  trust: '같은 문제를 25 m 격자로 푼 논문의 기준해와 비교했습니다. 화면의 기본 설정이 바로 이 검증 설정입니다 (100 m 격자).',
  limits: ['비의 증발과 우박의 융해. 실제 뇌우의 냉기는 이 과정에서 만들어지지만 여기서는 찬 공기를 처음부터 놓습니다.', '3차원 퍼짐. 이 모델은 종이면 방향으로 끝없이 긴 전선입니다. 실제 하강돌풍은 사방으로 퍼져 더 빨리 약해집니다.', '지표 마찰과 주변 바람, 시어. 실제 지표 바람은 마찰 때문에 더 약합니다.', '점성 75 m²/s는 실제 공기의 점성이 아니라 벤치마크를 위해 정한 큰 값입니다.', '기본값을 벗어난 설정은 같은 방정식으로 계산하지만 논문과 직접 비교한 것은 아닙니다.'],
  refs: ['Benjamin, T. B., 1968: Gravity currents and related phenomena. <i>J. Fluid Mech.</i>, 31, 209–248. <a href="https://doi.org/10.1017/S0022112068000133">doi</a>', 'Straka, J. M., and coauthors, 1993: Numerical solutions of a non-linear density current: A benchmark solution and comparisons. <i>Int. J. Numer. Methods Fluids</i>, 17, 1–22. <a href="https://doi.org/10.1002/fld.1650170103">doi</a>', 'Klemp, J. B., W. C. Skamarock, and J. Dudhia, 2007: Conservative split-explicit time integration methods for the compressible nonhydrostatic equations. <i>Mon. Wea. Rev.</i>, 135, 2897–2913. <a href="https://doi.org/10.1175/MWR3440.1">doi</a>'],
  figure: { shape: 'wide', set: {}, t: 720, field: 'th', max: 9, step: 1, view: { x: [0, 14], z: [0, 4.2] }, bar: [2000, '2 km', 2 / 14], text: '파란 곳이 주변보다 찬 공기입니다. 왼쪽 위에서 쏟아진 찬 공기가 땅을 따라 오른쪽으로 달리고, 그 뒤로 소용돌이가 줄지어 생깁니다.', cap: '온도 섭동 −15 K, 12분 뒤의 연직 단면' },
};
