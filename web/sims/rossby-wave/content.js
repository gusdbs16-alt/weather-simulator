// 로스비파 탭의 설명. 숫자는 명세(docs/specs/02)의 해석해와 이 모델의 실행에서 확인한 것만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
const E = p => p.h ? Math.max(8, 8 * p.h / 1000) : Math.max(5, p.amp);
export default {
  title: '로스비파', time: 'day', globe: true, lead: '중위도 상층 편서풍대에는 지구를 둘러싸는 파동이 나타납니다. 절대와도의 남북 경도와 기본 서풍이 이 파동의 위상 속도를 결정하고, 조건에 따라 파동이 정체하는 과정을 모의합니다.',
  rates: [21600, 43200, 86400, 172800], rate0: 1, vscale: p => 12 + 0.5 * p.U, particles: false,
  pins: p => p.h ? [{ x: 90, z: 45, label: '산' }] : [],
  contour: { key: 'psit', step: p => 1e7 * Math.max(1, Math.round(p.U / 20)), label: '유선' },
  fields: [
    { key: 'v', label: '남북풍 v', unit: 'm/s', group: '바람장', max: E, say: '북반구에서는 유선이 남쪽으로 만곡한 곳(기압골에 해당)의 동쪽에서 남풍이 나타납니다.' },
    { key: 'psi', label: '유선함수 섭동', unit: '10⁶ m²/s', scale: 1e-6, group: '바람장', max: p => 2e6 * E(p), say: '초기 서풍 성분을 제외한 유선함수입니다. 바람은 극대 중심 주위에서 시계 방향, 극소 중심 주위에서 반시계 방향으로 붑니다. 북반구에서는 각각 고기압성, 저기압성 순환이며 남반구에서는 반대입니다.' },
    { key: 'up', label: '동서풍 편차 u′', unit: 'm/s', group: '바람장', max: E, say: '초기 서풍에 대한 편차입니다.' },
    { key: 'zeta', label: '상대와도 섭동 ζ′', unit: '10⁻⁵/s', scale: 1e5, group: '와도', max: p => 1.2e-6 * E(p) * (p.h ? 1.6 : 1), say: '초기 서풍의 상대와도를 제외한 값입니다. 양의 섭동은 북반구에서 저기압성, 남반구에서 고기압성입니다.' },
    { key: 'abs', label: '절대와도 ζ + f', unit: '10⁻⁵/s', scale: 1e5, group: '와도', max: 2e-4, say: '북반구에서 양, 남반구에서 음이며 북쪽으로 갈수록 증가합니다. 비발산이고 지형과 마찰이 없으면 공기덩이의 절대와도가 보존되므로, 북상한 공기덩이의 절대와도는 주변보다 작습니다.' },
    { key: 'beta', label: '기본장 절대와도의 남북 이류', unit: '10⁻¹⁰/s²', scale: 1e10, group: '와도 수지', max: p => 2.4e-11 * E(p) * Math.max(1, p.spin), say: '남풍은 절대와도가 작은 공기를 북쪽으로 이류하여 음의 와도 경향을, 북풍은 양의 와도 경향을 만듭니다. 남반구의 절대와도는 음의 값으로 계산합니다. 이 항은 파동의 위상을 서쪽으로 이동시킵니다.' },
    { key: 'adv', label: '기본 서풍에 의한 상대와도 이류', unit: '10⁻¹⁰/s²', scale: 1e10, group: '와도 수지', max: p => 2.4e-11 * E(p) * Math.max(1, p.spin), say: '기본 서풍이 상대와도 섭동을 동쪽으로 이류하는 항입니다. 단일 파동에서는 기본장 절대와도의 남북 이류와 부호가 반대이며, 서풍이 없으면 0입니다.' },
    { key: 'sum', label: '두 이류항의 합', unit: '10⁻¹⁰/s²', scale: 1e10, group: '와도 수지', max: p => 2.4e-11 * E(p) * Math.max(1, p.spin), say: '단일 파동에서는 이 합이 와도 경향과 같으며, 전 영역에서 0이면 파동이 정체합니다. 지형, 마찰, 확산, 파동 간 비선형 이류는 포함하지 않으므로 산악 실험의 와도 경향과는 일치하지 않습니다.' },
  ],
  charts: [
    { title: '파동의 위상 속도 (동진이 양)', unit: '경도 °/일', lines: [{ key: 'c', label: '모의' }, { key: 'cth', label: '이론', dash: 1 }], empty: '단일 파동 실험에서만 산출합니다' },
    { title: '파동 운동에너지 (단위 질량당 전구 평균)', unit: 'm²/s²', lines: [{ key: 'ke', label: '파동 운동에너지' }] },
    { title: '남북풍 최댓값', unit: 'm/s', lines: [{ key: 'vmax', label: '남북풍 최댓값' }] },
  ],
  lessons: [
    { title: '로스비파의 서진', text: '기본 서풍의 각속도는 경도 15.5°/일이지만, 동서 파수 4의 파동은 9.6°/일로 서진합니다. 공기 입자를 표시하면 공기덩이의 이동과 파동의 위상 전파를 비교할 수 있습니다.', set: {}, btn: '기본 실험 실행' },
    { title: '파장에 따른 위상 속도', text: '동서 파수를 2로 줄입니다. 남북풍의 진폭이 같으면 장파일수록 상대와도 섭동이 작습니다. 반면 기본장 절대와도의 남북 이류는 크기가 비슷하므로 위상이 더 빠르게 이동하여 47°/일로 서진합니다. 실제 대기에서는 발산 효과로 인해 이보다 느립니다.', set: { m: 2 } },
    { title: '정체 로스비파', text: '적도 서풍을 33.2 m/s로 높이면 기본 서풍에 의한 상대와도 이류와 기본장 절대와도의 남북 이류가 상쇄되어 파동이 정체합니다. 컬러바는 두 이류항의 합이며, 전 영역에서 0에 가까우면 정체 상태입니다.', set: { U: 33.2 }, field: 'sum' },
    { title: '지구 자전 효과의 제거', text: '자전 각속도를 0으로 설정합니다. 파동은 14.5°/일로 동진하여 기본 서풍과 비슷한 속도로 이동합니다. 기본 서풍보다 느린 것은 강체 회전하는 서풍의 상대와도가 북쪽으로 갈수록 증가하여 약한 서진 효과를 만들기 때문입니다.', set: { spin: 0 } },
    { title: '산악 강제에 의한 정체파', text: '초기 파동을 제거하고 북위 45°, 경도 90°에 높이 2,000 m의 이상화된 산을 둡니다. 풍하측에 형성된 파동열은 남동쪽으로 굴절하여 적도를 통과합니다. 실제 대기에서는 열대 동풍이 정체 로스비파의 적도 통과를 대체로 제한하지만, 이 모델에는 동풍이 없습니다.', set: { amp: 0, h: 2000 } },
  ],
  why: [
    { title: '절대와도 보존', html: `${m('<mrow><mfrac><mi>D</mi><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>(</mo><mi>ζ</mi><mo>+</mo><mi>f</mi><mo>)</mo><mo>=</mo><mn>0</mn><mo>,</mo><mspace width="1em"/><mi>f</mi><mo>=</mo><mn>2</mn><mi>Ω</mi><mi>sin</mi><mi>φ</mi></mrow>')}<p>비발산이고 지형과 마찰이 없는 흐름에서 성립합니다. ζ는 상대와도, f는 행성와도이며 f는 북쪽으로 갈수록 증가합니다. 따라서 북상하는 공기덩이는 상대와도가 감소하여 시계 방향 회전을, 남하하는 공기덩이는 반시계 방향 회전을 얻습니다.</p>` },
    { title: '위상의 서진 과정', html: '<p>북상한 공기덩이가 시계 방향 회전을 얻으면 그 서쪽에 남풍, 동쪽에 북풍이 유도됩니다. 서쪽의 남풍이 그곳의 공기덩이를 북상시키므로 파동의 마루는 기본 서풍에 대해 서쪽으로 이동합니다. 이는 공기덩이의 서진이 아니라 위상의 전파입니다.</p>' },
    { title: '로스비파의 위상 속도', html: `${m('<mrow><mi>c</mi><mo>=</mo><mi>α</mi><mo>−</mo><mfrac><mrow><mn>2</mn><mo>(</mo><mi>Ω</mi><mo>+</mo><mi>α</mi><mo>)</mo></mrow><mrow><mi>n</mi><mo>(</mo><mi>n</mi><mo>+</mo><mn>1</mn><mo>)</mo></mrow></mfrac></mrow>')}<p>c는 파동의 위상 각속도, α는 기본 서풍의 각속도, n은 동서 파수와 남북 마디 수의 합(총파수)입니다. n이 작은 장파일수록 둘째 항이 커져 기본 서풍에 대한 서진 속도가 증가하며, 둘째 항이 α보다 크면 지표에 대해서도 서진합니다. 비발산이고 지형과 마찰이 없으며, 강체 회전하는 서풍에 총파수가 하나인 파동만 존재할 때의 엄밀해입니다.</p>` },
    { title: '산악 강제와 파동의 공명', html: '<p>북반구에서 서풍이 산을 오르면 공기 기둥이 압축되어 고기압성 와도를 얻고 남쪽으로 편향됩니다. 산을 넘은 흐름은 풍하측에서 남북으로 진동하며 파동열을 형성합니다. 강제원이 고정되어 있으므로 파동도 산에 대해 정체하며, 기본 서풍에서 정체하는 파장에 가까운 성분이 공명하여 크게 나타납니다.</p>' },
  ],
  trust: '강체 회전하는 서풍의 단일 파동은 해석해와 비교했습니다. 여러 파동이 중첩된 흐름의 와도 경향과 낮은 산에 대한 정상해는 독립적으로 작성한 Python 계산과, 높은 산에 대한 시간 적분은 해상도를 두 배로 높인 결과와 비교했습니다.',
  limits: ['발산을 고려하지 않으므로 행성규모 장파의 서진 속도를 과대 모의합니다. 지형에 의한 공기 기둥의 압축 효과만 근사적으로 포함합니다.', '바람의 연직 시어가 없어 경압 불안정을 모의할 수 없습니다. 경압 불안정은 온대저기압 실험에서 다룹니다.', '기본 서풍은 강체 회전 분포입니다. 실제 제트류의 파동 도파관 효과와 열대 동풍이 없습니다.', '지형은 이상화된 원형 산이며 실제 지형과 해안선을 반영하지 않습니다. 산 높이가 유체층 두께의 20 %인 2,000 m에서는 지형 항의 근사 오차도 같은 정도입니다.', '진폭이 큰 파동은 작은 섭동에 대해 불안정할 수 있으나, 이 실험에서는 추가 섭동 없이 적분하므로 파형이 유지됩니다.', '산악 실험에는 흐름을 초기 서풍으로 되돌리는 시간 규모 10일의 선형 마찰과, 작은 규모의 수치 잡음을 억제하는 4차 수치 확산을 적용했습니다.'],
  refs: ['Rossby, C.-G., and collaborators, 1939: Relation between variations in the intensity of the zonal circulation of the atmosphere and the displacements of the semi-permanent centers of action. <i>J. Mar. Res.</i>, 2, 38–55. <a href="https://doi.org/10.1357/002224039806649023">doi</a>', 'Hoskins, B. J., 1973: Stability of the Rossby–Haurwitz wave. <i>Quart. J. Roy. Meteor. Soc.</i>, 99, 723–745. <a href="https://doi.org/10.1002/qj.49709942213">doi</a>', 'Hoskins, B. J., and D. J. Karoly, 1981: The steady linear response of a spherical atmosphere to thermal and orographic forcing. <i>J. Atmos. Sci.</i>, 38, 1179–1196. <a href="https://doi.org/10.1175/1520-0469(1981)038%3C1179:TSLROA%3E2.0.CO;2">doi</a>', 'Williamson, D. L., and coauthors, 1992: A standard test set for numerical approximations to the shallow water equations in spherical geometry. <i>J. Comput. Phys.</i>, 102, 211–224. <a href="https://doi.org/10.1016/S0021-9991(05)80016-6">doi</a>'],
  figure: { shape: 'globe', set: { amp: 0, h: 2000 }, t: 12 * 86400, field: 'v', max: 12, step: 1e7, bar: [1.2742e7, '지구 지름 12,742 km', 1], text: '산악 강제에 의해 풍하측에 형성된 로스비파열입니다. 빨간색은 남풍, 파란색은 북풍이며 실선은 유선입니다.', cap: '높이 2,000 m의 이상화된 산, 적분 12일' },
};
