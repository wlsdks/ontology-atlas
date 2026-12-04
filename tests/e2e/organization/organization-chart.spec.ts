import { expect, test, type Page } from "@playwright/test";

import { MEETING_TABLE } from "./meeting-brief-fixture";
import { bridgeState, FIXTURE_CHART, FIXTURE_OVERVIEW, type ChartSeatJson, type ChartUnitJson, type OrganizationChartJson } from "./organization-bridge";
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

  test("a pressed goal marks who wants it, who opposes it, and who is only heard to, each by name", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, FIXTURE_OVERVIEW);
    await page.getByTestId("organization-chart-goal").filter({ hasText: "Faster refunds" }).click();
    const stances = page.getByTestId("organization-chart-stance");
    await expect(stances).toHaveCount(3);
    await expect(page.getByTestId("organization-chart-room").filter({ has: page.getByRole("button", { name: /^Claims team$/ }) }).getByRole("img", { name: "Wants" })).toBeVisible();
    await expect(page.getByTestId("organization-chart-room").filter({ has: page.getByRole("button", { name: /^Finance$/ }) }).getByRole("img", { name: "Opposes · Only heard", exact: true }).first()).toBeVisible();
    await expect(seatTile(page, /^Finance lead/).getByRole("img", { name: "Opposes", exact: true })).toBeVisible();
    await expect(page.getByTestId("organization-detail-title")).toHaveText("Faster refunds");
    await expect(page.getByTestId("organization-chart-line")).toHaveCount(0);
    expect(await agentCommands(page)).toEqual([]);
  });

  test("forty-one seats arrive folded with the first room that has a difference open, and opening another folds it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const room = (slug: string, title: string, counts: Partial<ChartUnitJson>): ChartUnitJson => ({
      slug, title, partOf: null, partOfDiffers: false, ended: null, holds: [], seats: 0, differ: 0, pastDue: 0, ...counts,
    });
    const units = [room("organization/units/intake", "Intake", { seats: 14 }), room("organization/units/payments", "Payments", { seats: 14, differ: 1 }), room("organization/units/review", "Review", { seats: 13, pastDue: 1 })];
    const seats: ChartSeatJson[] = Array.from({ length: 41 }, (_, index) => ({
      slug: `organization/roles/seat-${index}`, title: `Seat ${index}`, unit: units[Math.min(2, Math.floor(index / 14))].slug,
      holder: `Person ${index}`, ended: null, holds: [], ask: 0, differ: index === 20 ? 1 : 0, pastDue: null, promises: [],
    }));
    const chart: OrganizationChartJson = { ...FIXTURE_CHART, units, seats };
    await openOrganization(page, FIXTURE_OVERVIEW, { chart });

    const rooms = page.getByTestId("organization-chart-room");
    await expect(page.getByTestId("organization-chart")).toHaveAttribute("data-chart-folded", "true");
    await expect(rooms.and(page.locator(":not([data-folded])"))).toHaveCount(1);
    const payments = rooms.filter({ has: page.getByRole("button", { name: /^Payments/ }) });
    await expect(payments).not.toHaveAttribute("data-folded", /.*/);
    await expect(payments.getByTestId("organization-chart-seat")).toHaveCount(14);
    await expect(page.getByRole("button", { name: "Intake · 14 seats" })).toHaveAttribute("aria-expanded", "false");

    await page.getByRole("button", { name: "Intake · 14 seats" }).click();
    await expect(page.getByRole("button", { name: "Intake · 14 seats" })).toHaveAttribute("aria-expanded", "true");
    await expect(payments).toHaveAttribute("data-folded", "true");
    await expect(rooms.and(page.locator(":not([data-folded])"))).toHaveCount(1);
    await expect(page.getByTestId("organization-chart-seat")).toHaveCount(14);
    expect(await agentCommands(page)).toEqual([]);
  });
});
