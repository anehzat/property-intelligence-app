#!/bin/bash

# Smoke-test the deployed API with a throwaway smoke user. Prints statuses only, never tokens.
set -euo pipefail

AWS_PROFILE=n3x7
REGION=ap-southeast-2
STACK=n3x7-api
SMOKE_USER=smoke-test@n3x7.invalid
# Set DATA_AUTH=user when the secret's dataAuth is "user": listing calls then expect 409 (not linked).
DATA_AUTH=${DATA_AUTH:-client}

out() {
  aws cloudformation describe-stacks --stack-name $STACK --region $REGION --profile $AWS_PROFILE \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
API=$(out ApiUrl)
POOL=$(out UserPoolId)
CLIENT=$(out SmokeClientId)

if ! aws cognito-idp admin-get-user --user-pool-id "$POOL" --username $SMOKE_USER \
  --region $REGION --profile $AWS_PROFILE > /dev/null 2>&1; then
  aws cognito-idp admin-create-user --user-pool-id "$POOL" --username $SMOKE_USER \
    --user-attributes Name=email,Value=$SMOKE_USER Name=name,Value="Smoke Test" \
    --message-action SUPPRESS --region $REGION --profile $AWS_PROFILE > /dev/null
fi
PASS="Sm0ke!$(openssl rand -hex 12)"
aws cognito-idp admin-set-user-password --user-pool-id "$POOL" --username $SMOKE_USER \
  --password "$PASS" --permanent --region $REGION --profile $AWS_PROFILE
TOKEN=$(aws cognito-idp admin-initiate-auth --user-pool-id "$POOL" --client-id "$CLIENT" \
  --auth-flow ADMIN_USER_PASSWORD_AUTH --auth-parameters USERNAME=$SMOKE_USER,PASSWORD="$PASS" \
  --region $REGION --profile $AWS_PROFILE --query 'AuthenticationResult.IdToken' --output text)

fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "✅ $1 → $3"; else echo "❌ $1 → $3 (expected $2)"; fail=1; fi
}

code=$(curl -s -o /dev/null -w '%{http_code}' "$API/listings?suburb=Blacktown")
check "no token" 401 "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/listings?suburb=%3Cx%3E")
check "malformed suburb" 400 "$code"

if [ "$DATA_AUTH" != user ]; then
  # Any suburb goes to Cotality as typed; the response names it as Cotality does.
  body=$(curl -s -w '\n%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/listings?suburb=glebe")
  code=$(echo "$body" | tail -1)
  place=$(echo "$body" | sed '$d' | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("suburb"), d.get("state"), len(d.get("listings",[])))' 2>/dev/null || echo error)
  check "listings glebe ($place)" 200 "$code"
  case "$place" in "Glebe "*) ;; *) echo "❌ listings glebe resolved to: $place"; fail=1 ;; esac

  code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/listings?suburb=Xqzzyvillex")
  check "unknown suburb" 404 "$code"
fi

for s in Blacktown "Quakers%20Hill" "Seven%20Hills"; do
  if [ "$DATA_AUTH" = user ]; then
    code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/listings?suburb=$s")
    check "listings $s (user auth, not linked)" 409 "$code"
    continue
  fi
  body=$(curl -s -w '\n%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/listings?suburb=$s")
  code=$(echo "$body" | tail -1)
  count=$(echo "$body" | sed '$d' | python3 -c 'import sys,json; print(len(json.load(sys.stdin).get("listings",[])))' 2>/dev/null || echo 0)
  check "listings $s (count $count)" 200 "$code"
  [ "$count" -gt 0 ] || { echo "❌ listings $s returned no listings"; fail=1; }
done

# Cotality's campaign data lags search: some for-sale listings have no active campaign (404).
# Require at least one 200 among the first page and no server errors.
if [ "$DATA_AUTH" = user ]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/listings/1/campaign")
  check "campaign (user auth, not linked)" 409 "$code"
else
IDS=$(curl -s -H "Authorization: Bearer $TOKEN" "$API/listings?suburb=Blacktown" \
  | python3 -c 'import sys,json; print(" ".join(str(x["cotalityId"]) for x in json.load(sys.stdin)["listings"][:10]))')
ok=0; bad=0
for ID in $IDS; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/listings/$ID/campaign")
  case "$code" in 200) ok=$((ok+1)) ;; 404) ;; *) bad=$((bad+1)) ;; esac
done
[ "$ok" -gt 0 ] && [ "$bad" -eq 0 ] && r=pass || r=fail
check "campaigns ($ok with active campaign, $bad errors)" pass "$r"
fi

body=$(curl -s -w '\n%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/rpdata/status")
code=$(echo "$body" | tail -1)
connected=$(echo "$body" | sed '$d' | python3 -c 'import sys,json; print(str(json.load(sys.stdin).get("connected")).lower())' 2>/dev/null || echo error)
check "rpdata status" 200 "$code"
check "rpdata status connected" false "$connected"

# The smoke user is never linked: 409 once silent login is configured, 503 before.
code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/rpdata/silent-login")
case "$code" in 409|503) r=pass ;; *) r="fail ($code)" ;; esac
check "rpdata silent-login (unlinked)" pass "$r"

body=$(curl -s -w '\n%{http_code}' -H "Authorization: Bearer $TOKEN" "$API/legal/disclaimers")
code=$(echo "$body" | tail -1)
count=$(echo "$body" | sed '$d' | python3 -c 'import sys,json; print(len(json.load(sys.stdin).get("sections", [])))' 2>/dev/null || echo error)
check "legal disclaimers" 200 "$code"
check "legal disclaimers sections" 4 "$count"

code=$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS -H "Origin: https://next.eronka.com" \
  -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: authorization,content-type" "$API/rpdata/connect")
check "CORS preflight POST /rpdata/connect" 204 "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS -H "Origin: https://next.eronka.com" \
  -H "Access-Control-Request-Method: GET" -H "Access-Control-Request-Headers: authorization" "$API/listings")
check "CORS preflight" 204 "$code"

exit $fail
