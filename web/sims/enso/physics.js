// 엘니뇨·라니냐의 상수. 명세 docs/specs/09-enso.md, 09b-enso-coast.md. 단위 SI. 해양과 해수면 온도의 식은 coupled.js, 화면 값은 display.js
export const DAY = 86400, YEAR = 365 * DAY;
const AE = 6.371e6, OM = 7.292e-5;
export const BETA = 2 * OM / AE;                     // β = 2Ω/a [m⁻¹ s⁻¹] (해양과 대기에 같은 값)
export const NA = 400, I0 = 137, NX = 174;           // 적도 한 바퀴의 칸 수, 대양 서쪽 칸, 대양 칸 수 (기본 격자)
export const DXA = 2 * Math.PI * AE / NA;            // 칸 너비 [m]
export const DEG = AE * Math.PI / 180;               // 경도·위도 1°의 길이 [m]
export const P = {
  H: 150, c: 2.5, beta: BETA, rho: 1025, r: 1 / (2.5 * YEAR), L: NX * DXA, eps: 1 / (60 * DAY), gE: 0.15, hs: 40, x0: 0.5, Lx: 0.15, Ly: 9e5, yav: 2e5, kick: 60 * DAY,
  ca: 30, alpha: 1 / (2 * DAY), kappa: 0.0187,       // Gill 대기: 중력파 속도 [m/s], 감쇠율 [s⁻¹], 선형 항력 2ρ_aC_D|ū| [N m⁻² (m/s)⁻¹]
  Lh: 5e5,                                           // Gill 가열의 동서 평활 e-배 반폭 [m] (명세 '가열의 동서 평활')
  muS: 0.0187, muG: 0.00626,                         // 직사각형 대양의 기준 결합 세기 [N/m²/K] (명세 09, 검증 C5에만 씀). 실제 해안선의 값은 coupled.js
};
export const RE = Math.sqrt(P.c / P.beta);           // 해양 변형반경 [m]
export const LS = Math.sqrt(P.ca / (2 * BETA)), TS = 1 / Math.sqrt(2 * BETA * P.ca), EPSA = P.alpha * TS; // Gill의 L* [m], T* [s], ε_a

/** 정규직교 에르미트 함수 ψ_0 … ψ_{M−1} (y는 변형반경으로 나눈 값) */
export function hermite(M, y) { const f = [Math.PI ** -0.25 * Math.exp(-y * y / 2)]; f.push(Math.SQRT2 * y * f[0]); for (let n = 1; n < M - 1; n++) f.push(Math.sqrt(2 / (n + 1)) * y * f[n] - Math.sqrt(n / (n + 1)) * f[n - 1]); return f; }
