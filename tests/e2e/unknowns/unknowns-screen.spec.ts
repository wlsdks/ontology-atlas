import { expect, test } from "@playwright/test";

import { openUnknowns, type Row } from "./unknowns-screen-harness";

/**
 * The strip's real layout: one row whatever the width, with the question, its field and its press in
 * the first screen of the smallest window. What the strip holds in each state is proven in Vitest
 * (`UnknownsStrip.test.tsx`, `UnknownsPage.test.tsx`, `unread-domains.test.ts`).
 */
const ROWS: Row[] = [
  ...Array.from({ length: 100 }, (_, concept) => concept).flatMap((concept) =>
    Array.from({ length: 50 }, (_, line): Row => ({ slug: `capabilities/concept-${concept}`, line: line + 1, statement: `Line ${line} of concept ${concept} was not traced.`, state: "unread", paths: [] })),
  ),
  { slug: "capabilities/refund", line: 9, statement: "Does a refund reissue the invoice for orders paid in another currency?", state: "question", paths: [] },
];

for (const textSize of ["default", "larger"]) {
  test(`shows the question, its answer and the press without scrolling at 1040x720, ${textSize} text`, async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    if (textSize === "larger") await page.addInitScript(() => localStorage.setItem("atlas.appearance.text-size", "larger"));
    await openUnknowns(page, ROWS);
    await expect(page.getByTestId("unknowns-detail-statement")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("unknowns-answer")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("unknowns-record-answer")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("unknowns-check-note")).toBeInViewport({ ratio: 1 });

    const strip = page.getByTestId("unknowns-strip");
    expect(await strip.evaluate((row) => row.scrollWidth - row.clientWidth)).toBe(0);
    const tops = await strip.getByRole("button").evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top + button.getBoundingClientRect().height / 2)));
    expect(new Set(tops).size).toBe(1);

    // The copy action is in the row or in the menu, never in both and never lost.
    const inRow = await page.getByTestId("unknowns-copy-questions").isVisible();
    await page.getByTestId("unknowns-figure-unread").click();
    await expect(page.getByTestId("unknowns-unread-domain")).toHaveCount(1);
    expect(await page.getByTestId("unknowns-copy-questions-in-menu").isVisible()).toBe(!inRow);
  });
}
