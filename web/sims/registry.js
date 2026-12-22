// 규모와 현상 목록. 규모 경계는 Orlanski (1975, doi:10.1175/1520-0477-56.5.527)를 따른다. 길이 단위 m.
export const SCALES = [
  { id: 'planetary', title: '행성규모', range: '10,000 km 이상', lo: 1e7, hi: 4e7, about: '전 지구 규모의 파동과 순환. 정상파, 초장파, 대기 조석' },
  { id: 'synoptic', title: '종관규모', range: '2,000~10,000 km', lo: 2e6, hi: 1e7, about: '중위도의 이동성 고기압과 저기압, 경압 파동' },
  { id: 'meso', title: '중규모', range: '2~2,000 km', lo: 2e3, hi: 2e6, about: '전선, 태풍, 스콜선, 뇌우와 뇌우에 동반되는 토네이도' },
  { id: 'micro', title: '미규모', range: '2 km 이하', lo: 20, hi: 2e3, about: '먼지회오리, 열기포, 난류' },
];
// ready가 false인 현상은 이름만 보이고 열리지 않는다. lo·hi는 그 현상의 크기다.
// parent: 크기는 한 칸 아래지만 그것을 만드는 현상의 규모에 둔다 (토네이도: 200 m~2 km, 중규모 뇌우에서 생긴다. 전선: 폭 100 km 안팎, 종관규모 변형장에서 생긴다. 베타 표류: 태풍 규모의 소용돌이가 행성 와도 경도로 움직인다).
export const SIMS = [
  { id: 'rossby-wave', scale: 'planetary', title: '로스비파', en: 'Rossby Waves', lo: 1e7, hi: 4e7, about: '절대와도의 남북 경도에 의해 전파하는 행성규모 파동', ready: true },
  { id: 'equatorial-heating', scale: 'planetary', title: '적도 가열에 대한 대기 반응', en: 'Gill Response to Equatorial Heating', lo: 1e7, hi: 4e7, about: '적도의 고정된 가열이 켈빈파와 로스비파를 통해 만드는 정상 순환', ready: true },
  { id: 'qbo', scale: 'planetary', title: '준2년 진동', en: 'Quasi-Biennial Oscillation', lo: 1e7, hi: 4e7, about: '적도 성층권의 동서풍이 약 2년 주기로 바뀌며 시어층이 내려오는 현상', ready: true },
  { id: 'enso', scale: 'planetary', title: '엘니뇨·라니냐', en: 'El Niño and La Niña', lo: 1e7, hi: 2e7, about: '적도 태평양의 해양과 대기가 결합하여 나타나는 경년 변동', ready: true },
  { id: 'cyclone', scale: 'synoptic', title: '온대저기압', en: 'Extratropical Cyclone', lo: 2e6, hi: 1e7, about: '경압 불안정에 의해 발달하는 중위도 저기압', ready: true },
  { id: 'geostrophic-adjustment', scale: 'synoptic', title: '지균 조절', en: 'Geostrophic Adjustment', lo: 2e6, hi: 5e6, about: '기압과 바람의 불균형이 관성중력파를 내보내며 지균 균형으로 조절되는 과정', ready: true },
  { id: 'frontogenesis', scale: 'synoptic', parent: true, title: '전선 형성', en: 'Frontogenesis', lo: 1e5, hi: 2e6, about: '종관규모 변형장이 수평 온도 경도를 강화하여 전선을 만드는 과정', ready: true },
  { id: 'beta-drift', scale: 'synoptic', parent: true, title: '태풍의 베타 표류', en: 'Beta Drift', lo: 1e6, hi: 3e6, about: '행성 와도의 남북 경도에 의해 소용돌이가 북서쪽으로 이동하는 현상', ready: true },
  { id: 'typhoon', scale: 'meso', title: '태풍', en: 'Typhoon', lo: 2e5, hi: 2e6, about: '해면의 열과 수증기 공급으로 유지되는 열대저기압', ready: true },
  { id: 'supercell', scale: 'meso', title: '슈퍼셀', en: 'Supercell', lo: 1e4, hi: 5e4, about: '연직 시어 환경에서 회전하는 상승류를 지닌 뇌우', ready: true },
  { id: 'squall-line', scale: 'meso', title: '스콜선과 시어', en: 'Squall Line', lo: 2e4, hi: 2e5, about: '선형으로 조직화된 대류계와 하층 시어', ready: true },
  { id: 'mountain-wave', scale: 'meso', title: '산악파와 강풍', en: 'Mountain Waves', lo: 2e4, hi: 2e5, about: '산악에 의한 중력파와 풍하측 강풍', ready: true },
  { id: 'sea-breeze', scale: 'meso', title: '해륙풍', en: 'Sea Breeze', lo: 2e4, hi: 2e5, about: '해륙 온도 차에 의한 국지 순환', ready: true },
  { id: 'gust-front', scale: 'meso', title: '돌풍전선', en: 'Gust Front', lo: 2e3, hi: 2e4, about: '뇌우의 하강류에서 유출된 한기의 선단', ready: true },
  { id: 'convective-cell', scale: 'meso', title: '대류셀 생애주기', en: 'Convective Cell', lo: 2e3, hi: 2e4, about: '단일 대류셀의 발달, 성숙, 소멸 과정', ready: true },
  { id: 'tornado', scale: 'meso', parent: true, title: '토네이도 형성', en: 'Tornadogenesis', lo: 200, hi: 2e3, about: '상승류 하부로 수렴하는 회전류의 강화 과정', ready: true },
  { id: 'thermal', scale: 'micro', title: '열기포', en: 'Thermals', lo: 100, hi: 2e3, about: '가열된 공기덩이의 상승과 주변 공기의 유입', ready: true },
  { id: 'building-wind', scale: 'micro', title: '빌딩풍', en: 'Building Wind', lo: 20, hi: 500, about: '건물이 경계층의 바람을 막아 지면 부근에 생기는 강풍과 약풍', ready: false },
  { id: 'turbulence', scale: 'micro', title: '난류', en: 'Turbulence', lo: 20, hi: 200, about: '큰 소용돌이에서 작은 소용돌이로 전달되는 운동에너지', ready: true },
];
/** 큰 제목: 한글 이름 (영어 이름) */
export const heading = s => `${s.title} <span class="en" lang="en">(${s.en})</span>`;
export const loadModel = id => import(`./${id}/model.js`).then(m => m.default);
export const loadContent = id => import(`./${id}/content.js`).then(m => m.default);
