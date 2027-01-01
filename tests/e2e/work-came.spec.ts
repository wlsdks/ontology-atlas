import { expect, test } from "@playwright/test";

import type { AgentStanding, ReportLine, TaskEnd, WhatCame } from "../../src/shared/contract/task-asks";

import { openShop, TERMINAL } from "./work-file-fixture";
import { workRows } from "./work-screen-fixture";
import { setTold, standsNow } from "./work-status-bridge";

const TASK = "fix-free-shipping";
const line = (text: string, names: ReportLine["names"] = []): ReportLine => ({ text, names });
const longReport: WhatCame["told"] = {
  kind: "report",
  report: {
    leftOut: { kind: "told", lines: Array.from({ length: 7 }, (_, index) => line(`The order history keeps its shipping fee, since past totals would change with it, case ${index + 1}`)) },
    notChecked: { kind: "told", lines: [line("How `src/total.mjs` counts two coupons", [{ kind: "file", path: "src/total.mjs" }]), ...Array.from({ length: 5 }, (_, index) => line(`The real payment page with a key that this computer does not have, case ${index + 1}`))] },
    decided: { kind: "told", lines: Array.from({ length: 6 }, (_, index) => line(`The limit stays as it is and only the amount it is compared with changed, case ${index + 1}`)) },
    did: { kind: "told", lines: [line("Moved the limit")] },
    whole: "yes",
  },
};
const endOf = (id: string): TaskEnd => ({ task: TASK, report: "yes", checks: null, came: { id, at: new Date(Date.now() - 720_000).toISOString(), how: { kind: "at-rest", stillRuns: "nothing" }, told: longReport, settled: "not", since: "nothing", lastEnded: null } });
const standing = (patch: Partial<AgentStanding>): AgentStanding => ({ task: TASK, terminal: TERMINAL, hears: "yes", stands: "works", turnEndedAt: null, ...patch });

test("an end shows as the stream says that the agent rests, leaves the files in sight, and opens a named one", async ({ page }) => {
  await openShop(page, { width: 1512, height: 800 });
  await standsNow(page, standing({}));
  await expect(workRows(page).first()).toContainText("Working");
  await expect(page.getByTestId("work-came")).toHaveCount(0);
  await setTold(page, { ends: [endOf("one")] });
  await standsNow(page, standing({ stands: "answered", turnEndedAt: new Date().toISOString() }));

  const block = page.getByTestId("work-came");
  await expect(block).toBeVisible();
  const [came, files, pane] = await Promise.all([block, page.getByTestId("work-changes"), page.getByTestId("work-result")].map(async (each) => (await each.boundingBox())!));
  // The block has what the files do not need, and every file stands whole below it.
  expect(files.y - came.y - came.height, "a gap between the two cards").toBeCloseTo(8, 0);
  expect(files.y + files.height).toBeLessThanOrEqual(pane.y + pane.height);
  await expect(page.getByTestId("work-file").last()).toBeInViewport({ ratio: 1 });
  expect(await page.getByTestId("work-came-text").evaluate((text) => text.scrollHeight - text.clientHeight)).toBeGreaterThan(0);

  await expect(workRows(page).first()).not.toHaveAttribute("data-unread");
  await block.getByTestId("work-came-file").click();
  await expect(page.getByTestId("work-file").last().getByRole("button")).toHaveAttribute("aria-pressed", "true");
});

test("behind a report that still stands, the block and the row say how the later turn ended", async ({ page }) => {
  const reported = endOf("one");
  const ends: TaskEnd[] = [{ ...reported, came: { ...reported.came, settled: "read", since: "went-on", lastEnded: { at: new Date(Date.now() - 372_000).toISOString(), how: { kind: "before-its-end", why: "failed" } } } }];
  await openShop(page, { width: 1512, height: 800 });
  await setTold(page, { ends });
  await standsNow(page, standing({ stands: "answered", turnEndedAt: new Date().toISOString() }));
  await expect(page.getByTestId("work-came-lines")).toHaveText("It worked on after this and failed 6 min ago. It gave no new report.");
  await expect(page.getByTestId("work-came-section").first()).toBeVisible();
  await expect(workRows(page).first().getByTestId("work-task-state")).toHaveText(/failed 6 min/i);
});

test("what Atlas saw of the checks stands above the report and ahead of it in the row, and leaves the files in sight", async ({ page }) => {
  await openShop(page, { width: 1512, height: 800 });
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
  const end = endOf("one");
  await setTold(page, { ends: [{ ...end, checks: {
    runs: [
      { kind: "typecheck", command: "pnpm typecheck", beganAt: at(0), endedAt: at(0), editsFirst: false, outcome: { kind: "passed", tests: null } },
      { kind: "test", command: "pnpm test -- cart 2>&1 | tail -20", beganAt: at(0), endedAt: at(0), editsFirst: false, outcome: { kind: "failed", tests: 3 } },
    ],
    commands: 14, heard: "all", tookAwayAt: null, editedAt: null,
  } }] });
  await standsNow(page, standing({ stands: "answered", turnEndedAt: new Date().toISOString() }));

  const checks = page.getByTestId("work-checks");
  await expect(checks.getByTestId("work-checks-row")).toContainText("3 tests failed");
  await expect(workRows(page).first().getByTestId("work-task-state")).toHaveText(/^3 tests failed/);
  // A failure is settled before the work is committed, and what the agent says comes behind both.
  const cards = [checks, page.getByTestId("work-left"), page.getByTestId("work-came")];
  const [seen, left, came] = await Promise.all(cards.map(async (each) => (await each.boundingBox())!));
  expect(left.y - seen.y - seen.height, "a gap between the two cards").toBeCloseTo(8, 0);
  expect(came.y - left.y - left.height, "a gap between the two cards").toBeCloseTo(8, 0);
  await expect(page.getByTestId("work-file").last()).toBeInViewport({ ratio: 1 });
  await checks.getByTestId("work-checks-passed").click();
  await expect(checks.getByTestId("work-checks-command")).toHaveText(["pnpm test -- cart 2>&1 | tail -20", "pnpm typecheck"]);
  await expect(page.getByTestId("work-file").last()).toBeInViewport({ ratio: 1 });
});
