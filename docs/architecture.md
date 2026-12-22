# ディレクトリ構成と設計ルール

リポジトリの最上位は**配布単位**で分け、アプリの中は**機能単位（package by feature）**で分ける。

## 最上位

```
learning-platform/
├── app/                    # 静的サイト（統合学習プラットフォーム＋6道場）
├── packages/
│   └── schema/             # 共通スキーマと検証ロジック。アプリ・CLI・テンプレートで共用
├── templates/
│   ├── problem-repo/       # 問題リポジトリのテンプレート（ステップ2）
│   └── progress-repo/      # 進捗管理リポジトリのテンプレート（ステップ5）
├── runtimes/
│   └── java/               # ブラウザで Java を動かす補助 jar のソース（ビルド結果は app/public/runtime/java/）
├── tools/                  # テンプレートの同期・検査スクリプトと、その記入例
└── docs/                   # 設計メモ
```

- 最上位を機能で分けないのは、3つが別々の場所へ配られるため。`app/` はサイトとして公開し、`templates/` は別リポジトリに切り出し、`packages/schema` はその両方に入る。
- npm workspaces でまとめ、ルートで `npm test` を実行すると全パッケージのテストが走る。

## packages/schema

```
packages/schema/
├── schemas/                # JSON Schema 本体（problem / manifest / progress / review）
├── src/
│   ├── checks.js           # 整合性チェック。fs も Ajv も使わず、ブラウザと Node で共用する
│   └── node.js             # Node 用の検証器。Ajv を実行時にコンパイルする
├── bin/validate.mjs        # CLI（テンプレートの GitHub Actions からも使う）
├── test/run-examples.mjs   # 記入例によるテスト
└── examples/               # 記入例（valid / invalid）
```

- ビルドなしで動く素の JavaScript（ESM）で書く。テンプレートへそのままコピーでき、GitHub Actions でも Node だけで動かせる。
- **ブラウザでは Ajv を実行時に使わない。** Ajv は `new Function` で検証関数を生成するため、CSP で `unsafe-eval` を禁じると動かない。アプリはビルド時に Ajv の standalone 機能で検証関数を生成して取り込み、整合性チェックは `checks.js` をそのまま使う。

## app

TypeScript + React + Vite で作る。ビルド結果は静的ファイルだけで、どこにでも置ける。

- **公開**: main に入ると `.github/workflows/pages.yml` が本番ビルドを GitHub Pages に置く（Settings → Pages の Source は「GitHub Actions」）。

