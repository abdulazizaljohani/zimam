#!/usr/bin/env bash
# Run from a private checkout, with Node, Playwright and a working Chromium.
set -euo pipefail
cd "$(dirname "$0")"/..
cmp index.html docs/index.html
cmp manifest.json docs/manifest.json
cmp zimam.svg docs/zimam.svg
node -e "console.log('sha256',require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync('index.html')).digest('hex'))"
out=$(mktemp -d)
echo "Temporary output $out"
node qa/open-local.cjs index.html
node qa/run.cjs index.html all "$out/regression.json"
node --test qa/{qoyod-file,qoyod-match,qoyod-relay,connect-gateway,tracking-relay,track-device,pair-tracking,transcription,copilot,brain,gateway-extra,scan,sheets,sheets-mobile,fix-log}.cjs
for f in tests/zimam-{p0,desk}.cjs qa/{policy,flow,static-host,voice-input,voice-output,voice-journey,trial-flow,operations,account-access,fleet-demo,home-map,speech-top,history-data,history-excel,archive-ui,pulse,trip-extra,connections,map-watch,map-refresh,fleet-analysis,fleet-import,audio-smoke,portal-mobile,sync-isolation,voice-service}.cjs; do
  node "$f" index.html
done
for f in qa/assistant/{tracking-mobile,advice-mobile,decisions-mobile,workbooks-mobile,workbench-mobile,safeguards-mobile,media-mobile,context-mobile}.cjs; do
  node "$f" index.html
done
src="$PWD"
if [[ -n "${ZIMAM_BASE_HTML:-}" ]];then export ZIMAM_BASE_HTML="$(realpath "$ZIMAM_BASE_HTML")";fi
cd "$out"
A="$src/qa/invoice-audit"
node "$A/proof.cjs" "$src/index.html"
if [[ -n "${ZIMAM_BASE_HTML:-}" ]] || git -C "$src" cat-file -e 9920b7e712bd1f25409f607dd4dd3e98daa22ecf:index.html 2>/dev/null;then
  node "$A/empty.cjs"
  for w in 320 390 430; do
    node "$A/native.cjs" "$src/index.html" "$w"
    node "$A/native-state.cjs" "$src/index.html" "$w"
  done
  echo 'PASS with historical archive comparison'
else
  echo 'PASS current tests. SKIPPED historical comparison (requires original git history or ZIMAM_BASE_HTML).'
fi
