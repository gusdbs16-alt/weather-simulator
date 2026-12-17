// 첫 화면. 그림은 모두 모델이 미리 계산해 둔 결과(data/snap/*.json, scripts/snapshots.mjs)이고 장식으로 그린 것은 없다.
import { SCALES, SIMS } from '../sims/registry.js';
import { SectionView } from './view.js';
import { GlobeView } from './globe.js';

const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/** 저장된 장 → Float32Array. 16비트 또는 8비트 정수에 max를 곱한다 */
const open = f => { const b = bytes(f.d), q = f.b === 16 ? new Int16Array(b.buffer) : new Int8Array(b.buffer), o = new Float32Array(q.length), s = f.m / (f.b === 16 ? 32767 : 127); for (let i = 0; i < q.length; i++) o[i] = q[i] * s; return o; };
const state = rep => { if (!rep) return '검증 기록이 없습니다'; const bad = rep.rows.filter(r => r.pass === false).length; return `검증 ${rep.rows.filter(r => r.pass).length}개 통과${bad ? `, <span class="no">${bad}개 미달</span>` : ''}`; };
const ruler = ([, label, w]) => `<div class="bar-km" aria-hidden="true"><i style="width:${w * 100}%"></i>${label}</div>`;

function article({ s, c, rep }) {
  const g = c.figure, txt = `<div class="txt"><h3><a href="#${s.id}">${c.title}</a></h3><p>${g.text}</p><p class="st">${g.cap}. ${state(rep)}</p></div>`, cv = (i, l) => `<canvas data-f="${s.id}:${i}" role="img" aria-label="${c.title}: ${l}"></canvas>`;
  if (g.shape === 'trio') return `<article class="fig wide">${txt}<div class="trio">${g.fields.map((f, i) => `<div><p class="cap">${f[2]}</p><div>${cv(i, f[2])}</div>${i ? '' : ruler(g.bar)}</div>`).join('')}</div></article>`;
  if (g.shape === 'wide') return `<article class="fig wide">${txt}<div><div>${cv(0, g.cap)}</div>${ruler(g.bar)}</div></article>`;
  return `<article class="fig side"><div><div>${cv(0, g.cap)}</div>${ruler(g.bar)}</div>${txt}</article>`;
}

