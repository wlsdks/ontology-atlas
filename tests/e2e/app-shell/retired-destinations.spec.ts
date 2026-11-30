import { expect, test } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/*
 * A retired destination stays a static page that replaces itself with its target, so a saved link or
 * the installed app's remembered route still lands, and Back never returns to the redirect. Where
 * each retired address lands is proven in `src/app/routes/-redirects/retired-address-targets.test.ts`;
 * only the browser can prove the replace left no history entry.
 */

/* A pushed redirect would leave Back on the retired address, which forwards again to the target. */
const START = { url: "/ko/automations/?guides=off", at: /\/ko\/automations\/\?guides=off$/ };

test("a retired Analysis address lands on its target without a history entry", async ({ page }) => {
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "ko");
  await page.goto(START.url, { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(START.at);

  await page.goto("/ko/ontology/insights/?tab=library", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/ko\/library\/\?tab=wiki$/);
  await expect(page.locator("#library-workspace-tabpanel-wiki").first()).toBeVisible();

  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page, "Back returned to the retired address, so the redirect pushed an entry").toHaveURL(START.at);
});
