# テンプレート

ユーザに配布する2つのテンプレートリポジトリの中身。どちらも `AGENTS.md` にAIへの指示を書き、`CLAUDE.md` から読み込む。

正本はこのディレクトリで、GitHub のテンプレートリポジトリにはその写しを置く。道場のサイトの設定画面は、テンプレートリポジトリの「このテンプレートから作る」画面にリンクする（リンク先は `app/src/shared/templates.ts`）。

| ディレクトリ | テンプレートリポジトリ |
| --- | --- |
| `problem-repo/` | [KouyaOkamoto/dojo-problems-template](https://github.com/KouyaOkamoto/dojo-problems-template) |
| `progress-repo/` | [KouyaOkamoto/dojo-progress-template](https://github.com/KouyaOkamoto/dojo-progress-template) |

テンプレートを変えたら、テンプレートリポジトリにも反映する。各ディレクトリの中身をそのままテンプレートリポジトリの最上位に置く（`rsync -a --delete --exclude .git templates/problem-repo/ ../dojo-problems-template/` のようにコピーしてコミットする）。すでにテンプレートから作られたユーザのリポジトリには反映されないので、`AGENTS.md` や `.dojo/` を大きく変えたときはユーザに知らせる。

各テンプレートの `.dojo/schema/` は `packages/schema` のコピーで、`npm run sync-templates` で更新する。直接編集しないこと（`npm test` でずれを検出する）。
