# 기상 현상 실험실

로스비파, 온대저기압, 돌풍전선, 토네이도 같은 기상 현상을 브라우저에서 **지배방정식을 직접 풀어** 보여주는 교육용 웹사이트입니다.
화면의 바람, 온도, 기압, 공기 입자는 모두 방정식의 수치해입니다. 규모마다 알맞은 방정식을 씁니다.

| 탭 | 방정식 | 상태 |
|---|---|---|
| 로스비파 (행성규모) | 구면 순압 와도방정식 | 사용 가능 |
| 온대저기압 (종관규모) | 두 층 준지균 | 사용 가능 |
| 돌풍전선 (중규모) | 비정역학 압축성 | 사용 가능 |
| 토네이도 형성 (중규모) | 비정역학 압축성, 축대칭 | 사용 가능 |
| 산악파와 강풍 (중규모) | 비정역학 압축성, 지형 좌표 | 사용 가능 |
| 대류셀 생애주기, 스콜선, 해륙풍 | | 준비 중 |

검증 결과는 `docs/verification/`에 탭마다 있습니다.

## 실행

```bash
python3 -m http.server 8930 -d web   # http://localhost:8930
npm test                             # 빠른 물리 시험 (약 1분)
npm run verify                       # 문헌 벤치마크와 보고서 (처음은 1시간 안팎, 바뀐 계산만 다시 함)
npm run lint                         # 하네스 검사
node scripts/smoke.mjs gust-front    # 실제 Chrome으로 화면 시험
```

검증과 첫 화면 그림 계산은 리눅스 서버에서 `conda env create -f environment.yml`로 환경을 만든 뒤 `scripts/verify_server.sh <브랜치>`로 돌립니다. 입력이 같은 계산은 이전 결과를 다시 쓰며, `--fresh`를 붙이면 모두 다시 계산합니다.

외부 라이브러리와 빌드 과정이 없습니다. 파일을 더블클릭하면 브라우저 보안 때문에 열리지 않으므로 위처럼 웹서버로 여세요.
Node 22 이상, Python 교차 검증에는 numpy와 scipy가 필요합니다.

## 문서

- 계획 `docs/plans/`, 물리 명세 `docs/specs/`, 검토 기록 `docs/reviews/`, 구조 `ARCHITECTURE.md`

교육용 이상화 모델입니다. 실제 예보나 방재 판단에 쓰지 마세요.

화면 디자인은 [Hallmark](https://github.com/Nutlope/hallmark)(MIT)의 규칙을 따라 일기도를 바탕으로 만들었고, 글꼴은 IBM Plex(OFL)를 줄여 이름을 바꾼 것입니다 (`web/fonts/OFL.txt`).

제작: Hyeonsik Yoon (gusdbs16@knu.ac.kr)
