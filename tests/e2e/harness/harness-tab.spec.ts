import { expect, test, type Page } from "@playwright/test";

import { installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";
import { AXE_PATH } from "../axe-source-path";
import { clippedText, setTextSize, SMALLEST_WINDOW } from "../page-fit";

// The installed app's content security policy refuses the inline axe script this spec injects.
test.use({ bypassCSP: true });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const MIN_AXE_RULES_PASSED = 15;

const tab = (page: Page, id: string) => page.locator(`#harness-tab-${id}`);
const section = (page: Page, id: string) => page.locator(`[data-testid="harness-section"][data-harness-section="${id}"]`);

/** Axe on the header's tab bar and the page scroller together: the tabs and the shown tab's body. */
async function axeAudit(page: Page) {
  await waitForAnimationsDone(page.getByTestId("harness-scroll"));
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: AXE_PATH });
  return page.evaluate(async (tags) => {
    type Run = { violations: Array<{ id: string; nodes: unknown[] }>; passes: unknown[] };
    const run = await (window as unknown as { axe: { run: (context: unknown, options: unknown) => Promise<Run> } }).axe.run(
      { include: [['[data-testid="harness-views"]'], ['[data-testid="harness-scroll"]']] },
      { runOnly: { type: "tag", values: tags }, resultTypes: ["violations", "passes"] },
    );
    return { rulesPassed: run.passes.length, violations: run.violations.map((violation) => ({ id: violation.id, count: violation.nodes.length })) };
  }, WCAG_TAGS);
}

/**
 * **The Harness section tabs, read on a repository that actually has a harness.**
 *
 * The fixture's source carries a hook script the config names and the disk does not have. Tabs,
 * addresses, counts and the page scroll are `harness-four-tabs.spec.ts`'s; this file holds what a
 * section tab shows for a selected row, and the WCAG floor over the tabs.
 */
test.describe("harness tab", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 949 });
    await installHarnessRuntime(page);
  });

  test("Guardrails selects the missing hook at its calling line, Context opens a file, and no tab adds a WCAG violation", async ({ page }) => {
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=guardrails");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("하네스", { timeout: 30_000 });
    const detail = page.getByTestId("harness-item-detail");

    await test.step("the missing hook script is where Guardrails arrives, with its calling line", async () => {
      await expect(detail).toHaveAttribute("data-harness-item", /block-npm-publish\.sh$/, { timeout: 30_000 });
      // Said once, as the sentence under the name; the row in the list keeps the tag.
      await expect(detail.locator("[data-harness-consequence]")).toBeVisible();
      await expect(detail.locator('[data-harness-status="missing"]')).toHaveCount(0);
      await expect(detail).toContainText("PreToolUse");
      const hit = detail.locator("[data-harness-config-hit]");
      await expect(hit).toContainText(".claude/hooks/block-npm-publish.sh");
      // The app hands over the settings file's hooks in one line, so its lines are unnumbered.
      await expect(detail.getByTestId("harness-config-preview")).toHaveAttribute("data-harness-config-reformatted", "true");
      await expect(hit).not.toHaveAttribute("data-harness-config-line");
      await expect(tab(page, "guardrails").locator("[data-tab-warning]")).toBeVisible();
    });

    await test.step("every step of the hook's path is read whole in the narrow panel", async () => {
      const values = detail.locator("[data-harness-chain-node] dd");
      await expect(values).toHaveText([/^도구 사용 전\s*PreToolUse$/, ".claude/settings.json", ".claude/hooks/block-npm-publish.sh"]);
      const cut = await values.evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent),
      );
      expect(cut).toEqual([]);
    });

    await test.step("Guardrails adds no WCAG violation", async () => {
      const audit = await axeAudit(page);
      expect(audit.rulesPassed, "the Guardrails axe collection was empty").toBeGreaterThanOrEqual(MIN_AXE_RULES_PASSED);
      expect(audit.violations).toEqual([]);
    });

    await test.step("Context opens the file a row names", async () => {
      await tab(page, "context").click();
      await section(page, "context").locator('[data-harness-item="file:CLAUDE.md"]').click();
      await expect(detail).toHaveAttribute("data-harness-item", "file:CLAUDE.md");
      await expect(detail).toContainText("@AGENTS.md");
      expect((await axeAudit(page)).violations).toEqual([]);

      await tab(page, "start").click();
      await expect(page.getByTestId("harness-start-hero")).toBeVisible();
      expect((await axeAudit(page)).violations).toEqual([]);
    });

    await test.step("Checks adds no WCAG violation", async () => {
      await tab(page, "checks").click();
      await expect(section(page, "checks")).toBeVisible();
      expect((await axeAudit(page)).violations).toEqual([]);
    });
  });
});

for (const locale of ["en", "ko"]) {
  test(`the smallest window with larger text keeps file and stage names whole, in ${locale}`, async ({ page }) => {
    await page.setViewportSize(SMALLEST_WINDOW);
    await setTextSize(page, "larger");
    await installHarnessRuntime(page);
    await mountHarnessVault(page);
    await page.goto(`/${locale}/architecture/?view=context`);
    const instructions = section(page, "context").locator('[data-harness-item$="AGENTS.md"] bdi, [data-harness-item$="CLAUDE.md"] bdi');
    await expect(instructions).not.toHaveCount(0, { timeout: 30_000 });
    // The name's box is the cut; the `bdi` inside keeps the width the name needs.
    const cut = await instructions.evaluateAll((names) => names.filter((name) => name.getBoundingClientRect().width > name.parentElement!.getBoundingClientRect().width + 1).map((name) => name.textContent));
    expect(cut, "file names cut in Context").toEqual([]);

    await page.goto(`/${locale}/architecture/?view=checks`);
    const band = page.getByTestId("checks-path-band");
    await expect(band).toBeVisible({ timeout: 30_000 });
    await section(page, "checks").locator("[role=tabpanel] [data-option-key]").first().click();
    await expect(page.locator("[role=tabpanel] [data-open]")).toBeVisible();
    await waitForAnimationsDone(page.locator("body"));
    const cutInChecks = (await clippedText(page)).filter((line) => /checks-path-band|checks-detail|harness-items/.test(line));
    expect(cutInChecks, "text cut in the stages and the open row of Hooks & CI").toEqual([]);
    const outside = await band.evaluate((element) => {
      const right = element.getBoundingClientRect().right;
      return [...element.querySelectorAll("[data-checks-stage-label] span")].filter((label) => label.getBoundingClientRect().right > right).map((label) => label.textContent);
    });
    expect(outside, "stage words past the band's edge").toEqual([]);
  });
}
