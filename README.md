# learning-platform

useClaude 道場 統合学習プラットフォーム。Java・C・C++・C#・Python・JavaScript の6道場と、その進捗をまとめて見る統合学習プラットフォームを、サーバーを持たない静的サイトとして作る。

## ディレクトリ構成

| パス | 中身 |
| --- | --- |
| `schemas/` | 共通の JSON Schema（problem / manifest / progress / review）と記入例 |
| `scripts/` | スキーマ検証スクリプト。道場アプリ・テンプレートの GitHub Actions・テストで共用する |
| `templates/problem-repo/` | 問題リポジトリのテンプレート（開発ステップ2で作成） |
| `templates/progress-repo/` | 進捗管理リポジトリのテンプレート（開発ステップ5で作成） |

`templates/` 以下は、いずれ別のテンプレートリポジトリとして切り出す。それまではこのリポジトリのサブディレクトリとして管理する。

## 検証

```bash
npm install
npm test                                        # 記入例でスキーマを確かめる
npm run validate -- problem path/to/problem.json  # 1ファイルを検証する
npm run validate -- --repo path/to/repo           # 問題リポジトリ／進捗管理リポジトリを丸ごと検証する
```
