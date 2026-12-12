import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { waitForBoxStill } from "../settle";

/**
 * The add-a-connector dialog, in the installed app, against a folder.
 *
 * The component tests in `src/features/mcp-connectors/ui/ConnectorsPanel.test.tsx` own the dialog's
 * list, search, presses, writes and refusals. This spec owns what only a rendered page shows: a
 * deep link scrolled onto its slot in a short window, and an install link arriving through the
 * old address with its token dropped.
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

test("the connector deep link lands on its slot, even in a short window", async ({ page }) => {
  test.setTimeout(300_000);
  /* The app's window floor is 720 tall, so the short window is read there. */
  await page.setViewportSize({ width: 1440, height: 720 });
  /*
   * **Attached connectors are the state that catches it**, and the empty fixture is not: the
   * list is what renders after the scroll and pushes the group down, so with nothing attached
   * this assertion passes on code that has the defect. Measured both ways before it was kept.
   */
  await openConnectorsWithVault(page, {
    ".ontology-atlas/connectors.json": JSON.stringify({
      version: 1,
      connectors: [
        { id: "c1", name: "confluence", transport: "http", url: "https://mcp.atlassian.com/v1/mcp", args: [], env: [], headers: [], enabled: true },
        { id: "c2", name: "github", transport: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: [], headers: [], enabled: false },
      ],
    }),
  });
  await expect(page.getByTestId("connectors-list")).toBeVisible({ timeout: 20_000 });
  // The list renders under the scroll and pushes the group down; read where it comes to rest,
  // not the frame the list first appeared on.
  await waitForBoxStill(page.locator("#mcp-connectors"));

  const landing = await page.evaluate(() => {
    const group = document.getElementById("mcp-connectors");
    if (!group) return null;
    const rect = group.getBoundingClientRect();
    return { top: Math.round(rect.top), viewport: window.innerHeight };
  });
  expect(landing, "the connectors group is not on the page").not.toBeNull();
  expect(
    landing!.top,
    "the connectors heading is above the viewport — the scroll overshot",
  ).toBeGreaterThanOrEqual(0);
  expect(
    landing!.top,
    "the connectors group is below the fold — the deep link did not land on it",
  ).toBeLessThan(landing!.viewport);
});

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
