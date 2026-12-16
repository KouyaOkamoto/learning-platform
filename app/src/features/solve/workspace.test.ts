import { describe, expect, it } from "vitest";
import type { Problem } from "../../shared/validation";
import { editableFiles, mergeDraft, modifiedFiles, solutionFiles, starterFiles } from "./workspace";

const problem = {
  files: [
    { name: "Solution.java", code: "class Solution {}" },
    { name: "Employee.java", code: "record Employee() {}", readOnly: true },
    { name: "Helper.java", code: "" },
  ],
  solution: {
    files: [
      { name: "Solution.java", code: "class Solution { /* answer */ }" },
      { name: "Helper.java", code: "class Helper {}" },
    ],
  },
} as unknown as Problem;

describe("workspace", () => {
  it("読み取り専用のファイルは書き換えられるファイルに含めない", () => {
    expect(editableFiles(problem).map((f) => f.name)).toEqual(["Solution.java", "Helper.java"]);
    expect(starterFiles(problem)).toEqual({ "Solution.java": "class Solution {}", "Helper.java": "" });
  });

  it("下書きがなければ初期コード", () => {
    expect(mergeDraft(problem, null)).toEqual(starterFiles(problem));
  });

  it("下書きは今あるファイルの分だけ使い、足りないファイルは初期コードにする", () => {
    const merged = mergeDraft(problem, {
      "Solution.java": "class Solution { int x; }",
      "Removed.java": "class Removed {}", // 問題の更新で消えたファイル
      "Employee.java": "record Employee(int hacked) {}", // 読み取り専用は上書きしない
    });
    expect(merged).toEqual({ "Solution.java": "class Solution { int x; }", "Helper.java": "" });
  });

  it("初期コードから書き換えたファイルがわかる", () => {
    const files = { ...starterFiles(problem), "Helper.java": "class Helper {}" };
    expect([...modifiedFiles(problem, files)]).toEqual(["Helper.java"]);
    expect(modifiedFiles(problem, starterFiles(problem)).size).toBe(0);
  });

  it("模範解答をファイル名で引ける", () => {
    expect(solutionFiles(problem)["Solution.java"]).toContain("answer");
  });
});
