import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault, readDesktopFile } from "../desktop-rail-arrival-harness";

const WORDS =
  "The shop sells one thing and ships it weekly with `ship_order`. Returns are free for thirty days, and a late " +
  "parcel is refunded without asking. Nothing is charged before it leaves the building, so an order that cannot " +
  "be packed costs the shopper nothing. A person reads every complaint, and the answer goes out the same day.";

const shop = (description: string, body: string) =>
  `---\nkind: project\nuid: 5f0c2a1e-8d34-4b7a-9c61-000000000001\ntitle: Shop\n${description}domains: [domains/orders]\n---\n\n# Shop\n\n${body}`;

async function openProject(page: Page, document: string): Promise<void> {
  await page.setViewportSize({ width: 1512, height: 949 });
  const files = {
    "atlas.md": document,
    "domains/orders.md": "---\nkind: domain\nuid: 5f0c2a1e-8d34-4b7a-9c61-000000000002\ntitle: Orders\n---\n\n# Orders\n\nWhat a shopper asked for.\n",
  };
  await installDesktopRailRuntime(page, files, undefined, { replaceFixture: true, writable: true });
  await mountDesktopVault(page);
  await page.goto("/en/project/fallback/?slug=atlas&guides=off");
}

/** The line once showed and opened on its first sentence only, and saving erased the rest. */
for (const [where, document] of [
  ["its frontmatter", shop(`description: "${WORDS}"\n`, "A note about the building.\n\n## Includes\n\n- Parcels\n")],
  ["its first paragraph", shop("", `${WORDS}\n\n## Includes\n\n- Parcels\n`)],
] as const) {
  test(`a project's description from ${where} is edited whole, and nothing else in the file changes`, async ({ page }) => {
    await openProject(page, document);
    const description = page.getByTestId("project-detail-description");
    await expect(description).toHaveText(WORDS.replaceAll("`", ""));
    await description.click();
    await expect(description).toHaveValue(WORDS);
    await page.keyboard.type("Open all year. ");
    await description.press("Enter");
    await expect(description).toHaveText(`Open all year. ${WORDS.replaceAll("`", "")}`);
    expect(await readDesktopFile(page, "atlas.md")).toBe(document.replace(WORDS, `Open all year. ${WORDS}`));
  });
}
