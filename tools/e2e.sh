#!/usr/bin/env bash
# Holoforge end-to-end API test (HTTP level: nginx -> php-fpm -> MySQL -> queue).
#
#   HF_EMAIL=you@example.com HF_PASSWORD='your-password' HF_WS=<workspace id> bash tools/e2e.sh
#
# Optional: HF_URL (default http://localhost:8080)
# Needs: bash, curl, node (JSON parsing), a running stack with a user created by `php artisan hf:install`.
# It creates its own projects (named e2e-<timestamp>) and deletes them again; nothing else is touched.
# Exit code 0 = every check passed, 1 = at least one failed, 2 = bad usage.
set -u

URL="${HF_URL:-http://localhost:8080}"
API="$URL/api/v1"
EMAIL="${HF_EMAIL:-}"; PASS="${HF_PASSWORD:-}"; WS="${HF_WS:-}"
if [ -z "$EMAIL" ] || [ -z "$PASS" ] || [ -z "$WS" ]; then
  echo "usage: HF_EMAIL=... HF_PASSWORD=... HF_WS=<workspace id> bash tools/e2e.sh" >&2; exit 2
fi
command -v node >/dev/null 2>&1 || { echo "node is required (used to parse JSON)" >&2; exit 2; }
command -v curl >/dev/null 2>&1 || { echo "curl is required" >&2; exit 2; }

cd "$(dirname "$0")/.."
SAMPLE="packages/schema/fixtures/v1_sample.json"
[ -f "$SAMPLE" ] || { echo "missing $SAMPLE (run from a full checkout)" >&2; exit 2; }

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
PASSED=0; FAILED=0; TOKEN=""; CODE=""; BODY=""; PID=""; DUP=""

ok()  { PASSED=$((PASSED + 1)); echo "  ok   $1"; }
bad() { FAILED=$((FAILED + 1)); echo "  FAIL $1"; [ -n "${2:-}" ] && echo "       $2"; return 0; }
summary() { echo; echo "$PASSED passed, $FAILED failed"; [ "$FAILED" -eq 0 ]; }
die() { bad "$1" "${2:-}"; echo "  (aborting: later steps depend on this one)"; summary; exit 1; }

# req METHOD URL [curl args...]  ->  $CODE, $BODY, headers in $T/hdr.   NOAUTH=1 req ... sends no token.
req() {
  local m="$1" u="$2"; shift 2
  local auth=()
  if [ -n "$TOKEN" ] && [ -z "${NOAUTH:-}" ]; then auth=(-H "Authorization: Bearer $TOKEN"); fi
  CODE=$(curl -s -X "$m" -o "$T/body" -D "$T/hdr" -w '%{http_code}' -H 'Accept: application/json' "${auth[@]+"${auth[@]}"}" "$@" "$u" 2>"$T/err") || true
  BODY=$(cat "$T/body")
}
postj() { local u="$1" d="$2"; req POST "$u" -H 'Content-Type: application/json' -d "$d"; }

# jget '<js expression on o>'  -> prints the value of the expression evaluated against the last $BODY
jget() {
  printf '%s' "$BODY" | node -e '
    let d = ""; process.stdin.on("data", c => d += c).on("end", () => {
      try {
        const o = JSON.parse(d);
        const v = (new Function("o", "return (" + process.argv[1] + ")"))(o);
        process.stdout.write(v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
      } catch (e) {}
    });' "$1"
}

# expect NAME ACTUAL EXPECTED
expect() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "expected '$3', got '$2'  (HTTP $CODE) ${BODY:0:300}"; fi; }

ROW="/fixtures/rows/0/8"      # column 8 = intensity ("i") of the first fixture
STAMP="e2e-$(date +%s)"

echo "Holoforge e2e against $API"

echo "Health"
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$URL/up" 2>/dev/null) || true
expect "GET /up answers 200" "$CODE" "200"
[ "$CODE" = "200" ] || die "stack is not reachable at $URL" "is 'docker compose up -d' running and are php/nginx healthy?"

echo "Auth"
NOAUTH=1 postj "$API/auth/login" "{\"email\":\"$EMAIL\",\"password\":\"definitely-wrong-$STAMP\"}"
expect "wrong password is rejected (422 bad_credentials)" "$CODE $(jget o.code)" "422 bad_credentials"
NOAUTH=1 req GET "$API/me"
expect "no token -> 401" "$CODE" "401"
NOAUTH=1 postj "$API/auth/login" "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}"
TOKEN="$(jget o.token)"
[ -n "$TOKEN" ] || die "login" "HTTP $CODE ${BODY:0:300}"
ok "login returns a token"
req GET "$API/me"
expect "GET /me returns the logged-in user" "$(jget o.email)" "$(printf '%s' "$EMAIL" | tr 'A-Z' 'a-z')"
ORIG_LOCALE="$(jget o.locale)"
OTHER_LOCALE=$([ "$ORIG_LOCALE" = "ar" ] && echo en || echo ar)
req PATCH "$API/me" -H 'Content-Type: application/json' -d "{\"locale\":\"$OTHER_LOCALE\"}"
expect "PATCH /me switches locale" "$(jget o.locale)" "$OTHER_LOCALE"
req PATCH "$API/me" -H 'Content-Type: application/json' -d "{\"locale\":\"$ORIG_LOCALE\"}"
expect "locale restored" "$(jget o.locale)" "$ORIG_LOCALE"
req PATCH "$API/me" -H 'Content-Type: application/json' -d '{"locale":"fr"}'
expect "unsupported locale is rejected (422)" "$CODE" "422"

