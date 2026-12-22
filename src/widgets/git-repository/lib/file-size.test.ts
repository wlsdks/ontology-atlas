import { expect, it } from "vitest";

import { fileSize } from "./file-size";

it("says whole kilobytes, never none, and megabytes from a million bytes", () => {
  expect(fileSize(12, "en")).toBe("1 kB");
  expect(fileSize(55_400, "en")).toBe("55 kB");
  expect(fileSize(999_999, "en")).toBe("1,000 kB");
  expect(fileSize(84_000_000, "en")).toBe("84 MB");
});
