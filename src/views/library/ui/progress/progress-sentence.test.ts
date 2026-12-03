import { describe, expect, it } from "vitest";

import { progressSentence } from "./progress-sentence";

describe("progressSentence", () => {
  it("says no source has a page only when none has one at all", () => {
    expect(progressSentence({ compiled: 0, checking: 0, stale: 0, partial: 0 })).toBe("first");
  });

  it("says no page is current when every page's source changed or was read in part", () => {
    expect(progressSentence({ compiled: 0, checking: 0, stale: 2, partial: 0 })).toBe("noneCurrent");
    expect(progressSentence({ compiled: 0, checking: 0, stale: 0, partial: 1 })).toBe("noneCurrent");
  });

  it("counts covered sources once one has a current page or a check is running", () => {
    expect(progressSentence({ compiled: 1, checking: 0, stale: 2, partial: 0 })).toBe("covered");
    expect(progressSentence({ compiled: 0, checking: 1, stale: 0, partial: 0 })).toBe("covered");
  });
});