echo "Import"
req POST "$API/workspaces/$WS/projects/import?dry_run=1" -F "file=@$SAMPLE"
expect "dry run: HTTP 200" "$CODE" "200"
expect "dry run: v1 -> v2" "$(jget 'o.report.source_version + ">" + o.report.target_version')" "1>2"
expect "dry run: 3 fixtures, 6 types, 3 materials" "$(jget 'o.report.fixtures + "/" + o.report.fixture_types + "/" + o.report.materials')" "3/6/3"
expect "dry run: legacy units warning" "$(jget 'o.report.warnings.join(",")')" "legacy_intensity_units"
printf '{ not json' > "$T/bad.json"
req POST "$API/workspaces/$WS/projects/import" -F "file=@$T/bad.json"
expect "invalid JSON is rejected (422 bad_json)" "$CODE $(jget o.code)" "422 bad_json"
printf '{"schema":"holoforge.project/9"}' > "$T/new.json"
req POST "$API/workspaces/$WS/projects/import" -F "file=@$T/new.json"
expect "newer schema is rejected (422 schema_too_new)" "$CODE $(jget o.code)" "422 schema_too_new"
req POST "$API/workspaces/00000000000000000000000000/projects/import?dry_run=1" -F "file=@$SAMPLE"
expect "unknown workspace -> 404" "$CODE" "404"
req POST "$API/workspaces/$WS/projects/import" -F "file=@$SAMPLE" -F "name=$STAMP"
PID="$(jget o.project.id)"
[ "$CODE" = "201" ] && [ -n "$PID" ] || die "import creates a project (201)" "HTTP $CODE ${BODY:0:400}"
ok "import creates a project ($PID)"

echo "Projects"
req GET "$API/workspaces/$WS/projects"
expect "project appears in the Projects menu" "$(jget "o.data.some(p => p.id === '$PID')")" "true"
req GET "$API/projects/$PID"
expect "open project: revision 1, schema v2" "$(jget 'o.revision + " " + o.scene.schema')" "1 holoforge.project/2"
ORIG="$(jget 'o.scene.fixtures.rows[0][8]')"
ETAG="$(grep -i '^etag:' "$T/hdr" | tr -d '\r' | sed 's/^[Ee][Tt][Aa][Gg]: *//')"
[ -n "$ETAG" ] && ok "open project sends an ETag" || bad "open project sends an ETag"
req GET "$API/projects/$PID" -H "If-None-Match: $ETAG"
expect "same ETag -> 304" "$CODE" "304"
req PATCH "$API/projects/$PID" -H 'Content-Type: application/json' -d "{\"name\":\"$STAMP renamed\"}"
expect "rename project" "$CODE" "200"
postj "$API/workspaces/$WS/projects" "{\"name\":\"$STAMP blank\"}"
BLANK="$(jget o.id)"
expect "create blank project (201, revision 1)" "$CODE $(jget o.revision)" "201 1"
[ -n "$BLANK" ] && req DELETE "$API/projects/$BLANK"

