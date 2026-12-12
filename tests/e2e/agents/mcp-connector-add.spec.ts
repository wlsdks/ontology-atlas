import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * The add-a-connector dialog, in the installed app, against a folder.
 *
 * The component tests in `src/features/mcp-connectors/ui/ConnectorsPanel.test.tsx` own the dialog's
 * list, search, presses, writes and refusals. This spec keeps the one safeguard that crosses the
 * app's address and bridge: an install link arriving through the old address with its token dropped.
 */

async function openConnectorsWithVault(
  page: import("@playwright/test").Page,
  extraFiles: Record<string, string> = {},
) {
  await installDesktopRailRuntime(page, extraFiles, undefined, { writable: true });
  await mountDesktopVault(page, "ko");
  await page.goto("/ko/agents/?tab=mcp&mcp=connectors");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("connectors-panel")).toBeVisible();
}

test("an install link only opens the dialog prefilled and connects nothing", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1512, height: 982 });
  await installDesktopRailRuntime(page, {}, undefined, { writable: true });
  await mountDesktopVault(page, "ko");

  /*
   * The Cursor/VS Code shape, carrying a value it is not allowed to set. The value is dropped
   * before the record exists and the names it tried to set are named on screen — a link never
   * sets a token, however convenient that would be.
   */
  const config = Buffer.from(
    JSON.stringify({
      name: "notion",
      command: "/opt/homebrew/bin/npx",
      args: ["-y", "@notionhq/notion-mcp-server"],
      env: { NOTION_TOKEN: "ntn_should_not_survive" },
    }),
    "utf8",
  ).toString("base64");
  await page.goto(`/ko/mcp/?tab=connectors&install=${encodeURIComponent(config)}`);
  // The old address redirects into the Agents destination.
  await expect(page).toHaveURL(/\/agents\/\?tab=mcp/);
  await page.waitForLoadState("networkidle");

  await expect(page.getByTestId("connectors-add-dialog")).toBeVisible();
  // The by-hand row is unfolded, already filled.
  await expect(page.getByTestId("connectors-custom-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("connectors-custom-name")).toHaveValue("notion");
  await expect(page.getByTestId("connectors-custom-args")).toHaveValue(
    "-y @notionhq/notion-mcp-server",
  );
  // The value never arrives, and the screen says which name it refused to set.
  await expect(page.getByTestId("connectors-link-notice")).toHaveAttribute(
    "data-link-notice",
    "dropped",
  );
  await expect(page.getByTestId("connectors-link-notice")).toContainText("NOTION_TOKEN");
  expect(await page.content()).not.toContain("ntn_should_not_survive");
  // And nothing was attached by arriving.
  await page.getByTestId("connectors-add-close").click();
  await expect(page.getByTestId("connectors-item")).toHaveCount(0);
});
