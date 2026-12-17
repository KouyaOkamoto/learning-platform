import { beforeEach, describe, expect, it } from "vitest";
import { clearSession, loadSession, saveSession } from "./session";

describe("挑戦の途中経過", () => {
  beforeEach(() => localStorage.clear());

  it("保存したものを読み直せ、消せる", () => {
    saveSession("me/p", "x", { startedAt: "2026-12-17T10:00:00.000Z", elapsedMs: 65000, hintsShown: 2 });
    expect(loadSession("me/p", "x")).toEqual({ startedAt: "2026-12-17T10:00:00.000Z", elapsedMs: 65000, hintsShown: 2 });
    expect(loadSession("me/p", "y")).toBeNull();
    clearSession("me/p", "x");
    expect(loadSession("me/p", "x")).toBeNull();
  });

  it("形の違うデータは読まない・おかしな数は 0 にする", () => {
    localStorage.setItem("dojo:v1:session:me/p:x", JSON.stringify({ startedAt: "nope", elapsedMs: 1 }));
    expect(loadSession("me/p", "x")).toBeNull();
    localStorage.setItem("dojo:v1:session:me/p:x", JSON.stringify({ startedAt: "2026-12-17T10:00:00Z", elapsedMs: -5, hintsShown: "3" }));
    expect(loadSession("me/p", "x")).toEqual({ startedAt: "2026-12-17T10:00:00Z", elapsedMs: 0, hintsShown: 0 });
  });
});
