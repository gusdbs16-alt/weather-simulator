// 태풍 탭의 설명. 명세 docs/specs/10-typhoon.md. 숫자는 검증 보고서(docs/verification/typhoon.md)의 이 모델 결과만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
export default {
  title: '태풍', time: 'day', figcap: '연직 단면 (축대칭이므로 중심축 오른쪽을 계산하여 거울상으로 표시)', figsub: '높이 방향을 크게 늘인 그림입니다. 12일을 모두 계산하는 데 일반적인 컴퓨터에서 10여 분이 걸립니다.',
  lead: '약한 소용돌이가 따뜻한 바다에서 열과 수증기를 공급받아 강화되고, 눈과 눈벽, 하층 유입과 상층 유출을 갖춘 태풍으로 발달하는 과정을 축대칭 습윤 모델로 모의합니다.',
  rates: [900, 1800, 3600], rate0: 2, vscale: () => 40, particles: false,
  contour: { key: 'm', step: 5e5, label: '절대 각운동량 등치선 (5×10⁵ m²/s 간격)' },
  fields: [
    { key: 'v', label: '접선풍 v', unit: 'm/s', kind: 'seq', group: '기본 변수', max: p => p.sst > 28 || p.ck > 1 ? 140 : 110, say: '중심축을 반시계 방향(북반구)으로 도는 바람 성분입니다. 최하층에서 접선풍이 가장 강한 반지름이 최대풍속반경입니다.' },
    { key: 'u', label: '반지름 방향 바람 u', unit: 'm/s', odd: true, group: '기본 변수', max: () => 25, say: '양(빨간색)은 오른쪽, 음(파란색)은 왼쪽으로 향하는 바람입니다. 중심축 오른쪽의 파란색은 중심을 향하는 유입, 빨간색은 바깥을 향하는 유출입니다.' },
    { key: 'w', label: '연직 속도 w', unit: 'm/s', group: '기본 변수', max: () => 5, say: '양(빨간색)은 상승, 음(파란색)은 하강 운동입니다. 상승류가 집중된 고리 모양의 영역이 눈벽입니다.' },
    { key: 'th', label: '온위 섭동 θ′', unit: 'K', group: '기본 변수', max: () => 15, say: '같은 고도의 처음 대기에 대한 온위의 차입니다. 중심축 상층의 양의 영역이 온난핵입니다.' },
    { key: 'p', label: '기압 섭동 p′', unit: 'hPa', scale: 0.01, group: '기본 변수', max: () => 8000, say: '처음 대기에 대한 기압의 차입니다. 중심에서 가장 낮으며, 그 수평 경도가 전향력·원심력과 균형을 이룹니다.' },
    { key: 'ql', label: '액체 물 혼합비', unit: 'g/kg', scale: 1000, kind: 'seq', group: '물', max: () => 0.004, say: '구름물과 빗물을 합한 값입니다. 1 g/kg을 넘는 물은 7 m/s로 낙하하여 강수가 됩니다.' },
    { key: 'rh', label: '상대습도', unit: '%', scale: 100, kind: 'seq', group: '물', max: () => 1, say: '포화 혼합비에 대한 수증기 혼합비의 비입니다. 눈벽은 포화되어 있고, 눈 안의 하강류는 단열 승온으로 건조합니다.' },
    { key: 'm', label: '절대 각운동량 M', unit: 'm²/s', kind: 'seq', group: '회전', max: () => 4e6, say: 'M = rv + fr²/2입니다. 마찰과 난류 혼합이 없으면 공기덩이를 따라 보존됩니다.' },
  ],
  charts: [
    { title: '최대 접선풍', unit: 'm/s', lines: [{ key: 'vmax', label: '영역 최대' }, { key: 'v1', label: '최하층(250 m) 최대', dash: 1 }] },
    { title: '중심 기압 강하 (최하층 중심축과 바깥 경계의 차)', unit: 'hPa', lines: [{ key: 'dp', label: '중심 기압 강하' }] },
    { title: '최대풍속반경 (최하층, 17 m/s 이상일 때)', unit: 'km', lines: [{ key: 'rmw', label: '최대풍속반경' }] },
  ],
  lessons: [
    { title: '기본 실험 (해수면 온도 28 °C)', text: '최대 접선풍 15 m/s의 약한 소용돌이에서 시작합니다. 처음 이틀 동안은 거의 강해지지 않으며 중심부의 공기가 습윤해지고, 적분 약 3일에 33 m/s를 넘은 뒤 빠르게 강화되어 8일째의 하루 평균은 94 m/s가 됩니다. 9~12일 평균은 최대 접선풍 101 m/s, 중심 기압 강하 108 hPa, 최대풍속반경 27 km입니다. 실제 태풍보다 강한 값이며, 그 까닭은 아래의 축대칭 모델의 초강도와 모델의 한계에서 설명합니다.', set: {}, btn: '기본 실험 실행' },
    { title: '눈, 눈벽, 2차 순환', text: '태풍이 발달한 뒤 채색 변수를 차례로 바꾸어 봅니다. 하층에서는 공기가 중심으로 유입되고(u), 눈벽에서 상승하며(w), 상층에서 바깥으로 유출됩니다. 중심축 부근의 눈에는 상승류가 거의 없고, 상층에는 주변보다 따뜻한 온난핵이 있습니다. 최대 접선풍의 반지름이 고도가 높아질수록 커져 눈벽은 바깥으로 기울어 있습니다.', set: {}, field: 'w' },
    { title: '낮은 해수면 온도 (26 °C)', text: '해수면과 대기의 엔탈피 차가 작아 해면에서 공급되는 엔탈피가 줄어듭니다. 33 m/s를 넘는 시각이 약 5일로 늦어지고, 9~12일 평균 최대 접선풍은 64 m/s로 기본 실험의 약 63 %입니다. 12일에도 강화가 계속되고 있어 정상 상태에는 이르지 않습니다.', set: { sst: 26 } },
    { title: '높은 해수면 온도 (30 °C)', text: '33 m/s를 넘는 시각이 약 1.7일로 빨라지고, 9~12일 평균 최대 접선풍은 133 m/s로 기본 실험의 약 1.3배입니다. 잠재 강도의 비(1.27배)와 비슷합니다. 대기의 처음 상태는 그대로 두고 바다의 온도만 바꾼 실험이므로, 실제 기후에서 해수면 온도가 2 °C 높아질 때의 변화보다 크게 나타납니다.', set: { sst: 30 } },
    { title: '엔탈피 교환과 마찰의 비', text: '항력 계수 C_D는 그대로 두고 엔탈피 교환 계수 C_K를 절반으로 줄이면 33 m/s를 넘는 시각이 약 6일로 늦어지고, 9~12일 평균 최대 접선풍은 66 m/s로 감소합니다. 해면 온도가 같아도 바다에서 엔탈피를 얻는 효율이 마찰에 비하여 낮으면 태풍이 약합니다.', set: { ck: 0.5 } },
  ],
  why: [
    { title: '해면의 엔탈피 공급과 잠재 강도', html: `${m('<mrow><msubsup><mi>V</mi><mi>p</mi><mn>2</mn></msubsup><mo>=</mo><mfrac><msub><mi>C</mi><mi>K</mi></msub><msub><mi>C</mi><mi>D</mi></msub></mfrac><mfrac><mrow><msub><mi>T</mi><mi>s</mi></msub><mo>−</mo><msub><mi>T</mi><mi>o</mi></msub></mrow><msub><mi>T</mi><mi>s</mi></msub></mfrac><mrow><mo>(</mo><msubsup><mi>k</mi><mn>0</mn><mo>*</mo></msubsup><mo>−</mo><mi>k</mi><mo>)</mo></mrow></mrow>')}<p>태풍은 따뜻한 해면에서 엔탈피(현열과 잠열)를 얻고 상층의 차가운 유출층에서 열을 잃는 열기관으로 볼 수 있습니다. T_s는 해수면 온도, T_o는 유출층의 온도이며, (T_s − T_o)/T_s는 열기관의 효율에 해당합니다. k₀*는 해수면 온도에서의 포화 엔탈피, k는 경계층 공기의 엔탈피입니다. 엔탈피 공급(C_K)과 마찰 소산(C_D)이 균형을 이루는 최대 풍속을 잠재 강도라고 합니다 (Emanuel 1986). 위 식은 마찰에 의한 소산 가열을 포함하지 않는 경우이며, 이 모델도 소산 가열을 포함하지 않습니다.</p>` },
    { title: '각운동량과 2차 순환', html: `${m('<mrow><mi>M</mi><mo>=</mo><mi>r</mi><mi>v</mi><mo>+</mo><mfrac><mn>1</mn><mn>2</mn></mfrac><mi>f</mi><msup><mi>r</mi><mn>2</mn></msup></mrow>')}<p>경계층에서는 지면 마찰이 접선풍을 감속시켜 기압경도력이 전향력과 원심력보다 커지므로 공기가 중심으로 유입됩니다. 유입된 공기는 눈벽에서 상승하고 상층에서 유출되는데, 경계층 위에서는 절대 각운동량이 거의 보존되므로 공기는 등각운동량면을 따라 움직입니다. 바깥쪽으로 기운 등각운동량면이 눈벽의 기울기를 결정합니다.</p>` },
    { title: '경도풍 균형과 온난핵', html: `${m('<mrow><mfrac><msup><mi>v</mi><mn>2</mn></msup><mi>r</mi></mfrac><mo>+</mo><mi>f</mi><mi>v</mi><mo>=</mo><mfrac><mn>1</mn><mi>ρ</mi></mfrac><mfrac><mrow><mi>∂</mi><mi>p</mi></mrow><mrow><mi>∂</mi><mi>r</mi></mrow></mfrac></mrow>')}<p>경계층 위의 접선풍은 원심력, 전향력, 기압경도력이 균형을 이루는 경도풍 균형에 가깝습니다. 중심의 낮은 기압은 정역학 관계에 따라 중심 기둥의 공기가 주변보다 따뜻하기 때문에 나타나며, 상층의 온난핵은 눈 안의 하강류에 의한 단열 승온과 눈벽의 잠열 방출로 형성됩니다.</p>` },
    { title: '축대칭 모델의 초강도', html: '<p>축대칭 모델의 최대 풍속은 잠재 강도보다 20~40 % 큰 경우가 많습니다. 잠재 강도 이론은 경계층의 경도풍 균형을 가정하지만, 실제 눈벽 부근의 경계층에서는 유입하는 공기가 관성에 의해 경도풍보다 강한 접선풍을 가질 수 있기 때문입니다 (Bryan and Rotunno 2009). 이 모델의 결과도 잠재 강도보다 큽니다.</p>' },
  ],
  trust: '공개 연구용 모델 CM1 r22.0을 같은 격자, 사운딩, 처음 소용돌이, 물리 과정으로 계산하여 비교했습니다. 비교 과정에서 CM1 r22.0의 경계층 혼합 계산에 밀도가 한 번 더 곱해지는 단위 오류를 찾아, 이 부분을 고친 판을 기준으로 삼았습니다. 이 수정은 CM1 개발자의 확인을 받은 것이 아닙니다. 다섯 실험의 9~12일 평균은 허용 범위(최대 접선풍과 중심 기압 강하 ±15 %, 최대풍속반경 ±12 km) 안에서 일치하며, 이 모델이 대체로 조금 강합니다. 고치지 않은 CM1 r22.0과 비교하면 중심 기압 강하의 차이가 최대 19 %입니다.',
  limits: ['태풍이 강해지기 시작하는 시각은 처음 상태의 작은 차이에 민감합니다. 26 °C 실험에서 해수면 온도를 0.01~0.02 °C만 바꾸어도 9~12일 평균 최대 접선풍이 52~69 m/s 사이에서 달라집니다.', '축대칭을 가정하므로 나선 강수대, 눈벽 교체, 연직 시어, 이동을 모의하지 못합니다. 축대칭 모델의 최대 풍속은 실제 태풍보다 강하게 나타나는 경우가 많습니다.', '해수면 온도를 바꾸어도 대기의 처음 상태는 그대로 둡니다. 대기가 해양과 함께 데워지는 실제 기후의 변화에 비하여 해수면 온도에 대한 강도의 민감도가 2~3배 큽니다.', '해양은 온도가 고정된 경계입니다. 실제로는 강한 바람이 해양 혼합층을 섞어 해수면 온도를 낮추므로 태풍이 약해집니다.', '얼음 과정을 포함하지 않으며, 1 g/kg을 넘는 액체 물을 일정한 속도(7 m/s)로 떨어뜨리는 단순한 미세물리를 사용합니다.', '격자 간격은 반지름 방향 4 km, 연직 500 m입니다. 경계층을 두세 칸으로만 풀기 때문에 유입층의 깊이와 최대 풍속이 격자에 따라 달라질 수 있습니다.', '항력 계수를 풍속과 관계없이 1.0×10⁻³으로 고정하고, 마찰에 의한 소산 가열을 포함하지 않습니다.', '반지름 1,500 km에 닫힌 벽이 있으며, 12일 동안 바깥 환경도 처음 상태에서 조금씩 변합니다.'],
  refs: ['Emanuel, K. A., 1986: An air–sea interaction theory for tropical cyclones. Part I: Steady-state maintenance. <i>J. Atmos. Sci.</i>, 43, 585–605. <a href="https://doi.org/10.1175/1520-0469(1986)043<0585:AASITF>2.0.CO;2">doi</a>', 'Rotunno, R., and K. A. Emanuel, 1987: An air–sea interaction theory for tropical cyclones. Part II: Evolutionary study using a nonhydrostatic axisymmetric numerical model. <i>J. Atmos. Sci.</i>, 44, 542–561. <a href="https://doi.org/10.1175/1520-0469(1987)044<0542:AAITFT>2.0.CO;2">doi</a>', 'Bister, M., and K. A. Emanuel, 2002: Low frequency variability of tropical cyclone potential intensity. 1. Interannual to interdecadal variability. <i>J. Geophys. Res.</i>, 107, 4801. <a href="https://doi.org/10.1029/2001JD000776">doi</a>', 'Bryan, G. H., and R. Rotunno, 2009: The maximum intensity of tropical cyclones in axisymmetric numerical model simulations. <i>Mon. Wea. Rev.</i>, 137, 1770–1789. <a href="https://doi.org/10.1175/2008MWR2709.1">doi</a>', 'Dunion, J. P., 2011: Rewriting the climatology of the tropical North Atlantic and Caribbean Sea atmosphere. <i>J. Climate</i>, 24, 893–908. <a href="https://doi.org/10.1175/2010JCLI3496.1">doi</a>', 'Gilford, D. M., 2021: pyPI (v1.3): Tropical cyclone potential intensity calculations in Python. <i>Geosci. Model Dev.</i>, 14, 2351–2369. <a href="https://doi.org/10.5194/gmd-14-2351-2021">doi</a>'],
  figure: { shape: 'wide', set: {}, t: 777600, field: 'v', max: 110, view: { x: [-150, 150], z: [0, 18] }, bar: [50000, '50 km', 50 / 300], text: '중심의 눈에서는 접선풍이 약하고, 눈벽을 따라 강한 접선풍이 나타납니다. 등치선은 절대 각운동량입니다.', cap: '해수면 온도 28 °C, 적분 9일의 접선풍 연직 단면' },
};