- **ルーティング**: ハッシュ方式（`#/dojo/java`）。サーバー側の設定なしで、どの URL の下に置いても動く。出力は相対パス（`base: "./"`）。
- **CSP**: 本番ビルドの `index.html` に meta タグで入れる。通信先は自サイトと `https://api.github.com` だけ。開発サーバーには入れない（HMR がインラインスクリプトを使うため）。言語の実行環境のページ（`public/runtime/<言語>/index.html`）だけは別の CSP を持つ（下の「コードの実行」）。
- **コードエディタ（CodeMirror 6）はシャドウルートの中に置く。** CodeMirror は通常 `<style>` を差し込むため `style-src 'self'` に止められる。シャドウルートの中では構築可能スタイルシート（adoptedStyleSheets）を使い、これは CSP の対象外なので、CSP を緩めずに済む。色は CSS 変数で渡す。エディタ部品は `shared/ui/CodeEditor.tsx`、言語ごとのハイライト設定は `languages/editor.ts`。
- **問題はファイルの組で持つ。** エディタはファイルごとのタブで切り替え、ファイルごとにエディタを持つ（タブを切り替えても元に戻す履歴が残る）。下書きは `{ files: { ファイル名: コード } }` で保存し、問題の更新でファイルが増減しても今あるファイルの分だけ使う（`features/solve/workspace.ts`）。
- **問題のキャッシュには検証の規則の指紋を記録する。** 指紋はビルド時にスキーマと `checks.js` から計算する（`SCHEMA_FINGERPRINT`）。アプリの更新で規則が変わったら、ブラウザに残った古いキャッシュは使わずに、すべて取り込み直す。コミットが変わらなくても取り込み直すので、古い形のデータで画面が壊れない。
- **表示中の例外はルートの errorElement で受け止める。** ヘッダーを残したまま、再読み込みとトップへ戻る導線を出す。
- **関数呼び出しの採点のハーネスは `packages/schema/src/harness.js` に置く。** 問題リポジトリの解答チェックと、道場のブラウザでの採点で同じものを使う。書き方の決まり（`grading.rules`）の確認も同じく `packages/schema/src/rules.js` を共用する。
- **コードの実行**（`languages/runtime.ts` が共通の形、言語ごとの実装は `languages/` の下）:
  - Java は CheerpJ（ブラウザ内の Java 21）で動かす。javac も CheerpJ の上で動く。CheerpJ は配布元（`cjrtnc.leaningtech.com`）から読み込む決まりで、JIT のために `unsafe-eval` が要る。この2つを道場の画面の CSP に足さないよう、`public/runtime/java/index.html` を見えない iframe で開き、その iframe のページの CSP にだけ許可を付ける。画面とは postMessage（同じオリジンからのものだけ受け付ける）でやり取りする（`languages/java-runtime.ts`）。
  - iframe は道場と同じオリジンにある。sandbox で別オリジンにする（トークンのある localStorage から切り離す）のも試したが、CheerpJ が起動しなかった。CheerpJ の上の Java のコードから JavaScript を呼ぶ口（natives）は渡していない。
  - CheerpJ はメインスレッドで動き、別スレッドから止められない。仕様では Web Worker で動かすとしていたが、代わりに `runtimes/java/` の Runner がユーザのコードのループとメソッドの先頭に時間切れの確認（`dojo.G.t()`）を差し込み、制限時間を超えたら例外で止める。実行中は画面が止まる。
  - Runner は useClaude の Java 道場（`toys/java-dojo/runner`）のものをもとに、標準入力を変えて何度も実行できるようにした。実行のたびにクラスを読み込み直すので、static な変数は毎回初期状態になる。jar は `runtimes/java/build.sh`（JDK 21）で作ってコミットする。
  - Java は解答画面を開いたときに読み込みを始める。初回は 15 秒ほどかかる（2回目からはブラウザのキャッシュ）。デモ用ビルドでは実行しない（アーティファクトの CSP で CheerpJ を読み込めないため）。
  - Python は Pyodide（ブラウザ内の Python 3.14。WebAssembly）を Web Worker で動かす（`public/runtime/python/worker.js`、`languages/worker-runtime.ts`）。Pyodide は配布元（`cdn.jsdelivr.net`）から読み込む。Worker は持ち主のページの CSP を引き継ぐので、見えない iframe（`public/runtime/python/index.html`。`cdn.jsdelivr.net` と `wasm-unsafe-eval` だけを許す CSP を持ち、スクリプトは持たない）の中で、道場の画面から Worker を作る。道場の画面の CSP は変えない。Worker の中からは localStorage（トークンの置き場所）に触れない。
  - Worker は構文の確認と1回の実行だけを受け持ち、時間はメインスレッドで計る。制限時間を過ぎたら Worker を止めて（terminate）作り直すので、無限ループでも画面は止まらない。1回の採点で3回時間切れになったら、残りは実行しない（作り直すたびに読み込みに 2 秒ほどかかるため）。実行のたびにユーザのモジュールを読み込み直す。標準出力は Java と同じく 64 KB で切る。
  - Pyodide の `pyodide.js` を `importScripts` で読む書き方は、この環境では読み込みに失敗したので、モジュールの Worker から `pyodide.mjs` を import する。
  - JavaScript は、Node.js のまねをする Web Worker で動かす（`languages/javascript/`。Worker は Vite がビルドする）。iframe（`public/runtime/javascript/index.html`）の CSP は、ユーザのコードを動かすための `unsafe-eval` と `blob:` のモジュールだけを許し、外への通信（`connect-src`）は許さない。
    - 学習の問題に要る分だけ Node.js をまねる（`node-shim.ts`）: `console.log` の表示（`util.format`・`inspect` のおおよその形。よく使う形は本物の Node.js と同じ文字列になることをテストで確かめる）、標準入力（`require("fs").readFileSync(0)`・`readline`・`process.stdin`）、`process`・`Buffer`・`events` の一部。それ以外の組み込みモジュールや npm のパッケージは使えない。
    - ファイルは acorn で読み、Node.js と同じく `.js` は CommonJS として読めなければ ES モジュールとして扱う（`modules.ts`）。ES モジュールは import の行き先を blob URL に書き換えて読み込み、CommonJS は関数で包んで `require` を渡す。構文の誤りは acorn の行・列で出す。
    - 実行のたびに Worker を作り直す（グローバル変数が次の実行に残らない。起動は数十ミリ秒）。タイマーと標準入力のイベントがすべて終わるまで待ってから終わりとする。
    - 関数の採点のハーネス（`packages/schema/src/harness.js`）は、import の行き先を文字列のまま書く（行き先を計算すると書き換えられないため）。
  - C・C++ は、WebAssembly にした clang（`@yowasp/clang`。LLVM 22、ISC ライセンス）を Web Worker で動かしてコンパイルする（`languages/c/`。Worker は Vite がビルドする）。clang は配布元（`cdn.jsdelivr.net`）から読み込む（初回は圧縮後で約 20MB。以後はブラウザのキャッシュ）。iframe（`public/runtime/c/index.html`）の CSP は `cdn.jsdelivr.net` と `wasm-unsafe-eval` だけを許す。
    - `check` でコンパイルし（`-std=c17 -O2`、スタック 8MB）、clang の診断（`ファイル:行:列: error: …`）とリンクエラーを道場の診断にする（`diagnostics.ts`）。できたプログラム（wasm32-wasip1）は画面の側が受け取り、`run` のたびに Worker へ渡す（`worker-runtime.ts` の artifact）。
    - プログラムは最小限の WASI（`wasi.ts`）で動かす。標準入力・標準出力・標準エラー・時計・乱数だけを用意し、ファイルは開けない。標準出力は端末ではない扱いなので、まとめて書き出される（異常終了するとまだ書き出していない出力は残らない。ふつうの C と同じ）。WebAssembly のトラップ（範囲外のメモリ、0 での割り算、abort など）は日本語の説明にする。
    - clang は一度読み込んだら同じ Worker で使い回す。時間切れで Worker を作り直すときは clang を読み込まずに作り（`start` の respawn）、残りのテストケースは受け取り済みのプログラムで動かす。次のコンパイルのときに clang を読み込み直す。
    - `main` がないとリンクは通り、実行するとトラップで止まるので、コンパイルの前にソースに `main(` があるかを確かめて知らせる。
    - C と C++ は同じ Worker のスクリプトを `?lang=c` / `?lang=cpp` で使い分ける（実行環境は言語ごとに別の Worker）。C++ は `-std=c++17 -O2 -fno-exceptions`。
    - C++ の例外は使えない。同梱の libc++abi が例外なしでビルドされていて、libunwind もないため（`-fno-exceptions` を付けないと標準ライブラリの中の throw でリンクに失敗する）。`try`・`throw` はコンパイルエラーになり、道場の事情を書き足して出す。標準ライブラリの中で起きる例外（`stoi` など）はメッセージを標準エラーに出して abort する。
    - g++ にある `<bits/stdc++.h>` はないので、よく使う標準ヘッダをまとめて読むものを `dojo-include/bits/stdc++.h` に置き、`-isystem` で読めるようにする。
    - C++ のコンパイルは標準ヘッダの読み込みが大半で、1回 2〜3 秒かかる（最適化の段階を変えてもほとんど変わらない）。
  - C# は、ブラウザの .NET（Mono の WebAssembly 版）の上で C# コンパイラ（Roslyn）を動かす（`runtimes/csharp/` の .NET プロジェクト。`npm run build:csharp` で `public/runtime/csharp/_framework/` にビルドする。ビルドの出力はコミットせず、ci と pages のワークフローが .NET SDK 10 でビルドする）。Worker は `public/runtime/csharp/worker.js`、iframe の CSP は自サイトと `wasm-unsafe-eval` だけを許す。
    - ユーザのコードは .NET 8 の参照アセンブリ（`Basic.Reference.Assemblies.Net80`）に対して C# 12 でコンパイルし、問題リポジトリの CI（.NET 8、ImplicitUsings）と同じ global using を足す。実行は .NET 10 の実行環境の上。実行ごとに collectible な AssemblyLoadContext に読み込むので、static なフィールドは次の実行に残らない。
    - ブラウザの .NET では標準入力（`Console.In`）が使えないので、`System.Console` の代わり（`runtimes/csharp/Shim/DojoConsole.cs`）をユーザのコードと一緒にコンパイルする。C# はソースにある型を参照アセンブリの型より優先する（警告 CS0436 は出さない）。`OpenStandardInput`・`OpenStandardOutput` も使える。
    - スタックトレースの行番号: ブラウザの .NET は、あとから読み込んだアセンブリの行番号を出さないので、フレームの IL オフセットから PDB の sequence point を引いて「ファイル:行」を付ける。
    - ブラウザの .NET は1本のスレッドで動き、タスクの完了を同期で待てない（`Cannot wait on monitors`）。Roslyn が PDB を書くときにこれが起き、起動直後だけ失敗するので、Worker は一度ブラウザに処理を返してからやり直す。async Main はコンパイラが作る同期の入口（`<Main>`）を飛ばして直接 await する。
    - 深すぎる再帰（スタックオーバーフロー）と `Environment.Exit` は .NET ごと止める。Worker は結果に fatal を付け、`worker-runtime.ts` が Worker を作り直す。
    - 部品（約 39MB）はビルドが作った gzip（約 15MB）だけを置き、Worker が展開して .NET に渡す（GitHub Pages は .wasm を圧縮して送らないことがあるため）。Worker では Cache Storage に置く機能（`cacheBootResources`）が動かない（`document` を使う）ので切る。
    - `dotnet.js` は、読み込まれたときに `onmessage` を持つ Worker を自分のスレッド用の Worker と見なして待ち続けるので、先に `globalThis.dotnetSidecar = true` とする。
