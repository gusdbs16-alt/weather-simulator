// 난류 탭의 물리 설정: 단위 환산과 초기 속도장. 계산은 gpu.js (명세: docs/specs/08-turbulence.md)
export const L0 = 20, V0 = 1, T0 = L0 / V0; // 길이 [m], 속도 [m/s], 시간 단위 [s]. 상자 한 변은 2πL₀ ≈ 126 m
export const N = 64, K = 21, DT = 0.02, TEND = 15; // 격자 수, 절단 파수, 무차원 시간 간격과 끝 시각

/** 무차원 초기 속도 (길이 3N³, 점 i + N(j + Nk)의 x = 2πi/N). kind: 'tg' 테일러–그린, 'abc' ABC 흐름 (A = B = C = 1), 'flat' z와 무관한 2차원 흐름 */
export function initial(kind, n = N) {
  const M = n ** 3, u = new Float32Array(3 * M), h = 2 * Math.PI / n, { sin, cos } = Math;
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * h, y = j * h, z = k * h, c = i + n * (j + n * k); let a, b, d;
    if (kind === 'tg') { a = sin(x) * cos(y) * cos(z); b = -cos(x) * sin(y) * cos(z); d = 0; }
    else if (kind === 'abc') { a = sin(z) + cos(y); b = sin(x) + cos(z); d = sin(y) + cos(x); }
    else if (kind === 'flat') { // 유선함수 ψ = cos x + cos y + 0.6 cos(2x + y) + 0.4 sin(x − 3y), u = ∂ψ/∂y, v = −∂ψ/∂x
      a = -sin(y) - 0.6 * sin(2 * x + y) - 1.2 * cos(x - 3 * y); b = sin(x) + 1.2 * sin(2 * x + y) - 0.4 * cos(x - 3 * y); d = 0; }
    else throw new Error('모르는 초기장: ' + kind);
    u[c] = a; u[M + c] = b; u[2 * M + c] = d;
  }
  return u;
}

/** 콜모고로프 길이로 본 해상도 k_max·η. η = (ν³/ε)^(1/4), ε = 2νZ (무차원) */
export const keta = (Z, Re) => { const nu = 1 / Re, eps = 2 * nu * Z; return eps > 0 ? K * (nu ** 3 / eps) ** 0.25 : Infinity; };
