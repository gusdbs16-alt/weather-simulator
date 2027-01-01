// 「계산 방법과 해석」의 식을 짧은 표기에서 MathML로 바꾼다 (content.js의 how 전용).
// 표기: 낱글자는 기울임 변수, 'max'처럼 따옴표로 묶으면 바로 선 글자, *u는 굵은 벡터, {분자|분모}는 분수, {…}는 묶음, (…)와 […]는 괄호, _와 ^는 아래·위 첨자, ′은 바로 앞 글자에 붙는다, u̅처럼 결합 문자는 윗줄.
const OPS = new Set('=+−·×|,∂∇∫∑√≈≤≥/⟨⟩');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 굵은 벡터 글자. 크롬은 mathvariant="bold"를 지원하지 않으므로 유니코드의 굵은 수학 글자를 쓴다 */
const bold = c => c === 'ω' ? '𝛚' : String.fromCodePoint(/[a-z]/.test(c) ? c.charCodeAt(0) - 97 + 0x1D41A : c.charCodeAt(0) - 65 + 0x1D400);

/** 짧은 표기 하나를 <mrow>…</mrow>로 */
export function row(src) {
  const s = [...src]; let i = 0;
  const bad = m => { throw new Error(`식 표기 오류 (${m}): ${src}`); };
  const marks = x => { // 윗줄, 프라임, 첨자
    if (s[i] === '\u0304' || s[i] === '\u0305') { i++; x = `<mover accent="true">${x}<mo>‾</mo></mover>`; }
    if (s[i] === '′' || s[i] === '″') x = `<mrow>${x}<mo lspace="0" rspace="0">${s[i++]}</mo></mrow>`;
    let sub = '', sup = '';
    while (s[i] === '_' || s[i] === '^') { const k = s[i++], a = atom(); if (k === '_') sub = a; else sup = a; }
    return sub && sup ? `<msubsup>${x}${sub}${sup}</msubsup>` : sub ? `<msub>${x}${sub}</msub>` : sup ? `<msup>${x}${sup}</msup>` : x;
  };
  function atom() {
    const c = s[i++]; if (c === undefined) bad('끝');
    if (c === '{') { const a = seq('|}'); if (s[i - 1] === '}') return `<mrow>${a}</mrow>`; const b = seq('}'); return `<mfrac><mrow>${a}</mrow><mrow>${b}</mrow></mfrac>`; }
    if (c === "'") { let w = ''; while (s[i] !== "'") { if (i >= s.length) bad('따옴표'); w += s[i++]; } i++; return `<mi mathvariant="normal">${esc(w)}</mi>`; }
    if (c === '*') return `<mi>${bold(s[i++])}</mi>`;
    if (/[0-9]/.test(c)) { let w = c; while (/[0-9.]/.test(s[i] || '')) w += s[i++]; return `<mn>${w}</mn>`; }
    if (c === '(' || c === '[') { // 분수가 들어 있을 때만 괄호를 키운다
      const e = c === '(' ? ')' : ']', a = seq(e), k = a.includes('<mfrac>') ? '' : ' stretchy="false"'; return `<mrow><mo${k}>${c}</mo>${a}<mo${k}>${e}</mo></mrow>`; }
    if (OPS.has(c)) return c === '∂' || c === '∇' ? `<mo rspace="0">${c}</mo>` : `<mo>${esc(c)}</mo>`;
    if (/\p{L}/u.test(c)) return `<mi>${c}</mi>`;
    return bad(c);
  }
  function seq(end) {
    let o = '';
    for (;;) {
      if (i >= s.length) { if (end) bad('괄호'); return o; }
      if (end.includes(s[i])) { i++; return o; }
      if (s[i] === ' ') { i++; continue; }
      if (s[i] === ';') { i++; o += '<mspace width="1em"></mspace>'; continue; }
      o += s[i] === '−' && (!o || /<mo>[=(,]<\/mo>$/.test(o)) ? (i++, '<mo form="prefix">−</mo>') : marks(atom()); // 등호 뒤의 −는 부호다
    }
  }
  return `<mrow>${seq('')}</mrow>`;
}
/** 식 여러 줄 */
export const eqs = (...a) => a.map(s => `<div class="eq"><math display="block">${row(s)}</math></div>`).join('');
