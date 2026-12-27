/**
 * 알려진 미달: 사용자가 합격 기준에 미달인 채로 공개하기로 정한 검증 항목 (content.js의 misses: [{ name, got, text }]).
 * 항목 이름의 앞부분(name)과 보고서에 적힌 값(got)이 모두 같아야 인정한다. 값이 달라지거나 새 미달이 생기면 인정하지 않는다.
 * 반환: { bad: 미달 행, unknown: 목록에 없는 미달 행, stale: 보고서의 미달과 맞지 않는 목록의 항목 }
 */
export function misses(rep, list = []) {
  const bad = rep.rows.filter(r => r.pass === false), hit = (r, m) => r.name.startsWith(m.name) && r.got === m.got;
  return { bad, unknown: bad.filter(r => !list.some(m => hit(r, m))), stale: list.filter(m => bad.filter(r => hit(r, m)).length !== 1) };
}
