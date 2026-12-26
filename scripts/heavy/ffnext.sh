#!/bin/sh
# 統合用を feat/next-stage2 まで進める。列を止め、統合用を使う重い処理が無い時だけ
H=$(cd "$(dirname "$0")" && pwd); O=C:/Users/envie/trc-heavy.lock/owner.json
git -C C:/Users/envie/trc-rev-hd4 push -q 2>&1 | grep -v "^remote\|^warning" | head -2
touch $H/PAUSE; sleep 2
for i in $(seq 1 18); do if grep -qE "trc-next|--test-concurrency|typescript|npm run lint" $O 2>/dev/null; then sleep 5; else ok=1; break; fi; done
if [ "$ok" = 1 ]; then cd C:/Users/envie/trc-next && git merge --ff-only -q feat/next-stage2 && git push -q 2>&1 | grep -v "^remote\|^warning" | head -2; else echo 使用中; fi
mv $H/PAUSE $H/PAUSE.off
git -C C:/Users/envie/trc-next log --oneline -1 | cat | cut -c1-70; git -C C:/Users/envie/trc-next status -sb | head -2
