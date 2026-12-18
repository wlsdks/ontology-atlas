import { describe, expect, it } from "vitest";
import { isWithinRecentWindow, selectRecentVaultDocs } from "./recent-changes";

const NOW = Date.parse("2026-07-21T12:00:00.000Z");

describe("isWithinRecentWindow", () => {
  it("is true for a date inside the window", () => {
    expect(isWithinRecentWindow("2026-07-19T12:00:00.000Z", NOW, 7)).toBe(true);
  });

  it("is true exactly at the window boundary", () => {
    expect(isWithinRecentWindow("2026-07-14T12:00:00.000Z", NOW, 7)).toBe(true);
  });

  it("is false just past the window boundary", () => {
    expect(isWithinRecentWindow("2026-07-14T11:59:00.000Z", NOW, 7)).toBe(false);
  });

  it("is false for an unparseable date", () => {
    expect(isWithinRecentWindow("not-a-date", NOW, 7)).toBe(false);
  });

  it("excludes only timestamps beyond the 24h future window", () => {
    // A timestamp 12 hours ahead is session-created; 25 hours ahead is clock skew.
    expect(isWithinRecentWindow("2026-07-22T00:00:00.000Z", NOW, 7)).toBe(true);
    // +25h is clock skew.
    expect(isWithinRecentWindow("2026-07-22T13:00:00.000Z", NOW, 7)).toBe(false);
  });

  it("defaults to a 7-day window", () => {
    expect(isWithinRecentWindow("2026-07-15T12:00:00.000Z", NOW)).toBe(true);
    expect(isWithinRecentWindow("2026-07-13T00:00:00.000Z", NOW)).toBe(false);
  });
});

describe("selectRecentVaultDocs", () => {
  function doc(slug: string, updatedAt: string) {
    return { slug, updatedAt };
  }

  it("keeps only docs inside the window, newest-first", () => {
    const docs = [
      doc("a", "2026-07-01T00:00:00.000Z"),
      doc("b", "2026-07-19T00:00:00.000Z"),
      doc("c", "2026-07-20T00:00:00.000Z"),
    ];
    const result = selectRecentVaultDocs(docs, NOW);
    expect(result.map((d) => d.slug)).toEqual(["c", "b"]);
  });

  it("returns an empty array when nothing is recent", () => {
    expect(selectRecentVaultDocs([doc("old", "2025-01-01T00:00:00.000Z")], NOW)).toEqual([]);
  });
});

describe("future-tolerance (session-created docs)", () => {
  it("includes a document created an hour after the snapshot", () => {
    const iso = new Date(NOW + 60 * 60 * 1000).toISOString();
    expect(isWithinRecentWindow(iso, NOW, 7)).toBe(true);
  });
  it("excludes a timestamp more than 24h in the future", () => {
    const iso = new Date(NOW + 25 * 60 * 60 * 1000).toISOString();
    expect(isWithinRecentWindow(iso, NOW, 7)).toBe(false);
  });
});
