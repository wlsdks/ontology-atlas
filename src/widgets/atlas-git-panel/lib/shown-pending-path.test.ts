import { describe, expect, it } from "vitest";

import { shownPendingPath } from "./shown-pending-path";

const paths = ["capabilities/new.md", "domains/order.md", "domains/billing.md"];
const hunks = [
  { path: "capabilities/new.md", lines: [] },
  { path: "domains/order.md", lines: [{}] },
];

describe("shownPendingPath", () => {
  it("keeps the picked file while it is still changed", () => {
    expect(shownPendingPath(paths, "domains/billing.md", hunks)).toBe("domains/billing.md");
  });

  it("falls back to the first file with changed lines when the pick is gone or absent", () => {
    expect(shownPendingPath(paths, "gone.md", hunks)).toBe("domains/order.md");
    expect(shownPendingPath(paths, null, hunks)).toBe("domains/order.md");
  });

  it("shows the first file when none has lines, and nothing with no changes", () => {
    expect(shownPendingPath(paths, null, [])).toBe("capabilities/new.md");
    expect(shownPendingPath([], null, hunks)).toBeNull();
  });
});
