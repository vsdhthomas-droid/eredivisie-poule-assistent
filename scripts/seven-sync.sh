#!/usr/bin/env bash
set -euo pipefail
git add -- seven.json
git diff --cached --quiet && exit 0
git commit -m 'Update seven-competition forecasts and pre-match archive'
for attempt in 1 2 3; do
  if git push origin HEAD:main; then exit 0; fi
  git fetch origin main
  git rebase origin/main
done
exit 1
