#!/bin/bash
# Usage: dl.sh <gen-dir> <name> <url>   -> saves <name>.png and <name>_preview.jpg
set -e
GEN="$1"; NAME="$2"; URL="$3"
for i in 1 2 3 4; do
  code=$(curl -sS -o "$GEN/$NAME.png" -w "%{http_code}" "$URL" || echo 000)
  [ "$code" = "200" ] && break
  sleep $((i*2))
done
echo "$NAME http=$code"
python3 -I "$(dirname "$0")/preview.py" "$GEN/$NAME.png" "$GEN/${NAME}_preview.jpg"
