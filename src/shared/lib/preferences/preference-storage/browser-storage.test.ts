import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readStoredJson,
  readStoredText,
  readStoredTextOr,
  removeStoredText,
  writeStoredJson,
  writeStoredText,
} from "./browser-storage";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("browser storage", () => {
  it("keeps, reads and removes text in either area", () => {
    expect(writeStoredText("atlas.test", "a")).toBe(true);
    expect(writeStoredText("atlas.test", "b", "session")).toBe(true);
    expect(readStoredText("atlas.test")).toBe("a");
    expect(readStoredText("atlas.test", "session")).toBe("b");
    expect(removeStoredText("atlas.test")).toBe(true);
    expect(readStoredText("atlas.test")).toBeNull();
  });

  it("reads a corrupt JSON value as nothing stored, apart from a stored null", () => {
    window.localStorage.setItem("atlas.json", "{cut");
    expect(readStoredJson("atlas.json")).toBeUndefined();
    writeStoredJson("atlas.json", null);
    expect(readStoredJson("atlas.json")).toBeNull();
  });

  it("says a refused write was not kept and reads a refused store as empty", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(writeStoredText("atlas.test", "a")).toBe(false);
    expect(readStoredText("atlas.test")).toBeNull();
    expect(removeStoredText("atlas.test")).toBe(false);
    expect(readStoredTextOr("atlas.test", "refused")).toBe("refused");
  });
});
