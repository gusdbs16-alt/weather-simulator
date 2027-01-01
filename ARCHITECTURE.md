# 구조

```
web/core/solver.js    비정역학 압축성 솔버 (x–z 평면, 축대칭). 화면도 현상도 모른다
web/core/fft.js       지도형 모델이 함께 쓰는 FFT
web/core/sphere.js    구면 순압 와도방정식 (로스비파)
web/core/qg.js        두 층 준지균 모델 (온대저기압)
web/core/particles.js 단면 모델의 공기 입자 이동
web/core/worker.js    Web Worker. 화면이 요청한 시간만큼 적분하고 필드·입자·진단을 보낸다
web/sims/registry.js  규모(행성·종관·중·미)와 현상 목록
web/sims/<id>/model.js    초기조건, 경계조건, 조절값 범위, 진단 (시험과 화면이 함께 사용)
web/sims/tornado/physics.js  토네이도의 물리 설정. 긴 계산은 이 파일과 솔버에만 의존한다
web/sims/thermal/physics.js  열기포의 물리 설정 (공통 솔버의 축대칭 형태)
web/sims/enso/physics.js     적도 해양–대기 결합 모델 (모드 전개, 이 탭 전용)
web/sims/turbulence/gpu.js   3차원 유사 스펙트럼 솔버 (WebGPU). 화면을 모르며 브라우저와 Node(시험)가 같은 WGSL을 쓴다
web/sims/turbulence/worker.js 난류 탭의 작업자. core/worker.js와 같은 메시지. WebGPU가 없으면 저장된 기본 실험을 재생
web/sims/<id>/content.js  설명, 색 필드, 그래프, 계산 방법과 해석(how), 실험 과제, 한계, 참고문헌
web/sims/eq.js        how의 식을 짧은 표기에서 MathML로 바꾼다
web/ui/               첫 화면과 그리기 (색, 단면·지도, 지구본, 등치선, 시계열, 3차원 볼륨, 스펙트럼)
web/css/tokens.css    색·글꼴·간격. 다른 파일에는 값을 직접 쓰지 않는다 (docs/design.md)
web/app.js            화면 전환과 실험 화면
web/radar/index.html  강수 레이더 모의 관측. 다른 프로젝트(81.PAR_MAKE)의 sim/build_web.py --site가 만든다. 여기서 고치지 않는다. 디자인은 web/css를 그대로 쓴다
web/data/<id>.json    검증 결과. scripts/verify.mjs가 만든다. 손으로 고치지 않는다
web/data/snap/        첫 화면 그림에 쓰는 계산 결과. scripts/snapshots.mjs가 만든다
tests/*.mjs           검증 사례. 빠른 시험과 보고서가 함께 쓴다 (단면 모델은 cases.mjs, 지도형은 현상마다 하나)
verify/               현상별 검증 표(<id>.mjs)와, JS와 독립된 Python 계산
scripts/snap_<id>.mjs 그래픽카드로 푸는 현상의 첫 화면 그림과 재생 자료 (Node의 webgpu 패키지, 서버에서는 CPU 구현 llvmpipe)
scripts/cache.mjs     입력이 같은 계산의 결과를 다시 쓴다 (검증 표, 토네이도 계산 하나하나, 첫 화면 그림)
```

의존 방향은 `core ← sims ← ui/app` 한쪽이다. `core`는 다른 폴더를 import하지 않는다 (worker.js의 탭 불러오기만 예외).

모델이 worker에 주는 객체는 `t`, `cfg.dt`, `step()`, `field(이름)`, `health()`를 갖는다. 지도형 모델은 `grid()`(격자)와 `move(입자, dt)`도 갖고, model.js에 `kind: 'map'`과 `note()`(끝났을 때 보여 줄 문장)를 둔다.

## 탭 추가 순서

1. `docs/specs/`에 물리 명세와 **합격 기준**을 먼저 쓴다.
2. 솔버에 새 물리가 필요하면 `core/` 브랜치에서 추가하고 단위 시험을 붙인다.
3. `web/sims/<id>/model.js`, `content.js`를 만들고 `tests/<id>.mjs`에 벤치마크, `verify/<id>.mjs`에 검증 표를 넣는다. `scripts/verify.mjs`의 목록에도 추가한다.
4. content.js의 `figure`에 첫 화면 그림을 정한다. 커밋해 push한 뒤 서버에서 `scripts/verify_server.sh <브랜치> <id>`를 돌리면 보고서와 그림이 만들어진다. 미달 항목이 있으면 `registry.js`의 `ready`를 `true`로 바꾸지 않는다. 사용자가 미달인 채로 공개하기로 정한 항목만 content.js의 `misses`에 적어 예외로 둔다.
5. `npm test`, `npm run lint`, `node scripts/smoke.mjs <id>`를 통과시키고 적대적 검토를 받는다.