echo "Revisions"
postj "$API/projects/$PID/revisions" "{\"expected\":1,\"message\":\"brighter\",\"ops\":[{\"op\":\"replace\",\"path\":\"$ROW\",\"value\":9.5}]}"
expect "patch commit -> revision 2 (201)" "$CODE $(jget o.number)" "201 2"
postj "$API/projects/$PID/revisions" "{\"expected\":1,\"ops\":[{\"op\":\"replace\",\"path\":\"$ROW\",\"value\":1}]}"
expect "stale 'expected' -> 409 revision_conflict" "$CODE $(jget o.code)" "409 revision_conflict"
postj "$API/projects/$PID/revisions" '{"expected":2,"ops":[{"op":"replace","path":"/does/not/exist","value":1}]}'
expect "bad patch -> 422 and nothing changes" "$CODE" "422"
req GET "$API/projects/$PID"
expect "head is revision 2 with the new value" "$(jget 'o.revision + " " + o.scene.fixtures.rows[0][8]')" "2 9.5"
req GET "$API/projects/$PID/revisions"
expect "history lists 2 revisions, newest first" "$(jget 'o.data.length + " " + o.data[0].number')" "2 2"
req GET "$API/projects/$PID/revisions/1"
expect "revision 1 is immutable (old value kept)" "$(jget 'o.scene.fixtures.rows[0][8]')" "$ORIG"
req GET "$API/projects/$PID/revisions/99"
expect "missing revision -> 404" "$CODE" "404"
req PUT "$API/projects/$PID/draft" -H 'Content-Type: application/json' -d "{\"base\":2,\"ops\":[{\"op\":\"replace\",\"path\":\"$ROW\",\"value\":3.5}]}"
expect "autosave draft (200, 1 op)" "$CODE $(jget o.op_count)" "200 1"
req GET "$API/projects/$PID/revisions"
expect "autosave creates no revision" "$(jget 'o.data.length')" "2"
postj "$API/projects/$PID/draft/checkpoint" '{"message":"e2e checkpoint"}'
expect "checkpoint turns the draft into revision 3 (201)" "$CODE $(jget o.number)" "201 3"
req GET "$API/projects/$PID/revisions/3"
expect "revision 3 holds the drafted value" "$(jget 'o.scene.fixtures.rows[0][8]')" "3.5"
postj "$API/projects/$PID/revisions/1/restore" '{}'
expect "restore #1 creates revision 4 (201)" "$CODE $(jget o.number)" "201 4"
req GET "$API/projects/$PID"
expect "head is revision 4 with the original value" "$(jget 'o.revision + " " + o.scene.fixtures.rows[0][8]')" "4 $ORIG"

echo "Duplicate"
postj "$API/projects/$PID/duplicate" "{\"name\":\"$STAMP copy\"}"
DUP="$(jget o.id)"
expect "duplicate (201)" "$CODE" "201"
if [ -n "$DUP" ]; then
  req GET "$API/projects/$DUP"
  expect "duplicate starts at revision 1 with the source head" "$(jget 'o.revision + " " + o.scene.fixtures.rows[0][8]')" "1 $ORIG"
fi

echo "Assets"
echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "$T/pixel.png"
req POST "$API/workspaces/$WS/assets" -F "file=@$T/pixel.png" -F "kind=texture" -F "name=$STAMP.png"
SHA="$(jget o.sha256)"
expect "upload PNG (201, image/png)" "$CODE $(jget o.mime)" "201 image/png"
if [ -n "$SHA" ]; then
  GOT=$(curl -s -o "$T/pixel.dl" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/assets/$SHA") || true
  if [ "$GOT" = "200" ] && cmp -s "$T/pixel.png" "$T/pixel.dl"; then ok "download returns identical bytes"; else bad "download returns identical bytes" "HTTP $GOT"; fi
fi
echo 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' | base64 -d > "$T/pixel.gif"     # GIF is not in holoforge.asset_mimes
req POST "$API/workspaces/$WS/assets" -F "file=@$T/pixel.gif" -F "kind=texture"
expect "disallowed file type (GIF) -> 415" "$CODE" "415"

echo "Exports (json_v1 is produced by the queue worker)"
postj "$API/projects/$PID/exports" '{"format":"json_v1"}'
EID="$(jget o.id)"
expect "request json_v1 export (202)" "$CODE" "202"
postj "$API/projects/$PID/exports" '{"format":"nope"}'
expect "unknown export format -> 422" "$CODE" "422"
if [ -n "$EID" ]; then
  ST=""
  for _ in $(seq 1 30); do
    req GET "$API/projects/$PID/exports/$EID"; ST="$(jget o.status)"
    if [ "$ST" = "succeeded" ] || [ "$ST" = "failed" ]; then break; fi
    sleep 1
  done
  if [ "$ST" = "succeeded" ]; then
    ok "export succeeded"
    req GET "$URL$(jget o.download)"
    expect "export downloads as JSON" "$CODE $(jget 'typeof o')" "200 object"
  else
    bad "export succeeded" "status after 30 s: '${ST:-?}'. 'queued' = the worker is not consuming the 'exports' queue (check 'docker compose logs horizon' and that config/horizon.php lists 'exports'); 'failed' = see 'error' in the response: ${BODY:0:300}"
  fi
fi

echo "Cleanup and logout"
[ -n "$DUP" ] && { req DELETE "$API/projects/$DUP"; expect "delete duplicate (204)" "$CODE" "204"; }
req DELETE "$API/projects/$PID"
expect "delete project (204)" "$CODE" "204"
req GET "$API/projects/$PID"
expect "deleted project -> 404" "$CODE" "404"
req POST "$API/auth/logout"
expect "logout" "$CODE" "200"
req GET "$API/me"
expect "token is dead after logout (401)" "$CODE" "401"

summary
