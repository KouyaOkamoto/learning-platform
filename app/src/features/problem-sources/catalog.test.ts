import { describe, expect, it } from "vitest";
import type { RepoName } from "../../shared/github";
import type { Problem } from "../../shared/validation";
import { findNeighbors, type CatalogItem } from "./catalog";

const item = (repo: string, id: string): CatalogItem => ({ repo: repo as RepoName, commit: "c", problem: { id } as Problem });
const catalog = [item("a/x", "p1"), item("a/x", "p2"), item("b/y", "p1")];

describe("findNeighbors", () => {
  it("一覧の順で前後の問題を返す（リポジトリをまたぐ）", () => {
    const n = findNeighbors(catalog, "a/x", "p2");
    expect(n.index).toBe(1);
    expect(n.prev?.problem.id).toBe("p1");
    expect(n.next?.repo).toBe("b/y");
  });
  it("同じ id でもリポジトリで区別する", () => {
    expect(findNeighbors(catalog, "b/y", "p1").index).toBe(2);
  });
  it("最後の問題には次がない", () => {
    const n = findNeighbors(catalog, "b/y", "p1");
    expect(n.next).toBeUndefined();
    expect(n.total).toBe(3);
  });
  it("見つからなければ index は -1", () => {
    expect(findNeighbors(catalog, "a/x", "none")).toEqual({ index: -1, total: 3 });
  });
});
