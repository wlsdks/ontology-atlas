import { expect, test, type Locator, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { bridgeState, FIXTURE_MEASURES, FIXTURE_OVERVIEW, stubOrganizationBridge } from "./organization-bridge";
import { AGENT_RUNTIME, ORGANIZATION_FOLDER } from "./organization-screen-harness";

const [FIRST_GOAL] = FIXTURE_MEASURES.goals;
const FIRST = FIRST_GOAL!.measures[0]!;
const SENTENCE = "The claims export showed 9.5 days on average this week.";

/** The organization folder with one role, so "how you know" offers I was told as well as I saw it. */
const FOLDER = {
  ...ORGANIZATION_FOLDER,
  "organization/roles/claims-team-lead.md": "---\ntype: role\ntitle: Claims team lead\nsummary: Leads the claims team.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
};

/** Presses `key` until `target` holds the focus, as a person walks the page; fails after `most` presses. */
async function pressUntilFocused(page: Page, key: string, target: Locator, most: number) {
  for (let press = 0; press < most; press += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

test.describe("organization measures, a value by hand", () => {
  test("a value typed into Add a value from the keyboard lands on the chart selected, Undo in its toast takes it back, and a number with words is refused beside the number", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(page, FOLDER, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
    await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
    await mountDesktopVault(page);
    // A folder with a document opens on its Map; the rail goes on to Measures.
    await page.waitForURL(/\/en\/organization-map\/$/);
    await page.getByTestId("app-nav-rail-item-measures").click();
    await page.waitForURL(/\/en\/measures\/$/);
    await expect(page.getByTestId("measures")).toHaveAttribute("data-measures-state", "rows", { timeout: 30_000 });
    await expect(page.getByTestId("measure-name")).toHaveText(FIRST.name);

    // The keyboard reaches Add a value in the measure's heading; the form opens on the number.
    const add = page.getByTestId("measure-add-value");
    await pressUntilFocused(page, "Tab", add, 40);
    await page.keyboard.press("Enter");
    const form = page.getByTestId("measure-add-value-dialog");
    const number = form.getByTestId("measure-add-value-number");
    await expect(number).toBeFocused();
    await expect(form.getByTestId("measure-add-value-unit")).toHaveText("days");
    await page.keyboard.type("9.5");
    await form.getByTestId("measure-add-value-basis-seen").click();
    await form.getByTestId("measure-add-value-sentence").click();
    await page.keyboard.type(SENTENCE);
    await page.keyboard.press("Enter");

    // Written once; the chart's list of values holds it, selected with its reading open.
    await expect(form).toHaveCount(0);
    const written = (await bridgeState(page)).handWrites;
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ command: "organization_add_reading", args: { goal: FIRST_GOAL!.slug, name: FIRST.name, value: "9.5", basis: "seen", by: null, sample: null, sentence: SENTENCE } });
    const values = page.getByTestId("measure-value-row");
    await expect(values).toHaveCount(FIRST.readings.length + 1);
    await expect(values.filter({ hasText: /^9\.5 days/u })).toHaveCount(1);
    const reading = page.getByTestId("measure-reading");
    await expect(reading.getByTestId("measure-reading-value")).toHaveText("9.5 days");
    await expect(reading.getByTestId("measure-reading-quote")).toHaveText(`“${SENTENCE}”`);
    await expect(reading.getByTestId("measure-reading-hand-line")).toBeVisible();

    // The toast's Undo takes it back: the value and its reading leave.
    await page.locator("[data-sonner-toast]").filter({ hasText: "Number recorded" }).getByRole("button", { name: "Undo" }).click();
    await expect(values).toHaveCount(FIRST.readings.length);
    await expect(reading).toHaveCount(0);
    expect((await bridgeState(page)).handWrites[0]!.undone).toBe(true);

    // A number with a word in it is refused beside the number, and the form keeps what was typed.
    await add.click();
    await expect(number).toBeFocused();
    await page.keyboard.type("about 9");
    await form.getByTestId("measure-add-value-basis-seen").click();
    await form.getByTestId("measure-add-value-sentence").click();
    await page.keyboard.type(SENTENCE);
    await page.keyboard.press("Enter");
    const refusal = form.getByTestId("measure-add-value-refusal");
    await expect(refusal).toHaveAttribute("data-field", "value");
    await expect(refusal).toContainText("Write the number alone");
    await expect(number).toHaveValue("about 9");
    expect((await bridgeState(page)).handWrites).toHaveLength(1);

    // Escape closes the form and gives the focus back to Add a value.
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await expect(add).toBeFocused();
  });
});
