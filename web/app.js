// 탭 전환과 실험 화면. 계산은 전부 core/worker.js에서 한다.
import { SCALES, SIMS, heading, loadModel, loadContent } from './sims/registry.js';
import { home } from './ui/home.js';
import { SectionView, SwirlView, fmt } from './ui/view.js';
import { GlobeView } from './ui/globe.js';
import { Chart } from './ui/chart.js';
import { lut } from './ui/colors.js';
import { VolumeView } from './ui/volume.js';
import { IsoView } from './ui/iso.js';
import { misses } from './ui/misses.js';
import { Spectrum } from './ui/spectrum.js';
import { inline, plain } from './ui/inline.js';

const num = (v, p) => typeof v === 'function' ? v(p) : v, show = (q, v) => q.fmt ? q.fmt(v) : `${v}${q.unit ? ' ' + q.unit : ''}`;
const $ = (q, r = document) => r.querySelector(q), main = $('#main');
let lab = null, leave = null;
/** 검증 보고서(data/*.json)의 글자를 HTML에 넣기 전에 바꾼다 */
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** 「역학적 해석」의 식이 계산에 쓰이는지 알리는 한 줄. use가 아래 이름이 아니면 '이 식의 쓰임:' 뒤에 그대로 적는다 */
const USE = { solve: '모델이 푸는 식입니다.', theory: '해석용 이론식이며 계산에는 쓰지 않습니다.', diag: '계산 결과에서 구하는 진단식입니다.' }, use = k => `<b>이 식의 쓰임:</b> ${USE[k] || k}`;

const tabs = cur => { $('#tabs').innerHTML = SCALES.map(g => `<a href="#${g.id}" ${g.id === cur ? 'aria-current="true"' : ''}>${g.title}</a>`).join('') + '<a href="radar/">레이더</a>'; }; // 레이더는 따로 만든 페이지다 (web/radar/index.html)
/** 같은 규모의 현상 목록 */
function siblings(sim) {
  const g = SCALES.find(g => g.id === sim.scale), q = SIMS.filter(s => s.scale === sim.scale).sort((a, b) => b.ready - a.ready);
  return `<nav class="sub" aria-label="${g.title} 현상"><span class="of">${g.title}</span>${q.map(s => s.ready ? `<a href="#${s.id}" ${s === sim ? 'aria-current="page"' : ''}>${s.title}</a>` : `<span>${s.title} (준비 중)</span>`).join('')}</nav>`;
}

// 시간 표시: 구름 규모는 분·초(1시간을 넘는 실험은 시간·분), 몇 시간 단위의 현상은 시간·분, 지구 규모는 일. content.clock0은 적분 시작의 하루 중 시각 [시]
const p2 = v => String(Math.floor(v)).padStart(2, '0'), hm = t => `${Math.floor(t / 3600 + 1e-9)}시간 ${p2(t % 3600 / 60)}분`;
/** 적분 속도 선택지의 이름: 기본값(rate0)을 '보통'으로 두고 그 앞뒤를 느리게·빠르게로 부른다 */
const SPEED = d => ({ '-2': '아주 느리게', '-1': '느리게', 0: '보통', 1: '빠르게', 2: '아주 빠르게' })[d] ?? (d < 0 ? '아주 느리게' : '아주 빠르게');
const CLOCK = { min: { sec: 60, name: '분', clock: (t, c0, tm) => tm > 3600 ? hm(t) : `${Math.floor(t / 60 + 1e-9)}분 ${p2(t % 60)}초`, rate: r => `${r}배`, label: '적분 속도' },
  hour: { sec: 3600, name: 'h', ticks: [1, 2, 3, 6, 12, 24], clock: (t, c0) => `${hm(t)}${c0 == null ? '' : ` (${Math.floor(c0 + t / 3600 + 1e-6) % 24}시)`}`, rate: r => `${r / 60}분/초`, label: '적분 속도' },
  day: { sec: 86400, name: '일', clock: t => `${(t / 86400).toFixed(1)}일`, rate: r => r < 86400 ? `${r / 3600}시간/초` : `${r / 86400}일/초`, label: '적분 속도' },
  year: { sec: 31536000, name: '년', clock: t => `${(t / 31536000).toFixed(1)}년`, rate: r => r < 31536000 ? `${(r / 2628000).toFixed(0)}개월/초` : `${r / 31536000}년/초`, label: '적분 속도' } };

