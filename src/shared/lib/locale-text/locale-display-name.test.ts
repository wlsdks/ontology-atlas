import { describe, expect, it } from "vitest";
import {
  hasBrokenTextEncoding,
  resolveLocaleDisplayName,
} from "./locale-display-name";

describe("hasBrokenTextEncoding", () => {
  it("detects decoder controls and replacement characters without rejecting real Korean", () => {
    expect(hasBrokenTextEncoding("ì\u0095\u0084í\u0082¤í\u0085\u008dì²\u0098")).toBe(true);
    expect(hasBrokenTextEncoding("broken � name")).toBe(true);
    expect(hasBrokenTextEncoding("아키텍처 워크벤치")).toBe(false);
  });
});

describe("resolveLocaleDisplayName", () => {
  const fm = { title: "My project", display_ko: "내 프로젝트" };

  it("uses the name for the screen language", () => {
    expect(resolveLocaleDisplayName(fm, "ko", "My project")).toBe("내 프로젝트");
  });

  it("falls back to the canonical title rather than inventing a name", () => {
    expect(resolveLocaleDisplayName(fm, "en", "My project")).toBe("My project");
    expect(resolveLocaleDisplayName(undefined, "ko", "My project")).toBe("My project");
    expect(resolveLocaleDisplayName(fm, undefined, "My project")).toBe("My project");
  });

  it("passes over a name whose text was decoded wrongly", () => {
    const broken = { title: "Architecture Workbench", display_ko: "ì\u0095\u0084í\u0082¤" };
    expect(resolveLocaleDisplayName(broken, "ko", "Architecture Workbench")).toBe("Architecture Workbench");
  });
});
