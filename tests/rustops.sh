#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
core=$(realpath "${1:-$root/../thehole}")
profile=${PROFILE:-debug}
if [[ ${2:-} != isolated ]]; then
    exec unshare --user --map-root-user --net bash "$0" "$core" isolated
fi
ip link set lo up
export PATH="$core/target/$profile:$PATH"
TMPDIR=$(mktemp -d)
export TMPDIR
cd "$TMPDIR"
cleanup() {
    for pid in "${panel:-}" "${server:-}"; do
        if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
    done
    wait || true
    rm -rf -- "${TMPDIR:?}"
}
trap cleanup EXIT
export DIDVAN_ZURVAN_TOKEN=$(openssl rand -hex 32)
export DIDVAN_MASTER_KEY=$(openssl rand -hex 32)
export DIDVAN_INIT_USERNAME=admin DIDVAN_INIT_PASSWORD=$(openssl rand -hex 16)
export DIDVAN_DATABASE_URL="sqlite://$TMPDIR/didvan.db" DIDVAN_LISTEN=127.0.0.1:8443
export GOZAR_EXTERNAL_CORE=1 DIDVAN_ZURVAN_API=http://127.0.0.1:9090
export NO_PROXY='*'
start_core() {
    THEHOLE_STACK_API=1 THEHOLE_LEDGER="$TMPDIR/core.ledger" sh "$core/packaging/stack.sh" &
    server=$!
    curl -fsS --retry 10 --retry-connrefused --retry-delay 1 "$DIDVAN_ZURVAN_API/health" >/dev/null
}
start_panel() {
    "$root/target/$profile/didvan-server" &
    panel=$!
    curl -fsS --retry 25 --retry-connrefused --retry-delay 1 http://127.0.0.1:8443/health
}
identity() {
    curl -fsS -H "Authorization: Bearer $DIDVAN_ZURVAN_TOKEN" "$DIDVAN_ZURVAN_API/api/v1/stats/snapshot" |
        python3 -c 'import json,sys; data=json.load(sys.stdin); assert data["durable"] and data["applied_lease"]; print(data["runtime_id"])'
}
start_core
test "$(curl -s -o /dev/null -w '%{http_code}' "$DIDVAN_ZURVAN_API/api/v1/stats/snapshot")" = 401
start_panel
first=$(identity)
kill "$server"
wait "$server" || true
server=''
test "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8443/health)" = 503
kill "$panel"
wait "$panel" || true
panel=''
test -s didvan.db
test -s core.ledger
start_core
start_panel
test "$first" = "$(identity)"
echo "RustOps pair passed"
