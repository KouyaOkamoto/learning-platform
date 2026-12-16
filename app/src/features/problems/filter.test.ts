import { describe, expect, it } from "vitest";
import type { CatalogItem } from "../problem-sources";
import { applyFilter, collectTags, EMPTY_FILTER, solveStatus, type StatusLookup } from "./filter";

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

describe("status filter", () => {
  const items = [
    { repo: "a/x", commit: "c", problem: { id: "p1", difficulty: 1, tags: [], title: "one" } },
    { repo: "a/x", commit: "c", problem: { id: "p2", difficulty: 1, tags: [], title: "two" } },
    { repo: "a/x", commit: "c", problem: { id: "p3", difficulty: 1, tags: [], title: "three" } },
  ] as unknown as CatalogItem[];
  const lookup: StatusLookup = (_repo, id) =>
    ({ p2: { attempts: 2, solved: false }, p3: { attempts: 1, solved: true } })[id as "p2" | "p3"];

  it("classifies problems by their records", () => {
    expect(["p1", "p2", "p3"].map((id) => solveStatus(lookup, "a/x", id))).toEqual(["new", "trying", "solved"]);
  });
  it.each([
    ["new", ["p1"]],
    ["trying", ["p2"]],
    ["solved", ["p3"]],
  ] as const)("filters %s", (status, ids) => {
    expect(applyFilter(items, { ...EMPTY_FILTER, status }, lookup).map((i) => i.problem.id)).toEqual(ids);
  });
});
