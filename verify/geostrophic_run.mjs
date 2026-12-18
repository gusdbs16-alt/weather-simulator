// 지균 조절 한 경우를 계산해 JSON으로 낸다 (verify/geostrophic-adjustment.mjs가 여러 개를 따로 프로세스로 돌린다)
// 사용: node verify/geostrophic_run.mjs '<JSON: {"what":"adjust","p":{...},"o":{...}} | {"what":"dispersion","lam":…} | {"what":"conserve"}>'
import * as T from '../tests/geostrophic-adjustment.mjs';
const a = JSON.parse(process.argv[2]);
const r = a.what === 'adjust' ? T.adjust(a.p, a.o || {}) : a.what === 'dispersion' ? T.dispersion(a.lam) : T.conserve();
console.log(JSON.stringify(r));
