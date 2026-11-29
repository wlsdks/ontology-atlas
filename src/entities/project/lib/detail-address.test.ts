import { describe, expect, it } from "vitest";
import {
  buildProjectRuntimeDetailUrl,
  projectDetailAddress,
  projectEditAddress,
  resolveProjectFallbackRoute,
} from "./detail-address";

describe("static-export-safe project routes", () => {
  it("sends an arbitrary runtime slug through the static fallback query", () => {
    expect(projectDetailAddress("a/b")).toEqual({ to: "/$locale/project/fallback/", search: { slug: "a/b" } });
  });

  it("includes the locale in the runtime detail URL", () => {
    expect(
      buildProjectRuntimeDetailUrl("https://example.com/", "foo", { locale: "ko" }),
    ).toBe("https://example.com/ko/project/fallback/?slug=foo");
  });

  it("keeps slug, return path and save notice in the full-edit fallback", () => {
    expect(
      projectEditAddress("foo", {
        returnTo: "/project/fallback/?slug=foo",
        savedNotice: true,
      }),
    ).toEqual({
      to: "/$locale/project/fallback/",
      search: { slug: "foo", mode: "edit", returnTo: "/project/fallback/?slug=foo", saved: "1" },
    });
  });
});

describe("resolveProjectFallbackRoute", () => {
  it("parses the query detail path", () => {
    expect(
      resolveProjectFallbackRoute({ slug: "한글 프로젝트" }),
    ).toEqual({
      mode: "detail",
      slug: "한글 프로젝트",
      returnTo: undefined,
      savedNotice: false,
    });
  });

  it("parses the query full-edit state", () => {
    expect(
      resolveProjectFallbackRoute({ slug: "foo", mode: "edit", returnTo: "/projects/", saved: "1" }),
    ).toEqual({
      mode: "edit",
      slug: "foo",
      returnTo: "/projects/",
      savedNotice: true,
    });
  });

  it("rejects a query with no slug, an empty slug or the fallback's own name", () => {
    expect(resolveProjectFallbackRoute({})).toBeNull();
    expect(resolveProjectFallbackRoute({ slug: "" })).toBeNull();
    expect(resolveProjectFallbackRoute({ slug: "fallback" })).toBeNull();
  });
});
