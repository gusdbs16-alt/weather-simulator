// 대류셀 생애주기 탭의 설명. 명세 docs/specs/13-convective-cell.md. 숫자는 검증 보고서(docs/verification/convective-cell.md)의 이 모델 결과만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
export default {
  title: '대류셀 생애주기', figcap: '연직 단면 (x = 0에 대해 대칭이므로 오른쪽 절반을 계산하여 거울상으로 표시)',
  lead: '조건부 불안정 대기에서 온난 기포가 적운으로 성장하고, 강수와 하강류가 발생한 뒤, 하강류와 냉기가 상승류를 차단하여 소멸하는 단일 대류셀의 생애를 2차원 습윤 모델로 모의합니다.',
  rates: [30, 60, 120], rate0: 1, vscale: p => 1.2 * p.q0,
  contour: { key: 'thr', step: 1, label: '밀도 온위 섭동 등치선 (1 K 간격)' },
  fields: [
    { key: 'qc', label: '구름물 혼합비 q_c', unit: 'g/kg', scale: 1000, kind: 'seq', group: '물', max: () => 0.004, say: '수증기가 응결하여 생긴 구름물입니다. 0.1 g/kg 이상인 영역을 구름으로 판단합니다.' },
    { key: 'qr', label: '빗물 혼합비 q_r', unit: 'g/kg', scale: 1000, kind: 'seq', group: '물', max: () => 0.008, say: '구름물이 자동변환과 수집으로 빗물이 되어 낙하합니다. 지면에 닿은 빗물이 강수입니다.' },
    { key: 'w', label: '연직 속도 w', unit: 'm/s', group: '기본 변수', max: p => 1.5 * p.q0, say: '양(빨간색)은 상승, 음(파란색)은 하강 운동입니다. 성숙기에는 강수 영역 아래에 하강류가 나타납니다.' },
    { key: 'thr', label: '밀도 온위 섭동 θ_ρ′', unit: 'K', group: '기본 변수', max: () => 4, say: '수증기와 물의 무게를 포함한 밀도의 지표입니다. 양(빨간색)은 주변보다 가벼운 공기, 음(파란색)은 무거운 공기이며, 지면의 음의 영역이 냉기 외출류입니다.' },
    { key: 'th', label: '온위 섭동 θ′', unit: 'K', group: '기본 변수', max: () => 6, say: '같은 고도의 처음 대기에 대한 온위의 차입니다. 구름 안은 응결 잠열로 높고, 강수가 증발하는 영역은 낮습니다.' },
    { key: 'u', label: '수평 바람 u', unit: 'm/s', odd: true, group: '기본 변수', max: p => 0.8 * p.q0, say: '양(빨간색)은 오른쪽, 음(파란색)은 왼쪽으로 향하는 바람입니다. 하층에서는 상승류로 수렴하고 상층에서는 발산합니다.' },
    { key: 'rh', label: '상대습도', unit: '%', scale: 100, kind: 'seq', group: '물', max: () => 1, say: '포화 혼합비에 대한 수증기 혼합비의 비입니다. 구름 안은 100 %입니다.' },
    { key: 'p', label: '기압 섭동 p′', unit: 'hPa', scale: 0.01, group: '기본 변수', max: () => 150, say: '처음 대기에 대한 기압의 차입니다. 상승류 상단과 냉기 외출류 아래에서 높습니다.' },
    { key: 'buoy', label: '부력 (수적 부하 포함)', unit: 'm/s²', group: '힘', max: () => 0.08, say: '밀도의 차에 의한 단위 질량당 연직 힘입니다. 구름물과 빗물의 무게가 부력을 감소시킵니다.' },
    { key: 'vort', label: '수평축 와도 η', unit: '1/s', odd: true, group: '와도', max: () => 0.01, say: '연직 단면에 수직인 와도 성분으로, 양(빨간색)은 시계 방향, 음(파란색)은 반시계 방향 회전입니다.' },
  ],
  charts: [
    { title: '연직 속도의 최댓값과 최솟값', unit: 'm/s', lines: [{ key: 'wmax', label: '최대 상승 속도' }, { key: 'wmin', label: '최대 하강 속도', dash: 1 }] },
    { title: '구름 꼭대기 (q_c ≥ 0.1 g/kg)', unit: 'km', lines: [{ key: 'top', label: '구름 꼭대기' }] },
    { title: '지면 최대 강수율', unit: 'mm/h', lines: [{ key: 'rate', label: '지면 최대 강수율' }] },
    { title: '누적 강수 (전체 폭, 단면 폭 1 m당)', unit: 't/m', lines: [{ key: 'rain', label: '누적 강수' }] },
    { title: '최하층 온위 섭동의 최솟값', unit: 'K', lines: [{ key: 'thmin', label: '최하층 θ′ 최솟값' }] },
  ],
  lessons: [
    { title: '기본 실험 (q_v0 = 14 g/kg)', text: '발달기에는 상승하는 기포 안에서 수증기가 응결하여 구름이 성장하고, 잠열에 의해 상승류가 강화됩니다. 최대 상승 속도는 적분 32분에 24.3 m/s로 첫 정점에 이르고, 2시간 동안 구름 꼭대기의 최고 고도는 12.3 km입니다. 지면 강수율은 정점보다 늦은 49분에 최대(148 mm/h)가 되며, 이때 강수 영역 아래에 하강류가 형성되고 지면에는 처음 대기보다 2.6 K 낮은 냉기가 퍼집니다. 첫 정점 30분 뒤 중심 부근의 상승 속도는 정점의 약 27 %로 약해집니다.', set: {}, btn: '기본 실험 실행' },
    { title: '구름과 강수의 형성', text: '채색 변수를 구름물과 빗물로 차례로 바꾸어 봅니다. 구름물이 일정량(1 g/kg)을 넘으면 빗물로 바뀝니다. 상승 속도가 빗물의 낙하 속도보다 큰 영역에서는 빗물이 위로 운반되며, 지면 강수율은 상승류가 정점을 지난 뒤에 최대가 됩니다.', set: {}, field: 'qr' },
    { title: '냉기 외출류와 새 셀', text: '채색 변수를 밀도 온위 섭동으로 설정합니다. 강수의 증발로 냉각된 공기가 지면을 따라 양쪽으로 퍼지며, 그 선단에서 주변 공기가 들어 올려져 새로운 상승류가 형성될 수 있습니다. 2차원 모델에서는 외출류가 한 방향으로만 퍼지므로 3차원보다 약화가 느리고 새 셀이 형성되기 쉽습니다.', set: {}, field: 'thr' },
    { title: '건조한 하층 (q_v0 = 12 g/kg)', text: '하층의 수증기가 적으면 기포가 상승하여도 응결 고도와 자유 대류 고도에 늦게 도달합니다. 처음 20분 동안은 얕은 구름만 형성되다가 적분 40분에 13.9 m/s의 정점에 이릅니다. 60분 누적 강수는 기본 실험의 약 1/8입니다.', set: { q0: 12 } },
    { title: '습윤한 하층 (q_v0 = 16 g/kg)', text: '하층이 습윤하면 부력이 커서 상승류가 더 빠르게 강화됩니다. 적분 29분에 29.3 m/s의 정점에 이르며, 60분 누적 강수는 기본 실험의 약 1.6배입니다.', set: { q0: 16 } },
  ],
  why: [
    { title: '조건부 불안정과 자유 대류 고도', html: '<p>포화되지 않은 공기덩이는 건조단열감률로, 포화된 공기덩이는 잠열 방출에 의해 그보다 작은 습윤단열감률로 냉각됩니다. 주변 대기의 기온감률이 두 값 사이에 있으면 불포화 공기는 안정하고 포화 공기는 불안정하며, 이를 조건부 불안정이라고 합니다. 들어 올려진 공기덩이가 상승 응결 고도에서 포화된 뒤 주변보다 따뜻해지는 고도(자유 대류 고도)에 도달하면 스스로 상승합니다.</p>' },
    { title: '부력과 수적 부하', html: `${m('<mrow><mi>B</mi><mo>=</mo><mi>g</mi><mfrac><msubsup><mi>θ</mi><mi>ρ</mi><mo>′</mo></msubsup><msub><mover><mi>θ</mi><mo>¯</mo></mover><mi>ρ</mi></msub></mfrac><mo>≈</mo><mi>g</mi><mrow><mo>(</mo><mfrac><msup><mi>θ</mi><mo>′</mo></msup><mover><mi>θ</mi><mo>¯</mo></mover></mfrac><mo>+</mo><mn>0.61</mn><msubsup><mi>q</mi><mi>v</mi><mo>′</mo></msubsup><mo>−</mo><msub><mi>q</mi><mi>c</mi></msub><mo>−</mo><msub><mi>q</mi><mi>r</mi></msub><mo>)</mo></mrow></mrow>')}<p>θ_ρ는 밀도 온위입니다. 응결 잠열은 θ′을 증가시켜 부력을 키우지만, 구름물과 빗물의 무게(q_c, q_r)는 부력을 감소시킵니다. 1 g/kg의 물은 약 0.3 K의 온위 섭동에 해당하는 부력을 상쇄합니다. 부력에 의한 기압 섭동도 연직 가속도를 일부 상쇄하므로, 상승 속도는 부력만으로 계산한 값보다 작습니다.</p>` },
    { title: '강수의 증발과 하강류', html: '<p>빗물이 구름 아래의 불포화 공기로 떨어지면 증발하면서 공기를 냉각시킵니다. 냉각된 공기는 음의 부력을 얻어 하강하며, 빗물의 무게도 하강을 돕습니다. 하강류가 지면에 도달하면 냉기가 수평으로 퍼져 냉기 외출류(돌풍전선)를 이룹니다.</p>' },
    { title: '단일 셀의 소멸', html: '<p>연직 시어가 없으면 강수가 상승류가 있던 자리로 떨어집니다. 강수에 의해 형성된 하강류와 냉기가 상승류 아래로 들어오는 따뜻하고 습윤한 공기를 차단하므로, 셀은 한 시간 안팎에 약해집니다. Byers and Braham (1949)이 관측을 바탕으로 제시한 발달기·성숙기·소멸기의 생애주기에 해당합니다. 연직 시어가 있으면 상승류와 하강류가 분리되어 셀이 오래 유지되거나 새 셀이 조직적으로 형성됩니다.</p>' },
  ],
  trust: '같은 격자, 시간 간격, 사운딩, 기포, 물리 과정으로 계산한 CM1 r22.0(공개 연구용 모델)의 결과와 비교했습니다. q_v0 = 14, 16 g/kg에서는 첫 정점의 상승 속도와 시각, 60분 누적 강수, 구름 꼭대기가 허용 범위 안에서 일치했습니다. q_v0 = 12 g/kg에서는 이 모델의 정점이 CM1보다 18분 이르고 60분 누적 강수가 많았습니다. 이 경우는 대류가 시작되는 시각이 격자 간격에 민감하여, 격자 간격을 250 m로 줄인 시험 계산에서는 두 모델의 정점이 모두 적분 35분, 17.8 m/s였습니다.',
  limits: ['2차원 모델이므로 상승류가 화면에 수직인 방향으로 무한히 긴 띠 모양입니다. 3차원 셀에 비해 상승류 주변의 보상 하강류와 유입의 효과가 다르고, 냉기 외출류가 한 방향으로만 퍼집니다.', '얼음 과정을 포함하지 않는 Kessler 미세물리를 사용합니다. 어는 고도보다 높은 구름에도 액체 물만 존재하며, 결빙과 승화의 잠열, 우박과 싸락눈이 없습니다.', '연직 시어, 지면 마찰, 지면 열 플럭스, 복사를 포함하지 않습니다. 실제 대류셀의 수명과 조직화는 연직 시어에 크게 좌우됩니다.', '격자 간격 500 m보다 작은 난류 혼합은 Smagorinsky 방식으로 단순화합니다. 하층이 건조하여 대류가 약한 경우에는 대류가 시작되는 시각이 격자 간격에 따라 달라집니다.', '초기 기포는 대류를 시작시키기 위해 부여한 것이며, 실제로 대류를 일으키는 지면 가열이나 수렴을 대신합니다.'],
  refs: ['Byers, H. R., and R. R. Braham, 1949: <i>The Thunderstorm</i>. U.S. Government Printing Office, 287 pp.', 'Kessler, E., 1969: On the distribution and continuity of water substance in atmospheric circulations. <i>Meteor. Monogr.</i>, No. 32, Amer. Meteor. Soc., 84 pp.', 'Klemp, J. B., and R. B. Wilhelmson, 1978: The simulation of three-dimensional convective storm dynamics. <i>J. Atmos. Sci.</i>, 35, 1070–1096. <a href="https://doi.org/10.1175/1520-0469(1978)035<1070:TSOTDC>2.0.CO;2">doi</a>', 'Weisman, M. L., and J. B. Klemp, 1982: The dependence of numerically simulated convective storms on vertical wind shear and buoyancy. <i>Mon. Wea. Rev.</i>, 110, 504–520. <a href="https://doi.org/10.1175/1520-0493(1982)110<0504:TDONSC>2.0.CO;2">doi</a>', 'Bryan, G. H., and J. M. Fritsch, 2002: A benchmark simulation for moist nonhydrostatic numerical models. <i>Mon. Wea. Rev.</i>, 130, 2917–2928. <a href="https://doi.org/10.1175/1520-0493(2002)130<2917:ABSFMN>2.0.CO;2">doi</a>'],
  figure: { shape: 'wide', set: {}, t: 3000, field: 'qr', max: 0.008, view: { x: [0, 25], z: [0, 14] }, bar: [5000, '5 km', 5 / 25], text: '상승류가 정점을 지난 뒤 빗물(진한 색)이 지면으로 떨어집니다. 등치선은 밀도 온위 섭동(1 K 간격)이며, 지면 부근의 음의 영역은 강수의 증발로 냉각된 공기입니다.', cap: '하층 수증기 혼합비 14 g/kg, 적분 50분의 빗물 혼합비 연직 단면' },
};
