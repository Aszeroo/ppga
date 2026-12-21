#!/usr/bin/env bash
# verify-production.sh  - read-only production health and contract probe.
#
# Checks only PUBLIC endpoints and public DNS: no credentials, no secret
# values, nothing it reads or prints can leak a key (it never opens env
# files). Safe for anyone, any time; run it after every deploy.
#
# Checks:
#   1. /api/health (status ok, no-store, security headers)
#   2. anonymous / redirect (307 /login), /login build markers and security headers
#   3. legacy /th and /en prefixes redirect (307) to prefixless Thai routes
#   4. static metadata routes (/icon.svg, /robots.txt, /sitemap.xml,
#      /manifest.webmanifest), Thai-only robots/sitemap, /foo.txt 404
#   5. audited exports refuse cross-site requests (403 origin_not_allowed)
#   6. anonymous protected routes redirect to /login
#   7. Supabase project host DNS (when a project ref is passed)
#   8. informational x-vercel-id and TTFB probe for /login (warns on iad1)
#
# Usage:
#   scripts/verify-production.sh [supabase-project-ref]
#
# Exit codes: 0 all automated checks pass, 1 some failed, 2 unreachable host.
set -u

BASE="${PPGA_PROD_URL:-https://ppga.vercel.app}"
REF="${1:-}"
fails=0

hr() { printf -- '----------------------------------------\n'; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }
warn() { printf 'WARN %s\n' "$1"; }
pass() { printf 'PASS %s\n' "$1"; }

fetch() { curl -sS -m 20 "$1" 2>/dev/null; }

# Response headers only, CR stripped.
header_block() {
  curl -sS -m 20 -D - -o /dev/null "$1" 2>/dev/null | tr -d '\r'
}

# Normalize a Location header value to an origin-relative path. Accepts both
# relative values (/login) and absolute URLs (https://host/login), ignoring
# any query string or fragment so the path comparison is stable.
location_path() {
  _loc="$1"
  _loc="${_loc%%#*}"
  _loc="${_loc%%\?*}"
  case "$_loc" in
    http://*|https://*)
      _rest="${_loc#*://}"
      case "$_rest" in
        */*) _loc="/${_rest#*/}" ;;
        *) _loc="/" ;;
      esac ;;
  esac
  case "$_loc" in
    '') ;;
    /*) ;;
    *) _loc="/$_loc" ;;
  esac
  if [ "$_loc" != "/" ]; then _loc="${_loc%/}"; fi
  printf '%s' "$_loc"
}

# redirect_check <label> <path> <expected-status> <expected-location-path>
# Uses no-follow request headers; a 200 or a wrong/absent Location fails.
redirect_check() {
  _label="$1"; _path="$2"; _want_code="$3"; _want_loc="$4"
  _resp="$(curl -sS -m 20 -D - -o /dev/null "$BASE$_path" 2>/dev/null | tr -d '\r')"
  _code="$(printf '%s\n' "$_resp" | awk 'NR==1 {print $2}')"
  _loc="$(printf '%s\n' "$_resp" | grep -i '^location:' | head -1 | sed 's/^[^:]*:[[:space:]]*//; s/[[:space:]]*$//')"
  _loc_path=""
  [ -n "$_loc" ] && _loc_path="$(location_path "$_loc")"
  if [ "$_code" = "$_want_code" ] && [ "$_loc_path" = "$_want_loc" ]; then
    pass "$_label -> $_want_code Location $_want_loc"
  else
    _detail="HTTP ${_code:-no response}"
    [ -n "$_loc" ] && _detail="$_detail, Location $_loc"
    fail "$_label expected $_want_code Location $_want_loc (got $_detail)"
  fi
}

# expect_header <label> <headers> <name> <extended-regex on the value>
expect_header() {
  _label="$1"; _hdrs="$2"; _name="$3"; _re="$4"
  if printf '%s\n' "$_hdrs" | grep -qiE "^${_name}:.*${_re}"; then
    pass "$_label $_name ok"
  else
    fail "$_label missing or invalid $_name"
  fi
}

expect_absent_header() {
  _label="$1"; _hdrs="$2"; _name="$3"
  if printf '%s\n' "$_hdrs" | grep -qiE "^${_name}:"; then
    fail "$_label leaks $_name"
  else
    pass "$_label has no $_name"
  fi
}

check_security_headers() {
  _label="$1"; _hdrs="$2"
  expect_header "$_label" "$_hdrs" 'Content-Security-Policy' "default-src 'self'"
  expect_header "$_label" "$_hdrs" 'Content-Security-Policy' "frame-ancestors 'none'"
  expect_header "$_label" "$_hdrs" 'X-Content-Type-Options' 'nosniff'
  expect_header "$_label" "$_hdrs" 'X-Frame-Options' 'DENY'
  expect_header "$_label" "$_hdrs" 'Referrer-Policy' 'strict-origin-when-cross-origin'
  expect_header "$_label" "$_hdrs" 'Permissions-Policy' '[^[:space:]]'
  expect_absent_header "$_label" "$_hdrs" 'X-Powered-By'
}

