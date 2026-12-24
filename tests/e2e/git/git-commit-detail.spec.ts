import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { FIXTURE_VAULT } from "../fixture-vault";
import { openOntologyTab } from "./git-bridge";

/**
 * A commit of the folder opened from the documents' tab: the concept it changed first, its changed
 * line whole and uncovered under it, then the document's other commits and the concept's facts.
 */

const README = [
  "---",
  "uid: 7e4c2a10-5b9d-4c3e-8f21-0a6b3c9d2e41",
  "slug: README",
  "kind: vault-readme",
  "title: Storefront vault",
  "display_en: Storefront vault",
  "---",
  "",
  "# Storefront vault",
  "",
].join("\n");

const ADDED = "A declined payment keeps the cart exactly as it was.";
const CHECKOUT = FIXTURE_VAULT["capabilities/checkout.md"].split("\n");
/** What the step did to the checkout document: the whole document, one line added at its end. */
const CHECKOUT_DIFF = `${[
  "diff --git a/capabilities/checkout.md b/capabilities/checkout.md",
  "index 1111111..2222222 100644",
  "--- a/capabilities/checkout.md",
  "+++ b/capabilities/checkout.md",
  `@@ -1,${CHECKOUT.length} +1,${CHECKOUT.length + 1} @@`,
  ...CHECKOUT.map((line) => ` ${line}`),
  `+${ADDED}`,
].join("\n")}\n`;

const STEP = {
  shortHash: "c0ffee1",
  hash: `c0ffee1${"0".repeat(33)}`,
  subject: "docs: say what a declined payment leaves behind",
  relativeTime: "2 hours ago",
  isoTime: "2026-09-24T06:00:00.000Z",
  author: "stark",
  files: [
    { path: "README.md", status: "modified", kind: "vault-readme", slug: "README", renamedFrom: null },
    { path: "capabilities/checkout.md", status: "modified", kind: "capability", slug: "capabilities/checkout", renamedFrom: null },
  ],
};

test("the default lens reads what the step changed, between the card and the other steps", async ({ page }) => {
  // The narrower desk width binds: every claim here holds at 1512 if it holds at 1280.
  await page.setViewportSize({ width: 1280, height: 800 });
  await installDesktopRailRuntime(page, { "README.md": README }, undefined, {
    commits: [STEP],
    documentDiffs: { "capabilities/checkout.md": CHECKOUT_DIFF },
  });
  await mountDesktopVault(page);
  await openOntologyTab(page);
  await page.getByTestId("atlas-git-history-item").click();
  const concepts = page.getByTestId("atlas-git-lens-concepts");
  await expect(concepts).toHaveAttribute("aria-selected", "true");
  // README is a file of the step, not one of its concepts.
  await expect(concepts).toHaveText(/1$/);
  await expect(page.getByTestId("atlas-git-lens-files")).toHaveText(/2$/);
  await expect(page.getByTestId("atlas-git-concept-chip")).toHaveCount(1);

  const reader = page.getByTestId("atlas-git-concept-diff");
  const line = reader.locator("p", { hasText: ADDED });
  await expect(line).toHaveCount(1);
  await line.scrollIntoViewIfNeeded();
  const geometry = await page.evaluate((added) => {
    const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
    const reader = q("atlas-git-concept-diff").getBoundingClientRect();
    const card = q("atlas-git-concept-chip").getBoundingClientRect();
    const facts = q("atlas-git-concept-facts").getBoundingClientRect();
    const history = q("atlas-git-document-history").getBoundingClientRect();
    const evidence = q("atlas-git-evidence").getBoundingClientRect();
    const measure = q("atlas-git-concept-diff").querySelector("article > div")!.getBoundingClientRect();
    const lineEl = [...q("atlas-git-concept-diff").querySelectorAll("p")].find((p) => p.textContent?.includes(added))!;
    const box = lineEl.getBoundingClientRect();
    const hits = [0.1, 0.5, 0.9].map((f) =>
      q("atlas-git-concept-diff").contains(document.elementFromPoint(box.left + box.width * f, box.top + box.height / 2)),
    );
    return {
      cardAbove: card.bottom <= reader.top + 1,
      historyBelow: reader.bottom <= history.top + 1,
      factsBelow: history.bottom <= facts.top + 1,
      insideColumn: reader.left >= evidence.left - 1 && reader.right <= evidence.right + 1,
      startLine: Math.abs(measure.left - card.left),
      hits,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, ADDED);
  expect(geometry.cardAbove, "the reader starts under the concept's chip").toBe(true);
  expect(geometry.historyBelow, "the document's other steps follow the reader").toBe(true);
  expect(geometry.factsBelow, "the concept's facts close the column").toBe(true);
  expect(geometry.insideColumn).toBe(true);
  expect(geometry.startLine, "the reader's text starts on the chip's line").toBeLessThanOrEqual(1);
  expect(geometry.hits, "the changed line is uncovered along its width").toEqual([true, true, true]);
  expect(geometry.overflowX).toBeLessThanOrEqual(0);
  // The restore door for what was just read stays on screen.
  await expect(page.getByTestId("atlas-git-restore").first()).toBeVisible();
});
