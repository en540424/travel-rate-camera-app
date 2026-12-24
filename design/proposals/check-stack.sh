#!/bin/sh
# 置き場の変更案が、今の HEAD に 2 つの順の両方で続けて当たるかを、一時の索引だけで確かめる（作業ツリーと本当の索引は変えない）
cd "$(git rev-parse --show-toplevel)" || exit 1
P=design/proposals; IDX="$(mktemp -u)"; bad=0
for set in "hx69 hx86-1 hx86-1-after-hx69 hx86-2 hx75-1 hx75-2 hx80 hx81 hx34-app hx82-1 hx82-2 hx82-3 hx82-4 hx82-7 hx82-8 w16b-delivered hx87-1 hx87-2 hx87-3 hx87-4a hx87-4b-after-hx34 hx87-4c" "hx87-4c hx87-4a hx87-3 hx87-2 hx87-1 w16b-delivered hx82-8 hx82-7 hx82-4 hx82-3-hide hx82-2 hx82-1 hx34-app hx81 hx80 hx75-2 hx75-1 hx69 hx86-1 hx86-1-after-hx69 hx86-2 hx87-4b-after-hx34"; do
  GIT_INDEX_FILE="$IDX" git read-tree HEAD
  for p in $set; do
    out=$(GIT_INDEX_FILE="$IDX" git apply --cached "$P/$p.patch" 2>&1 | grep '^error' | head -2)
    [ -n "$out" ] && { bad=1; echo "$p: $out"; }
  done
  rm -f "$IDX"
done
[ "$bad" = 0 ] && echo "全部当たる（2 つの順）"
exit $bad
