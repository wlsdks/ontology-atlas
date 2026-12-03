import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { bridgeState, FIXTURE_OVERVIEW, setOverview, stubOrganizationBridge, type OrganizationOverviewJson } from "./organization-bridge";

/**
 * The Organization screen behind the desktop bridge. The organization commands answer the
 * overview the crate computed for its committed fixture folder (`organization-bridge.ts`); the
 * folder the app opens holds only what makes it an organization folder.
 */
const RUNTIME = {
  id: "claude-code", label: "Claude Agent", description: "", website: null, license: null, verified: true,
  icon: null, brandInk: null, launchKind: "npx", state: "ready", cliPath: "/opt/homebrew/bin/claude",
  adapterPath: null, adapterPackage: "@agentclientprotocol/claude-agent-acp", isolated: true,
};

const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");
const FOLDER = {
  "organization/_template.md": TEMPLATE,
  "sources/2026-11-25-standup.md": "# Standup\n\nThe ledger request is still open.\n",
};

async function openOrganization(page: Page, overview: OrganizationOverviewJson) {
  await installDesktopRailRuntime(page, FOLDER, { fast: [RUNTIME], probed: [RUNTIME] }, { replaceFixture: true });
  await stubOrganizationBridge(page, overview);
  await mountDesktopVault(page);
  await page.waitForURL(/\/en\/organization\/$/);
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows", { timeout: 30_000 });
}

test.describe("organization screen", () => {
  test("arrives on the largest pair, shows a disagreement's answers with their claims, and a ruling moves the count until Undo", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, FIXTURE_OVERVIEW);

    // Three pairs tie at one place each; the drawing's first, Written against Said, is selected.
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "written-said");
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("aria-pressed", "true");
    for (const [pair, count] of [["written-said", 1], ["said-seen", 1], ["written-seen", 1], ["said-said", 0]] as const) {
      await expect(page.getByTestId(`organization-gap-${pair}`)).toHaveAttribute("data-count", String(count));
    }
    await expect(page.getByTestId("organization-gap-said-said")).not.toHaveRole("button");
    await expect(page.getByTestId("organization-figure-paper")).toHaveAttribute("data-count", "3");
    await expect(page.getByTestId("organization-figure-secondhand")).toHaveAttribute("data-count", "1");
    await expect(page.getByTestId("organization-figure-notKnown")).toHaveAttribute("data-count", "5");
    await expect(page.getByTestId("organization-figure-pastDue")).toHaveAttribute("data-count", "1");

    const rows = page.getByTestId("organization-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Who decides");
    await expect(rows.first()).toContainText("Claims team lead");
    await expect(rows.first()).toContainText("Finance lead");

    const detail = page.getByTestId("organization-detail");
    await expect(detail.getByTestId("organization-detail-title")).toHaveText("Refund threshold");
    const decidedBy = detail.locator('[data-relation="decided_by"]');
    await expect(decidedBy).toHaveAttribute("data-marked", "true");
    const finance = decidedBy.getByTestId("organization-answer").filter({ hasText: "Finance lead" });
    const claim = finance.getByTestId("organization-claim");
    await expect(claim).toHaveAttribute("data-basis", "said");
    await expect(claim.getByRole("img", { name: "Said" })).toBeVisible();
    await expect(claim.getByTestId("organization-claim-speaker")).toHaveText("Claims team lead · Rui");
    await expect(claim.getByTestId("organization-claim-when")).toContainText("2026-11-12");
    await expect(claim.getByTestId("organization-claim-quote")).toHaveText("“Claims lead: Above 500 we get the finance lead to sign.”");
    await expect(claim.getByTestId("organization-claim-source")).toHaveText("2026-11-12-finance-meeting.md");
    const lead = decidedBy.getByTestId("organization-answer").filter({ hasText: "Claims team lead" }).first();
    await expect(lead.getByTestId("organization-claim")).toHaveAttribute("data-basis", "written");

    await finance.getByTestId("organization-settle").click();
    await expect(page.getByText("Ruled out 1")).toBeVisible();
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "0");
    await expect(lead).toHaveAttribute("data-standing", "false");
    await expect(lead.getByTestId("organization-answer-retired")).toContainText("Ruled out");
    expect((await bridgeState(page)).overview.accountsDiffer.some((row) => row.says === "decided_by")).toBe(false);

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "1");
  });

  test("a folder of 3,000 documents keeps fewer than 200 options in the page", async ({ page }) => {
    const documents = Array.from({ length: 3000 }, (_, index) => ({
      slug: `organization/roles/seat-${index}`, type: "role", title: `Seat ${index}`, summary: "A seat.",
      relations: [], openQuestions: [], hasReading: false,
    }));
    await openOrganization(page, { ...FIXTURE_OVERVIEW, documents, accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [] });
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "everything");
    await expect(page.getByTestId("organization-row").first()).toBeVisible();
    expect(await page.getByRole("option").count()).toBeLessThan(200);
    await page.getByTestId("organization-list").focus();
    await page.keyboard.press("End");
    await expect(page.getByTestId("organization-detail-title")).toHaveText("Seat 2999");
    expect(await page.getByRole("option").count()).toBeLessThan(200);
  });
});

