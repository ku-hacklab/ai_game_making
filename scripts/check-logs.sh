#!/usr/bin/env bash
# Run before every commit that touches ai-logs/. Fails if a Bedrock token (ABSK...) is found.
if grep -rn "ABSK" ai-logs/; then
  echo "FOUND a Bedrock token in ai-logs/ - remove it before committing" >&2
  exit 1
fi
echo "OK: no keys found (still eyeball personal-account logs for other keys)"
