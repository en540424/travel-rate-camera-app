# 重い処理（型・lint・全体の試験・変異）を、空きが在る時だけ 1 本ずつ流す道具

**作業用のフォルダーへ、このフォルダーごと写して使う**（列・記録・`PAUSE` を、台本と同じ場所へ書くため。repo の中で動かさない）。

| 物 | 役目 |
|---|---|
| `mem.ps1` | 今の空きと、画面なしブラウザの数を出す |
| `gated.mjs`・`procs.ps1` | 門：空き 3GB 以上・画面なしブラウザ 0・C の空き 5GB 以上の時だけ始め、途中で足りなくなったら自分の子だけを止める。ロックは `C:/Users/envie/trc-heavy.lock/` |
| `queue.mjs <jobs.json> [--wait-min N]` | 列を上から 1 本ずつ。`PAUSE` が在る間は始めない |
| `split-tests.mjs <repo> <名前> <本数>` | 型・lint・全体の試験（48 本くらい）の列 `jobs-<名前>.json` を作る。記録は `q-<名前>/` |
| `sum-tests.mjs <q-名前のフォルダー>` | 全体の試験の集計（件数・失敗・取り消し・落ちた試験の名前） |
| `mutation-queue.mjs` | 変異を範囲で流す（`{ name, mut: '<道具>:<範囲>', cwd }`）。`PAUSE-MUT` が在る間は始めない。結果は `mutation-results.jsonl` |
| `premerge.sh <repo> <base>` | 取り込みの前の軽い点検（変わったファイルの lint と、変わった試験） |
| `ffnext.sh` | 列を止めて、統合用 `trc-next` を `feat/next-stage2` まで進めて push する |

- 列を途中で止めた時：ロックの `owner.json` の `pid` が居ない事と、変異の作業場所（`git status`）に壊したままの 1 行が残っていない事を見て、自分の物なら戻す
- 1 本の命令は 1 分くらいに分ける。同じ版・同じ条件で通った物は流し直さない
