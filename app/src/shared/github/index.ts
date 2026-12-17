export { createGitHubClient, GitHubError, type FileWithSha, type GitHubClient, type GitHubErrorKind, type RepoInfo, type TreeEntry, type TreeResult } from "./client";
export { parseRepoName, type RepoName } from "./repository";

import { createGitHubClient, type ClientOptions } from "./client";
import { createDemoClient } from "./demo";
export { DEMO_PROGRESS_REPO, DEMO_REPO } from "./demo-repo";

/** デモ用ビルドなら記入例を返すクライアント、通常は GitHub API のクライアントを返す。 */
export const IS_DEMO = import.meta.env.VITE_DEMO === "1";
export function createClient(options: ClientOptions = {}) {
  return IS_DEMO ? createDemoClient() : createGitHubClient(options);
}
