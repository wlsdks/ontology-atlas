import { expect, test, type Page } from "@playwright/test";

import { MEETING_TABLE, type MeetingTable } from "./meeting-brief-fixture";
import { bridgeState, FIXTURE_OVERVIEW } from "./organization-bridge";
import { openOrganization, showList } from "./organization-screen-harness";

const LEAD = "organization/roles/claims-team-lead";
const FINANCE = "organization/roles/finance-lead";

const roomOfUrl = (page: Page) => new URL(page.url()).searchParams.get("room");

/** The commands that start or talk to an agent session. */
const agentCommands = async (page: Page) =>
  (await bridgeState(page)).commands.filter((command) => command === "acp_start" || command === "acp_send");

test.describe("organization before a meeting", () => {
  test("two ticked seats show what they said differently and each seat's sections, again after a reload, and copy as a checklist, with no agent and no request out", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: MEETING_TABLE });
    const outbound: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).hostname !== new URL(page.url()).hostname) outbound.push(request.url());
    });

    const opener = page.getByTestId("organization-view-meeting");
    await opener.click();
    await expect(opener).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("organization-meeting")).toHaveAttribute("data-meeting-stage", "noneTicked");
    await expect(page.getByTestId("organization-meeting-none-ticked")).toContainText("Who will be in the room?");
    // Seats with the most lines come first.
    await expect(page.getByTestId("organization-seat")).toHaveText([/^Finance lead.*5$/, /^Claims team lead · Rui.*3$/, /^Engineer.*1$/, /^Operations manager0$/]);

    await expect(page.getByTestId("organization-seat").first().getByRole("img", { name: "5 lines for this seat" })).toHaveAttribute("title", "5 lines for this seat");
    await page.getByTestId("organization-seat").filter({ hasText: "Claims team lead" }).click();
    await page.getByTestId("organization-seat").filter({ hasText: "Finance lead" }).click();
    await expect.poll(() => roomOfUrl(page)).toBe(`${LEAD},${FINANCE}`);

    const readBrief = async () => {
      await expect(page.getByTestId("organization-brief-room")).toHaveText("Claims team lead · Finance lead");
      const between = page.getByTestId("organization-brief-between");
      await expect(between).toContainText("They said different things");
      await expect(between.getByTestId("organization-brief-line")).toHaveText(/Refund threshold\s*Who decides/);
      await expect(between.getByTestId("organization-claim-quote")).toHaveText(["“I sign every refund up to 700 myself.”", "“Anything above 500 comes to me.”"]);

      const people = page.getByTestId("organization-brief-person");
      await expect(people).toHaveCount(2);
      const leadBrief = people.nth(0);
      // A place under "They said different things" is not repeated under a seat.
      await expect(leadBrief.getByTestId("organization-brief-could-settle").getByTestId("organization-brief-line")).toHaveText([/Refund approval.*How long it takes.*decides this/, /Refund approval.*refunds a month.*said one side/]);
      await expect(leadBrief.getByTestId("organization-brief-last-word").getByTestId("organization-brief-line")).toHaveCount(5);
      await expect(leadBrief.getByTestId("organization-brief-more")).toHaveText("4 more");
      // "Last said" rows are one line each: no claim row, no source file.
      await expect(leadBrief.getByTestId("organization-brief-last-word").getByTestId("organization-claim-source")).toHaveCount(0);

      const financeBrief = people.nth(1);
      await expect(financeBrief.getByTestId("organization-brief-ask")).toContainText("Who owns the ledger?");
      await expect(financeBrief.getByTestId("organization-brief-could-settle").getByTestId("organization-brief-line")).toHaveText([/Ledger access.*Due.*said one side/]);
      await expect(financeBrief.getByTestId("organization-brief-promised")).toContainText("Ledger access");
      await expect(financeBrief.getByTestId("organization-brief-past-due")).toHaveText("Past due");
      await expect(financeBrief.getByTestId("organization-brief-said-about")).toContainText("Opposed by Finance · said by Claims team lead");
      await expect(financeBrief.getByTestId("organization-brief-through")).toHaveText("through Finance");
      // One sentence backs five relations of Ledger access: one "Last said" row, the rest counted.
      const financeLastWord = financeBrief.getByTestId("organization-brief-last-word");
      await expect(financeLastWord.getByTestId("organization-brief-section-count")).toHaveText("4");
      await expect(financeLastWord.getByTestId("organization-brief-line")).toHaveCount(4);
      await expect(financeLastWord.getByTestId("organization-brief-line").first()).toHaveAccessibleName(/Ledger access.*and 4 more from the same words/);
    };
    await readBrief();

    // Reloaded with a slug that is no seat: the same brief, and the address drops the stranger.
    const reloaded = new URL(page.url());
    reloaded.searchParams.set("room", `${LEAD},organization/roles/nobody,${FINANCE}`);
    await page.goto(reloaded.toString());
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-meeting", "true", { timeout: 30_000 });
    await readBrief();
    await expect.poll(() => roomOfUrl(page)).toBe(`${LEAD},${FINANCE}`);

    await page.getByTestId("organization-copy-brief").click();
    await expect(page.getByText("Copied")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^# Before a meeting · \d{4}-\d{2}-\d{2}\n\nClaims team lead · Finance lead\n/);
    expect(copied).toContain("- [ ] Refund threshold · Who decides (organization/decisions/refund-threshold.md)");
    expect(copied).toContain("  - Finance lead: “Anything above 500 comes to me.” (Finance lead, 2026-11-12, sources/2026-11-12-finance-meeting.md)");
    expect(copied).toContain("- [ ] Ledger: Who owns the ledger? (organization/systems/ledger.md)");

    // With one of the two left, the place is one this seat could settle.
    await page.getByTestId("organization-seat").filter({ hasText: "Claims team lead" }).click();
    await expect.poll(() => roomOfUrl(page)).toBe(FINANCE);
    await expect(page.getByTestId("organization-brief-between")).toHaveCount(0);
    await expect(page.getByTestId("organization-brief-could-settle").getByTestId("organization-brief-line").filter({ hasText: "Refund threshold" })).toHaveText(/Refund threshold.*Who decides.*is one of the answers/);

    expect(await agentCommands(page)).toEqual([]);
    expect(outbound).toEqual([]);
  });

  test("a line opens its document and Back returns to the brief; leaving for the list and back keeps the selection; Space ticks a seat with nothing on file", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: MEETING_TABLE });
    const organization = page.getByTestId("organization");
    await showList(page);

    await page.getByTestId("organization-figure-secondhand").click();
    await expect(organization).toHaveAttribute("data-organization-selection", "secondhand");
    const opener = page.getByTestId("organization-view-meeting");
    await opener.click();
    await expect(organization).toHaveAttribute("data-organization-meeting", "true");
    await page.getByTestId("organization-view-list").click();
    await expect(opener).toHaveAttribute("aria-checked", "false");
    await expect(organization).toHaveAttribute("data-organization-selection", "secondhand");
    await expect(page.getByRole("listbox", { name: /Secondhand\s*1/ })).toBeVisible();
    expect(roomOfUrl(page)).toBeNull();

    await opener.click();
    const seats = page.getByTestId("organization-seat-list");
    await seats.focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("Space");
    await expect.poll(() => roomOfUrl(page)).toBe(FINANCE);
    await page.getByTestId("organization-brief-ask").getByTestId("organization-brief-line").click();

    await expect(organization).not.toHaveAttribute("data-organization-meeting", "true");
    await expect(page.getByTestId("organization-detail-title")).toHaveText("Ledger");
    await page.getByTestId("organization-back-to-brief").click();
    await expect(organization).toHaveAttribute("data-organization-meeting", "true");
    await expect.poll(() => roomOfUrl(page)).toBe(FINANCE);
    await expect(page.getByTestId("organization-brief-ask")).toContainText("Who owns the ledger?");

    await seats.focus();
    await page.keyboard.press("End");
    await page.keyboard.press("Space");
    await page.keyboard.press("Home");
    await page.keyboard.press("Space");
    await expect.poll(() => roomOfUrl(page)).toBe("organization/roles/ops-manager");
    await expect(page.getByTestId("organization-meeting")).toHaveAttribute("data-meeting-stage", "nothingOnFile");
    await expect(page.getByTestId("organization-brief-nothing")).toHaveText("Nothing is on file for this seat yet.");
    expect(await agentCommands(page)).toEqual([]);
  });

  test("a folder of 1,336 seats keeps few seats in the page; the find reaches a seat never drawn, and ticking it shows its brief, with no agent", async ({ page }) => {
    const seats = Array.from({ length: 1336 }, (_, index) => ({
      slug: `organization/roles/seat-${index}`, title: `Seat ${index}`, holder: `Person ${index}`,
      unit: { slug: `organization/units/unit-${index % 50}`, title: `Unit ${index % 50}` }, lines: 0,
    }));
    const target = { ...seats[1200]!, holder: "Noor Haddad", unit: { slug: "organization/units/treasury", title: "Treasury" }, lines: 1 };
    seats[1200] = target;
    const nobody = (seat: { slug: string; title: string }) => ({ seat: { slug: seat.slug, title: seat.title }, ask: [], couldSettle: [], promised: [], owed: [], saidAbout: [], lastWord: [], lastWordMore: 0 });
    const table: MeetingTable = {
      seats,
      people: Object.fromEntries(seats.map((seat) => [seat.slug, nobody(seat)])),
      between: [],
    };
    table.people[target.slug] = { ...nobody(target), ask: [{ slug: "organization/systems/ledger", title: "Ledger", text: "Who signs off the ledger?" }] };
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: table });
    await page.getByTestId("organization-view-meeting").click();
    await expect(page.getByTestId("organization-meeting")).toHaveAttribute("data-meeting-stage", "noneTicked");

    const rows = page.getByTestId("organization-seat");
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeLessThan(100);
    await expect(page.locator(`[data-testid="organization-seat"][data-slug="${target.slug}"]`)).toHaveCount(0);

    await page.getByTestId("organization-seat-find").fill("treasury noor");
    await expect(rows).toHaveText([/^Seat 1200 · Noor Haddad\s*Treasury/]);
    await rows.first().click();
    await expect.poll(() => roomOfUrl(page)).toBe(target.slug);
    await expect(page.getByTestId("organization-brief-ask")).toContainText("Who signs off the ledger?");

    // The ticked seat stays listed when the find no longer names it.
    await page.getByTestId("organization-seat-find").fill("no such seat");
    await expect(rows).toHaveText([/^Seat 1200/]);
    await expect(page.getByTestId("organization-seat-none")).toHaveText("No seat matches.");
    expect(await agentCommands(page)).toEqual([]);
  });
});
