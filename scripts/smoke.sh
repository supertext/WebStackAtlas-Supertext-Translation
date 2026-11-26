#!/usr/bin/env bash
# Smoke test: the built service (dist/) against the stand-ins, the way the page uses it:
# sign in through the Person Service stand-in (Sue, SuperAdmin), then the page API with the
# session cookie: the page's headers, a Tranco download, a trial run against the scan stand-in's
# DNS, fake sites and Zefix, the CSV and the activity log; finally the log is checked for secrets.
# Uses DATABASE_URL if set (else the memory store). Run `npm run build` first. See docs/DEVELOPER.md → Tests.
set -euo pipefail
cd "$(dirname "$0")/.."

work=$(mktemp -d)
pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

port=${SMOKE_PORT:-18542}
scan_port=${STANDIN_SCAN_PORT:-18544}
oidc_port=${STANDIN_OIDC_PORT:-18545}
STANDIN_SCAN_PORT=$scan_port STANDIN_OIDC_PORT=$oidc_port STANDIN_OIDC_AUTO=sue node --import tsx tests/standin/server.ts >"$work/standin.log" 2>&1 &
pids+=($!)
for _ in $(seq 50); do grep -q "issuer" "$work/standin.log" && break; sleep 0.2; done
grep -q "issuer" "$work/standin.log" || { echo "The stand-ins didn't start (ports in use?)." >&2; cat "$work/standin.log" >&2; exit 1; }

session_secret="smoke-session-secret-$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
PORT=$port PUBLIC_URL="http://127.0.0.1:$port" \
  SCAN_BASE_URL_FOR_TESTS="http://127.0.0.1:$scan_port" SCAN_DNS=doh \
  OIDC_ISSUER="http://127.0.0.1:$oidc_port/person" OIDC_CLIENT_ID=Supertext.PluginHealth.Admin.UI \
  SESSION_SECRET="$session_secret" \
  DATABASE_URL="${DATABASE_URL:-}" node dist/server.js >"$work/app.log" 2>&1 &
pids+=($!)
base="http://127.0.0.1:$port"
for _ in $(seq 50); do curl -sf "$base/health" >/dev/null 2>&1 && break; sleep 0.2; done
curl -sf "$base/health" >/dev/null || { cat "$work/app.log"; exit 1; }

fail() { echo "SMOKE FAILED: $*" >&2; echo "--- app log" >&2; cat "$work/app.log" >&2; exit 1; }
field() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const v=($1)(JSON.parse(s));console.log(v===undefined?'':v)})"; }

# The page: public files with a strict CSP; its API refuses everyone not signed in.
curl -sfI "$base/ui/system-scan" | grep -qi "content-security-policy: default-src 'none'" || fail "page headers"
[ "$(curl -s -o /dev/null -w '%{redirect_url}' "$base/")" = "$base/ui/system-scan" ] || fail "/ redirect"
[ "$(curl -s -o /dev/null -H 'X-System-Scan-UI: 1' -w '%{http_code}' "$base/ui/system-scan/api/jobs")" = 401 ] || fail "page API without session"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$base/v1/tools")" = 404 ] || fail "no token API"

# Supertext sign-in (the Person Service stand-in signs Sue in): login → Person Service → callback.
jar="$work/cookies.txt"
authorize=$(curl -s -o /dev/null -c "$jar" -w '%{redirect_url}' "$base/auth/login?next=/ui/system-scan")
case "$authorize" in "http://127.0.0.1:$oidc_port/person/connect/authorize?"*) ;; *) fail "sign-in start: $authorize" ;; esac
callback=$(curl -s -o /dev/null -w '%{redirect_url}' "$authorize")
landing=$(curl -s -o /dev/null -b "$jar" -c "$jar" -w '%{redirect_url}' "$callback")
[ "$landing" = "$base/ui/system-scan" ] || fail "sign-in callback: $landing"
curl -s -b "$jar" "$base/auth/status" | grep -q '"superAdmin":true' || fail "sign-in status"

api() { curl -s -b "$jar" -H 'X-System-Scan-UI: 1' -H "Origin: $base" "$@"; }
[ "$(api -o /dev/null -w '%{http_code}' "$base/ui/system-scan/api/jobs")" = 200 ] || fail "page API with session"
[ "$(curl -s -o /dev/null -b "$jar" -w '%{http_code}' "$base/ui/system-scan/api/jobs")" = 403 ] || fail "page API without header"

# A list from the Tranco stand-in.
[ "$(api -o /dev/null -w '%{http_code}' -X POST "$base/ui/system-scan/api/lists/tranco/refresh")" = 202 ] || fail "refresh start"
for _ in $(seq 100); do
  running=$(api "$base/ui/system-scan/api/lists" | field "b=>{const l=b.lists.find(x=>x.id==='tranco');return l.refresh&&l.refresh.running?'yes':'no:'+l.count}")
  [ "$running" = yes ] || break
  sleep 0.2
done
[ "$running" = "no:6" ] || fail "refresh: $running"

# A trial run with Zefix, then the CSV.
job=$(api -H 'Content-Type: application/json' -X POST "$base/ui/system-scan/api/jobs" --data '{"list":"tranco","trial":6}' | field "b=>b.job.id")
[ -n "$job" ] || fail "trial start"
for _ in $(seq 200); do
  status=$(api "$base/ui/system-scan/api/jobs/$job" | field "b=>b.job.status")
  [ "$status" = done ] && break
  sleep 0.2
done
[ "$status" = done ] || fail "trial: $status"
api "$base/ui/system-scan/api/jobs/$job/results.csv" -o "$work/scan.csv"
for t in mailchimp wordpress shopify hubspot; do grep -q "$t" "$work/scan.csv" || fail "found no $t"; done
grep -q "Supertext AG" "$work/scan.csv" || fail "Zefix company"
api "$base/ui/system-scan/api/activity?source=system-scan" | grep -q "Tranco top sites: done" || fail "activity log"
[ "$(api "$base/ui/system-scan/api/activity?level=error" | field "b=>b.entries.length")" = 0 ] || fail "activity: unexpected errors"

# Nothing secret in the service's log.
logs=$(cat "$work/app.log")
grep -qF "$session_secret" <<<"$logs" && fail "session secret in log"
grep -qE "code=|state=|v2\.|eyJ" <<<"$logs" && fail "sign-in code, state, cookie or ID token in log"

echo "Smoke test passed."
