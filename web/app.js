// 탭 전환과 실험 화면. 계산은 전부 core/worker.js에서 한다.
import { SIMS, loadModel, loadContent } from './sims/registry.js';
import { SectionView, SwirlView, fmt } from './ui/view.js';
import { Chart } from './ui/chart.js';
import { lut } from './ui/colors.js';

const $ = (q, r = document) => r.querySelector(q), main = $('#main');
let lab = null;

function tabs(cur) {
  $('#tabs').innerHTML = SIMS.map(s => s.ready ? `<a href="#${s.id}" ${s.id === cur ? 'aria-current="page"' : ''}>${s.title}</a>` : `<span aria-disabled="true">${s.title}<small>준비 중</small></span>`).join('');
}

class Lab {
  constructor(model, content, report) {
    this.m = model; this.c = content; this.run = 0; this.playing = false; this.seen = {};
    this.p = Object.fromEntries(model.params.map(q => [q.key, q.def])); this.rate = content.rates[content.rate0];
    this.field = content.fields[0]; this.html(report); this.worker = new Worker('core/worker.js', { type: 'module' });
    this.worker.onmessage = e => this.on(e.data); this.worker.onerror = e => { this.say('계산 모듈을 불러오지 못했습니다. 로컬에서는 웹서버로 열어야 합니다 (README 참고).'); console.error(e); };
    this.restart(false);
  }
  tMax() { return typeof this.m.tMax === 'function' ? this.m.tMax(this.p) : this.m.tMax; }

