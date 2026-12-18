// 난류 탭의 설명. 숫자는 명세(docs/specs/08)와 이 모델의 실행에서 확인한 것만 쓴다
import { L0 } from './physics.js';
const m = s => `<div class="eq"><math display="block">${s}</math></div>`, side = `한 변 ${(2 * Math.PI * L0).toFixed(0)} m의 주기 상자`;
export default {
  title: '난류', worker: true, particles: null, arrowLabel: '수평 바람 벡터',
  lead: '큰 소용돌이가 늘어나고 꼬이면서 작은 소용돌이로 바뀌고, 운동에너지가 점성에 의해 소산되는 과정을 밀도가 일정한 비압축성 유체의 3차원 나비에–스토크스 방정식으로 모의합니다. 계산은 방문자의 그래픽카드에서 수행됩니다.',
  rates: [5, 10, 20, 40], rate0: 2, vscale: () => 0.5,
  volume: { max: 0.3, side: `${side}, 끌어서 회전`, cap: '와도 크기 |ω|의 3차원 분포 (0.3 s⁻¹ 이상은 같은 색)' },
  figcap: `높이 z = ${(Math.PI / 4 * L0).toFixed(1)} m의 수평 단면`,
  fields: [
    { key: 'om', label: '와도 크기 |ω|', unit: '1/s', kind: 'seq', group: '와도', max: 0.1, say: '색이 진할수록 회전이 강한 곳입니다. 소용돌이가 늘어나면서 와도가 큰 영역이 얇은 판 모양으로 모입니다.' },
    { key: 'oz', label: '연직 와도 ζ', unit: '1/s', group: '와도', max: 0.07, say: '양(빨간색)은 위에서 볼 때 반시계 방향, 음(파란색)은 시계 방향 회전입니다.' },
    { key: 'w', label: '연직 속도 w', unit: 'm/s', group: '바람', max: 0.5, say: '양(빨간색)은 상승, 음(파란색)은 하강 운동입니다. 처음에는 연직 운동이 없으며, 소용돌이의 회전 세기가 높이에 따라 달라 생기는 연직 기압경도(섭동 기압)에 의해 생겨납니다.' },
    { key: 'u', label: '동서 바람 u', unit: 'm/s', group: '바람', max: 0.8, say: '양(빨간색)은 x가 증가하는 방향, 음(파란색)은 감소하는 방향의 바람입니다.' },
  ],
  charts: [
    { title: '상자 평균 운동에너지', unit: 'm²/s²', lines: [{ key: 'E', label: 'E = ⟨|u|²⟩/2' }] },
    { title: '소산율', unit: '10⁻⁴ m²/s³', lines: [{ key: 'eps', label: 'ε = ν⟨|ω|²⟩' }] },
    { title: '해상도 k_max·η (1 미만이면 부족)', unit: '무차원', zero: true, lines: [{ key: 'ke', label: 'k_max·η' }] },
  ],
  spectrum: { title: '파수 껍질별 운동에너지 E(k), 합은 E', unit: 'm²/s²', k: [1, 21], decades: [-8, 0], ticks: [1, 2, 5, 10, 20], xlabel: `파수 k (파장 ${(2 * Math.PI * L0).toFixed(0)} m / k)` },
  lessons: [
    { title: '기준 실험: 테일러–그린 소용돌이의 붕괴 (Re = 200)', text: '상자 안에 서로 반대 방향으로 도는 규칙적인 소용돌이 8개를 두고 시작합니다. 소용돌이가 서로를 늘이면서 와도가 큰 얇은 판이 생기고, 엔스트로피(와도 제곱 평균의 절반)가 처음의 약 3.4배로 증가합니다. 소산율은 약 2분(119초)에 최대에 이르며, 5분 뒤에는 운동에너지가 처음의 약 14 %로 감소합니다.', set: {}, btn: '기준 실험 실행' },
    { title: '에너지 스펙트럼의 변화', text: '처음에는 운동에너지가 파수 2 부근의 한 껍질에만 있습니다. 비선형항이 파수가 큰 성분을 차례로 만들면서 스펙트럼이 높은 파수 쪽으로 넓어집니다. 레이놀즈수가 낮아 관성 소구간이 없으므로 기울기 −5/3의 직선 구간은 나타나지 않습니다.', set: {} },
    { title: '점성이 큰 흐름 (Re = 50)', text: '레이놀즈수를 50으로 낮춥니다. 소용돌이가 잘게 나뉘기 전에 점성이 운동에너지를 소산하므로 엔스트로피는 거의 증가하지 않습니다(최대 약 1.04배). 소산율은 약 54초에 최대가 되고 5분 뒤의 운동에너지는 처음의 약 4 %입니다.', set: { Re: 50 }, field: 'om' },
  ],
  why: [
    { title: '와도 방정식과 와도 신장', html: `${m('<mrow><mfrac><mrow><mi>D</mi><mi mathvariant="bold">ω</mi></mrow><mrow><mi>D</mi><mi>t</mi></mrow></mfrac><mo>=</mo><mo>(</mo><mi mathvariant="bold">ω</mi><mo>·</mo><mo>∇</mo><mo>)</mo><mi mathvariant="bold">u</mi><mo>+</mo><mi>ν</mi><msup><mo>∇</mo><mn>2</mn></msup><mi mathvariant="bold">ω</mi></mrow>')}<p>우변 첫째 항은 소용돌이가 회전축 방향으로 늘어날 때 와도가 커지는 효과(와도 신장)와 회전축이 기울어지는 효과입니다. 밀도가 일정하고 외력이 없는 2차원 주기 흐름에서는 이 항이 0이므로 엔스트로피가 증가할 수 없습니다. 밀도가 변하면 경압 생성항이 더해지므로 이 결론은 성립하지 않습니다. 3차원에서는 와도 신장이 작은 규모의 강한 소용돌이를 만듭니다.</p>` },
    { title: '운동에너지 수지', html: `${m('<mrow><mfrac><mrow><mi>d</mi><mi>E</mi></mrow><mrow><mi>d</mi><mi>t</mi></mrow></mfrac><mo>=</mo><mo>−</mo><mi>ε</mi><mo>=</mo><mo>−</mo><mi>ν</mi><mo>⟨</mo><msup><mrow><mo>|</mo><mi mathvariant="bold">ω</mi><mo>|</mo></mrow><mn>2</mn></msup><mo>⟩</mo></mrow>')}<p>밀도와 점성계수가 일정한 비압축성 유체가 외력이 없는 주기 상자에 있으면, 비선형항은 운동에너지를 다른 규모로 옮길 뿐 총량을 바꾸지 않습니다. 운동에너지는 점성에 의해서만 감소하며, 감소율은 와도 제곱의 평균에 비례합니다. 와도 신장으로 엔스트로피가 증가하면 소산율도 증가합니다.</p>` },
    { title: '콜모고로프 길이', html: `${m('<mrow><mi>η</mi><mo>=</mo><msup><mrow><mo>(</mo><mfrac><msup><mi>ν</mi><mn>3</mn></msup><mi>ε</mi></mfrac><mo>)</mo></mrow><mrow><mn>1</mn><mo>/</mo><mn>4</mn></mrow></msup></mrow>')}<p>점성이 운동을 지배하게 되는 가장 작은 규모를 나타내는 길이 척도입니다. 계산 격자가 이 규모를 표현하는지는 절단 파수와의 곱 k_max·η로 판단하며, 이 탭은 1을 최소 기준으로 씁니다. 여기서 k_max = 21은 상자 한 변에 들어가는 파장의 수(무차원)이고 η는 L₀로 나눈 값입니다. 기준 실험에서 이 값의 최솟값은 약 1.2입니다. 레이놀즈수가 클수록 η가 작아지므로 더 많은 격자가 필요합니다.</p>` },
    { title: '레이놀즈수', html: `${m('<mrow><mi>Re</mi><mo>=</mo><mfrac><mrow><msub><mi>V</mi><mn>0</mn></msub><msub><mi>L</mi><mn>0</mn></msub></mrow><mi>ν</mi></mfrac></mrow>')}<p>관성력과 점성력의 비입니다. 이 실험의 무차원 해는 Re만으로 정해지며, 화면에는 L₀ = 20 m, V₀ = 1 m/s로 환산하여 표시합니다. 같은 Re에서 L₀와 V₀를 바꾸면 무차원 해는 같으며, 길이(L₀), 시간(L₀/V₀), 속도(V₀), 와도(V₀/L₀), 운동에너지(V₀²), 소산율(V₀³/L₀)의 환산 계수와 동점성계수만 바뀝니다.</p>` },
    { title: '대기의 레이놀즈수와 직접 수치 모의의 한계', html: `${m('<mrow><mi>N</mi><mo>∝</mo><msup><mi>Re</mi><mrow><mn>3</mn><mo>/</mo><mn>4</mn></mrow></msup></mrow>')}<p>대기경계층의 레이놀즈수는 풍속 5 m/s, 길이 1 km, 공기의 동점성계수 1.5×10⁻⁵ m²/s로 계산하면 약 3×10⁸이며, 관 흐름이 난류로 천이하는 레이놀즈수(약 2,300)보다도 매우 큽니다. 이 실험은 가장 작은 소용돌이까지 격자로 계산하는 직접 수치 모의(DNS)이며, 한 방향에 필요한 격자 수 N은 대략 Re<sup>3/4</sup>에 비례합니다. 64³ 격자의 상한은 Re = 200이고, Re = 2,000에는 약 512³ 격자와 10 GB 이상의 메모리가 필요합니다.</p><p>대기의 난류를 3차원으로 모의하는 대기경계층 연구에서는 주로 대와류 모의(LES)를 사용합니다. LES는 격자보다 큰 소용돌이만 계산하고, 격자보다 작은 난류의 효과는 아격자 모형으로 근사합니다. 따라서 LES에서 격자 규모 부근의 결과는 지배방정식의 해가 아니라 아격자 모형의 결과이며, 모형과 격자 간격에 따라 달라질 수 있습니다.</p>` },
  ],
  trust: '같은 WGSL 코드를 서버에서 실행해 정확해(ABC 흐름), 에너지 수지, 대칭성, 그리고 배정밀도로 계산하는 독립 코드(64³, 128³)와 비교했습니다. 문헌에 보고된 수치 결과와는 비교하지 않았습니다.',
  limits: ['레이놀즈수가 50~200으로 대기 난류(10⁸ 정도)보다 매우 작습니다. 64³ 격자로 가장 작은 소용돌이까지 직접 계산할 수 있는 상한이 200입니다. 이를 위해 동점성계수를 0.1 m²/s 이상으로 두었으며, 이는 실제 공기의 분자 점성(약 1.5×10⁻⁵ m²/s)보다 훨씬 큽니다. 관성 소구간(k^(−5/3))은 나타나지 않으며, 에너지를 가진 규모와 소산이 일어나는 규모가 뚜렷이 분리되지 않습니다. 완전히 발달한 난류보다 그 이전 단계에 가깝습니다.', '외력이 없는 감쇠 난류입니다. 대기경계층 난류를 유지하는 시어와 부력에 의한 생성, 성층, 지구 자전, 지면을 포함하지 않습니다.', '주기 경계조건을 갖는 상자이므로 상자 밖과의 교환이 없습니다. 초기장은 규칙적인 테일러–그린 소용돌이 하나로 고정했습니다.', '그래픽카드에서 단정밀도로 계산하므로 마지막 자릿수는 기기에 따라 다를 수 있습니다. WebGPU를 지원하지 않는 브라우저에서는 서버에서 같은 코드로 미리 계산한 기본 실험을 재생합니다.'],
  refs: ['Taylor, G. I., and A. E. Green, 1937: Mechanism of the production of small eddies from large ones. <i>Proc. R. Soc. Lond. A</i>, 158, 499–521. <a href="https://doi.org/10.1098/rspa.1937.0013">doi</a>', 'Brachet, M. E., D. I. Meiron, S. A. Orszag, B. G. Nickel, R. H. Morf, and U. Frisch, 1983: Small-scale structure of the Taylor–Green vortex. <i>J. Fluid Mech.</i>, 130, 411–452. <a href="https://doi.org/10.1017/S0022112083001159">doi</a>', 'Orszag, S. A., and G. S. Patterson, 1972: Numerical simulation of three-dimensional homogeneous isotropic turbulence. <i>Phys. Rev. Lett.</i>, 28, 76–79. <a href="https://doi.org/10.1103/PhysRevLett.28.76">doi</a>', 'Pope, S. B., 2000: <i>Turbulent Flows</i>. Cambridge University Press, 771 pp. <a href="https://doi.org/10.1017/CBO9780511840531">doi</a>'],
  figure: { shape: 'side', set: {}, t: 6 * 20, field: 'om', max: 0.09, view: {}, bar: [50, '50 m', 50 / (2 * Math.PI * L0)], text: '규칙적인 소용돌이가 서로를 늘이면서 와도가 얇은 판에 모이고, 작은 규모의 구조가 생겨납니다. 와도가 커질수록 점성에 의한 운동에너지의 소산이 빨라집니다.', cap: '레이놀즈수 200, 적분 2분의 와도 크기 수평 단면 (z = 15.7 m)' },
};
