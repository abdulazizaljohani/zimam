#!/usr/bin/env bash
# No service or speech provider is contacted. The app files are served in memory.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
out=$(mktemp -d "${TMPDIR:-/tmp}/zimam-tools.XXXXXXXX")
echo "Private synthetic QA directory $out"
node --test tests/*.test.mjs
python3 tests/fixtures.py "$out" --bulk
for suite in browser edge-browser diesel-browser driver-browser routes; do
  node "tests/$suite.cjs" "$out" --bulk
done
sha256sum ../../tools/index.html ../../tools/diesel/index.html ../../tools/driver/index.html
cd ../..
ZIMAM_QA_OUT="$out/entry" node qa/mobile-tools/entry.cjs
