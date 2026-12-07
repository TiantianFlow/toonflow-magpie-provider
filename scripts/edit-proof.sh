#!/bin/sh
set -eu

: "${MAGPIE_BASE_URL:?Set MAGPIE_BASE_URL}"
: "${MAGPIE_API_KEY:?Set MAGPIE_API_KEY}"
proof_path="${1:?Set a PNG path}"
if [ ! -r "$proof_path" ]; then
  echo "Reference image is not readable: $proof_path" >&2
  exit 1
fi

curl --fail-with-body -sS "$MAGPIE_BASE_URL/images/edits" \
  -H "Authorization: Bearer $MAGPIE_API_KEY" \
  -F 'model=opendesign-plugin/seedream-5.5' \
  -F 'prompt=smoke test' \
  -F 'size=1024x1024' \
  -F "image=@$proof_path;type=image/png"
