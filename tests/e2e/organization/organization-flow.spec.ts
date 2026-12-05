import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { bridgeState, FIXTURE_FLOW, FIXTURE_OVERVIEW, stubOrganizationBridge } from "./organization-bridge";
import { openOrganization, ORGANIZATION_FOLDER } from "./organization-screen-harness";

const [CLAIMS] = FIXTURE_FLOW.processes;
const WITHOUT = FIXTURE_FLOW.withoutSteps[0]!;

/** The fixture folder's overview with the flow folder's work beside its documents, so a work can be asked about. */
const OVERVIEW = {
  ...FIXTURE_OVERVIEW,
  documents: [
    ...FIXTURE_OVERVIEW.documents,
    ...[...FIXTURE_FLOW.processes, ...FIXTURE_FLOW.withoutSteps].map((work) => ({ slug: work.slug, type: "work", title: work.title, summary: work.title, relations: [], openQuestions: [], hasReading: false })),
  ],
};

test.describe("organization flow", () => {
  test("an organization folder's rail reaches Flow after Map, which draws the process with two steps hollow, holds the seen account in front, and opens a step from the keyboard; a codebase folder's rail has no Flow", async ({ page, browser }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, OVERVIEW);
    const rail = page.locator('[data-testid^="app-nav-rail-item-"]');
    await expect.poll(async () => (await rail.evaluateAll((items) => items.map((item) => item.getAttribute("data-testid")))).slice(0, 3)).toEqual(["app-nav-rail-item-today", "app-nav-rail-item-organizationMap", "app-nav-rail-item-flow"]);
    await page.getByTestId("app-nav-rail-item-flow").click();
    await page.waitForURL(/\/en\/flow\/$/);
    const screen = page.getByTestId("flow");
    await expect(screen).toHaveAttribute("data-flow-state", "ready", { timeout: 30_000 });
    await expect(screen).toHaveAttribute("data-flow-process", CLAIMS!.slug);
    await expect(page.getByTestId("flow-process-title")).toHaveText(CLAIMS!.title);

    // Five steps, the two only the manual has drawn hollow.
    const steps = page.getByTestId("flow-step");
    await expect(steps).toHaveCount(5);
    await expect(page.locator('[data-testid="flow-step"][data-hollow]')).toHaveCount(2);

    // Holding Seen in the key keeps the three seen steps and the two seen arrows at full ink; the rest recede, none hidden.
    const seen = page.locator('[data-testid="flow-key-basis"][data-basis="seen"]');
    await seen.click();
    await expect(seen).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(0, 0);
    await expect(page.getByTestId("flow-process-view")).toHaveAttribute("data-flow-held", "seen");
    await expect(page.locator('[data-testid="flow-step"][data-ink="full"]')).toHaveCount(3);
    await expect(page.locator('[data-testid="flow-arrow"][data-ink="full"]')).toHaveCount(2);
    await expect(page.locator('[data-testid="flow-arrow"][data-ink="full"]').first()).toHaveAttribute("data-bases", /seen/);
    await expect(page.getByTestId("flow-arrow")).toHaveCount(CLAIMS!.arrows.length);
    // Pressed again it lets go; the focus moving on lets go of what it showed.
    await seen.click();
    await expect(seen).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("flow-process-view")).not.toHaveAttribute("data-flow-held", /./);

    // The keyboard walks the steps in order, opens one, and Escape hands the focus back to it.
    await steps.first().focus();
    await expect(page.locator('[data-testid="flow-step"][data-ink="receded"]')).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    const second = steps.nth(1);
    await expect(second).toBeFocused();
    await expect(second).toHaveAccessibleName(/^Step 2 of 5, Check the policy, done by Claims handler$/);
    await page.keyboard.press("Enter");
    const panel = page.getByTestId("flow-panel");
    await expect(page.getByTestId("flow-panel-title")).toHaveText("Check the policy");
    await expect(page.getByTestId("flow-panel-title")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(second).toBeFocused();

    // The step the manual names no doer for stands in the process's one doer's row, said so.
    await expect(steps.last()).toHaveAccessibleName(/^Step 5 of 5, Pay the claim, done by Claims team lead, as the whole process is; not stated for this step$/);

    // A step no then touches stands after the ordered ones and carries no number.
    await page.locator('[data-testid="flow-process"][data-process="organization/work/open-a-policy"]').click();
    await expect(page.getByTestId("flow-unordered-caption")).toHaveText("Order not stated");
    await expect(steps.first()).toHaveAccessibleName(/^Step 1 of 2, /);
    await expect(steps.last()).toHaveAccessibleName(/^Order not stated, File a copy of the policy, who does it is not known yet$/);

    // Reading the drawing starts no agent.
    expect((await bridgeState(page)).commands.filter((command) => command === "acp_start" || command === "acp_send")).toEqual([]);

    // A codebase folder, in a computer of its own: no Flow on the rail.
    const elsewhere = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const codebase = await elsewhere.newPage();
    await codebase.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(codebase);
    await mountDesktopVault(codebase);
    await expect(codebase.getByTestId("app-nav-rail-item-map")).toBeVisible();
    await expect(codebase.getByTestId("app-nav-rail-item-flow")).toHaveCount(0);
    await elsewhere.close();
  });

  /** The text of every request the agent received, in order. */
  async function prompts(page: Page, harness: LibraryWorkHarness): Promise<string[]> {
    const calls = (await harness.snapshot(page)).calls.filter((call) => call.method === "session/prompt");
    return calls.map((call) => (call.params as { params?: { prompt?: Array<{ text?: string }> } }).params?.prompt?.map((block) => block.text ?? "").join("\n") ?? "");
  }

  test("a folder whose work has no steps offers Find the flow in the sources, which sends one request naming the work, and a second press sends none", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedFirstRunSeen(page);
    const harness = await installLibraryWorkHarness(page, { files: ORGANIZATION_FOLDER, askBeforeEveryWrite: false });
    await stubOrganizationBridge(page, OVERVIEW, { flow: { processes: [], withoutSteps: [WITHOUT] } });
    await page.goto("/en/?guides=off");
    await page.getByTestId("first-run-open").click();
    await page.waitForURL(/\/en\/organization\/$/, { timeout: 30_000 });
    await page.getByTestId("app-nav-rail-item-flow").click();
    await page.waitForURL(/\/en\/flow\/$/);
    await expect(page.getByTestId("flow")).toHaveAttribute("data-flow-state", "none", { timeout: 30_000 });

    const find = page.getByTestId("flow-find-stage");
    await expect(find).toHaveText("Find the flow in the sources");
    await find.dblclick();
    await expect.poll(async () => (await prompts(page, harness)).length, { message: "the find request reaches the agent", timeout: 30_000 }).toBe(1);
    const request = (await prompts(page, harness))[0]!;
    expect(request).toContain("`organization/_template.md`");
    expect(request).toContain(`${WITHOUT.slug} | ${WITHOUT.title} | \n`);
    await expect(page.getByTestId("app-nav-rail-item-flow")).toHaveAttribute("data-work-run", "running");
    await expect(find).toBeDisabled();
    await expect(find).toHaveText("Finding the flow…");
    await find.click({ force: true });
    expect(await prompts(page, harness)).toHaveLength(1);
  });
});