test.describe("organization read-the-sources turn", () => {
  async function openWithAgent(page: Page, overview: OrganizationOverviewJson): Promise<LibraryWorkHarness> {
    await seedFirstRunSeen(page);
    const harness = await installLibraryWorkHarness(page, { files: FOLDER, askBeforeEveryWrite: false });
    await stubOrganizationBridge(page, overview);
    // An organization folder opens on Organization, not the map.
    await page.goto("/en/?guides=off");
    await page.getByTestId("first-run-open").click();
    await page.waitForURL(/\/en\/organization\/$/, { timeout: 30_000 });
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows", { timeout: 30_000 });
    return harness;
  }

  async function lastPrompt(page: Page, harness: LibraryWorkHarness): Promise<string> {
    const calls = (await harness.snapshot(page)).calls.filter((call) => call.method === "session/prompt");
    const message = calls.at(-1)?.params as { params?: { prompt?: Array<{ text?: string }> } } | undefined;
    return message?.params?.prompt?.map((block) => block.text ?? "").join("\n") ?? "";
  }

  test("sends the unread sources, logs them when the turn ends, and says what changed from the two reads", async ({ page }) => {
    // Before the turn: one claim and one disagreement fewer, and two sources nobody has read.
    const before = structuredClone(FIXTURE_OVERVIEW);
    const threshold = before.documents.find((doc) => doc.slug === "organization/decisions/refund-threshold")!;
    threshold.relations.find((relation) => relation.says === "decided_by")!.answers.pop();
    before.accountsDiffer = before.accountsDiffer.filter((row) => row.says !== "decided_by");
    before.sourcesUnread = ["sources/2026-11-25-standup.md", "sources/2026-11-26-review.md"];
    const harness = await openWithAgent(page, before);

    await expect(page.getByTestId("organization-unread-count")).toHaveText("2");
    await expect(page.getByTestId("organization-read-scope")).toHaveText("Reads the next 2 files in Sources");
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { message: "the request reaches the agent", timeout: 30_000 }).toContain("sources/2026-11-26-review.md");
    const request = await lastPrompt(page, harness);
    expect(request).toMatch(/```data\nsources\/2026-11-25-standup\.md\nsources\/2026-11-26-review\.md\n```/);
    expect(request).toContain("organization/roles/claims-team-lead | role | Claims team lead | Rui");

    await expect(page.getByTestId("organization-drawing-working")).toBeVisible();
    await expect(page.getByTestId("app-nav-rail-item-organization")).toHaveAttribute("data-work-run", "running");
    await expect(page.getByTestId("organization-read-sources")).toBeDisabled();

    await setOverview(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [] });
    await harness.answer(page, "Done.");

    await expect(page.getByTestId("organization-after-turn")).toHaveText(
      "1 claims added · 1 new places where accounts differ · 0 things no longer unknown",
    );
    await expect(page.getByTestId("organization-drawing-working")).toHaveCount(0);
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "1");
    expect((await bridgeState(page)).logged).toEqual([
      { sources: ["sources/2026-11-25-standup.md", "sources/2026-11-26-review.md"], writer: expect.stringMatching(/^agent:/) },
    ]);
  });
});
