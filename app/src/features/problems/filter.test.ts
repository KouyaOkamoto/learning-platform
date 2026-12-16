import { describe, expect, it } from "vitest";
import type { CatalogItem } from "../problem-sources";
import { applyFilter, collectTags, EMPTY_FILTER } from "./filter";

const item = (id: string, difficulty: number, tags: string[], title = id) =>
  ({ repo: "a/b", commit: "c", problem: { id, difficulty, tags, title } }) as unknown as CatalogItem;
const items = [item("a", 1, ["ループ"]), item("b", 3, ["Stream API", "ループ"]), item("c", 3, ["record"], "レコード")];

describe("applyFilter", () => {
  it("returns everything with the empty filter", () => expect(applyFilter(items, EMPTY_FILTER)).toHaveLength(3));
  it("filters by difficulty", () =>
    expect(applyFilter(items, { ...EMPTY_FILTER, difficulties: [3] }).map((i) => i.problem.id)).toEqual(["b", "c"]));
  it("filters by tag", () =>
    expect(applyFilter(items, { ...EMPTY_FILTER, tag: "ループ" }).map((i) => i.problem.id)).toEqual(["a", "b"]));
  it("searches titles and tags", () => {
    expect(applyFilter(items, { ...EMPTY_FILTER, query: "レコ" }).map((i) => i.problem.id)).toEqual(["c"]);
    expect(applyFilter(items, { ...EMPTY_FILTER, query: "stream" }).map((i) => i.problem.id)).toEqual(["b"]);
  });
});

describe("collectTags", () => {
  it("orders tags by frequency", () => expect(collectTags(items)[0]).toEqual({ tag: "ループ", count: 2 }));
});
