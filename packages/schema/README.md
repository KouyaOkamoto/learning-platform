# @learning-platform/schema

共通の JSON Schema（draft 2020-12）と検証ロジック。道場アプリ・CLI・テンプレートの GitHub Actions で共用する。すべてのデータファイルは `schemaVersion: 1` を持つ。

| 入口 | 用途 |
| --- | --- |
| `@learning-platform/schema` | 整合性チェック（`src/checks.js`）。ブラウザでも使える |
| `@learning-platform/schema/stats` | 進捗の集計（`src/stats.js`）。週次総評の `stats` と ISO 週の計算。ブラウザでも使える |
| `@learning-platform/schema/node` | Node 用の検証器（`src/node.js`）。Ajv を実行時にコンパイルする |
| `@learning-platform/schema/schemas/*` | スキーマ本体 |
| `bin/validate.mjs` | CLI |

ブラウザでは CSP のため Ajv を実行時に使わず、ビルド時に生成した検証関数を使う（[docs/architecture.md](../../docs/architecture.md)）。

| スキーマ | 対象ファイル | 書く人 |
| --- | --- | --- |
| `problem.schema.json` | 問題リポジトリの `problems/<language>/<id>.json` | AI または手動追加 |
| `manifest.schema.json` | 問題リポジトリの `dojo-manifest.json` | AI（問題追加のたび） |
| `progress.schema.json` | 進捗管理リポジトリの `progress/YYYY-MM-DD.json` | 道場画面（`dailyCheck` だけ AI） |
| `review.schema.json` | 進捗管理リポジトリの `reviews/YYYY-Www.json` | AI（`decision` だけ画面） |

## スキーマの外で確かめること

JSON Schema だけでは書けない次の点は `src/checks.js` で検証する。このファイルは fs も Ajv も使わないので、道場アプリもそのまま使う。

- **problem**: 置き場所 `problems/<language>/<id>.json` と中身の `language`・`id` が一致する。テストケース名が重複しない。ファイル名が重複せず、拡張子が言語に合う。書き換えられるファイルが1つ以上あり、模範解答のファイルがそれと過不足なく一致する。`io` では入口のファイル（Java は `Main.java`、Python は `main.py`、JavaScript は `main.js`）がある。`function` は Java・Python・JavaScript だけ。
- **manifest**: `path` が `problems/<language>/<id>.json` に一致する。`id` が重複しない。`--repo` 検証では、manifest と問題ファイルが1対1に対応し、写したタイトル・難易度・タグが一致することも確かめる。
- **progress**: ファイル名と `date` が一致する。`startedAt` が `finishedAt` より後でない。問題リポジトリの問題には `commit` があり、`@standard`／`@local` の問題には `commit` がない。`dailyCheck.goalMet` が「目標に数える問題数」と目標から計算した値と一致する。目標に数えるのは初めての挑戦（`attempts` が 1）の記録だけで、同じ問題は1つと数える（`stats.js` の `goalCount`）。解き直しは復習として記録には残るが、目標には数えない。
- **review**: ファイル名と `week` が一致する。`week` が実在する ISO 週で、`period` がその月曜〜日曜になっている。言語別の合計が `totalSolved` と一致する。根拠の日付が対象週に入っている。

自動採点（`io`）の出力比較は `normalizeOutput` で行う。改行コードを LF にそろえ、各行末の空白と末尾の空行を無視し、それ以外は完全一致で比べる。道場の採点と問題リポジトリの解答チェックで同じ関数を使う。

関数呼び出しの採点（`function`）は `src/harness.js` で行う。テストケースの `call`（1つの式）を道場が用意した呼び出し側のコード（ハーネス）から評価し、戻り値を次の表示形式で文字列にして、`expected` と比べる（前後の空白だけ無視）。