hr; echo "1) $BASE/api/health"
health="$(fetch "$BASE/api/health")"
if [ -z "$health" ]; then
  fail "no response from $BASE/api/health (network/DNS problem reaching $BASE)"
  exit 2
fi
echo "   $health"
case "$health" in
  *'"status":"ok"'*)
    pass "data layer ok" ;;
  *'"status":"not-configured"'*)
    fail "SUP_URL / SUP_SERVICE_ROLE_KEY missing on the Production scope (#48 mode); re-set + redeploy: runbook section 1" ;;
  *'fetch failed'*)
    fail "variables set but the Supabase host is unreachable; project paused/deleted or stale ref: runbook section 8.1" ;;
  *)
    fail "unexpected health payload: $(echo "$health" | head -c 200)" ;;
esac
health_headers="$(header_block "$BASE/api/health")"
expect_header "/api/health" "$health_headers" 'Cache-Control' 'no-store'
check_security_headers "/api/health" "$health_headers"

hr; echo "2) $BASE/ anonymous redirect, /login build generation, and security headers"
redirect_check "anonymous /" "/" "307" "/login"
page="$(fetch "$BASE/login")"
if [ -z "$page" ]; then
  fail "no response from $BASE/login"
else
  if echo "$page" | grep -qE 'press_start_2p|noto_sans_thai|class="[^"]*\bppg-'; then
    pass "V3 build markers present (ppg- tokens / V3 font modules)"
  elif echo "$page" | grep -qE 'ta16bit_|mitr_[0-9a-f]{8}'; then
    warn "pre-V3 build markers (ta16bit/mitr fonts); production should serve the current V3 build"
  else
    warn "unrecognised build generation; inspect the served HTML manually"
  fi
  title="$(echo "$page" | grep -o '<title>[^<]*</title>' | head -1)"
  echo "   title: ${title:-<none>}"
  if echo "$page" | grep -q 'NEXT_PUBLIC_SUP_\*_ missing'; then
    fail "browser-baked env fallback visible; build predates env vars (#48 mode): runbook section 8.3"
  fi
fi
login_headers="$(header_block "$BASE/login")"
check_security_headers "/login" "$login_headers"

hr; echo "3) legacy /th and /en prefixes redirect to prefixless Thai routes"
redirect_check "/th/login" "/th/login" "307" "/login"
redirect_check "/en/login" "/en/login" "307" "/login"
redirect_check "/th" "/th" "307" "/"
redirect_check "/en" "/en" "307" "/"

hr; echo "4) static metadata routes, Thai-only robots/sitemap, and /foo.txt 404"
for path in /icon.svg /robots.txt /sitemap.xml /manifest.webmanifest; do
  code="$(curl -sS -m 20 -o /dev/null -w '%{http_code}' "$BASE$path" 2>/dev/null)"
  if [ "$code" = "200" ]; then pass "$path 200"; else fail "$path HTTP ${code:-no response}"; fi
done
robots="$(fetch "$BASE/robots.txt")"
if [ -n "$robots" ] && ! printf '%s' "$robots" | grep -Eq '/th([^a-z]|$)|/en([^a-z]|$)'; then
  pass "robots.txt has no /th or /en links"
else
  fail "robots.txt missing or contains /th or /en links"
fi
sitemap="$(fetch "$BASE/sitemap.xml")"
if [ -n "$sitemap" ] && ! printf '%s' "$sitemap" | grep -Eq '/th([^a-z]|$)|/en([^a-z]|$)'; then
  pass "sitemap.xml has no /th or /en links"
else
  fail "sitemap.xml missing or contains /th or /en links"
fi
manifest="$(fetch "$BASE/manifest.webmanifest")"
if [ -n "$manifest" ] && printf '%s' "$manifest" | grep -q '"lang"[[:space:]]*:[[:space:]]*"th"'; then
  pass "manifest.webmanifest declares lang th"
else
  fail "manifest.webmanifest missing or does not declare lang th"
fi
foo_code="$(curl -sS -m 20 -o /dev/null -w '%{http_code}' "$BASE/foo.txt" 2>/dev/null)"
if [ "$foo_code" = "404" ]; then
  pass "/foo.txt returns 404"
else
  fail "/foo.txt expected 404, got HTTP ${foo_code:-no response}"
fi

