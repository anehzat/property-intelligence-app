#!/bin/bash

# Run the daily opportunity digest now. The 08:00 Sydney schedule is unaffected.
#   ./send-digest.sh                     the normal run: every DIGEST_TO recipient plus each user's alert email
#   ./send-digest.sh trong@eronka.com    a test run: only the team digest, only to these addresses (up to 5),
#                                        no user alert emails, and nothing stored (NEW badges, sent listings)
set -euo pipefail

AWS_PROFILE=n3x7
REGION=ap-southeast-2
FUNCTION=n3x7-digest

cd "$(dirname "$0")"

if [ "$#" -gt 0 ]; then
  TO=$(IFS=,; echo "$*")
  PAYLOAD=$(python3 -c 'import json,sys; print(json.dumps({"to": sys.argv[1:]}))' "$@")
  PROMPT="Send a TEST digest (team digest only, no user alerts, nothing stored) to $TO?"
else
  TO=$(aws lambda get-function-configuration --function-name $FUNCTION --profile $AWS_PROFILE --region $REGION \
    --query 'Environment.Variables.DIGEST_TO' --output text)
  PAYLOAD='{}'
  PROMPT="Send the digest now to $TO, plus every user's alert email?"
fi
read -p "⚠️  $PROMPT (yes/no): " confirm
if [ "$confirm" != "yes" ]; then
  echo "❌ Cancelled"
  exit 0
fi

OUT=$(mktemp)
echo "📨 Running $FUNCTION (can take a few minutes)..."
ERR=$(aws lambda invoke --function-name $FUNCTION --cli-read-timeout 700 --profile $AWS_PROFILE --region $REGION \
  --cli-binary-format raw-in-base64-out --payload "$PAYLOAD" \
  --query 'FunctionError' --output text "$OUT")
echo "Result: $(cat "$OUT")"
if [ "$ERR" != "None" ]; then echo "❌ Function error: $ERR"; fi
rm -f "$OUT"
echo "Logs: aws logs tail /aws/lambda/$FUNCTION --since 15m --profile $AWS_PROFILE --region $REGION"
