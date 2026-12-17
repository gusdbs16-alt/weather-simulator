// 로스비파 탭의 설명. 숫자는 명세(docs/specs/02)의 해석해와 이 모델의 실행에서 확인한 것만 쓴다.
const m = s => `<div class="eq"><math display="block">${s}</math></div>`;
const E = p => p.h ? Math.max(8, 8 * p.h / 1000) : Math.max(5, p.amp);
export default {
  title: '로스비파', time: 'day', globe: true, lead: '중위도 상공의 바람은 곧게 불지 않고 지구를 한 바퀴 도는 큰 물결을 이룹니다. 이 물결은 왜 바람보다 느리게 움직이고, 때로는 제자리에 서 있을까요?',
  rates: [21600, 43200, 86400, 172800], rate0: 1, vscale: p => 12 + 0.5 * p.U, particles: false,
  pins: p => p.h ? [{ x: 90, z: 45, label: '산' }] : [],
  contour: { key: 'psit', step: p => 1e7 * Math.max(1, Math.round(p.U / 20)), label: '유선 (바람은 이 선을 따라 분다)' },
  fields: [
    { key: 'v', label: '남북 바람 v', unit: 'm/s', group: '흐름', max: E, say: '빨강은 북쪽으로, 파랑은 남쪽으로 부는 바람입니다. 북반구에서는 기압골의 동쪽이 빨갛습니다.' },
    { key: 'psi', label: '유선함수 섭동', unit: '10⁶ m²/s', scale: 1e-6, group: '흐름', max: p => 2e6 * E(p), say: '서풍 성분을 뺀 흐름입니다. 북반구에서 빨강은 고기압성, 파랑은 저기압성 회전이고 남반구에서는 반대입니다.' },
    { key: 'up', label: '서풍의 변화 u′', unit: 'm/s', group: '흐름', max: E, say: '처음 서풍보다 강해진 곳이 빨강, 약해진 곳이 파랑입니다.' },
    { key: 'zeta', label: '상대와도 섭동 ζ′', unit: '10⁻⁵/s', scale: 1e5, group: '회전', max: p => 1.2e-6 * E(p) * (p.h ? 1.6 : 1), say: '빨강은 반시계 방향, 파랑은 시계 방향 회전입니다. 북반구에서는 빨강이 저기압성입니다.' },
    { key: 'abs', label: '절대와도 ζ + f', unit: '10⁻⁵/s', scale: 1e5, group: '회전', max: 2e-4, say: '마찰과 산이 없으면 공기는 이 값을 그대로 지닌 채 움직입니다. 북으로 간 공기는 주변보다 값이 작습니다.' },
    { key: 'beta', label: '남북 이동이 만드는 와도 변화', unit: '10⁻¹⁰/s²', scale: 1e10, group: '왜 움직이나', max: p => 2.4e-11 * E(p) * Math.max(1, p.spin), say: '남쪽의 작은 절대와도가 북으로 실려 오면 파랑, 북쪽의 큰 절대와도가 남으로 실려 오면 빨강입니다. 파동을 서쪽으로 옮깁니다.' },
    { key: 'adv', label: '서풍이 실어 나르는 와도 변화', unit: '10⁻¹⁰/s²', scale: 1e10, group: '왜 움직이나', max: p => 2.4e-11 * E(p) * Math.max(1, p.spin), say: '서풍이 파동을 동쪽으로 밀 때 생기는 변화입니다. 앞 항목과 색이 거의 반대입니다.' },
    { key: 'sum', label: '두 효과의 합', unit: '10⁻¹⁰/s²', scale: 1e10, group: '왜 움직이나', max: p => 2.4e-11 * E(p) * Math.max(1, p.spin), say: '남은 쪽이 파동의 방향을 정합니다. 합이 모두 0이면 파동은 제자리에 섭니다. (산과 마찰의 몫은 넣지 않았습니다.)' },
  ],
  charts: [
    { title: '파동이 움직이는 속도 (동쪽이 +)', unit: '경도 °/일', lines: [{ key: 'c', label: '계산' }, { key: 'cth', label: '이론', dash: 1 }], empty: '파동 하나만 있을 때 잽니다' },
    { title: '파동의 운동에너지', unit: 'm²/s²', lines: [{ key: 'ke', label: '파동의 운동에너지' }] },
    { title: '남북 바람의 최댓값', unit: 'm/s', lines: [{ key: 'vmax', label: '남북 바람의 최댓값' }] },
  ],
  lessons: [
    { title: '서풍을 거슬러 가는 파동', text: '서풍은 하루에 경도 15.5°씩 동쪽으로 공기를 나릅니다. 그런데 파수 4인 이 파동은 하루 9.6°씩 서쪽으로 갑니다. 공기 입자를 켜고 파동과 공기가 다르게 움직이는 것을 보세요.', set: {}, btn: '기본 실험 실행' },
    { title: '긴 파동은 더 빨리 서진한다', text: '파수를 2로 줄입니다. 파장이 길수록 남북 이동의 효과가 커져 하루 47°나 서쪽으로 갑니다. 실제 대기에서는 공기의 발산 때문에 이보다 훨씬 느립니다.', set: { m: 2 } },
    { title: '파동을 세워 본다', text: '적도의 서풍을 33.2 m/s로 올리면 동쪽으로 미는 힘과 서쪽으로 가려는 성질이 비깁니다. 색을 "두 효과의 합"으로 두었습니다. 화면이 온통 하얗다면 파동이 멈춘 것입니다.', set: { U: 33.2 }, field: 'sum' },
    { title: '지구가 돌지 않는다면', text: '자전 속도를 0으로 둡니다. 파동은 이제 하루 14.5°씩 동쪽으로, 거의 서풍과 함께 흘러갑니다. 조금 느린 까닭은 서풍 자체도 회전을 품고 있기 때문입니다.', set: { spin: 0 } },
    { title: '산 하나가 물결을 만든다', text: '처음 파동을 없애고 서풍 앞에 높이 2,000 m의 둥근 산을 놓습니다(북위 45°, 경도 90°). 산의 동쪽에 생긴 물결이 남동쪽으로 휘어 적도를 넘어갑니다. 지구본을 돌려 길을 따라가 보세요.', set: { amp: 0, h: 2000 } },
  ],
  why: [
    { title: '공기는 절대와도를 지닌다', html: `${m('<mrow><mfrac><mi>D</mi><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>(</mo><mi>ζ</mi><mo>+</mo><mi>f</mi><mo>)</mo><mo>=</mo><mn>0</mn><mo>,</mo><mspace width="1em"/><mi>f</mi><mo>=</mo><mn>2</mn><mi>Ω</mi><mi>sin</mi><mi>φ</mi></mrow>')}<p>ζ는 바람의 회전, f는 지구 자전이 주는 회전입니다. f는 북쪽으로 갈수록 커집니다. 북으로 밀려간 공기는 f가 커진 만큼 ζ가 줄어 시계 방향으로 돌고, 남으로 밀려간 공기는 반시계 방향으로 돕니다.</p>` },
    { title: '그 회전이 파동을 서쪽으로 옮긴다', html: '<p>북으로 밀려간 공기가 시계 방향으로 돌면 그 서쪽에서는 남풍이 붑니다. 남풍은 서쪽에 있던 공기를 북으로 밀어 올리고, 물결의 마루는 서쪽으로 옮겨 갑니다. 공기가 서쪽으로 가는 것이 아니라 물결의 모양이 갑니다.</p>' },
    { title: '서풍과 겨룬 결과가 속도다', html: `${m('<mrow><mi>c</mi><mo>=</mo><mi>α</mi><mo>−</mo><mfrac><mrow><mn>2</mn><mo>(</mo><mi>Ω</mi><mo>+</mo><mi>α</mi><mo>)</mo></mrow><mrow><mi>n</mi><mo>(</mo><mi>n</mi><mo>+</mo><mn>1</mn><mo>)</mo></mrow></mfrac></mrow>')}<p>α는 서풍이 지구를 도는 각속도이고 n은 동서 파수와 남북 마디 수의 합입니다. n이 작을수록, 곧 파장이 길수록 둘째 항이 커져 서쪽으로 빨리 갑니다. 이 식은 바람이 강체처럼 도는 경우의 정확한 해입니다.</p>` },
    { title: '산은 왜 물결을 만드나', html: '<p>서풍이 산에 오르면 공기 기둥이 납작해지며 시계 방향 회전을 얻어 남쪽으로 휩니다. 산을 내려온 공기는 북쪽과 남쪽을 오가며 물결을 잇습니다. 서풍과 비겨 제자리에 설 수 있는 크기의 파동만 남으므로 물결은 산에 붙어 있는 것처럼 보입니다.</p>' },
  ],
  trust: '단순한 서풍 위의 파동은 손으로 푼 정확한 답이 있습니다. 화면의 기본 실험을 그 답과 비교했고, 여러 파동이 섞이거나 산이 있는 경우는 따로 짠 Python 계산과 비교했습니다.',
  limits: ['기압이 바뀌며 공기가 모이고 흩어지는 과정(발산)이 없습니다. 그래서 지구만큼 긴 파동이 실제보다 훨씬 빨리 서쪽으로 갑니다.', '바람이 높이에 따라 변하지 않습니다. 저기압이 스스로 자라는 과정은 온대저기압 실험에서 다룹니다.', '서풍은 지구 전체가 한 덩어리로 도는 모양입니다. 실제 제트처럼 좁지 않아 파동을 가두지 못하고, 열대 동풍도 없습니다.', '산은 가상의 둥근 산입니다. 실제 지형이나 해안선이 아닙니다. 산 높이가 공기층의 20 %인 2,000 m에서는 식의 오차도 그 정도입니다.', '진폭이 큰 파동은 작은 요란만 있어도 깨질 수 있지만, 이 실험은 요란 없이 시작해 모양이 유지됩니다.', '산이 있는 실험에는 10일 크기의 단순한 마찰을 넣었습니다.'],
  refs: ['Rossby, C.-G., and collaborators, 1939: Relation between variations in the intensity of the zonal circulation of the atmosphere and the displacements of the semi-permanent centers of action. <i>J. Mar. Res.</i>, 2, 38–55. <a href="https://doi.org/10.1357/002224039806649023">doi</a>', 'Hoskins, B. J., 1973: Stability of the Rossby–Haurwitz wave. <i>Quart. J. Roy. Meteor. Soc.</i>, 99, 723–745. <a href="https://doi.org/10.1002/qj.49709942213">doi</a>', 'Hoskins, B. J., and D. J. Karoly, 1981: The steady linear response of a spherical atmosphere to thermal and orographic forcing. <i>J. Atmos. Sci.</i>, 38, 1179–1196. <a href="https://doi.org/10.1175/1520-0469(1981)038%3C1179:TSLROA%3E2.0.CO;2">doi</a>', 'Williamson, D. L., and coauthors, 1992: A standard test set for numerical approximations to the shallow water equations in spherical geometry. <i>J. Comput. Phys.</i>, 102, 211–224. <a href="https://doi.org/10.1016/S0021-9991(05)80016-6">doi</a>'],
  figure: { shape: 'globe', set: { amp: 0, h: 2000 }, t: 12 * 86400, field: 'v', max: 12, step: 1e7, bar: [1.2742e7, '지구 지름 12,742 km', 1], text: '산을 넘은 서풍이 동쪽에 물결을 남깁니다. 빨강은 북쪽으로, 파랑은 남쪽으로 부는 바람이고 선은 공기가 흐르는 길입니다.', cap: '높이 2,000 m의 가상의 산, 12일 뒤' },
};