- **採点とクリア**（`features/solve/`）:
  - 自動採点（`io`・`function`）は、テストケースをすべて通り、書き方の決まり（`grading.rules`）もすべて守ればクリア。`io` はテストケースごとに `main` を実行し、`function` はハーネスを1回実行する。非公開のテストは名前と合否だけを出す（`grading.ts`）。
  - 「自分の入力で試す」: 採点とは別に、ユーザが書いた入力でコードを動かす（`io` は標準入力を1つ渡して `main` を実行し、`function` は書いた呼び出しの式だけをハーネスで実行して戻り値を出す）。採点ではないのでクリアにはならない。入力の初期値は最初の公開テストケース。
  - 模範解答は、クリアするか、あきらめるまで見せない（`unlock.ts`）。自己判定の問題は「解けた」で記録したらクリア。以前に「解けた」で記録した問題（ほかの端末で記録したものも含む）もクリア済みとみなす。
  - 自動採点の問題は、その挑戦でテストに通ったときだけ「解けた」で記録できる（実行環境のない言語・デモ用ビルドでは自分で選ぶ）。あきらめた挑戦は「解けた」で記録できない。
  - 記録した解答は凍結する（読むだけ。採点・初期コードに戻すも出さない）。「記録する」は「再挑戦」に変わり、押すか、記録済みの問題を開いたときに確認のモーダルを出す。再挑戦するとコード・ヒント・時間が初期状態に戻り、次の挑戦（回数 + 1）として記録できる。記録した回数は、ブラウザの問題ごとの状態と進捗管理リポジトリの履歴の多いほう（ほかの端末の記録も数える）。
