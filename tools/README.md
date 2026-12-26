# 過去問 → 問題ファイルの変換ツール

過去問の PDF から、アプリで使う問題（4 択）と計算練習（途中式）を作る道具。
作業は Claude のチャット（コードを動かせる環境）で、PDF を渡して進める前提。

> **過去問のデータ（PDF・問題文・解答・図・できた JSON）は、このリポジトリに入れない。**
> 作業フォルダ `KK_WORK` はリポジトリの外に置く（中に置くとツールが止まる）。
> 回ごとの作成スクリプト（`build_<回>.py`）も問題文を含むので、非公開リポジトリに置く。

## 準備

```sh
pip install playwright pypdfium2 pillow && python3 -m playwright install chromium
# 図の切り出しに poppler-utils（pdftocairo）と librsvg（rsvg-convert）を使う
export KK_WORK=~/kakomon-work      # 作業フォルダ（既定）
```

## ファイル

| ファイル | 役目 |
|---|---|
| `paths.py` | 作業フォルダ・一時フォルダ・ブラウザの設定 |
| `kk.py` | 1 回分を作る部品 `Exam`（下見、図、問題、途中式、仕上げと公式解答の照合） |
| `figcrop.py` | PDF のページから図だけをベクター SVG で切り出す（`crop`）。スキャン PDF は画像で切り出す（`rcrop`） |
| `explain.py` | 途中式の解説を「解き方の流れ／まとめ／もっとくわしく」に書き直す（何度やっても同じ） |
| `fields.py` | 分野と回の順番、`order` の計算 |
| `check.py` | できた回をアプリに入れて、途中式が最後まで計算できるか確かめる |
| `look.py` | できた問題をアプリで開いてスクリーンショットを並べる |
| `make_pack.py` | できた回をまとめパックにする（3.0MB ごとに自動で分ける）。先に図の検査を通し、NG なら書かない |
| `figcheck.py` | パックの図の検査。選択肢の図の重複・入れちがい、原本 PDF とのずれを見つけて止める |
| `dedup.py` | 過去問パックの重複（完全一致・数値違いの類題）を探して、アプリの重複表 `dups.js` を作る（番号と回だけ。問題文は入れない） |

## 1 回分の作り方

`build_<回>.py` を 1 つ書いて動かす。

```python
import sys; sys.path.insert(0, "<このリポジトリ>/tools")
from kk import Exam
E = Exam("r8s", "R8下", "R8S_R.pdf", jp="R8下期")    # スキャン PDF なら scan=True
E.prep()                                  # 下見画像（座標の目盛りつき）と本文テキストを KK_WORK/r8s/ に作る
E.fig("q02", 5, 120, 300, 480, 520)       # ページ, x0, y0, x1, y1（SVG 単位）
E.q(1, "直流回路", "問題文 {{1}} …", E.one(["…", "…", "…", "…", "…"], 3), "解説", figs=["q02"])
E.c(1, "直流回路", "見出し", [E.S("I", "電流 $I$", "V/R", ["ヒント"], "A"), E.pick([...], 3)], "まとめ")
E.done([3, 1, 4, …])                       # 公式解答 22 個（問1〜14、15a〜18b）
```

- 下見画像の座標から SVG 単位へは `x = 100 + (px − 60) / 1.5`、`y = 100 + (py − 30) / 1.5`。ページは画像の g 番号。
- `done` が、分野順に並べて `KK_WORK/out/<回>_理論_問題.json` と `…_途中式.json` を書き、公式解答と照合し、解説を書き直す。

## 仕上げ

```sh
python3 tools/check.py R8下期                       # 途中式が全部計算できるか
python3 tools/look.py R8下期 r8s-01,r8s-02          # 見た目
python3 tools/make_pack.py --pdf 原本PDFのフォルダ --seen 目で見た番号 --extra "$KK_WORK/out/計算練習パック_オリジナル15問.json"
```

`KK_WORK/pack/` にできたパックを Drive の `denken3-drill` フォルダに置き（古いパックは「古い版」のサブフォルダに移す）、アプリの設定 → Google Drive から取り込む。

## 図の検査（v1.36.0）

パックの図を作ったとき・直したときは、Drive に置く前に必ず通す。終了コードが 0（「検査 OK」）のものだけ置く。

```sh
python3 tools/figcheck.py 新しいパック.json --sheet 見る用のフォルダ                                  # 選択肢の図を並べた画像を作る
python3 tools/figcheck.py 新しいパック.json --old 直す前のパック.json --pdf 原本PDFのフォルダ --seen T150,T235   # 検査
```

- 原本 PDF の名前は `R6F_riron.pdf`（回_科目。科目は riron・denryoku・kikai・houki）。フォルダの直下か、科目名のサブフォルダに置く。
- 選択肢が図の問題は、`--sheet` の画像を原本の (1)〜(5) と 1 つずつ見くらべてから、`--seen` に番号を書く（`--old` と図が同じなら要らない）。
- 図を機械で選び直すときは「形が似ている」だけで決めない。同じ箱を 2 回使わない、番号の場所で決める、の 2 つを守る（2026-12-25 はこれがなくて T150・T235 の図が入れちがった）。
- 検査そのものの試験は `python3 tests/figcheck_test.py`（作りものの図だけを使う）。

## 重複表を作り直す（v1.31.0）

新しい回を足したら、過去問パックをまとめて渡して重複表を作り直す。

```sh
python3 tools/dedup.py "$KK_WORK"/pack/*.json            # 一覧を見るだけ
python3 tools/dedup.py --write "$KK_WORK"/pack/*.json    # dups.js を書き直す（これはリポジトリに入れてよい）
```

図のある問題が「完全一致」と出たら、2 つの図を目で見くらべ、同じなら `FIG_SEEN` に組を書く。書くまで `dups.js` は作れない（v1.36.0。T190 と T244・T280 は図の値だけが違った）。

自動で決めきれないもの（言い回しを少し直しただけの問題など）は、`dedup.py` の `MERGE`・`SIMILAR`・`APART` に番号で書く。
