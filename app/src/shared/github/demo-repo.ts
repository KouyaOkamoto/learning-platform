import type { RepoName } from "./repository";

/** デモ用ビルドで最初から登録しておく、記入例の問題リポジトリ。 */
export const DEMO_REPO = "example-user/dojo-problems" as RepoName;

/** デモ用ビルドで最初から登録しておく進捗管理リポジトリ。書き込みはページを開いている間だけメモリに残る。 */
export const DEMO_PROGRESS_REPO = "example-user/dojo-progress" as RepoName;
