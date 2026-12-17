import { expect, test } from "@playwright/test";

import { openUnknowns, type Row } from "./unknowns-screen-harness";

/**
 * The pipeline's real layout: the field, the agent and the bins stand in one row, the bins at one
 * height. What each part holds and how the detail answers is proven in Vitest beside the screen
 * (`UnknownDetail.test.tsx`, `unknowns-field.test.ts`, `unknown-figures.test.ts`, `pipeline-geometry.test.ts`).
 */
function thousandsOfUnread(): Row[] {
  const rows: Row[] = [];
  for (let concept = 0; concept < 100; concept += 1) {
    for (let line = 1; line <= 50; line += 1) {
      rows.push({ slug: `capabilities/concept-${concept}`, line, statement: `Line ${line} of concept ${concept} was not traced.`, state: "unread", paths: [] });
    }
  }
  return rows;
}

test("draws five thousand unread lines as a bounded field beside the agent, with the bins in one row at one height", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await openUnknowns(page, thousandsOfUnread());
  await expect(page.getByTestId("unknowns-figure-unread")).toHaveAttribute("data-count", "5000");
  await expect(page.getByTestId("unknowns-field-more")).toBeVisible();
  await expect(page.getByTestId("unknowns-outlet")).toHaveCount(3);
  const fieldBox = (await page.locator('[data-testid="unknowns-field"] [role="group"]').boundingBox())!;
  const nodeBox = (await page.getByTestId("unknowns-node").boundingBox())!;
  const binBoxes = await Promise.all((await page.getByTestId("unknowns-bin").all()).map(async (bin) => (await bin.boundingBox())!));
  expect(fieldBox.x + fieldBox.width).toBeLessThanOrEqual(nodeBox.x);
  for (const box of binBoxes) expect(box.x).toBeGreaterThanOrEqual(nodeBox.x + nodeBox.width);
  expect(new Set(binBoxes.map((box) => Math.round(box.height))).size).toBe(1);
});
