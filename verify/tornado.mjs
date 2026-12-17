// 토네이도 형성 검증 표. 기준은 docs/specs/06-tornado.md (개정 4)
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as C from '../tests/cases.mjs';
import { memo } from '../scripts/cache.mjs';
import { row, pct, profiles, python, pyVersion } from './util.mjs';
const run = promisify(execFile);
export const title = '토네이도 형성';
export const note = '\n실험통의 기준은 원문의 방정식을 다른 꼴과 다른 방법으로 푼 독립 코드(`verify/fiedler.py`)의 해다. 괄호 안 원문 값은 Fiedler (1994) Fig. 6, 8, 12이며, 2Ω = 0.07 부근에서 이 모델과 크게 다르다. 독립 코드는 격자를 성기게 하면 원문 쪽으로, 촘촘히 하면 이 모델 쪽으로 간다 (명세 개정 4). 모두 W로 나눈 무차원 값이고 마지막 20 시간 단위의 평균이다.\nRotunno (2013) 값(Fig. 10, 11)은 ν₁과 벽 조건의 세부가 원문에 없어 같은 설정인지 확인할 수 없으므로 참고로만 비교한다.\n';
export default async () => {
  const P = profiles();
  const ref = [[0.01, 1, .32, .94, .58, -.14], [0.025, 1, .68, 1.30, 1.37, -.29], [0.08, 1, .88, .59, .64, -.52], [0.01, 0, .56, .71, .67, -.13], [0.025, 0, .69, .65, .59, -.15], [0.08, 0, .78, .58, .57, -.14]];
  // Fiedler (1994) Fig. 6, 8, 12: [2Ω, ν₀, 바닥 점착, −u 최소, v 최대, w 최대, −φ 최소, 정상 상태인가]
  const F94 = [[0, 2.5e-4, 1, .151, 0, .790, 0, 1], [.02, 2.5e-4, 1, .150, .353, .930, .184, 1], [.05, 2.5e-4, 1, .377, .858, 1.58, 1.60, 1], [.07, 2.5e-4, 1, .541, 1.04, 1.70, 1.97, 1], [.10, 2.5e-4, 1, .517, .891, 1.12, 1.24, 1], [.20, 2.5e-4, 1, .507, .836, .382, .580, 1],
    [0, 1.25e-4, 1, .163, 0, .774, 0, 1], [.02, 1.25e-4, 1, .151, .494, 1.09, .392, 1], [.04, 1.25e-4, 1, .502, 1.09, 1.98, 2.35, 1], [.05, 1.25e-4, 1, .590, 1.08, 1.51, 1.66, 0], [.07, 1.25e-4, 1, .620, 1.04, 1.13, 1.24, 1], [.20, 1.25e-4, 1, .682, 1.11, .512, .685, 0], [.07, 2.5e-4, 0, 0, .9027, .5727, .6644, 1]];
  // 긴 계산은 하나씩 저장해 두고 입력이 같으면 다시 쓴다. 설정은 fiedler_run.mjs와 fiedler.py에 있다
  const jobs = [...F94.map(c => ['f94', c]), ...F94.map(c => ['indep', c]), ...ref.map(c => ['chamber', c]), ...[[0, 1], [0.035, 1], [0.1, 1], [0.035, 0]].map(c => ['edge', c])], out = [];
  await Promise.all(Array.from({ length: +process.env.VERIFY_JOBS || Math.min(6, os.cpus().length - 1) }, async () => { for (let j; (j = jobs.shift());) {
    const [kind, c] = j, indep = kind === 'indep', args = indep ? [...c.slice(0, 3), c[1] < 2e-4 ? 120 : 100, 100] : [kind, ...c.slice(0, kind === 'f94' ? 3 : 2)], file = `verify/${indep ? 'fiedler.py' : 'fiedler_run.mjs'}`;
    const o = await memo(`tornado-${kind}`, { files: [file], args, env: indep ? pyVersion() : null }, async () => JSON.parse(indep ? await python([file, ...args]) : (await run(process.execPath, [file, ...args.map(String)])).stdout));
    out.push([c, o, kind]); console.log(kind, args.join(' '), JSON.stringify(o).slice(0, 160)); } }));
  const get = (o, n) => out.find(([c, , kind]) => kind === 'chamber' && c[0] === o && c[1] === n)[1], rows = [], cmp = (n, v, r, t) => row(n, r.toFixed(2), `${v.toFixed(2)} (${pct(v, r)})`, t ? `참고 (처음 기준 ±${t} %)` : '참고', null);
  // 웹 솔버 대 독립 코드(verify/fiedler.py)는 합격 판정, 원문 값은 참고. 화면 범위 밖(ν₀ < 2.5×10⁻⁴)은 모두 참고
  for (const c of F94) { const pick = k => out.find(x => x[0] === c && x[2] === k)[1], o = pick('f94'), q = pick('indep'), [om, nu, ns, u, v, w, f] = c, paper = { v, w, '−φ': f, '−u': u }, ref = [], got = []; let ok = true;
    for (const [n, x, r, t] of [['v', o.vmax, q.vmax, 5], ['w', o.wmax, q.wmax, 5], ['−φ', -o.pmin, -q.pmin, 5], ['−u', -o.umin, -q.umin, 10]]) { if (!om && (n === 'v' || n === '−φ')) continue; const pass = Math.abs(x - r) <= (r < 0.3 ? 0.02 : r * t / 100); ok &&= pass; ref.push(`${n} ${r.toFixed(2)}${paper[n] ? ` (원문 ${paper[n].toFixed(2)})` : ''}`); got.push(`${n} ${x.toFixed(2)} (${pct(x, r)}${pass ? '' : ', 벗어남'})`); }
    const main = nu >= 2.5e-4; rows.push(row(`실험통 2Ω=${om.toFixed(2)}, ν₀=${(nu * 1e4).toFixed(2)}×10⁻⁴${ns ? '' : ', 지표 마찰 없음'}: 독립 코드와 비교`, ref.join(', '), got.join(', '), main ? '±5 % (u ±10 %)' : '참고', main ? ok : null)); }
  for (const [om, ns, v, w, f, u] of ref) { const o = get(om, ns), n = `Rotunno (2013), Ω=${om} ${ns ? '마찰' : '자유활강'}`; rows.push(cmp(`${n}: v 최대`, o.vmax, v, 15), cmp(`${n}: w 최대`, o.wmax, w, ns ? 20 : 0), cmp(`${n}: 기압 최대−최소`, o.dphi, f, ns ? 20 : 0), cmp(`${n}: u 최소`, o.umin, u, 0)); }
  const a = get(0.01, 1), b = get(0.025, 1), c = get(0.08, 1), ax = o => [o.w05, o.w20, o.w60, o.w80].map(x => x.toFixed(2)).join(', ');
  for (const [c, , kind] of out) if (kind === 'edge') { const o = out.find(x => x[0] === c)[1]; rows.push(row(`조절 범위의 모서리: Ω=${c[0]}, W=30, Re=4000${c[1] ? '' : ', 지표 마찰 없음'}의 최대 쿠랑 수`, '–', `${o.cfl.toFixed(2)} (v ${o.vpeak.toFixed(2)}W, w ${o.wpeak.toFixed(2)}W)`, '1.2 이하', o.cfl <= 1.2)); }
  rows.push(row('Rotunno (2013), Ω=0.01 마찰: 중심축 전체가 상승', '한 세포', `높이 0.05, 0.2, 0.6, 0.8h의 w = ${ax(a)}`, '참고', null),
    row('Rotunno (2013), Ω=0.025 마찰: 아래 제트, 위 하강', '소용돌이 붕괴', `w = ${ax(b)}`, '참고', null),
    row('Rotunno (2013), Ω=0.08 마찰: 하강이 지표 부근까지', '두 세포', `w = ${ax(c)}`, '참고', null),
    row('Rotunno (2013), Ω=0.025 마찰: 상승이 하강으로 바뀌는 높이', '0.45h (본문)', b.zb === null ? '없음' : `${b.zb.toFixed(2)}h`, '참고', null),
    row('Rotunno (2013), Ω=0.08 마찰: 마지막 10 시간 단위의 순간값 범위', 'w 0.59, 기압 0.64', `w ${c.wr.map(x => x.toFixed(2)).join('~')}, 기압 ${c.pr.map(x => x.toFixed(2)).join('~')}`, '참고', null));
  const lo = C.lambOseen(), so = C.solidBody(), cy = C.closedConservation('cyl');
  rows.push(row('Lamb–Oseen 소용돌이 감쇠 (해석해)', `${lo.exact.toFixed(3)} m/s`, `${lo.vmax.toFixed(3)} m/s`, '±2 %', lo.err <= 0.02), row('강체 회전 유지', '0', so.err.toExponential(1), '10⁻³ 이하', so.err <= 1e-3 && so.uw <= 1e-3),
    row('선형 Ekman 층 (Python 경계값 풀이)', '0', `u ${(P.ekman_u * 100).toFixed(1)} %, v ${(P.ekman_v * 100).toFixed(1)} %`, '5 % 이하', P.ekman_u <= 0.05 && P.ekman_v <= 0.05), row('각운동량 총량 보존 (마찰 없음)', '0', cy.ang.toExponential(1), '10⁻¹² 이하', cy.ang <= 1e-12), row('각운동량이 처음 최댓값을 넘지 않음', '0', `${(cy.over * 100).toFixed(3)} %`, '1 % 이하', cy.over <= 0.01));
  return rows;
};
