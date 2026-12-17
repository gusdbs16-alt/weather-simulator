// 첫 화면: 수평 규모 축 위에 현상을 놓은 목록. 막대는 문헌의 분류 범위를 옮긴 개념도이며 계산 결과가 아니다.
import { SCALES, SIMS } from '../sims/registry.js';
const BIG = 4e7, SMALL = 20, at = m => 100 * Math.log10(BIG / m) / Math.log10(BIG / SMALL); // 왼쪽이 큰 규모
const TICKS = [[1e7, '10,000 km', '1만', 1], [2e6, '2,000 km', '2천', 1], [2e5, '200 km', '200'], [2e4, '20 km', '20'], [2e3, '2 km', '2 km', 1], [200, '200 m', '200 m'], [20, '20 m', '20 m']];
const lines = TICKS.slice(0, -1).map(t => `<i ${t[3] ? 'class="edge"' : ''} style="left:${at(t[0])}%"></i>`).join('');
const span = (c, s) => `<span class="${c}" style="left:${at(s.hi)}%;width:${at(s.lo) - at(s.hi)}%"></span>`;

function state(s, rep) {
  if (!s.ready) return '준비 중'; if (!rep) return '검증 기록 없음';
  const bad = rep.rows.filter(r => r.pass === false).length; return `검증 ${rep.rows.filter(r => r.pass).length}개 통과${bad ? `<br><span class="no">${bad}개 미달</span>` : ''}`;
}
export function home(main, reports) {
  const row = s => `<div class="ir sim ${s.ready ? 'open' : ''}" role="listitem"><div><b>${s.ready ? `<a href="#${s.id}">${s.title}</a>` : s.title}</b><small>${s.about}</small></div><div class="ax" aria-hidden="true">${lines}${span('bar-s', s)}</div><div class="st">${state(s, reports[s.id])}</div></div>`;
  main.innerHTML = `<header class="home-head"><div><h1>규모로 찾는 기상 현상</h1><p class="lead">조절값을 바꾸면 브라우저가 지배방정식을 다시 풉니다. 실험의 바람과 기압은 모두 그 계산 결과입니다.</p></div><a class="btn main" href="#gust-front">돌풍전선 실험 열기</a></header>
  <div class="sheet index"><div class="ir ih"><span>현상</span><div class="ax" aria-hidden="true">${TICKS.map(t => `<span style="left:${at(t[0])}%"><span class="long">${t[1]}</span><span class="short">${t[2]}</span></span>`).join('')}</div><span style="text-align:right">상태</span></div>
  ${SCALES.map(g => { const q = SIMS.filter(s => s.scale === g.id); return `<section class="group" id="scale-${g.id}" aria-labelledby="h-${g.id}"><div class="ir gh"><div><h2 id="h-${g.id}">${g.title}</h2><p>${g.about}</p></div><div class="ax" aria-hidden="true">${span('band', g)}${lines}</div><span class="rg">${g.range}</span></div>
    ${q.length ? `<div role="list">${q.map(row).join('')}</div>` : `<div class="ir none"><p>아직 실험이 없습니다.</p><div class="ax" aria-hidden="true">${lines}</div><span></span></div>`}</section>`; }).join('')}</div>
  <p class="source">가로축은 현상의 수평 크기이고 눈금은 로그입니다. 막대는 분류표의 범위를 옮긴 개념도이며 계산 결과가 아닙니다. 구분은 <a href="https://doi.org/10.1175/1520-0477-56.5.527">Orlanski (1975)</a>를 따랐고, 경계는 문헌마다 조금씩 다릅니다. 분류표에 없는 돌풍전선은 그것을 만드는 뇌우의 칸에, 해륙풍은 Fujita의 분류를 따라 20~200 km 칸에 두었습니다.</p>`;
}