- **検証**: `scripts/gen-validation.mjs` がスキーマから検証関数（Ajv standalone）と TypeScript の型を `src/shared/validation/generated/` に生成する（コミットしない）。`dev`・`build`・`test` の前に自動で実行される。
- **保存先**: 設定・登録リポジトリ・解答の下書き・解答の記録は localStorage、取り込んだ問題と進捗管理リポジトリの履歴は IndexedDB。どちらも使えなければメモリに置き、画面で知らせる。
- **問題の取り込み**: 既定ブランチの最新コミットを固定してから manifest と問題を取得する。前回取り込んだコミットがあれば compare API で変わったファイルだけを取り直す。起動時は、前回の確認から10分以上たったリポジトリだけ更新を確かめる。
- **解答の記録と進捗のプッシュ**（`features/progress/`）:
  - 「記録する」で1件の記録（progress スキーマの entry）を作り、スキーマで確かめてから localStorage に保存する。解き直すたびに別の1件として残す。コードは記録に埋め込む。所要時間はタブが表示されている間だけ数える。記録していない挑戦の時間と見たヒントの数は、下書きのコードと同じく問題ごとに保存し、ページを離れて戻っても続きから数える（`session.ts`。記録・再挑戦で消す）。
  - 日付は設定のタイムゾーン（未設定ならブラウザ）の0時で切り替える。1日1ファイル `progress/YYYY-MM-DD.json` を進捗管理リポジトリにプッシュする。
  - 記録のたびに自動でプッシュし、失敗した分はブラウザに残して、起動時・設定変更時・「再送する」で送り直す。プッシュは同時に1つだけ走らせる。
  - プッシュは contents API で読み直してからまとめる: 相手側の記録とAIが書いた `dailyCheck` はそのまま残し、まだ無い記録だけを足す（同じ記録かどうかはリポジトリ・問題ID・終了時刻で見分ける）。`goalMet` だけ計算し直す（目標に数えるのは初めての挑戦の問題だけ。下のダッシュボードを参照）。書き込みが衝突（409、書き込み時の422）したら読み直して最大3回まで試す。相手側のファイルがスキーマに合わないときは上書きせずに止める。
  - プッシュし終えた日の記録は30日たったらブラウザから消す。問題ごとの状態（挑戦回数・解けたか）は残す。一覧の「未着手・途中・解答済み」には、これと進捗管理リポジトリの履歴を合わせて使う（`features/history/` の `mergeStatus`。ほかの端末の記録も反映する）。

