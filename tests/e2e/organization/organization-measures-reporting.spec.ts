import { expect, test, type Locator, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { bridgeState, FIXTURE_MEASURES, FIXTURE_OVERVIEW, FIXTURE_REPORT_MEASURES, stubOrganizationBridge } from "./organization-bridge";
import { AGENT_RUNTIME, openOrganization, ORGANIZATION_FOLDER } from "./organization-screen-harness";

const [FIRST_GOAL] = FIXTURE_MEASURES.goals;
const SECOND = FIRST_GOAL!.measures[1]!;
/** The measure of the first goal that has values and no target. */
const UNTARGETED = FIRST_GOAL!.measures.find((measure) => measure.verdict.kind === "no-target")!;
const KICKOFF = "sources/2026-11-09-kickoff.md";
const KICKOFF_QUOTE = "decide within 10 days by the end of January";
const TARGET_SENTENCE = "The sponsor wants 70 percent decided first time by January.";

/** What the fixture folder's own goal says, lent to the measures folder's goals so a detail holds measures and relations together. */
const GOAL_RELATIONS = FIXTURE_OVERVIEW.documents.find((document) => document.slug === "organization/goals/faster-refunds")!.relations;

/** The fixture folder's overview with the measures folder's goals beside its documents, so a goal opens in Organization. */
const OVERVIEW = {
  ...FIXTURE_OVERVIEW,
  documents: [
    ...FIXTURE_OVERVIEW.documents,
    ...FIXTURE_MEASURES.goals.map((goal) => ({ slug: goal.slug, type: "goal", title: goal.title, summary: goal.title, relations: GOAL_RELATIONS, openQuestions: [], hasReading: false })),
  ],
};

/** Presses `key` until `target` holds the focus, as a person walks the page; fails after `most` presses. */
async function pressUntilFocused(page: Page, key: string, target: Locator, most: number) {
  for (let press = 0; press < most; press += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

test.describe("organization measures, reported", () => {
  test("a goal's detail lists its measures in rows of one height, a row opens Measures on that measure, and a goal without one shows none", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, OVERVIEW);
    await page.goto(`/en/organization/?view=list&document=${FIRST_GOAL!.slug}`);
    await expect(page.getByTestId("organization-detail-title")).toHaveText(FIRST_GOAL!.title, { timeout: 30_000 });

    const rows = page.getByTestId("organization-goal-measure");
    await expect(rows).toHaveCount(FIRST_GOAL!.measures.length);
    expect(await rows.evaluateAll((items) => items.map((item) => item.getAttribute("data-measure")))).toEqual(FIRST_GOAL!.measures.map((measure) => measure.name));
    const heights = await rows.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height));
    expect(new Set(heights).size).toBe(1);
    // One start line down the detail: the title, the Measures heading, a row's name and every relation's heading.
    const starts = await page.getByTestId("organization-detail").evaluate((detail) => {
      const left = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return Math.round(range.getBoundingClientRect().left * 2) / 2;
      };
      const texts = [
        detail.querySelector('[data-testid="organization-detail-title"]'),
        detail.querySelector("#organization-goal-measures-title"),
        detail.querySelector('[data-testid="organization-goal-measure"] span'),
        ...detail.querySelectorAll("[data-relation] > h3"),
      ];
      return texts.map((element) => (element ? left(element) : null));
    });
    expect(starts.length).toBeGreaterThan(3);
    expect(new Set(starts).size, JSON.stringify(starts)).toBe(1);
    // A row says the verdict in Measures' own words.
    const notYet = rows.filter({ has: page.locator('[data-verdict="not-yet"]') }).first();
    await expect(notYet.getByTestId("measure-verdict-mark")).toHaveText("Not yet");
    await expect(rows.nth(0).getByTestId("organization-goal-measure-latest")).toContainText("Target: 10 days or less");

    // The keyboard opens the second row: Measures arrives on that measure, and the address lets it go.
    const second = rows.nth(1);
    await second.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/en\/measures\/$/, { timeout: 30_000 });
    const screen = page.getByTestId("measures");
    await expect(screen).toHaveAttribute("data-measures-selected", `${FIRST_GOAL!.slug}#${SECOND.name}`, { timeout: 30_000 });
    await expect(page.getByTestId("measure-name")).toHaveText(SECOND.name);

    // The neighbour: the folder's own goal has no measure, and its detail shows no measures at all.
    await page.goto("/en/organization/?view=list&document=organization/goals/faster-refunds");
    await expect(page.getByTestId("organization-detail-title")).toHaveText("Faster refunds", { timeout: 30_000 });
    await expect(page.getByTestId("organization-goal-measures")).toHaveCount(0);
  });

  test("the report says each goal's numbers first, a cited target opens its quote in its file, cannot say is written with its reason, and the copy carries the same lines", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const folder = { ...ORGANIZATION_FOLDER, [KICKOFF]: `# Kickoff\n\nWe agreed to ${KICKOFF_QUOTE}.\n` };
    await installDesktopRailRuntime(page, folder, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
    await stubOrganizationBridge(page, FIXTURE_OVERVIEW, { report: FIXTURE_REPORT_MEASURES });
    await mountDesktopVault(page);
    await page.waitForURL(/\/en\/organization\/$/);
    await page.getByTestId("app-nav-rail-item-deliverables").click();
    await page.waitForURL(/\/en\/deliverables\/$/);
    await expect(page.getByTestId("deliverables")).toHaveAttribute("data-deliverables-selected", "report", { timeout: 30_000 });

    const sections = page.getByTestId("organization-report-section");
    await expect(sections.first()).toHaveAttribute("data-section", "measures");
    const measures = sections.first().getByTestId("organization-report-line");
    await expect(measures).toHaveCount(FIXTURE_REPORT_MEASURES.measures.length);
    const days = measures.filter({ hasText: "days to decide a claim" });
    await expect(days.getByTestId("organization-report-measure-values")).toContainText("Said: 14 days (Nov 10, 2026). Seen: 11.2 days (Dec 19, 2026).");
    await expect(days.getByTestId("organization-report-measure-verdict")).toHaveText("Not judged yet; the latest value is 1.2 days from the target.");
    // The said baseline and the seen latest value are a count and a day; nothing they said is quoted.
    await expect(days.getByTestId("organization-report-heard")).toHaveCount(2);
    await expect(days.getByTestId("organization-report-quote")).toHaveCount(1);
    const hours = measures.filter({ hasText: "hours to first answer" });
    await expect(hours.getByTestId("organization-report-measure-verdict")).toHaveText("Cannot say yet: Two sources define it differently.");
    // A measure with no value is not a line; it is counted with what the report leaves out.
    await expect(measures.filter({ hasText: "complaints passed to finance" })).toHaveCount(0);
    await expect(page.locator('[data-testid="organization-report-left-out-row"][data-kind="measures"]')).toHaveAttribute("data-count", "1");

    // The cited target's file opens with its quote marked; Escape gives the focus back.
    const source = days.getByTestId("organization-report-quote-source");
    await expect(source).toHaveText("2026-11-09-kickoff.md");
    await source.click();
    const dialog = page.getByTestId("organization-source-quote");
    await expect(dialog.getByTestId("organization-source-quote-title")).toHaveText("2026-11-09-kickoff.md");
    await expect(dialog.locator("mark")).toHaveText(KICKOFF_QUOTE);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(source).toBeFocused();

    // The copy is the same lines, the numbers first.
    await page.getByTestId("organization-copy-report").click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.match(/^## .*$/mu)?.[0]).toBe("## Where the numbers stand");
    expect(copied).toContain("Cannot say yet: Two sources define it differently.");
    expect(copied).toContain(`> ${KICKOFF_QUOTE}`);
    expect(copied).not.toContain("complaints passed to finance");
  });

  test("a measure with no target takes one typed from the keyboard, which turns No target into a verdict, and Undo in its toast takes it back", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, OVERVIEW);
    await page.getByTestId("app-nav-rail-item-measures").click();
    await page.waitForURL(/\/en\/measures\/$/);
    const screen = page.getByTestId("measures");
    await expect(screen).toHaveAttribute("data-measures-state", "rows", { timeout: 30_000 });
    await page.locator(`[data-testid="measure-row"][data-key="${FIRST_GOAL!.slug}#${UNTARGETED.name}"]`).click();
    const verdict = page.getByTestId("measure-verdict");
    await expect(verdict).toHaveAttribute("data-verdict", "no-target");
    // A measure with a target offers none: the first one has its target.
    const set = page.getByTestId("measure-set-target");
    await expect(set).toHaveText("Set a target");

    await pressUntilFocused(page, "Tab", set, 40);
    await page.keyboard.press("Enter");
    const form = page.getByTestId("measure-set-target-dialog");
    const number = form.getByTestId("measure-set-target-number");
    await expect(number).toBeFocused();
    await expect(form.getByTestId("measure-set-target-unit")).toHaveText("%");
    await page.keyboard.type("70");
    await form.getByTestId("measure-set-target-at-least").click();
    // A folder with no role offers only "I saw it", already chosen.
    await form.getByTestId("measure-set-target-sentence").click();
    await page.keyboard.type(TARGET_SENTENCE);
    await page.keyboard.press("Enter");

    await expect(form).toHaveCount(0);
    const written = (await bridgeState(page)).handWrites;
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ command: "organization_set_target", args: { goal: FIRST_GOAL!.slug, name: UNTARGETED.name, bound: "at_least", value: "70", judged: null, basis: "seen", by: null, sentence: TARGET_SENTENCE } });
    await expect(verdict).toHaveAttribute("data-verdict", "not-yet");
    await expect(page.getByTestId("measure-target")).toContainText("Target: 70% or more");
    await expect(set).toHaveCount(0);

    // The toast's Undo takes it back: No target again, with its action.
    await page.locator("[data-sonner-toast]").filter({ hasText: "Target set" }).getByRole("button", { name: "Undo" }).click();
    await expect(verdict).toHaveAttribute("data-verdict", "no-target");
    await expect(page.getByTestId("measure-target")).toHaveCount(0);
    await expect(set).toBeVisible();
    expect((await bridgeState(page)).handWrites[0]!.undone).toBe(true);
  });
});
