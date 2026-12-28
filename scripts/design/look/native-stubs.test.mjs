import assert from "node:assert/strict";
import { test } from "node:test";

import { nativeStubScripts, recordedUnknowns } from "./native-stubs.mjs";

const concept = (frontmatter, body = "") => `---\nkind: capability\n${frontmatter}---\n${body}`;

test("recordedUnknowns reads a reservation, then each open item of the first uncertainty section", async () => {
  const files = {
    "capabilities/refund.md": concept(
      'review_state: human_decides\nreview_note: "Who approves a late refund?"\n',
      "# Refund\n\n## Open questions\n\n- Does a partial refund give back the points?\n- [ ] Check `src/refund/points.ts:L12` once.\n- [x] Settled already.\n- How long a hold lasts.\n\n## Notes\n\n- Not an unknown.\n",
    ),
    "domains/inventory.md": concept("", "## Uncertainty\n\n- Not mapped yet: 1 of 2 areas.\n"),
    "wiki/page.md": concept("", "## Open questions\n\n- Kept for the wiki?\n"),
    "README.md": "# No kind, not a concept\n\n## Uncertainty\n\n- Ignored.\n",
  };

  assert.deepEqual(await recordedUnknowns(files), {
    rows: [
      { slug: "capabilities/refund", line: null, statement: "Who approves a late refund?", state: "raised", paths: [] },
      { slug: "capabilities/refund", line: 10, statement: "Does a partial refund give back the points?", state: "question", paths: [] },
      { slug: "capabilities/refund", line: 11, statement: "Check `src/refund/points.ts:L12` once.", state: "needsRun", paths: ["src/refund/points.ts"] },
      { slug: "capabilities/refund", line: 13, statement: "How long a hold lasts.", state: "unread", paths: [] },
    ],
    documentsRead: 2,
    documentsUnreadable: 0,
  });
});

test("nativeStubScripts takes the e2e stubs beyond the faked runtime, the Workshop's between its own two", async () => {
  const scripts = await nativeStubScripts({ "domains/shop.md": concept("", "## Uncertainty\n\n- [ ] Run the import.\n") });
  const sources = scripts.map(({ script }) => String(script));

  assert.ok(sources.some((source) => source.includes("recorded_unknowns")), "the Unknowns stub");
  assert.ok(sources.some((source) => source.includes("git_change_briefing")), "the change briefing stub");
  const forYou = scripts.find(({ script }) => String(script).includes("for_you_rows"));
  assert.deepEqual(Object.keys(forYou.arg.rows), ["en", "ko", "ja", "zh"], "the For you stub, read in every language");
  const workshop = sources.findIndex((source) => source.includes("work_status_read"));
  assert.ok(workshop > 0 && sources[workshop - 1].includes("keepRuntimeBridge") && sources[workshop + 1].includes("routeWorkshopCommands"));
  assert.ok(!sources.some((source) => source.includes("pick_vault_directory")), "the faked runtime itself stays the look's own");
  const unknowns = scripts.find(({ script }) => String(script).includes("recorded_unknowns"));
  assert.deepEqual(unknowns.arg.rows.map((row) => row.slug), ["domains/shop"]);
  assert.equal(unknowns.arg.documentsRead, 1);
});
