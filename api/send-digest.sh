#!/bin/bash

# Run the daily opportunity digest now (e.g. right after the first deploy). The 08:00 Sydney schedule is unaffected.
set -euo pipefail

AWS_PROFILE=n3x7
REGION=ap-southeast-2
FUNCTION=n3x7-digest

cd "$(dirname "$0")"

TO=$(aws lambda get-function-configuration --function-name $FUNCTION --profile $AWS_PROFILE --region $REGION \
  --query 'Environment.Variables.DIGEST_TO' --output text)
read -p "⚠️  Send the digest now to $TO? (yes/no): " confirm
if [ "$confirm" != "yes" ]; then
  echo "❌ Cancelled"
  exit 0
fi

OUT=$(mktemp)
echo "📨 Running $FUNCTION (can take a few minutes)..."
aws lambda invoke --function-name $FUNCTION --cli-read-timeout 700 --profile $AWS_PROFILE --region $REGION \
  --query 'FunctionError' --output text "$OUT"
echo "Result: $(cat "$OUT")"
rm -f "$OUT"
echo "Logs: aws logs tail /aws/lambda/$FUNCTION --since 15m --profile $AWS_PROFILE --region $REGION"
