#!/bin/sh
set -eu

: "${MAGPIE_BASE_URL:?Set MAGPIE_BASE_URL}"
: "${MAGPIE_API_KEY:?Set MAGPIE_API_KEY}"

curl --fail-with-body -sS "$MAGPIE_BASE_URL/images/edits" \
  -H "Authorization: Bearer $MAGPIE_API_KEY" \
  -F 'model=opendesign-plugin/seedream-5.5' \
  -F 'prompt=smoke test' \
  -F 'size=1024x1024' \
  -F "${1:?Set a PNG path};type=image/png"
