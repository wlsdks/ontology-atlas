import { expect, it } from "vitest";

import { startWorkClock } from "../../../../tests/helpers/work-clock";
import { lineReaderOf } from "./code-ink";

/* Timed, not counted: a line is read by one regular expression, whose backtracking has no count. */

it("reads a line of unclosed quotes in time proportional to its length", () => {
  const read = lineReaderOf("a.ts")!;
  const measure = (size: number) => {
    const quotes = '"\\'.repeat(size);
    read(quotes);
    const times = [];
    for (let run = 0; run < 5; run++) {
      const spent = startWorkClock();
      expect(read(quotes).map((each) => each.text).join("")).toBe(quotes);
      times.push(spent());
    }
    return times.sort((a, b) => a - b)[2]!;
  };
  const small = measure(40_000), large = measure(320_000);
  console.log(JSON.stringify({ smallMs: small, largeMs: large, ratio: large / small }));
  // Eight times the input; three times linear growth is allowed for allocator noise. Quadratic is 64.
  expect(large / small).toBeLessThan(24);
});