- **統合学習プラットフォーム**（`/`・`/reviews`）:
  - 履歴（`features/history/`）: 進捗管理リポジトリの `progress/` と `reviews/` を git trees API で一覧し、blob SHA が前回と違うファイルだけを blobs API で取り直して、スキーマで確かめる。検証を通らないファイルは理由と一緒に画面に出し、集計には使わない。起動時・リポジトリやトークンの変更時・プッシュの後に読み直す。
  - 集計は、リポジトリの記録とブラウザにある（まだプッシュしていない）記録を合わせてから行う。週次総評の `stats` と同じ規則（`@learning-platform/schema/stats`）を使うので、画面の数字と総評の数字が一致する。
  - ダッシュボード（`features/dashboard/`）: 今日の記録と目標（目標に数えるのは初めて挑戦した問題だけで、同じ問題は1つと数える。解き直しは「復習」として一覧に出すが目標には数えない。週ごとや期間の集計には数える。規則は `packages/schema` の `goalCount`）、連続学習日数、週ごとの解答数（直近8週の縦棒、目標を破線）、期間（今週・直近4週・すべて）ごとの道場別・タグ別の件数、最新の週次総評。グラフはどれも1系列で、値は「表で見る」でも読める。
  - 総評（`features/reviews/`）: 総評の本文、強み・弱みと根拠の記録、次週の提案。採否（提案通り・カスタマイズ・未決定に戻す）は、総評を読み直して `decision` だけを差し替えて書き込む（衝突したら最大3回）。問題作成AIに渡す依頼文をコピーできる。
  - エクスポート／インポート（`features/data-transfer/`）: 進捗と総評を1つの JSON に書き出す。トークンは含めない。読み込んだデータは1件ずつスキーマで確かめ、進捗管理リポジトリを使わないときの表示に使う（リポジトリには書き込まない）。

