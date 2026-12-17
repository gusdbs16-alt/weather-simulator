// 온대저기압 탭의 설명. 숫자는 명세(docs/specs/03)의 계산과 이 모델의 실행에서 확인한 것만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
const k = p => p.dU / 25;
export default {
  title: '온대저기압', time: 'day', lead: '남쪽은 따뜻하고 북쪽은 찹니다. 그 사이에 제트가 흐르면, 작은 흔들림 하나가 며칠 만에 일기도를 채우는 저기압과 고기압으로 자랍니다.',
  rates: [10800, 21600, 43200], rate0: 1, vscale: () => 12, arrows: false, particles: false,
  contour: { key: 'z2', step: 20, label: '하층 등고선 (20 m 간격)' },
  fields: [
    { key: 'temp', label: '기온 (고도 5 km, 제트 축 기준)', unit: 'K', group: '상태', max: p => 40 * k(p), say: '빨강은 따뜻하고 파랑은 찬 공기입니다. 저기압 동쪽에서 따뜻한 공기가 북으로, 서쪽에서 찬 공기가 남으로 움직입니다.' },
    { key: 'z2', label: '하층 고도 (약 2.5 km)', unit: 'm', group: '상태', max: 200, say: '평균보다 낮은 곳(파랑)이 저기압, 높은 곳(빨강)이 고기압입니다. 공기는 등고선을 따라 저기압을 반시계 방향으로 돕니다.' },
    { key: 'z1', label: '상층 고도 (약 7.5 km)', unit: 'm', group: '상태', max: p => 400 * k(p), say: '제트의 남북 경사까지 포함한 고도입니다. 파란 쪽이 남으로 파고든 곳이 상층 기압골입니다.' },
    { key: 'v', label: '하층 남북 바람', unit: 'm/s', group: '상태', max: 20, say: '빨강은 남풍, 파랑은 북풍입니다. 남풍이 따뜻한 곳에, 북풍이 찬 곳에 있으면 열이 북으로 옮겨집니다.' },
    { key: 'w', label: '연직 속도 w (고도 5 km)', unit: 'cm/s', scale: 100, group: '왜 자라나', max: p => 0.06 * Math.max(1, k(p)), say: '빨강은 상승, 파랑은 하강입니다. 상승은 저기압의 동쪽에서 강합니다. 실제 대기라면 이곳에 구름과 비가 생깁니다.' },
    { key: 'tadv', label: '온도 이류', unit: 'K/일', scale: 86400, group: '왜 자라나', max: p => 2.5e-4 * k(p), say: '바람이 따뜻한 공기를 실어 오는 곳이 빨강, 찬 공기를 실어 오는 곳이 파랑입니다.' },
    { key: 'zeta1', label: '상층 와도 섭동', unit: '10⁻⁵/s', scale: 1e5, group: '왜 자라나', max: 8e-5, say: '빨강은 저기압성 회전입니다. 빨간 곳이 하층 저기압의 서쪽에 있는지 보세요.' },
    { key: 'zeta2', label: '하층 와도', unit: '10⁻⁵/s', scale: 1e5, group: '왜 자라나', max: 8e-5, say: '빨강은 저기압성, 파랑은 고기압성 회전입니다.' },
  ],
  charts: [
    { title: '저기압과 고기압 중심의 하층 고도', unit: 'm', lines: [{ key: 'lo', label: '저기압 중심' }, { key: 'hi', label: '고기압 중심', dash: 1 }] },
    { title: '저기압이 얻고 잃는 에너지', unit: 'm²/s²/일', lines: [{ key: 'bc', label: '남북 기온차에서 얻음' }, { key: 'fric', label: '지표 마찰로 잃음', dash: 1 }] },
    { title: '가장 강한 상승', unit: 'cm/s', lines: [{ key: 'w', label: '가장 강한 상승' }] },
  ],
  lessons: [
    { title: '흔들림이 저기압으로 자란다', text: '처음에는 하층 고도가 10 m만 다릅니다. 5일쯤이면 저기압 중심이 170 m 넘게 낮아집니다. 저기압이 자라는 동안 따뜻한 공기가 어느 쪽에서 북으로 올라가는지 보세요.', set: {}, btn: '기본 실험 실행' },
    { title: '상승은 어디서 일어나나', text: '색을 연직 속도로 바꿉니다. 상승은 저기압 한가운데가 아니라 동쪽에 치우쳐 있습니다. 따뜻한 공기가 북으로 가며 떠오르는 곳입니다.', set: {}, field: 'w' },
    { title: '남북 기온차를 줄인다', text: '제트의 상하 바람 차를 25에서 15 m/s로 줄입니다. 남북 기온차도 같은 비율로 줄어듭니다. 8일이 지나도 저기압이 얕습니다. 겨울에 온대저기압이 강한 까닭입니다.', set: { dU: 15 } },
    { title: '짧은 파동은 자라지 못한다', text: '처음 흔들림의 파장을 2,000 km로 줄입니다. 이 파동은 자라지 못하고 약해집니다. 닷새쯤 뒤에는 처음에 거의 보이지 않던 3,000 km 파동이 대신 커집니다. 저기압의 크기는 대기가 고릅니다.', set: { m: 6 } },
    { title: '대기를 더 안정하게 한다', text: 'N을 0.010에서 0.016으로 올립니다. 공기가 위아래로 움직이기 어려워져 훨씬 느리게 자랍니다.', set: { N: 0.016 } },
  ],
  why: [
    { title: '기온차가 제트를 만든다', html: `${m('<mrow><msub><mi>f</mi><mn>0</mn></msub><mfrac><mrow><mi>∂</mi><mi>u</mi></mrow><mrow><mi>∂</mi><mi>z</mi></mrow></mfrac><mo>=</mo><mo>−</mo><mfrac><mi>g</mi><msub><mi>θ</mi><mn>0</mn></msub></mfrac><mfrac><mrow><mi>∂</mi><mi>θ</mi></mrow><mrow><mi>∂</mi><mi>y</mi></mrow></mfrac></mrow>')}<p>온도풍 관계입니다. 북쪽이 찰수록 위로 갈수록 서풍이 강해집니다. 기본 실험의 상하 바람 차 25 m/s는 남북 기온차 약 39 K에 해당합니다.</p>` },
    { title: '위아래 파동이 서로를 키운다', html: '<p>상층 기압골이 하층 저기압의 서쪽에 있으면, 상층의 흐름은 하층 저기압을, 하층의 흐름은 상층 기압골을 더 세게 만듭니다. 이 기울기가 유지되는 동안 둘은 함께 자랍니다. 기본 실험의 파동은 이론으로 푼 기울기가 파장의 약 1/4(83°)입니다.</p>' },
    { title: '에너지는 기온차에서 온다', html: '<p>따뜻한 공기가 북으로 가며 떠오르고 찬 공기가 남으로 가며 가라앉으면 대기 전체의 무게중심이 내려갑니다. 이때 풀려난 위치에너지가 바람이 됩니다. 가운데 그래프의 파란 선이 그 양입니다.</p>' },
    { title: '크기를 정하는 길이', html: `${m('<mrow><msub><mi>L</mi><mi>d</mi></msub><mo>=</mo><mfrac><mrow><mi>N</mi><mi>H</mi></mrow><msub><mi>f</mi><mn>0</mn></msub></mfrac></mrow>')}<p>로스비 변형반경입니다. 기본값에서 약 970 km입니다. 제트가 남북으로 끝없이 넓고 마찰이 없으면 2,150 km보다 짧은 파동은 위아래가 서로를 붙잡지 못해 자라지 않습니다. 지표 마찰이 있으면 이 경계가 흐려져 짧은 파동도 아주 천천히 자랍니다.</p>` },
  ],
  trust: '작은 흔들림이 자라는 속도와 움직이는 속도는 이론으로 정확히 구할 수 있습니다. 이 값을 따로 짠 Python 계산으로 구해 화면의 모델과 비교했습니다. 발달한 뒤의 흐름은 에너지 수지와 순간 변화율로 확인했습니다.',
  limits: ['준지균 근사를 씁니다. 저기압이 강해져 상대와도가 코리올리 인자보다 커지면 이 근사가 맞지 않으므로 계산을 멈춥니다. 실제처럼 좁고 날카로운 한랭전선과 온난전선은 나타나지 않습니다.', '저기압과 고기압이 거의 같은 세기와 크기로 자랍니다. 실제 저기압은 더 좁고 강합니다.', '공기를 두 층으로만 나눴고, 밀도가 높이에 따라 줄지 않으며, 10 km에 단단한 천장이 있습니다.', '수증기가 없습니다. 실제 저기압은 구름이 생길 때 나오는 열로 더 빨리 발달합니다.', '지도의 동쪽 끝과 서쪽 끝, 북쪽 끝과 남쪽 끝이 이어져 있습니다. 같은 모양이 반복되는 것은 이 때문입니다. 남북 8,000 km는 평평한 지구로 보기에 너무 넓어 제트 가까이만 믿을 수 있습니다.', '고도는 평균과의 차이이며 바다와 육지, 산이 없습니다.'],
  refs: ['Charney, J. G., 1947: The dynamics of long waves in a baroclinic westerly current. <i>J. Meteor.</i>, 4, 136–162. <a href="https://doi.org/10.1175/1520-0469(1947)004%3C0136:TDOLWI%3E2.0.CO;2">doi</a>', 'Eady, E. T., 1949: Long waves and cyclone waves. <i>Tellus</i>, 1, 33–52. <a href="https://doi.org/10.1111/j.2153-3490.1949.tb01265.x">doi</a>', 'Phillips, N. A., 1954: Energy transformations and meridional circulations associated with simple baroclinic waves in a two-level, quasi-geostrophic model. <i>Tellus</i>, 6, 273–286. <a href="https://doi.org/10.1111/j.2153-3490.1954.tb01123.x">doi</a>', 'Vallis, G. K., 2017: <i>Atmospheric and Oceanic Fluid Dynamics</i>, 2nd ed. Cambridge University Press. <a href="https://doi.org/10.1017/9781107588417">doi</a>'],
  figure: { shape: 'trio', set: {}, t: 5.25 * 86400, step: 30, view: { x: [0, 8], z: [1.6, 6.4] }, fields: [['temp', 90, '기온(붉을수록 따뜻함)'], ['w', 0.09, '상승(빨강)과 하강(파랑)'], ['zeta1', 1.8e-4, '상층의 회전(빨강이 저기압성)']], bar: [2e6, '2,000 km', 0.25], text: '같은 순간을 세 가지로 본 일기도입니다. 선은 모두 하층 등고선입니다. 따뜻한 공기는 저기압의 동쪽에서 북으로 올라가며 떠오르고, 상층의 회전은 저기압의 서쪽에 있습니다.', cap: '처음 흔들림에서 5.25일 뒤' },
  movie: { from: 3.25, to: 5.25, every: 0.25, fields: ['z2', 'temp'], contour: 'z2', color: 'temp', max: 110, step: 20, z: [1.5, 6.5] },
};
