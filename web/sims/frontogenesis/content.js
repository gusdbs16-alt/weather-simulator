// 전선 형성 탭의 설명. 숫자는 명세(docs/specs/16)의 검증 계산과 이 모델의 실행에서 확인한 것만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
export default {
  title: '전선 형성', time: 'day',
  lead: '남북 온도 경도가 있는 대기에서 자라는 경압파는 지표와 대류권계면에 좁은 온도 경도대, 즉 전선을 만듭니다. 섭동이 남북으로 변하지 않는 이 모델에서 전선을 좁히는 수렴은 지균풍이 아니라 경압파에 동반된 비지균 2차 순환에서 나오며, 경도가 좁아질수록 그 순환이 강해져 전선은 짧은 시간에 급격히 좁아집니다. 이 과정을 남북으로 변하지 않는 2차원 비정역학 Boussinesq 모델로 모의합니다.',
  rates: [3600, 10800, 21600], rate0: 1, vscale: () => 1, particles: null, arrows: false,
  contour: { key: 'thtot', step: 2, label: '온위 − θ₀ (2 K 간격, 기본 성층 포함)' },
  fields: [
    { key: 'th', label: '온위 섭동 θ′', unit: 'K', group: '온도', max: 16, say: '기본 상태(남북 경도와 연직 성층)로부터의 온위 편차입니다. 등치선은 온위 섭동에 기본 성층을 더한 값(온위 − θ₀, θ₀ = 300 K)이며, 등온위선이 모인 곳이 전선입니다.' },
    { key: 'v', label: '남북 바람 v′', unit: 'm/s', group: '바람', max: 40, say: '전선과 나란한 남북 방향의 바람입니다. 지표 전선을 사이에 두고 남풍과 북풍이 나란히 엇갈리며(동서 시어 ∂v′/∂x), 그 사이의 연직 와도가 커집니다.' },
    { key: 'w', label: '연직 속도 w', unit: 'cm/s', scale: 100, group: '바람', max: 0.03, say: '비지균 2차 순환의 상승과 하강입니다. 따뜻한 공기가 전선 위로 올라가고 찬 공기가 내려가며, 이 순환이 지표 부근의 수렴으로 전선을 좁힙니다.' },
    { key: 'zeta', label: '연직 와도와 f의 비 ζ/f', unit: '', group: '바람', max: 5, say: '남북 바람의 동서 변화(∂v′/∂x)를 코리올리 매개변수 f로 나눈 값으로, 국지 로스비 수에 해당합니다. 1을 넘으면 준지균 근사가 성립하지 않습니다.' },
  ],
  charts: [
    { title: '전선 강도 G', unit: '파수 1 사인파 = 1', lines: [{ key: 'G', label: '지표' }, { key: 'Gt', label: '고도 10 km', dash: 1 }] },
    { title: '연직 와도의 최댓값', unit: 'f의 배수', lines: [{ key: 'z', label: '지표' }, { key: 'zt', label: '고도 10 km', dash: 1 }] },
    { title: '지표 전선의 폭', unit: 'km', lines: [{ key: 'width', label: '경도가 최댓값의 절반 이상인 폭' }] },
  ],
  lessons: [
    { title: '전선의 형성', text: '고도 10 km의 기본 바람 20 m/s(남북 온도 경도 6.1 K/1,000 km), 처음 지표 온위 섭동 1 K로 시작합니다. 경압파가 자라면서 지표의 최대 연직 와도는 4.58일에 f에 이르고, 전선 강도 G(최대 동서 온도 경도를 같은 표준편차의 파수 1 사인파의 값으로 나눈 비)는 5.04일에 2를 넘습니다. 그 뒤 전선은 급격히 좁아져 5.71일에 G 5.78, 연직 와도 9.8f, 전선 폭 125 km가 되고, 5.75일에 해상도 한계에 이르러 적분을 멈춥니다.', set: {}, btn: '기본 실험 실행' },
    { title: '비지균 2차 순환', text: '색을 연직 속도로 바꿉니다. 따뜻한 공기(θ′ > 0)가 올라가고 찬 공기가 내려가는 순환이 경압파와 함께 자랍니다. 바람 벡터를 켜면 이 비지균 순환 (u′, w)가 화살표로 보입니다. 검증 계산에서 1~3일 평균한 영역 적분 ∫∫w b′ dx dz는 양수였으며, 이는 섭동의 유효 위치 에너지가 운동 에너지로 바뀌고 있음을 뜻합니다. 이 순환의 지표 부근 수렴이 전선을 좁힙니다.', set: {}, field: 'w' },
    { title: '약한 시어', text: '기본 바람을 10 m/s로 줄이면(남북 온도 경도 3.1 K/1,000 km) 작은 진폭에서의 경압파 성장률이 하루 0.27로 기본 설정(0.53)의 약 절반이 되어, 지표 연직 와도가 f에 이르는 데 8.92일이 걸리고 10일 안에 해상도 한계에 이르지 않습니다.', set: { UH: 10 } },
    { title: '강한 시어', text: '기본 바람을 25 m/s로 늘리면 성장률이 하루 0.65로 커져 지표 연직 와도가 3.71일에 f에 이르고, 4.67일에 해상도 한계에 이릅니다. 15 m/s에서는 각각 6.04일, 7.54일입니다. 같은 처음 진폭에서 시어가 클수록 전선이 일찍 생깁니다.', set: { UH: 25 } },
    { title: '해상도 한계', text: '반지균 이론에서 지표 전선은 유한한 시간에 불연속이 됩니다. 수치 모델에서는 전선 폭이 동서 격자 간격(15.6 km)과 초점성이 허용하는 폭에 이르면 전선 양쪽에 수치 진동이 생기므로, 이 모델은 그 시각에 적분을 멈춥니다. 초점성 계수는 그대로 두고 격자 간격을 절반으로 줄인 검증 계산에서는 5.79일에 멈추었고, 그 직전의 G는 6.45, 전선 폭은 109 km였습니다.', set: {}, field: 'zeta' },
  ],
  why: [
    { title: 'Eady 기본 상태와 열풍', html: `${m('<mrow><mi>f</mi><mfrac><mrow><mo>∂</mo><mi>U</mi></mrow><mrow><mo>∂</mo><mi>z</mi></mrow></mfrac><mo>=</mo><mo>−</mo><mfrac><mrow><mo>∂</mo><mover accent="true"><mi>b</mi><mo>‾</mo></mover></mrow><mrow><mo>∂</mo><mi>y</mi></mrow></mfrac><mo>,</mo><mspace width="1em"/><mi>U</mi><mo>=</mo><mi>Λ</mi><mi>z</mi><mo>,</mo><mspace width="1em"/><mover accent="true"><mi>b</mi><mo>‾</mo></mover><mo>=</mo><msup><mi>N</mi><mn>2</mn></msup><mi>z</mi><mo>−</mo><mi>f</mi><mi>Λ</mi><mi>y</mi></mrow>')}<p>북반구(f = 10⁻⁴ s⁻¹ > 0)에서 남쪽이 따뜻한 남북 온도 경도는 열풍 관계에 따라 높이와 함께 커지는 서풍(일정한 연직 시어 Λ)과 균형을 이룹니다. 부력 b = g(θ − θ₀)/θ₀이고 N = 0.01 s⁻¹은 부력 진동수입니다. 이 모델의 경압파 파장 4,000 km는 Eady 문제에서 가장 빨리 자라는 파장(약 3,900 km) 부근입니다 (Eady 1949).</p>` },
    { title: '동서 온도 경도의 변화', html: `${m('<mrow><mfrac><mi>D</mi><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mfrac><mrow><mo>∂</mo><mrow><mi>b</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mo>∂</mo><mi>x</mi></mrow></mfrac><mo>=</mo><mi>f</mi><mi>Λ</mi><mfrac><mrow><mo>∂</mo><mrow><mi>v</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mo>∂</mo><mi>x</mi></mrow></mfrac><mo>−</mo><mfrac><mrow><mo>∂</mo><mrow><mi>u</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mo>∂</mo><mi>x</mi></mrow></mfrac><mfrac><mrow><mo>∂</mo><mrow><mi>b</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mo>∂</mo><mi>x</mi></mrow></mfrac><mo>−</mo><mfrac><mrow><mo>∂</mo><mi>w</mi></mrow><mrow><mo>∂</mo><mi>x</mi></mrow></mfrac><mrow><mo>(</mo><msup><mi>N</mi><mn>2</mn></msup><mo>+</mo><mfrac><mrow><mo>∂</mo><mrow><mi>b</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mo>∂</mo><mi>z</mi></mrow></mfrac><mo>)</mo></mrow></mrow>')}<p>공기덩이를 따라 본 동서 부력 경도의 변화율입니다 (확산 제외, b′ = gθ′/θ₀). 첫째 항은 경압파의 남북 바람이 기본 남북 온도 경도를 옮겨 만드는 경도입니다. 준지균 근사에서는 이 항과 셋째 항의 선형 부분만 남아 파동이 사인파 모양을 유지한 채 자랍니다. 둘째 항은 비지균 2차 순환의 수렴(∂u′/∂x &lt; 0)이 경도를 키우는 항이고, 셋째 항은 연직 운동의 동서 차이가 등온위면을 기울이는 항입니다. 비선형 단계에서는 남북 바람의 동서 시어 ∂v′/∂x도 전선에 모여 첫째 항이 전선을 함께 강화합니다. 기본 서풍 U(z)는 x에 따라 변하지 않고 섭동의 지균풍에는 동서 성분이 없으므로, 이 모델에서 수렴은 모두 비지균 순환에서 나옵니다.</p>` },
    { title: '반지균 이론과 전선의 붕괴', html: `${m('<mrow><mi>ζ</mi><mo>=</mo><mfrac><msub><mi>ζ</mi><mi>g</mi></msub><mrow><mn>1</mn><mo>−</mo><msub><mi>ζ</mi><mi>g</mi></msub><mo>/</mo><mi>f</mi></mrow></mfrac></mrow>')}<p>반지균 이론에서 물리 공간의 연직 와도 ζ는 지균 좌표의 와도 ζ<sub>g</sub>로 위와 같이 표현됩니다 (Hoskins and Bretherton 1972). ζ<sub>g</sub>가 지수적으로 자라 f에 가까워지면 분모가 0에 가까워져 ζ와 온도 경도가 유한한 시간에 무한히 커집니다. 연직 와도가 f 이상이면(로스비 수 1 이상) 준지균 근사는 성립하지 않습니다. 이 모델에서는 연직 와도가 f에 이른 뒤 해상도 한계에 이르기까지 U_H = 25, 20, 15 m/s에서 각각 0.96, 1.17, 1.50일이 걸렸습니다.</p>` },
    { title: '모델 방정식', html: `${m('<mrow><mfrac><mrow><mi>D</mi><mi>η</mi></mrow><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>=</mo><mi>f</mi><mfrac><mrow><mo>∂</mo><mrow><mi>v</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mo>∂</mo><mi>z</mi></mrow></mfrac><mo>−</mo><mfrac><mrow><mo>∂</mo><mrow><mi>b</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mo>∂</mo><mi>x</mi></mrow></mfrac><mo>,</mo><mspace width="0.8em"/><mfrac><mrow><mi>D</mi><mrow><mi>v</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>=</mo><mo>−</mo><mi>f</mi><mrow><mi>u</mi><mo lspace="0" rspace="0">′</mo></mrow><mo>,</mo><mspace width="0.8em"/><mfrac><mrow><mi>D</mi><mrow><mi>b</mi><mo lspace="0" rspace="0">′</mo></mrow></mrow><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>=</mo><mi>f</mi><mi>Λ</mi><mrow><mi>v</mi><mo lspace="0" rspace="0">′</mo></mrow><mo>−</mo><msup><mi>N</mi><mn>2</mn></msup><mi>w</mi></mrow>')}<p>y 방향으로 변하지 않는 2차원 비정역학 Boussinesq 방정식입니다. η = ∇²ψ는 동서–연직 단면의 와도, ψ는 그 유선함수 (u′ = ∂ψ/∂z, w = −∂ψ/∂x)이며, D/Dt는 기본 바람 U(z)와 섭동 바람에 의한 이류를 포함합니다. 각 식에 연직 확산(5 m²/s)과 동서 방향의 8차 초점성이 더해집니다. 동서 방향은 푸리에 의사 스펙트럴, 연직 방향은 156 m 간격의 차분으로 풉니다.</p>` },
  ],
  trust: '아주 작은 처음 진폭에서 경압파의 성장률이 같은 선형 방정식의 고유값(체비셰프 배치법)과 약 0.02 % 차이로 같았습니다. 고유값 코드의 비점성 분기는 준지균 극한에서 Eady 성장률과 4×10⁻⁵ 안에서 일치했고, 점성 분기는 차수를 64에서 96으로 높여도 상대 1.4×10⁻⁹ 이하로 같았습니다. 2일 동안의 에너지 수지는 상대 오차 6.5×10⁻⁷로 닫혔고, 따로 작성한 NumPy 코드와 1~5일의 지표 온위 섭동(x 평균 제외)이 상대 RMS 4×10⁻¹⁴ 이하로 같았습니다. 전선이 해상도 한계에 이르기 전에는 초점성 계수를 그대로 두고 격자 간격을 절반으로 줄인 계산과 와도가 f에 이르는 시각(4.58일), G가 2에 이르는 시각(5.04일)이 같았습니다.',
  limits: [
    'y 방향으로 변하지 않는 2차원 모델이므로 전선은 곧은 선이며, 저기압의 감김과 폐색, 전선을 따라 변하는 구조를 다루지 않습니다. 전선이 강해진 뒤 국지 리처드슨 수가 1/4보다 작은 곳(최솟값 0.19)이 생기는데, 이 조건이 뜻하는 3차원 불안정은 이 모델에서 일어날 수 없습니다.',
    '전선 폭이 동서 격자 간격과 초점성이 허용하는 폭(검증 계산에서 109~125 km)에 이르면 적분을 멈춥니다. 실제 전선의 폭(수 km~수십 km)과 그 뒤의 전선 구조는 이 모델로 다룰 수 없습니다.',
    '수증기와 잠열, 지표 마찰, 복사를 포함하지 않습니다. 연직 확산 계수(5 m²/s)는 경계층을 격자로 풀기 위한 값이며, 대기 경계층의 난류를 나타내지 않습니다.',
    '기본 상태의 남북 온도 경도는 무한히 이어지므로 경압파가 포화하지 않습니다. 상단 경계(고도 10 km)는 대류권계면을 강체 뚜껑으로 단순화한 것이며, 그곳에 생기는 전선은 실제 대류권계면 접힘과 다릅니다.',
  ],
  refs: [
    'Eady, E. T., 1949: Long waves and cyclone waves. <i>Tellus</i>, 1, 33–52. <a href="https://doi.org/10.1111/j.2153-3490.1949.tb01265.x">doi</a>',
    'Hoskins, B. J., and F. P. Bretherton, 1972: Atmospheric frontogenesis models: Mathematical formulation and solution. <i>J. Atmos. Sci.</i>, 29, 11–37. <a href="https://doi.org/10.1175/1520-0469(1972)029<0011:AFMMFA>2.0.CO;2">doi</a>',
    'Snyder, C., W. C. Skamarock, and R. Rotunno, 1993: Frontal dynamics near and following frontal collapse. <i>J. Atmos. Sci.</i>, 50, 3194–3212. <a href="https://doi.org/10.1175/1520-0469(1993)050<3194:FDNAFF>2.0.CO;2">doi</a>',
  ],
  figure: { shape: 'wide', set: {}, t: 5.5 * 86400, field: 'th', max: 16, step: 2, view: { x: [0, 4000], z: [0, 10] }, bar: [500e3, '500 km', 500 / 4000], text: '경압파가 자라 지표와 고도 10 km 부근에 온위 경도가 큰 좁은 띠, 즉 전선이 생긴 모습입니다. 색은 온위 섭동(빨간색: 따뜻함), 등치선은 온위 섭동에 기본 성층을 더한 값(온위 − θ₀, 2 K 간격)입니다.', cap: '고도 10 km의 기본 바람 20 m/s, 처음 지표 온위 섭동 1 K, 적분 5.5일의 온위 섭동 연직 단면' },
};
