import { expect, it } from "vitest";

import { lastWords, sourceReadsOf } from "./agent-turn-summary";

it("keeps the agent's last words on one line, cut at the length a ledger line shows, and the reply whole", () => {
  const { answer, reply } = lastWords(`last\n  words ${"x".repeat(400)}`);
  expect(answer?.startsWith("last words x")).toBe(true);
  expect(answer).toHaveLength(280);
  expect(reply).toHaveLength(413);
  expect(lastWords(`x${"🚀".repeat(200)}`).answer).toBe(`x${"🚀".repeat(139)}`);
  expect(lastWords(null)).toEqual({ answer: null, reply: null });
});

it("names the files a source read covered, never an outline", () => {
  expect(sourceReadsOf({ rootPath: "/repo", sourceReads: [{ path: "src/pay.ts", mode: "outline" }, { path: "./src/ship.ts" }] }))
    .toEqual([{ path: "src/ship.ts", root: "/repo" }]);
  expect(sourceReadsOf({ rootPath: "/repo" })).toEqual([]);
});
