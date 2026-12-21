// 본문 속 수식 표기를 다듬는다. 설명 글에는 q_v0, U_s처럼 밑줄로 아래첨자를, v̄, ρ̄처럼 결합 문자로 윗줄을 적는데,
// 밑줄은 그대로 보이고 결합 윗줄은 글꼴에 따라 옆 글자로 밀린다. 화면에 넣은 뒤 글자 노드만 바꾼다 (MathML, 링크, 입력 요소, SVG는 건드리지 않음).
const SKIP = new Set(['MATH', 'A', 'SCRIPT', 'STYLE', 'SELECT', 'OPTION', 'TEXTAREA', 'SVG', 'CODE', 'SUB', 'SUP', 'TITLE']);
const PRE = /[ūāēīōŪĀĒĪŌ]/g, HAS = /_|[\u0304\u0305ūāēīōŪĀĒĪŌ]/;
const UNIT = /(\d) (?=(?:m\/s|m²\/s²|m²\/s|km|mm|cm|m|K|Mt|t\/m|hPa|Pa|g\/kg|kg|s|h|°C|W\/m²|J)(?![A-Za-z]))/g; // 숫자와 단위 사이에서 줄을 바꾸지 않는다
const RX = /([A-Za-zα-ωΑ-Ωϑϕ])([\u0304\u0305]?)_([A-Za-z0-9]+)|([A-Za-zα-ωΑ-Ωϑϕ])[\u0304\u0305]/g; // 글자(윗줄)_아래첨자 | 윗줄 글자

const TALL = /[A-ZΑ-Ωbdfhkltθδλβζξ]/; // 대문자와 위로 긴 소문자는 윗줄을 더 높게
const bar = (c, on) => { if (!on) return document.createTextNode(c); const e = document.createElement('span'); e.className = TALL.test(c) ? 'ob up' : 'ob'; e.textContent = c; return e; };

/** root 아래의 글자를 다듬는다 (여러 번 불러도 같다) */
export function inline(root) {
  if (!root) return;
  const skip = n => { for (let p = n.parentNode; p && p !== root.parentNode; p = p.parentNode) if (SKIP.has(p.nodeName.toUpperCase())) return true; return false; };
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), list = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) if (!skip(n)) { const d = n.data.replace(UNIT, '$1\u00a0'); if (d !== n.data) n.data = d; if (HAS.test(d)) list.push(n); }
  for (const n of list) {
    const s = n.data.replace(PRE, c => c.normalize('NFD')), f = document.createDocumentFragment(); let i = 0;
    for (const m of s.matchAll(RX)) {
      f.append(s.slice(i, m.index));
      if (m[1]) { f.append(bar(m[1], m[2])); const b = document.createElement('sub'); b.textContent = m[3]; f.append(b); } else f.append(bar(m[4], true));
      i = m.index + m[0].length;
    }
    f.append(s.slice(i).normalize('NFC')); n.replaceWith(f);
  }
}

// 꾸밀 수 없는 곳(선택 상자, 그림 속 글자)에서는 유니코드 아래첨자로 바꾼다. 아래첨자 글자가 없는 문자가 섞이면 그대로 둔다
const SUBS = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ' };
export const plain = s => s.replace(/([A-Za-zα-ωΑ-Ω][\u0304]?)_([A-Za-z0-9]+)/g, (a, b, c) => [...c].every(x => SUBS[x]) ? b + [...c].map(x => SUBS[x]).join('') : a);
