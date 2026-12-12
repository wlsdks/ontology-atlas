import { expect, test, type Page } from "@playwright/test";

import { MEETING_TABLE } from "./meeting-brief-fixture";
import { bridgeState, FIXTURE_OVERVIEW } from "./organization-bridge";
import { openOrganization } from "./organization-screen-harness";

/** The commands that start or talk to an agent session. */
const agentCommands = async (page: Page) =>
  (await bridgeState(page)).commands.filter((command) => command === "acp_start" || command === "acp_send");

const seatTile = (page: Page, name: RegExp) => page.getByTestId("organization-chart-seat").filter({ has: page.getByRole("button", { name }) });

test.describe("organization org chart", () => {
  test("arrives on the org chart; a seat whose holding differs is joined to the other holder, and Escape leaves no line; the switch keeps its place and the address the view", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: MEETING_TABLE });
    const organization = page.getByTestId("organization");
    await expect(organization).toHaveAttribute("data-organization-view", "chart");
    await expect(page.getByTestId("organization-chart-panel")).toHaveAttribute("data-panel", "rest");
    await expect(page.getByTestId("organization-chart-line")).toHaveCount(0);

    const lead = seatTile(page, /^Claims team lead · Rui$/);
    await lead.getByRole("button", { name: /^Claims team lead/ }).click();
    const line = page.getByTestId("organization-chart-line");
    await expect(line).toHaveCount(1);
    await expect(line).toHaveAttribute("data-tone", "tension");
    await expect(seatTile(page, /^Finance lead/)).toHaveAttribute("data-lit", "true");
    await expect(seatTile(page, /^Engineer/)).toHaveAttribute("data-lit", "false");
    await expect(page.getByTestId("organization-chart-panel")).toHaveAttribute("data-panel", "seat");
    await expect(page.getByTestId("organization-chart-panel-title")).toHaveText("Claims team lead");
    // The seat's sections of Before a meeting, read for that seat alone.
    await expect(page.getByTestId("organization-chart-panel").getByTestId("organization-brief-could-settle")).toContainText("Refund approval");
    expect((await bridgeState(page)).meetingReads).toContainEqual(["organization/roles/claims-team-lead"]);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("organization-chart-line")).toHaveCount(0);
    await expect(page.getByTestId("organization-chart-panel")).toHaveAttribute("data-panel", "rest");
    await expect(seatTile(page, /^Engineer/)).not.toHaveAttribute("data-lit", /.*/);

    // The switch stands where it stood in every view, and the address restores the one chosen.
    const switchBox = async () => (await page.getByTestId("organization-view-switch").boundingBox())!;
    const onChart = await switchBox();
    await page.getByTestId("organization-view-list").click();
    await expect(organization).toHaveAttribute("data-organization-view", "list");
    expect(await switchBox()).toEqual(onChart);
    await page.getByTestId("organization-view-meeting").click();
    await expect(organization).toHaveAttribute("data-organization-view", "meeting");
    expect(await switchBox()).toEqual(onChart);
    await page.getByTestId("organization-view-list").click();
    await page.reload();
    await expect(organization).toHaveAttribute("data-organization-view", "list", { timeout: 30_000 });
    expect(await agentCommands(page)).toEqual([]);
  });

});
