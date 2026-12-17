# learning-platform

useClaude 道場 統合学習プラットフォーム。Java・C・C++・C#・Python・JavaScript の6道場と、その進捗をまとめて見る統合学習プラットフォームを、サーバーを持たない静的サイトとして作る。

## ディレクトリ構成

| パス | 中身 |
| --- | --- |
| `app/` | 静的サイト（統合学習プラットフォーム＋道場） |
| `packages/schema/` | 共通の JSON Schema、検証ロジック、記入例 |
| `templates/problem-repo/` | 問題リポジトリのテンプレート |
| `templates/progress-repo/` | 進捗管理リポジトリのテンプレート（ステップ5で作成） |
| `tools/` | リポジトリ管理用のスクリプト（テンプレートの同期・検査） |
| `docs/` | 設計メモ。構成と依存のルールは [docs/architecture.md](docs/architecture.md) |

`templates/` 以下は、いずれ別のテンプレートリポジトリとして切り出す。それまではこのリポジトリのサブディレクトリとして管理する。

## 開発

```bash
npm install
npm run dev      # 開発サーバー
npm run build    # app/dist に静的サイトを出力する
npm run build:demo -w @learning-platform/app  # GitHub に接続せず記入例を表示するデモを app/dist-demo に出力する
npm run build:csharp -w @learning-platform/app  # C# 道場の実行環境をビルドする（.NET SDK 10 が要る。しないと C# は実行できない）
```

## 検証

```bash
npm install
npm test                                          # 全パッケージとテンプレートのテスト
npm run sync-templates                            # packages/schema の変更をテンプレートにコピーする
npm run validate -- problem path/to/problem.json  # 1ファイルを検証する
npm run validate -- --repo path/to/repo           # 問題リポジトリ／進捗管理リポジトリを丸ごと検証する
```
