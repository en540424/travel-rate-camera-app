#!/bin/sh
# 取り込みの前の軽い点検：base との差で変わった js/ts だけ lint し、変わった試験を流す。使い方：sh premerge.sh <repo> <base>
cd "$1" || exit 1
F=$(git diff --name-only --diff-filter=d "$2"...HEAD | grep -E '\.(ts|tsx|js|mjs|cjs)$')
echo "$F" | wc -l
[ -n "$F" ] && echo "$F" | tr '\n' '\0' | xargs -0 node node_modules/eslint/bin/eslint.js 2>&1 | grep -E "error|warning|^C:|✖" | tail -20
T=$(git diff --name-only --diff-filter=d "$2"...HEAD | grep -E '\.test\.mjs$' | grep -v sweep)
[ -n "$T" ] && echo "$T" | tr '\n' '\0' | xargs -0 node --test --test-reporter=tap 2>&1 | grep -E "^# (tests|fail)|^\s*not ok"