export function home(main, got) {
  const lead = got.find(q => q.c.movie && q.snap?.movie), first = lead || got[0];
  main.innerHTML = `<section class="hero" aria-label="소개"><div class="hero-t"><h1>지배방정식으로 모의하는 대기 현상</h1><div><p class="lead">온도 경도, 바람, 지구 자전 등의 조건을 변경하면 브라우저에서 지배방정식을 다시 적분합니다. 규모별 대기 현상의 발달 과정과 역학적 원리를 수치 실험으로 확인할 수 있습니다.</p><a class="btn main" href="#${first.s.id}">${first.c.title} 실험 열기</a></div></div>
    ${lead ? `<figure class="bleed"><div><canvas id="reel" role="img" aria-label="온대저기압 발달 과정의 하층 지위고도 편차와 온위 편차"></canvas></div><figcaption class="reel"><button type="button" class="btn" id="rp">재생</button><label class="slide"><span><output id="rt"></output></span><input type="range" id="rs" min="0" max="${lead.snap.movie.length - 1}" step="0.02" value="${lead.snap.movie.length - 1}" aria-label="모델 시간"></label><p>온대저기압 실험의 모의 결과입니다. 등치선은 하층 지위고도 편차(${lead.c.movie.step} m 간격), 색은 고도 5 km의 온위 편차입니다.</p></figcaption></figure>` : ''}</section>
  <div class="wrap">${SCALES.map(g => { const q = SIMS.filter(s => s.scale === g.id), on = got.filter(x => x.s.scale === g.id), off = q.filter(s => !s.ready); return `<section class="scale" id="scale-${g.id}" aria-labelledby="h-${g.id}"><header><h2 id="h-${g.id}">${g.title}</h2><p class="rg">${g.range}</p><p class="about">${g.about}</p>${off.length ? `<p class="soon">준비 중인 실험: ${off.map(s => s.title).join(', ')}</p>` : ''}</header><div class="figs">${on.length ? on.map(article).join('') : '<p class="soon">등록된 실험이 없습니다.</p>'}</div></section>`; }).join('')}
  <p class="source">Ref: <a href="https://doi.org/10.1175/1520-0477-56.5.527">Orlanski (1975)</a></p></div>`;

  const draws = [], stop = [];
  for (const { s, c, m, snap } of got) { if (!snap?.f) continue; const g = c.figure, fields = Object.fromEntries(Object.entries(snap.f).map(([k, v]) => [k, open(v)])), list = g.fields || [[g.field, g.max, '']];
    list.forEach(([key, max], i) => { const cv = main.querySelector(`[data-f="${s.id}:${i}"]`), kind = c.fields.find(f => f.key === key).kind, odd = c.fields.find(f => f.key === key).odd, V = g.shape === 'globe' ? new GlobeView(cv, m.view) : new SectionView(cv, { ...m.view, ...g.view, bare: true, marks: g.marks });
      const o = { field: { key, kind, odd }, max, contour: c.contour ? { ...c.contour, step: g.step || c.contour.step } : null, particles: false, arrows: false, pins: c.pins?.(snap.params) }; V.grid(snap.grid); draws.push(() => { V.size(); V.draw({ f: fields }, o); }); }); }

  if (lead) { // 저장된 장면 사이는 시간에 대해 선형 보간
    const { snap, c, m } = lead, v = c.movie, F = snap.movie.map(q => ({ t: q.t, ...Object.fromEntries(v.fields.map(k => [k, open(q.f[k])])) })), V = new SectionView(main.querySelector('#reel'), { ...m.view, z: v.z, bare: true, marks: true }), $ = q => main.querySelector(q), sl = $('#rs'), btn = $('#rp'), mix = Object.fromEntries(v.fields.map(k => [k, new Float32Array(F[0][k].length)])); V.grid({ ...snap.grid, zc: snap.rows, nz: snap.rows.length });
    const show = () => { const x = +sl.value, i = Math.min(Math.floor(x), F.length - 2), a = x - i; for (const k of v.fields) { const p = F[i][k], q = F[i + 1][k], o = mix[k]; for (let j = 0; j < o.length; j++) o[j] = (1 - a) * p[j] + a * q[j]; } V.draw({ f: mix }, { field: { key: v.color }, max: v.max, contour: { key: v.contour, step: v.step } }); $('#rt').textContent = `적분 ${(((1 - a) * F[i].t + a * F[i + 1].t) / 86400).toFixed(1)}일`; };
    let on = false, last = 0, id = 0, hold = 0; const tick = t => { if (!on) return; id = requestAnimationFrame(tick); if (t - last < 33) return; const dt = Math.min(t - last, 100) / 1000; last = t; if (scrollY > innerHeight * 1.3) return; if (hold > 0) { hold -= dt; if (hold <= 0) { sl.value = 0; show(); } return; } sl.value = +sl.value + dt * 0.9; show(); if (+sl.value >= F.length - 1) hold = 2.5; };
    const play = p => { on = p; btn.textContent = p ? '멈춤' : '재생'; cancelAnimationFrame(id); if (p) { if (+sl.value >= F.length - 1) sl.value = 0; hold = 0; last = performance.now(); id = requestAnimationFrame(tick); } };
    btn.onclick = () => play(!on); sl.oninput = () => { play(false); show(); }; draws.push(() => { V.size(); show(); }); stop.push(() => play(false)); if (!matchMedia('(prefers-reduced-motion:reduce)').matches) play(true); }

  let W = 0; const all = () => { if (main.clientWidth === W) return; W = main.clientWidth; draws.forEach(f => f()); }, ro = new ResizeObserver(all); all(); ro.observe(main); return () => { ro.disconnect(); stop.forEach(f => f()); };
}