  html(rep) {
    const c = this.c, g = [...new Set(c.fields.map(f => f.group))];
    main.innerHTML = `<h1>${c.title}</h1><p class="lead">${c.lead}</p>${trial(rep)}
    <div class="lab"><section class="card stage" aria-label="시뮬레이션">
      <div class="bar"><button class="main" id="play">시작</button><button id="reset">처음부터</button>
        <label>배속 <select id="rate">${c.rates.map((r, i) => `<option value="${r}" ${i === c.rate0 ? 'selected' : ''}>${r}배</option>`).join('')}</select></label>
        <span class="clock"><b id="clk">0:00</b> <span id="real"></span></span></div>
      <div class="bar" style="margin-top:10px"><label>색 <select id="field">${g.map(n => `<optgroup label="${n}">${c.fields.filter(f => f.group === n).map(f => `<option value="${f.key}">${f.label}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="chk"><input type="checkbox" id="arrows" checked>바람</label><label class="chk"><input type="checkbox" id="particles" ${c.swirl ? '' : 'checked'}>공기 입자</label>
        ${c.contour ? `<label class="chk"><input type="checkbox" id="contour" checked>${c.contour.label}</label>` : ''}</div>
      <div class="views"><figure class="view" style="flex:1.25">${c.swirl ? '<figcaption>연직 단면</figcaption>' : ''}<canvas id="sec" role="img" aria-label="${c.title} 연직 단면"></canvas><div class="tip" hidden></div></figure>
        ${c.swirl ? '<figure class="view"><figcaption>공기 입자가 지나는 길 (비스듬히 본 모습)</figcaption><canvas id="sw" role="img" aria-label="회전하며 상승하는 공기 입자"></canvas></figure>' : ''}</div>
      <div class="legend"><span id="lo"></span><canvas id="lg" width="220" height="12"></canvas><span id="hi"></span><span class="say" id="say"></span></div>
      <p class="msg" id="msg" role="status"></p>
    </section>
    <aside class="card side"><h3>조절값</h3><div id="ctl"></div>
      <div class="row"><button class="main" id="apply">이 값으로 실행</button><button id="def">기본값</button></div>
      <p class="hint">다시 실행하면 이전 결과가 아래 그래프에 회색으로 남아 비교할 수 있습니다.</p></aside></div>
    <div class="charts" id="charts"></div><p style="margin:12px 0 0"><button id="csv">시계열을 CSV로 저장</button></p>
    <h2>직접 해보기</h2><ol class="steps">${c.lessons.map((l, i) => `<li class="card"><h3>${l.title}</h3><p>${l.text}</p>${l.set ? `<button data-l="${i}">${l.btn || '이 설정으로 실행'}</button>` : ''}</li>`).join('')}</ol>
    <h2>왜 이렇게 움직이나</h2><div class="two">${c.why.map(w => `<section class="card"><h3>${w.title}</h3>${w.html}</section>`).join('')}</div>
    <h2>이 결과를 믿을 수 있나</h2><div class="card"><p>${c.trust}</p>${table(rep)}</div>
    <div class="two" style="margin-top:16px"><section class="card"><h3>이 모델이 다루지 않는 것</h3><ul>${c.limits.map(x => `<li>${x}</li>`).join('')}</ul></section>
      <section class="card"><h3>참고문헌</h3><ul>${c.refs.map(x => `<li>${x}</li>`).join('')}</ul></section></div>`;
    $('#play').onclick = () => this.toggle(); $('#reset').onclick = () => this.restart(false); $('#apply').onclick = () => this.restart(true);
    $('#def').onclick = () => { for (const q of this.m.params) this.p[q.key] = q.def; this.controls(); };
    $('#rate').onchange = e => { this.rate = +e.target.value; };
    $('#field').onchange = e => { this.setField(e.target.value); }; $('#csv').onclick = () => this.csv();
    for (const id of ['arrows', 'particles', 'contour']) if ($('#' + id)) $('#' + id).onchange = () => this.draw();
    main.querySelectorAll('[data-l]').forEach(b => { b.onclick = () => { const l = c.lessons[b.dataset.l]; Object.assign(this.p, Object.fromEntries(this.m.params.map(q => [q.key, q.def])), l.set); if (l.field) { $('#field').value = l.field; this.setField(l.field); } this.controls(); this.restart(true); $('.stage').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }; });
    this.sec = new SectionView($('#sec'), this.m.view, $('.view .tip')); this.sw = c.swirl ? new SwirlView($('#sw'), this.m.view) : null;
    this.charts = c.charts.map(s => { const d = document.createElement('div'); $('#charts').append(d); return new Chart(d, s, this.tMax()); });
    this.ro = new ResizeObserver(() => { this.sec.size(); this.sw?.size(); this.draw(); }); this.ro.observe($('.views')); this.controls();
  }
  controls() {
    $('#ctl').innerHTML = this.m.params.map(q => q.type === 'bool' ? `<p class="ctl"><label class="chk"><input type="checkbox" data-k="${q.key}" ${this.p[q.key] ? 'checked' : ''}>${q.label}</label></p>`
      : `<div class="ctl"><div><label for="c-${q.key}">${q.label}</label><output>${this.p[q.key]}${q.unit ? ' ' + q.unit : ''}</output></div><input type="range" id="c-${q.key}" data-k="${q.key}" min="${q.min}" max="${q.max}" step="${q.step}" value="${this.p[q.key]}"></div>`).join('');
    $('#ctl').oninput = e => { const q = this.m.params.find(x => x.key === e.target.dataset.k); this.p[q.key] = q.type === 'bool' ? e.target.checked : +e.target.value; if (q.type !== 'bool') e.target.parentElement.querySelector('output').textContent = `${this.p[q.key]}${q.unit ? ' ' + q.unit : ''}`; };
  }
  need() { return [...new Set([this.field.key, ...(this.c.contour ? [this.c.contour.key] : [])])]; }
  restart(play) {
    this.run++; this.busy = true; this.fr = null; this.done = false; this.active = { ...this.p }; this.say(''); this.charts.forEach(c => c.reset(true, this.tMax())); this.tm = this.tMax(); this.log = [];
    this.setPlay(play); this.worker.postMessage({ type: 'init', id: this.m.id, params: this.active, fields: this.need(), run: this.run });
  }
  setPlay(v) { this.playing = v; $('#play').textContent = v ? '멈춤' : this.fr && this.fr.t > 0 ? '계속' : '시작'; if (v) this.next(); }
  toggle() { if (this.done) return this.restart(true); this.setPlay(!this.playing); }
  next() { if (!this.playing || this.busy) return; this.busy = true; this.t0 = performance.now(); this.worker.postMessage({ type: 'advance', dt: this.rate / 20, budget: 60, tMax: this.tm, fields: this.need(), run: this.run }); }
  on(d) {
    if (d.run !== this.run) return;
    if (d.type === 'grid') { this.sec.grid(d); this.sw?.grid(d); return; }
    this.fr = d; this.busy = false; if (!d.still) { this.charts.forEach(c => c.push(d.t, d.diag)); this.log.push([d.t, d.diag]); }
    this.draw(); if (!this.lastC || performance.now() - this.lastC > 200 || d.t >= this.tm) { this.charts.forEach(c => c.draw()); this.lastC = performance.now(); }
    $('#clk').textContent = `${Math.floor(d.t / 60)}:${String(Math.floor(d.t % 60)).padStart(2, '0')}`;
    if (d.dead || d.t >= this.tm - 1e-6) { this.done = true; this.setPlay(false); $('#play').textContent = '다시 실행'; this.say(d.dead || `계산을 마쳤습니다. 건조 공기 질량의 상대 오차 ${d.health.mass.toExponential(1)}, 최대 쿠랑 수 ${d.health.cfl.toFixed(2)}.`); return; }
    if (d.still) { if (this.playing) this.next(); return; }
    if (this.playing && d.adv) { const wait = Math.max(0, 1000 * d.adv / this.rate - (performance.now() - this.t0)); const real = d.adv / Math.max((performance.now() - this.t0 + wait) / 1000, 1e-3); this.real = this.real ? 0.9 * this.real + 0.1 * real : real; $('#real').textContent = `실제 ${this.real.toFixed(0)}배속`; setTimeout(() => this.next(), wait); }
  }
  setField(k) { this.field = this.c.fields.find(f => f.key === k); if (this.busy) return; this.busy = true; this.worker.postMessage({ type: 'redraw', fields: this.need(), run: this.run }); }
  draw() {
    if (!this.fr) return; const f = this.field, data = this.fr.f[f.key]; if (!data) return; const max = typeof f.max === 'function' ? f.max(this.active) : f.max;
    const on = id => $('#' + id)?.checked;
    this.sec.draw(this.fr, { field: f, max, contour: on('contour') ? this.c.contour : null, particles: on('particles'), arrows: on('arrows'), vscale: this.c.vscale(this.active) }); this.sw?.draw(this.fr);
    const k = f.key + max + getComputedStyle(document.documentElement).colorScheme; if (this.lgk !== k) { this.lgk = k; const x = $('#lg').getContext('2d'), L = lut(f.kind), n = L.length / 3; for (let i = 0; i < 220; i++) { const j = 3 * Math.floor(i / 220 * n); x.fillStyle = `rgb(${L[j]},${L[j + 1]},${L[j + 2]})`; x.fillRect(i, 0, 1, 12); }
      const sc = f.scale || 1; $('#lo').textContent = f.kind === 'seq' ? '0' : fmt(-max * sc); $('#hi').textContent = `${fmt(max * sc)} ${f.unit}`; $('#say').textContent = f.say; }
  }
  say(t) { $('#msg').textContent = t; }
  csv() {
    if (!this.log.length) return this.say('아직 저장할 결과가 없습니다. 먼저 실행하세요.'); const ks = Object.keys(this.log[0][1]);
    const t = ['# ' + JSON.stringify(this.active), ['time_s', ...ks].join(','), ...this.log.map(([t, d]) => [t.toFixed(2), ...ks.map(k => Number.isFinite(d[k]) ? +d[k].toPrecision(6) : '')].join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv' })); a.download = `${this.m.id}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  close() { this.worker.terminate(); this.ro.disconnect(); }
}

/** 검증 미달 항목이 있는 탭은 맨 위에서 먼저 알린다 */
function trial(rep) {
  const bad = rep ? rep.rows.filter(r => r.pass === false) : []; if (rep && !bad.length) return '';
  return `<p class="trial"><b>시험 중인 탭입니다.</b> ${rep ? `검증 항목 ${bad.length}개가 합격 기준에 들지 못했습니다: ${bad.map(r => r.name).join(' / ')}. 자세한 값은 아래 표에 있습니다.` : '검증 보고서가 아직 없습니다.'}</p>`;
}

function table(rep) {
  if (!rep) return '<p class="note">검증 보고서를 불러오지 못했습니다.</p>';
  const mark = r => r.pass === null ? '<span class="ref">비교만</span>' : r.pass ? '<span class="ok">✓ 통과</span>' : '<span class="no">✗ 미달</span>';
  return `<div class="tw"><table><thead><tr><th>확인한 것</th><th>기준</th><th>이 모델</th><th>합격 범위</th><th>판정</th></tr></thead><tbody>${rep.rows.map(r => `<tr><td>${r.name}</td><td>${r.ref}</td><td>${r.got}</td><td>${r.tol}</td><td>${mark(r)}</td></tr>`).join('')}</tbody></table></div><p class="note">${rep.date} 실행. 합격 범위는 계산 전에 정했고, 이 표는 검증 프로그램이 자동으로 만듭니다.</p>`;
}

async function route() {
  const id = location.hash.slice(1), sim = SIMS.find(s => s.id === id && s.ready) || SIMS[0]; tabs(sim.id); lab?.close(); lab = null;
  const [m, c, rep] = await Promise.all([loadModel(sim.id), loadContent(sim.id), fetch(`data/${sim.id}.json`).then(r => r.ok ? r.json() : null).catch(() => null)]);
  document.title = `${c.title} | 중규모 기상 실험실`; lab = new Lab(m, c, rep); window.__lab = lab;
}
addEventListener('hashchange', route); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => lab?.draw()); route();
