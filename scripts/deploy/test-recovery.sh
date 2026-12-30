#!/usr/bin/env bash
# Exercise the installed wrapper in an empty folder with no Docker or network.
set -euo pipefail
ctl="$(cd "$(dirname "$0")"/../.. && pwd)/deploy/dreamward-ctl"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
# Supply the interactive confirmation and replace release downloads with local fixtures.
sed -e 's|< /dev/tty|< confirmation|' \
    -e '/^fetch_deploy_files() {/a\  cp docker-compose.yml docker-compose.yml.prev; return 0' \
    "$ctl" > dreamward-ctl
echo restore > confirmation
echo current > docker-compose.yml

docker() {
  local version
  version=$(sed -n 's/^DREAMWARD_VERSION=//p' .env)
  echo "$version $*" >> calls
  case "$*" in
    *" -c "*)
      if [ "$scenario" = unavailable ] && [[ "$*" != *"-f docker-compose.yml.prev"* ]]; then return 1; fi
      if [[ "$scenario" == snapshot* ]] || { [ "$scenario" = unhealthy ] && [ "$version" = 1.1.0 ]; }; then echo snapshot; fi ;;
    *"stop api web") [ "$scenario" != stop-failed ] ;;
    *"admin.js restore "*) [[ "$scenario" != *restore-failed ]] ;;
    *"ps --status exited"*) echo exited ;;
    *"up -d"|*"admin.js backup"|*"logs --tail"*|*"pull") return 0 ;;
    *) echo "Unexpected Docker invocation" >&2; return 1 ;;
  esac
}
curl() {
  [[ "$*" == *"/api/health"* ]] || return 1
  [ "$scenario" != unhealthy ] || return 1
  printf '{"version":"%s"}' "$(sed -n 's/^DREAMWARD_VERSION=//p' .env)"
}
export -f docker curl

run_case() {
  local expected=$2 status=0
  export scenario=$1
  shift 2
  echo "Testing $scenario $*"
  echo DREAMWARD_VERSION=1.0.0 > .env
  printf "PREV_VERSION=0.9.1\nRUNS_BEFORE=''\n" > .ctl-state
  echo previous > docker-compose.yml.prev
  : > calls
  bash dreamward-ctl "$@" > result 2>&1 || status=$?
  if [ "$status" != "$expected" ]; then cat result calls; exit 1; fi
}
absent() { if grep -Fq -- "$1" calls; then cat calls; exit 1; fi; }
check_paused() {
  grep -q 'inbound and outbound traffic blocked' result
  grep -q 'external jobs stopped' result
  grep -q 'scheduled backups, AI routines and automatic changes' result
  grep -q 'only after operator approval' result
  grep -q 'run --rm --no-deps --pull never api node dist/scripts/admin.js restore' calls
  if grep -q 'up -d' result; then cat result; exit 1; fi
  if sed -n '/admin.js restore/,$p' calls | grep -q 'up -d'; then cat calls; exit 1; fi
}
run_case manual 0 restore snapshots/sample --user 3
grep -Fq 'restore /backups/snapshots/sample --user 3 --yes' calls
grep -q 'manual restart' result
absent 'up -d'
check_paused
run_case stop-failed 1 restore snapshots/sample
absent 'admin.js restore'
absent 'up -d'
run_case restore-failed 1 restore snapshots/sample
absent 'up -d'
run_case snapshot 0 rollback
check_paused
grep -q '^1.0.0 .*admin.js restore /backups/pre-upgrade/snapshot --yes' calls
grep -q '^DREAMWARD_VERSION=0.9.1$' .env
absent 'up -d'
run_case snapshot-restore-failed 1 rollback
grep -q '^DREAMWARD_VERSION=1.0.0$' .env
test -f .ctl-state
absent 'up -d'
for mode in normal unavailable; do
  run_case "$mode" 0 rollback
  absent 'admin.js restore'
  grep -q '^0.9.1 compose up -d' calls
done
run_case healthy 0 update 1.1.0
grep -q '^1.1.0 compose up -d' calls
absent 'admin.js restore'
run_case unhealthy 2 update 1.1.0
grep -q '^1.1.0 .*admin.js restore /backups/pre-upgrade/snapshot --yes' calls
check_paused
absent '0.9.1 compose up -d'
echo 'Recovery wrapper passed'
