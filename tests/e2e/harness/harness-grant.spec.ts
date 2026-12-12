import { expect, test, type Page } from "@playwright/test";

import { HARNESS_SOURCE_COMMANDS, HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";

/**
 * A folder whose recorded code folder this app may not read yet, as after copying or moving the
 * ontology folder: Rust refuses the read with `source-root-not-granted` until the person chooses
 * that folder in the picker, which grants it. `__grantPicks` answers the picker in order.
 */
async function installUngrantedHarness(page: Page) {
  await installHarnessRuntime(page);
  await page.addInitScript(({ commands, sourceRoot }) => {
    const target = window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __grantPicks: string[];
    };
    target.__grantPicks = [sourceRoot];
    let granted = false;
    const inner = target.__TAURI_INTERNALS__.invoke.bind(target.__TAURI_INTERNALS__);
    target.__TAURI_INTERNALS__.invoke = (command, args = {}) => {
      if (command === "pick_source_directory") {
        const picked = target.__grantPicks.length > 1 ? target.__grantPicks.shift()! : target.__grantPicks[0]!;
        if (picked === sourceRoot) granted = true;
        return Promise.resolve(picked);
      }
      if (!granted && (commands as string[]).includes(command)) return Promise.reject("source-root-not-granted");
      return inner(command, args);
    };
  }, { commands: [...HARNESS_SOURCE_COMMANDS] as string[], sourceRoot: HARNESS_SOURCE_ROOT });
}

test.describe("harness on a code folder the app may not read yet", () => {
  test("names the folder and reads it once it is chosen", async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    await installUngrantedHarness(page);
    await mountHarnessVault(page);
    await page.goto("/en/architecture/");

    const stage = page.locator("[data-testid='harness-unread-stage'][data-harness-unread='not-granted']");
    await expect(stage).toBeVisible({ timeout: 30_000 });
    await expect(stage.getByTestId("harness-grant-path")).toContainText(HARNESS_SOURCE_ROOT);
    await expect(page.getByTestId("harness-failed-stage")).toHaveCount(0);
    await expect(page.getByTestId("harness-retry")).toHaveCount(0);
    const pick = stage.getByTestId("harness-grant-pick");
    await expect(pick).toHaveText("Choose storefront");
    const box = (await pick.boundingBox())!;
    expect(box.y + box.height, "the choice ends below the window").toBeLessThanOrEqual(720);

    await pick.click();
    await expect(page.getByTestId("harness-views")).toBeVisible({ timeout: 30_000 });
    await expect(stage).toHaveCount(0);
  });

  test("a pick of another folder says which folder this ontology folder reads", async ({ page }) => {
    await installUngrantedHarness(page);
    await page.addInitScript(() => {
      (window as unknown as { __grantPicks: string[] }).__grantPicks = ["/Users/probe/elsewhere", "/Users/probe/storefront"];
    });
    await mountHarnessVault(page);
    await page.goto("/en/architecture/");

    const pick = page.getByTestId("harness-grant-pick");
    await pick.click();
    const other = page.getByTestId("harness-grant-other");
    await expect(other).toContainText("/Users/probe/elsewhere");
    await expect(other).toContainText(HARNESS_SOURCE_ROOT);

    await page.getByTestId("harness-grant-pick").click();
    await expect(page.getByTestId("harness-views")).toBeVisible({ timeout: 30_000 });
  });
});
