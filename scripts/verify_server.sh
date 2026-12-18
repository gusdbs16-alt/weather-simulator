#!/usr/bin/env bash
# 공용 서버에서 빠른 시험, 검증, 첫 화면 그림 계산을 돌리고 결과 파일만 같은 브랜치에 커밋·push한다.
# 사용: scripts/verify_server.sh <브랜치> [--fresh] [gust-front tornado ...]   (탭을 안 적으면 모두)
# 입력이 같은 계산은 tmp/verify-cache/의 이전 결과를 다시 쓴다. --fresh는 모두 다시 계산한다.
# CPU는 VERIFY_CPUS개(기본 32)로 묶고 우선순위를 낮춘다. 코드는 서버에서 고치지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."
branch=${1:?브랜치 이름이 필요합니다}; shift
cpus=${VERIFY_CPUS:-32}; env_bin=${WEATHER_ENV:-$HOME/miniforge3/envs/weather}/bin
export PATH="$env_bin:$PATH" PYTHON="$env_bin/python" VERIFY_JOBS=$cpus
export OMP_NUM_THREADS=$cpus OPENBLAS_NUM_THREADS=$cpus LP_NUM_THREADS=$cpus   # LP: 그래픽카드 없이 WebGPU를 CPU로 실행하는 llvmpipe의 스레드 수

exec 9>.git/verify.lock; flock -n 9 || { echo "이미 검증이 돌고 있습니다."; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "커밋하지 않은 변경이 있어 멈춥니다."; git status --short; exit 1; }
git fetch -q origin; git switch -q "$branch"; git merge -q --ff-only "origin/$branch"
[ -d node_modules/webgpu ] && [ node_modules/.package-lock.json -nt package-lock.json ] || npm ci --silent   # 시험용 WebGPU(Dawn). 웹페이지는 쓰지 않는다
code=$(git rev-parse --short HEAD); echo "$(date '+%F %T') $branch $code 검증 시작, CPU $cpus개"

low="nice -n 10 taskset -c 0-$((cpus - 1))"
$low node --test tests/
$low node scripts/verify.mjs "$@"
$low node scripts/snapshots.mjs "$@"

git add web/data docs/verification
if git diff --cached --quiet; then echo "결과가 이전과 같습니다."; else
  git commit -qm "검증 결과 갱신 ($code)"
  git push -q origin "$branch" || { echo "검증하는 동안 브랜치가 바뀌었습니다. 새 코드로 다시 검증하세요."; git reset -q --hard "origin/$branch"; exit 1; }
fi
node scripts/lint_harness.mjs || true   # 미달이 있으면 여기에 보인다. main에 합칠지는 사람이 판단한다
echo "$(date '+%F %T') 끝"
