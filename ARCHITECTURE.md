# 구조

```
web/core/solver.js    방정식과 수치기법. 화면도 현상도 모른다
web/core/worker.js    Web Worker. 화면이 요청한 시간만큼 적분하고 필드·입자·진단을 보낸다
web/sims/registry.js  규모(행성·종관·중·미)와 현상 목록
web/sims/<id>/model.js    초기조건, 경계조건, 조절값 범위, 진단 (시험과 화면이 함께 사용)
web/sims/<id>/content.js  설명, 색 필드, 그래프, 실험 과제, 한계, 참고문헌
web/ui/               첫 화면(규모별 목록)과 그리기 (색, 단면, 시계열)
web/css/tokens.css    색·글꼴·간격. 다른 파일에는 값을 직접 쓰지 않는다 (docs/design.md)
web/app.js            화면 전환과 실험 화면
web/data/<id>.json    검증 결과. scripts/verify.mjs가 만든다. 손으로 고치지 않는다
tests/cases.mjs       검증 사례. 빠른 시험과 보고서가 함께 쓴다
verify/               JS와 독립된 Python 계산
```

의존 방향은 `core ← sims ← ui/app` 한쪽이다. `core`는 다른 폴더를 import하지 않는다 (worker.js의 탭 불러오기만 예외).

## 탭 추가 순서

1. `docs/specs/`에 물리 명세와 **합격 기준**을 먼저 쓴다.
2. 솔버에 새 물리가 필요하면 `core/` 브랜치에서 추가하고 단위 시험을 붙인다.
3. `web/sims/<id>/model.js`, `content.js`를 만들고 `tests/cases.mjs`에 벤치마크를 넣는다.
4. `npm run verify`로 보고서를 만든다. 미달 항목이 있으면 `registry.js`의 `ready`를 `true`로 바꾸지 않는다.
5. `npm test`, `npm run lint`, `node scripts/smoke.mjs <id>`를 통과시키고 적대적 검토를 받는다.
