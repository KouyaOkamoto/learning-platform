# 問題リポジトリ

useClaude 道場で解く問題を置くリポジトリです。問題はAIエージェント（Claude Code など）に作らせ、道場のサイトに `owner/repo` を登録すると取り込まれます。

## はじめかた

1. このテンプレートから自分のリポジトリを作る（公開でも非公開でも可）。
2. `dojo-manifest.json` の `repository` を、作ったリポジトリの `owner/repo` に書き換える。
3. AIエージェントにこのリポジトリを開かせ、作りたい問題を依頼する。指示は `AGENTS.md` に書いてあるので、依頼は「Java の Stream API の集計を練習したい。難易度2〜3で5問」のように目的だけでよい。
4. 道場のサイトで、このリポジトリを問題リポジトリとして登録する。

## 中身

| パス | 内容 |
| --- | --- |
| `AGENTS.md` | AIへの問題作成の指示（`CLAUDE.md` からも読み込まれる） |
| `dojo-manifest.json` | 問題一覧。道場はこのファイルだけを読んで一覧を作る |
| `problems/<language>/<id>.json` | 問題（1問1ファイル） |
| `.dojo/schema/` | スキーマと検証ツール。道場の開発元から配られるもので、編集しない |
| `.dojo/tools/check-solutions.mjs` | 自動採点の問題の模範解答を、テストケースで実行して確かめる |
| `.github/workflows/validate.yml` | プッシュのたびに検証する |

## 手元で検証する

```bash
npm install --prefix .dojo/schema --no-audit --no-fund
node .dojo/schema/bin/validate.mjs --repo .
node .dojo/tools/check-solutions.mjs
```