hr; echo "5) audited exports refuse cross-site requests"
for path in '/api/export/research?format=csv' '/api/export/pdf'; do
  export_out="$(curl -sS -m 20 -w '\n%{http_code}' -H 'Sec-Fetch-Site: cross-site' "$BASE$path" 2>/dev/null)"
  export_code="${export_out##*$'\n'}"
  export_body="${export_out%$'\n'*}"
  if [ "$export_code" = "403" ] && printf '%s' "$export_body" | grep -q 'origin_not_allowed'; then
    pass "$path cross-site returns 403 origin_not_allowed"
  else
    fail "$path cross-site expected 403 origin_not_allowed (HTTP ${export_code:-no response})"
  fi
done

hr; echo "6) anonymous protected routes redirect to /login"
for path in /course /teacher/attendance /Admin/users; do
  resp="$(curl -sS -m 20 -D - -o /dev/null "$BASE$path" 2>/dev/null | tr -d '\r')"
  code="$(printf '%s\n' "$resp" | awk 'NR==1 {print $2}')"
  loc="$(printf '%s\n' "$resp" | grep -i '^location:' | head -1)"
  case "$code" in
    307|308)
      if printf '%s' "$loc" | grep -q '/login'; then
        pass "$path redirects to login ($code)"
      else
        fail "$path $code without a /login Location (${loc:-no Location})"
      fi ;;
    *)
      fail "$path expected redirect to /login, got HTTP ${code:-no response}" ;;
  esac
done

hr; echo "7) Supabase project host DNS"
if [ -z "$REF" ]; then
  warn "no project ref given; rerun as: scripts/verify-production.sh <ref>"
  warn "(a ref is not a secret, but confirm it in the dashboard, never from memory: runbook section 1)"
else
  host="$REF.supabase.co"
  if getent hosts "$host" >/dev/null 2>&1; then
    pass "$host resolves via the local resolver"
  else
    warn "$host unresolved locally; checking public resolvers"
  fi
  for r in "https://dns.google/resolve?name=$host&type=A" \
           "https://cloudflare-dns.com/dns-query?name=$host&type=A"; do
    ans="$(curl -sS -m 20 -H 'accept: application/dns-json' "$r" 2>/dev/null)"
    status="$(echo "$ans" | grep -o '"Status":[0-9]*' | head -1 | tr -dc '0-9')"
    case "$status" in
      0)  pass "$host resolves via a public resolver" ;;
      3)  fail "$host NXDOMAIN on a public resolver; subdomain gone (deleted/purged/renamed project or stale ref): runbook section 8.1" ;;
      *)  warn "$host resolver answer unclear (Status=${status:-n/a}) from $r" ;;
    esac
  done
  curl -s -m 15 -o /dev/null "https://$host/rest/v1/" 2>/dev/null \
    && warn "HTTP probe: $host answered; project host alive (paused projects usually still resolve; dashboard is authoritative)" \
    || true
fi

hr; echo "8) function region and TTFB probe (informational; record in the release note)"
region_out="$(curl -sS -m 20 -D - -o /dev/null -w '\nPPGA_TTFB=%{time_starttransfer} PPGA_TOTAL=%{time_total}\n' "$BASE/login" 2>/dev/null)"
vid="$(printf '%s\n' "$region_out" | grep -i '^x-vercel-id:' | head -1 | tr -d '\r' | sed 's/^[^:]*:[[:space:]]*//')"
ttfb="$(printf '%s\n' "$region_out" | grep -o 'PPGA_TTFB=[0-9.]*' | head -1 | cut -d= -f2)"
total="$(printf '%s\n' "$region_out" | grep -o 'PPGA_TOTAL=[0-9.]*' | head -1 | cut -d= -f2)"
echo "   x-vercel-id: ${vid:-<none>}"
echo "   /login TTFB: ${ttfb:-n/a}s total: ${total:-n/a}s"
if [ -z "$vid" ]; then
  warn "no x-vercel-id header seen; region unknown"
elif printf '%s' "$vid" | grep -q 'iad1'; then
  warn "functions report iad1 ($vid); Hobby ignores preferredRegion=sin1; D6 pending owner, do not claim region optimization"
else
  pass "x-vercel-id present ($vid)"
fi

hr; echo "Automated checks: $([ "$fails" -eq 0 ] && echo 'all pass' || echo "$fails FAIL")"
echo "Owner-only checks this script cannot do (runbook references):"
echo "  - vercel env ls production: 4 names present (names only, never values) [section 1]"
echo "  - npx supabase migration list --linked: all repo migrations, no drift    [section 4]"
echo "  - select id, public from storage.buckets where id in ('ppg-submissions','ppg-lesson-slides'); [section 5]"
echo "  - node scripts/check-slide-delivery.mjs <base-url> <storage/path>...    [section 5.3]"
echo "  - 64110001 XP total = 2300; profile role counts; attendance baseline     [section 7]"
echo "  - signed-in smoke: pre-test -> course -> lesson -> mission -> post-test  [section 7]"
[ "$fails" -eq 0 ] && exit 0 || exit 1
