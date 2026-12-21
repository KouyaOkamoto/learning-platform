# 進捗管理リポジトリ

useClaude 道場で解いた問題の記録と、AIの週次総評を置くリポジトリです。道場の画面が解答を記録するたびに `progress/YYYY-MM-DD.json` にプッシュし、AIエージェント（Claude Code など）が日次チェックと週次総評を書きます。

**非公開リポジトリにしてください。** 記録には提出したコードとメモが入ります。

## はじめかた

1. このテンプレートから自分のリポジトリを作る。GitHub のこのリポジトリのページで「Use this template」→「Create a new repository」を選び、**Private（非公開）**にする。
2. GitHub で Fine-grained personal access token を作る。
   - Repository access: このリポジトリと、問題リポジトリ（非公開なら）だけを選ぶ
   - Permissions: Contents を、このリポジトリは Read and write、問題リポジトリは Read-only
   - 有効期限を付ける
3. 道場のサイトの設定で、アクセストークンを保存し、このリポジトリを進捗管理リポジトリとして登録する。1日の目標問数とタイムゾーンもここで決める。
4. 日次チェックと週次総評を、AIエージェントのスケジュール実行に登録する（下の「スケジュール実行の設定例」）。日次チェックは任意。

## 中身

| パス | 書く人 | 内容 |
| --- | --- | --- |
| `progress/YYYY-MM-DD.json` | 道場の画面（`dailyCheck` だけ AI） | 1日1ファイルの記録。日付は設定したタイムゾーンで見たもの |
| `reviews/YYYY-Www.json` | AI（`decision` だけ統合学習プラットフォーム） | 週次総評（ISO 週、月曜〜日曜） |
| `AGENTS.md` | — | AIへの指示（`CLAUDE.md` からも読み込まれる） |
| `.dojo/schema/` | — | スキーマと検証ツール。道場の開発元から配られるもので、編集しない |
| `.dojo/tools/progress.mjs` | — | AIが使う道具（その日・その週の要約、検証） |
| `.dojo/prompts/` | — | スケジュール実行に登録するプロンプト |
| `.github/workflows/validate.yml` | — | プッシュのたびに検証する |

## スケジュール実行の設定例

既定の時刻は、日次チェックが**毎日 23:30**、週次総評が**毎週月曜 7:00**（前の週の分）です。好みで変えてかまいません。日次チェックは日付が変わる前に、週次総評は前の週の記録がそろった後に実行してください。

登録するプロンプトは `.dojo/prompts/daily-check.md` と `.dojo/prompts/weekly-review.md` にあります。手順は `AGENTS.md` に書いてあるので、プロンプトは短くて済みます。

### Claude Code のスケジュール機能を使う

Claude Code のスケジュール実行（クラウドで定期的にセッションを起動する機能）に、このリポジトリを選んで2つの予定を登録します。

| 予定 | 実行時刻 | プロンプト |
| --- | --- | --- |
| 日次チェック | 毎日 23:30 | `.dojo/prompts/daily-check.md` の中身 |
| 週次総評 | 毎週月曜 7:00 | `.dojo/prompts/weekly-review.md` の中身 |

セッションがこのリポジトリにプッシュできるように設定してください。

### 手元のパソコンの cron で動かす

このリポジトリを clone した場所で `claude -p`（非対話モード）を実行します。タイムゾーンは cron の設定に合わせてください。

```cron
CRON_TZ=Asia/Tokyo
30 23 * * * cd ~/dojo-progress && claude -p "$(cat .dojo/prompts/daily-check.md)" --allowedTools "Bash(git:*)" "Bash(node:*)" "Bash(npm install:*)" Read Edit Write
0 7 * * 1  cd ~/dojo-progress && claude -p "$(cat .dojo/prompts/weekly-review.md)" --allowedTools "Bash(git:*)" "Bash(node:*)" "Bash(npm install:*)" Read Edit Write
```

### ほかのAIエージェント

リポジトリを読み書きでき、コマンドを実行できるものなら何でも使えます。`AGENTS.md` を読ませて、同じプロンプトを決まった時刻に実行してください。

## 手元で検証する

```bash
npm install --prefix .dojo/schema --no-audit --no-fund
node .dojo/tools/progress.mjs check
```

GitHub Actions も同じ検証をします。道場の画面が記録するたびに実行されるので、非公開リポジトリでは Actions の実行時間（1回あたり数十秒）を使います。