```
app/src/
├── app/                    # 起動・ルーティング・全体レイアウト
├── features/               # 機能ごとのまとまり
│   ├── dashboard/          # 全体ダッシュボード、言語別・分野別の集計
│   ├── reviews/            # 週次総評の表示、提案の採否
│   ├── data-transfer/      # JSON エクスポート／インポート
│   ├── settings/           # 目標問数、タイムゾーン、登録リポジトリ、トークン
│   ├── problem-sources/    # 問題リポジトリ登録、manifest 取得、検証して取り込み
│   ├── problem-editor/     # 問題の手動追加・編集
│   ├── problems/           # 問題一覧と絞り込み
│   ├── solve/              # 解答画面、ヒント開示、実行・採点
│   └── progress/           # 解答の記録、ブラウザ内保存、進捗のプッシュ
├── languages/              # 言語ごとの差分（設定、実行ランタイムの接続、標準コース）
│   ├── java/
│   └── ...
└── shared/                 # 機能をまたいで使う部品
    ├── github/             # GitHub REST API クライアント
    ├── storage/            # ブラウザストレージ
    ├── markdown/           # Markdown 表示とサニタイズ
    ├── validation/         # 生成した検証関数と checks.js の呼び出し口
    └── ui/                 # 汎用の UI 部品
```

ルーティングは `/` が統合学習プラットフォーム、`/dojo/:language/...` が各道場。6道場は同じ `features/` の画面を言語設定で切り替えて使い、言語ごとのコードは `languages/` にだけ置く。

### 依存のルール

| from ＼ to | `app/` | `features/X` | `features/Y` | `languages/` | `shared/` |
| --- | --- | --- | --- | --- | --- |
| `app/` | ○ | ○ | ○ | ○ | ○ |
| `features/X` | × | ○ | 公開窓口（`index.ts`）経由のみ | ○ | ○ |
| `languages/` | × | × | × | ○ | ○ |
| `shared/` | × | × | × | × | ○ |

- 各機能は `index.ts` で外に見せるものだけを export する。他の機能の内部ファイルを直接 import しない。
- 機能に閉じたコンポーネント・フック・型・テストは、その機能のディレクトリに置く。2つ以上の機能で使うようになったら `shared/` に移す。
- GitHub やストレージに触るのは `shared/github`・`shared/storage` だけにし、機能からはそれを経由する。トークンの扱いを1か所に閉じ込めるため。

## templates

切り出し先のリポジトリの最上位と同じ形で置く。`packages/schema` の `schemas/`・`src/`・`bin/` は `tools/sync-templates.mjs` で各テンプレートの `.dojo/schema/` にコピーし、`npm test` でずれがないことを確かめる。テンプレート側でスキーマを独自に変更しない。

- **問題リポジトリ**（`problem-repo/`）: `.dojo/tools/check-solutions.mjs` が模範解答をテストケースで実行する。
- **進捗管理リポジトリ**（`progress-repo/`）: `.dojo/tools/progress.mjs` がAIの道具になる。`day`・`week` でその日・その週の要約と統計を出し、AIは統計を自分で数えずに写す。`check` はスキーマ検証に加えて、総評の統計と根拠が進捗ファイルと合っているか、前の版から記録（`entries`）が消えたり書き換えられたりしていないか、決まった採否（`decision`）が変わっていないかを確かめる。総評を書いた後に道場が過去の日の記録をプッシュしたときは、統計のずれを警告にとどめる。
- AIの作業の確認は `tools/test-templates.mjs` で行う。`tools/fixtures/progress-repo/` の1週間分の記録と、それから `AGENTS.md` の手順で書いた総評（`AGENTS.md` の記入例と同じもの）を使う。