class Lab {
  constructor(model, content, report) {
    this.m = model; this.c = content; this.T = CLOCK[content.time || 'min']; this.run = 0; this.playing = false; this.seen = {};
    this.p = Object.fromEntries(model.params.map(q => [q.key, q.def])); this.rate = content.rates[content.rate0];
    this.field = content.fields[0]; this.html(report); this.worker = new Worker(content.worker ? `sims/${model.id}/worker.js` : 'core/worker.js', { type: 'module' }); // 그래픽카드로 푸는 탭은 자기 작업자를 쓴다
    this.worker.onmessage = e => this.on(e.data); this.worker.onerror = e => { this.say('계산 모듈을 불러오지 못했습니다. 로컬에서는 웹서버로 열어야 합니다 (README 참고).'); console.error(e); };
    this.restart(false);
  }
  tMax() { return typeof this.m.tMax === 'function' ? this.m.tMax(this.p) : this.m.tMax; }

  html(rep) {
    const c = this.c, g = [...new Set(c.fields.map(f => f.group))];
    main.innerHTML = `${siblings(SIMS.find(s => s.id === this.m.id))}<header class="head"><h1>${heading(SIMS.find(s => s.id === this.m.id))}</h1><p class="lead">${c.lead}</p></header>${trial(rep, c.misses)}
    <div class="lab"><section class="stage" aria-label="시뮬레이션">
      <div class="bar"><button type="button" class="btn main" id="play">시작</button><button type="button" class="btn" id="reset">초기화</button>
        <label>${this.T.label} <select id="rate">${c.rates.map((r, i) => `<option value="${r}" title="${this.T.rate(r)}" ${i === c.rate0 ? 'selected' : ''}>${SPEED(i - c.rate0)}</option>`).join('')}</select></label>
        <span class="clock"><b id="clk"></b> <span id="real"></span></span></div>
      <div class="bar"><label>컬러바 <select id="field">${g.map(n => `<optgroup label="${n}">${c.fields.filter(f => f.group === n).map(f => `<option value="${f.key}">${plain(f.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="chk"><input type="checkbox" id="arrows" ${c.arrows === false ? '' : 'checked'}>${c.arrowLabel || '바람 벡터'}</label>${c.particles === null ? '' : `<label class="chk"><input type="checkbox" id="particles" ${c.swirl || c.particles === false ? '' : 'checked'}>공기 입자</label>`}
        ${c.contour ? `<label class="chk"><input type="checkbox" id="contour" checked>${c.contour.label}</label>` : ''}</div>
      <div class="views ${c.globe ? 'globe' : c.hov ? 'stack' : ''}">${c.volume ? `<figure class="view"><figcaption>${c.volume.cap}</figcaption><canvas id="sw" class="turn" tabindex="0" role="img" aria-label="${c.title}의 3차원 그림 (드래그 또는 방향키로 회전)"></canvas></figure>` : ''}<figure class="view ${c.volume ? '' : 'wide'}">${c.figcap ? `<figcaption>${c.figcap}</figcaption>` : ''}<canvas id="sec" ${c.iso ? 'class="turn" tabindex="0"' : ''} role="img" aria-label="${c.title} ${c.iso ? '건물 둘레의 바람 (드래그 또는 방향키로 회전)' : c.volume ? '수평 단면' : this.m.kind === 'map' ? '지도' : '연직 단면'}"></canvas>${c.figsub ? `<p class="figsub">${c.figsub}</p>` : ''}<div class="tip" hidden></div></figure>
        ${c.swirl ? '<figure class="view"><figcaption>공기 입자의 이동 경로 (투시도)</figcaption><canvas id="sw" role="img" aria-label="회전하며 상승하는 공기 입자"></canvas></figure>' : ''}${c.globe ? '<figure class="view"><figcaption>정사도법 투영 (드래그 또는 방향키로 회전)</figcaption><canvas id="sw" class="grab" tabindex="0" role="img" aria-label="같은 결과의 정사도법 지도"></canvas></figure>' : ''}${c.hov ? `<figure class="view"><figcaption>${c.hov.cap}</figcaption><canvas id="sw" role="img" aria-label="${c.hov.cap}"></canvas>${c.hov.sub ? `<p class="figsub">${c.hov.sub}</p>` : ''}</figure>` : ''}</div>
      <div class="legend"><span id="lo"></span><canvas id="lg" width="220" height="12"></canvas><span id="hi"></span><span class="say" id="say"></span></div>
      <p class="msg" id="msg" role="status"></p>
    </section>
    <aside class="side"><h2>실험 변수</h2><div id="ctl"></div>
      <div class="row"><button type="button" class="btn" id="apply">변경값 적용</button><button type="button" class="btn" id="def">기본값</button></div></aside></div>
    <div class="charts" id="charts"></div><p class="csv"><button type="button" class="btn" id="csv">시계열을 CSV로 저장</button></p>
    <section class="part"><h2>계산 방법과 해석</h2><div class="two"><section><h3>모델이 푸는 방정식</h3>${c.how.eq}</section>
      <section><h3>미리 정한 조건</h3><p>${c.how.given}</p><h3>계산으로 얻는 결과</h3><p>${c.how.found}</p></section></div>
      <h3 class="read">결과를 해석하는 순서</h3><ol class="reads">${c.how.read.map(x => `<li>${x}</li>`).join('')}</ol></section>
    <section class="part"><h2>수치 실험</h2><ol class="steps">${c.lessons.map((l, i) => `<li><h3>${l.title}</h3><p>${l.text}</p>${l.set ? `<button type="button" class="btn" data-l="${i}">${l.btn || '이 설정으로 실행'}</button>` : ''}</li>`).join('')}</ol></section>
    <section class="part"><h2>역학적 해석</h2><div class="two">${c.why.map(w => `<section><h3>${w.title}</h3>${w.html}${w.use ? `<p class="use">${use(w.use)}</p>` : ''}</section>`).join('')}</div></section>
    <section class="part"><h2>한계와 참고문헌</h2><div class="two"><section><h3>모델의 한계</h3><ul>${c.limits.map(x => `<li>${x}</li>`).join('')}</ul></section>
      <section><h3>참고문헌</h3><ul>${c.refs.map(x => `<li>${x}</li>`).join('')}</ul></section></div>${proof(rep, c.trust)}</section>`;
    inline(main); $('#play').onclick = () => this.toggle(); $('#reset').onclick = () => this.restart(false); $('#apply').onclick = () => this.restart(true);
    $('#def').onclick = () => { for (const q of this.m.params) this.p[q.key] = q.def; this.controls(); };
    $('#rate').onchange = e => { this.rate = +e.target.value; this.real = 0; $('#real').textContent = ''; };
    $('#field').onchange = e => { this.setField(e.target.value); }; $('#csv').onclick = () => this.csv();
    for (const id of ['arrows', 'particles', 'contour']) if ($('#' + id)) $('#' + id).onchange = () => this.draw();
    main.querySelectorAll('[data-l]').forEach(b => { b.onclick = () => { const l = c.lessons[b.dataset.l]; Object.assign(this.p, Object.fromEntries(this.m.params.map(q => [q.key, q.def])), l.set); if (l.field) { $('#field').value = l.field; this.setField(l.field); } this.controls(); this.restart(l.play !== false); $('.stage').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }; });
    this.sec = new (c.iso ? IsoView : SectionView)($('#sec'), this.m.view, $('.view .tip')); /* iso: 어두운 바탕의 평행 투영 그림 (빌딩풍) */ this.sw = c.volume ? new VolumeView($('#sw'), c.volume) : c.swirl ? new SwirlView($('#sw'), this.m.view) : c.globe ? new GlobeView($('#sw'), this.m.view) : c.hov ? new SectionView($('#sw'), c.hov.view) : null;
    this.charts = c.charts.map(s => { const d = document.createElement('div'); $('#charts').append(d); return new Chart(d, s, this.tMax(), this.T); });
    if (c.spectrum) { const d = document.createElement('div'); $('#charts').append(d); this.spec = new Spectrum(d, c.spectrum); }
    this.ro = new ResizeObserver(() => { this.sec.size(); this.sw?.size(); this.draw(); }); this.ro.observe($('.views')); this.controls();
  }
  controls() {
    $('#ctl').innerHTML = this.m.params.map(q => q.type === 'bool' ? `<p class="ctl"><label class="chk"><input type="checkbox" data-k="${q.key}" ${this.p[q.key] ? 'checked' : ''}>${q.label}</label></p>`
      : `<div class="ctl"><div><label for="c-${q.key}">${q.label}</label><output>${show(q, this.p[q.key])}</output></div><input type="range" id="c-${q.key}" data-k="${q.key}" min="${q.min}" max="${q.max}" step="${q.step}" value="${this.p[q.key]}">${q.sub ? `<small>${q.sub(this.p)}</small>` : ''}</div>`).join('');
    inline($('#ctl'));
    $('#ctl').oninput = e => { const q = this.m.params.find(x => x.key === e.target.dataset.k); this.p[q.key] = q.type === 'bool' ? e.target.checked : +e.target.value; if (q.type !== 'bool') e.target.parentElement.querySelector('output').textContent = show(q, this.p[q.key]); if (q.sub) e.target.parentElement.querySelector('small').textContent = q.sub(this.p); };
  }
  need() { const v = this.c.hov; return [...new Set([this.field.key, ...(v ? [v.key, ...(v.contour ? [v.contour.key] : [])] : []), ...(this.c.contour ? [this.c.contour.key] : [])])]; }
  restart(play) {
    this.run++; this.busy = true; this.fr = null; this.done = false; this.real = 0; $('#real').textContent = ''; this.active = { ...this.p }; this.say(''); this.charts.forEach(c => c.reset(true, this.tMax())); this.spec?.reset(); this.tm = this.tMax(); this.log = [];
    this.setPlay(play); this.worker.postMessage({ type: 'init', id: this.m.id, params: this.active, fields: this.need(), run: this.run });
  }
  setPlay(v) { this.playing = v; $('#play').textContent = v ? '멈춤' : this.fr && this.fr.t > 0 ? '계속' : '시작'; if (v) this.next(); else { this.real = 0; $('#real').textContent = ''; } }
  toggle() { if (this.done) return this.restart(true); this.setPlay(!this.playing); }
  next() { if (!this.playing || this.busy) return; this.busy = true; this.t0 = performance.now(); this.worker.postMessage({ type: 'advance', dt: this.rate / 20, budget: 60, tMax: this.tm, fields: this.need(), run: this.run }); }
  on(d) {
    if (d.run !== this.run) return;
    if (d.type === 'grid') { this.sec.grid(d); this.sw?.grid(this.c.hov ? this.c.hov.grid(d) : d); return; }
    this.fr = d; this.busy = false; if (!d.still) { this.charts.forEach(c => c.push(d.t, d.diag)); this.log.push([d.t, d.diag]); if (d.spec) this.spec?.push(d.spec); } if (d.warn) this.say(d.warn);
    this.draw(); if (!this.lastC || performance.now() - this.lastC > 200 || d.t >= this.tm) { this.charts.forEach(c => c.draw()); this.spec?.draw(); this.lastC = performance.now(); }
    $('#clk').textContent = this.T.clock(d.t, this.c.clock0, this.tm);
    if (d.dead || d.t >= this.tm - 1e-6) { this.done = true; this.setPlay(false); $('#play').textContent = '다시 실행'; this.say(d.dead || `적분을 완료했습니다. ${d.note}, 최대 쿠랑 수 ${d.health.cfl.toFixed(2)}.`); return; }
    if (d.still) { if (this.playing) this.next(); return; }
    if (this.playing && d.adv) { const wait = Math.max(0, 1000 * d.adv / this.rate - (performance.now() - this.t0)); const real = d.adv / Math.max((performance.now() - this.t0 + wait) / 1000, 1e-3); this.real = this.real ? 0.9 * this.real + 0.1 * real : real; $('#real').textContent = this.real < 0.7 * this.rate ? '계산이 따라가지 못해 더 느리게 진행 중' : ''; setTimeout(() => this.next(), wait); } else if (this.playing) this.next(); // 다시 시작한 뒤의 첫 장면
  }
  setField(k) { this.field = this.c.fields.find(f => f.key === k); if (this.busy) return; this.busy = true; this.worker.postMessage({ type: 'redraw', fields: this.need(), run: this.run }); }
  draw() {
    if (!this.fr) return; const f = this.field, data = this.fr.f[f.key]; if (!data) return; const max = num(f.max, this.active);
    const on = id => $('#' + id)?.checked;
    const o = { field: f, max, contour: on('contour') ? { ...this.c.contour, step: num(this.c.contour.step, this.active) } : null, particles: on('particles'), arrows: on('arrows'), vscale: this.c.vscale(this.active), pins: this.c.pins?.(this.active) }; this.sec.draw(this.fr, o); const v = this.c.hov; this.sw?.draw(this.fr, v ? { field: { key: v.key }, max: v.max, contour: v.contour, arrows: v.arrows, vscale: v.vscale } : o);
    const k = f.key + max; if (this.lgk !== k) { this.lgk = k; const x = $('#lg').getContext('2d'), L = lut(f.kind), n = L.length / 3; for (let i = 0; i < 220; i++) { const j = 3 * Math.floor(i / 220 * n); x.fillStyle = `rgb(${L[j]},${L[j + 1]},${L[j + 2]})`; x.fillRect(i, 0, 1, 12); }
      const sc = f.scale || 1; $('#lo').textContent = f.kind === 'seq' || f.kind === 'wind' ? '0' : fmt(-max * sc); $('#hi').textContent = `${fmt(max * sc)} ${f.unit}`; $('#say').textContent = f.say; inline($('#say')); }
  }
  say(t) { $('#msg').textContent = t; inline($('#msg')); }
  csv() {
    if (!this.log.length) return this.say('저장할 결과가 없습니다. 실험을 먼저 실행해야 합니다.'); const ks = Object.keys(this.log[0][1]);
    const t = ['# ' + JSON.stringify(this.active), ['time_s', ...ks].join(','), ...this.log.map(([t, d]) => [t.toFixed(2), ...ks.map(k => Number.isFinite(d[k]) ? +d[k].toPrecision(6) : '')].join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv' })); a.download = `${this.m.id}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  close() { this.worker.terminate(); this.ro.disconnect(); }
}

/** 검증 미달 항목이 있는 탭은 맨 위에서 먼저 알린다. 모두 알려진 미달(ui/misses.js)이면 짧은 이름으로 적는다 */
function trial(rep, known = []) {
  if (!rep) return '<p class="trial"><b>검증이 완료되지 않은 실험입니다.</b> 검증 보고서가 없습니다.</p>';
  const { bad, unknown } = misses(rep, known); if (!bad.length) return '';
  if (!unknown.length) return `<p class="trial"><b>검증 항목 ${rep.rows.filter(r => r.pass !== null).length}개 가운데 ${bad.length}개가 합격 기준에 미치지 못합니다.</b> ${known.map(m => m.text).join(', ')}. 결과에 주는 영향은 페이지 아래의 ‘모델의 한계’에, 값은 ‘자세히 보기’에 있습니다.</p>`;
  return `<p class="trial"><b>검증이 완료되지 않은 실험입니다.</b> 검증 항목 ${bad.length}개가 허용 범위를 벗어났습니다: ${bad.map(r => esc(r.name)).join(' / ')}. 상세한 값은 페이지 하단의 ‘자세히 보기’에 있습니다.</p>`;
}

/** 검증 요약 한 줄. 누르면 설명과 표가 펼쳐진다 */
function proof(rep, trust) {
  if (!rep) return '<p class="note">검증 보고서를 불러오지 못했습니다.</p>';
  const n = v => rep.rows.filter(r => r.pass === v).length, bad = n(false);
  return `<details class="proof"><summary>검증 ${n(true)}개 항목 통과${bad ? `, <span class="no">${bad}개 미달</span>` : ''} · <span class="more"></span></summary><p class="trust">${trust}</p>${table(rep)}</details>`;
}

function table(rep) {
  const mark = r => r.pass === null ? '<span class="ref">비교</span>' : r.pass ? '<span class="ok">✓ 통과</span>' : '<span class="no">✗ 미달</span>';
  return `<div class="tw"><table><thead><tr><th>검증 항목</th><th>기준값</th><th>모의값</th><th>허용 범위</th><th>판정</th></tr></thead><tbody>${rep.rows.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.ref)}</td><td>${esc(r.got)}</td><td>${esc(r.tol)}</td><td>${mark(r)}</td></tr>`).join('')}</tbody></table></div><p class="note">${esc(rep.date)} 수행. 허용 범위는 계산 이전에 설정했습니다.</p>`;
}

const load = (f, n = 1) => fetch(f, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => n ? new Promise(ok => setTimeout(ok, 300)).then(() => load(f, n - 1)) : null), report = id => load(`data/${id}.json`);
let turns = 0;
async function route() {
  const id = location.hash.slice(1), sim = SIMS.find(s => s.id === id && s.ready), turn = ++turns;
  lab?.close(); lab = window.__lab = null; leave?.(); leave = null; tabs(sim ? sim.scale : id);
  if (!sim) { // 첫 화면. #meso처럼 규모 이름이면 그 자리로 내려간다
    const open = SIMS.filter(s => s.ready), got = await Promise.all(open.map(async s => ({ s, rep: await report(s.id), m: await loadModel(s.id), c: await loadContent(s.id), snap: await load(`data/snap/${s.id}.json`) }))); if (turn !== turns) return;
    document.title = '기상 현상 실험실'; leave = home(main, got);
    const g = document.getElementById('scale-' + id); if (g) g.scrollIntoView({ block: 'start' }); else scrollTo(0, 0); return;
  }
  const [m, c, rep] = await Promise.all([loadModel(sim.id), loadContent(sim.id), report(sim.id)]); if (turn !== turns) return;
  document.title = `${c.title} | 기상 현상 실험실`; lab = window.__lab = new Lab(m, c, rep); scrollTo(0, 0);
}
addEventListener('hashchange', route); export const ready = route(); // 실패하면 index.html이 다시 연다
