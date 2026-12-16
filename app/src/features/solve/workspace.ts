// 解答中のファイルの組を扱う純粋な関数。
import type { Problem } from "../../shared/validation";

/** 書き換えられるファイルの名前 → コード。 */
export type FileMap = Record<string, string>;

export type ProblemFile = Problem["files"][number];

export function editableFiles(p: Problem): ProblemFile[] {
  return p.files.filter((f) => !f.readOnly);
}

/** 初期コード（書き換えられるファイルだけ）。 */
export function starterFiles(p: Problem): FileMap {
  return Object.fromEntries(editableFiles(p).map((f) => [f.name, f.code]));
}

/**
 * 下書きを問題のファイル構成に合わせる。問題が更新されてファイルが増減していても、
 * 今あるファイルの下書きだけを使い、足りないファイルは初期コードにする。
 */
export function mergeDraft(p: Problem, draft: FileMap | null): FileMap {
  const files = starterFiles(p);
  if (!draft) return files;
  for (const name of Object.keys(files)) {
    if (typeof draft[name] === "string") files[name] = draft[name];
  }
  return files;
}

/** 初期コードから書き換えたファイルの名前。 */
export function modifiedFiles(p: Problem, files: FileMap): Set<string> {
  const starter = starterFiles(p);
  return new Set(Object.keys(starter).filter((name) => files[name] !== starter[name]));
}

/** 模範解答（書き換えられるファイルの名前 → コード）。 */
export function solutionFiles(p: Problem): FileMap {
  return Object.fromEntries(p.solution.files.map((f) => [f.name, f.code]));
}