| 言語 | 表示形式 | 呼び出しの書き方 |
| --- | --- | --- |
| java | `null`／文字列は `"…"`（改行などはエスケープ）／文字は `'…'`／配列・Collection は `[a, b]`／Map は `{k=v, …}`（中身も同じ規則）／Optional は `Optional[v]`・`Optional.empty`／それ以外は `String.valueOf` | `Solution.method(...)` のようにクラス名から呼ぶ。ハーネスは `java.util.*`・`java.util.function.*`・`java.util.stream.*` を import している |
| python | `repr(戻り値)` | 関数名で呼ぶ。ハーネスはすべての `.py` ファイルから `import *` している |
| javascript | `JSON.stringify(戻り値)`。`undefined` は `undefined` | 関数名で呼ぶ。ファイルは ES モジュールで、`export` した名前が使える |

ハーネスはテストケースを1つずつ評価し、`@@DOJO@@<番号>\t<結果の Base64>` の1行を出す。例外は `!例外名: メッセージ` になる。ハーネスの形は既存の Java 道場（隠しテストから `Solution` のメソッドを呼ぶ形）に合わせた。

ファイルサイズの上限は problem 256 KiB、manifest 1 MiB、progress 1 MiB、review 512 KiB。

## 仕様書から決めたこと

仕様書に書かれていない細部は、次のように決めた。変える場合はスキーマと記入例をあわせて直す。

- **ファイル**: 問題は `files`（1〜10個）を持ち、エディタではタブで切り替える。`readOnly` のファイルは問題が用意した部品で、読むだけ。模範解答と進捗の記録には書き換えられるファイルだけを入れる。フォルダは使わない（ファイル名だけ）。
- **言語の値**: `java` `c` `cpp` `csharp` `python` `javascript` の6つ。
- **id**: 英小文字・数字・ハイフンで64文字以内。先頭と末尾はハイフン不可。言語をまたいでリポジトリ内で一意。
- **問題の出どころ**: 進捗の記録では `repository` に `owner/repo` を書く。標準コースは `@standard`、画面で手動追加した問題は `@local` とする（標準コースの置き場所は未決事項のため、どちらにも対応できる形にした）。
- **解答の結果**: `solved`（できた）・`partial`（一部できた）・`unsolved`（できなかった）の3段階。自動採点でも自己判定でも同じ値を使う。
- **提出コード**: 進捗ファイルに埋め込み、1件50,000文字までとする（未決事項。ファイルが大きくなりすぎるようなら別ファイルに分ける）。
- **同じ問題の解き直し**: 解くたびに1件の記録として残す。集計で最新を使うか履歴すべてを使うかはアプリ側で決める。
- **総評の強み**: 根拠は任意。弱みは根拠が1件以上必須。
- **採否**: `pending`（未決定）・`accepted`（提案通り）・`customized`（カスタマイズ）。AI は `pending` で書き、画面から更新する。`pending` 以外では `decidedAt` が必須。

## 記入例

`examples/valid/` はすべて検証を通り、`examples/invalid/` はすべて弾かれる。弾かれる理由と期待するエラーは `examples/invalid/expected.json` に書いてある。`<kind>/` より下のパスは、リポジトリ内のパスとして整合性チェックに使う。

```bash
npm test
```

## 進捗の集計

週次総評の `stats` は `src/stats.js` の `computeWeekStats` で計算する。進捗管理リポジトリの検証（`.dojo/tools/progress.mjs check`）は、総評に書かれた `stats` がこの計算と一致するかを確かめる。統合学習プラットフォームの集計も同じ関数を使う。

- `totalSolved` は記録の件数。解けたかどうかに関係なく、解き直しも1件ずつ数える（1日の目標とは数え方が違う）。
- `activeDays` は記録が1件以上ある日数。
- `byLanguage`・`byTag` は記録の件数で、0件のものは含めない。1件の記録は、持っているタグをそれぞれ1回ずつ数える。
- `averageUnderstanding` は理解度の平均を小数第2位までに丸めたもの。記録がなければ `null`。比べるときは ±0.01 まで許す。
- 記録は `repository|id|finishedAt` で見分ける（`entryKey`）。道場のプッシュでの重複除去と、記録が書き換えられていないかの検査で同じキーを使う。
