import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { openWikiPlace } from "../library/wiki-place";
import { openFolderFromFirstRun } from "../open-folder";
import { bridgeState, FIXTURE_OVERVIEW, letReadsSucceed, setOverview, stubOrganizationBridge, type OrganizationBridgeOptions, type OrganizationOverviewJson } from "./organization-bridge";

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

async function openOrganization(page: Page, overview: OrganizationOverviewJson, options: OrganizationBridgeOptions = {}, state = "rows") {
  await installDesktopRailRuntime(page, FOLDER, { fast: [RUNTIME], probed: [RUNTIME] }, { replaceFixture: true });
  await stubOrganizationBridge(page, overview, options);
  await mountDesktopVault(page);
  await page.waitForURL(/\/en\/organization\/$/);
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", state, { timeout: 30_000 });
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

    // The list is named by its heading: the pair's two marks and how many places.
    await expect(page.getByRole("listbox", { name: /Written\s*≠\s*Said\s*1/ })).toBeVisible();
    await expect(page.getByTestId("organization-everything")).toHaveText("Show everything");
    await expect(page.getByTestId("organization-everything")).toHaveAttribute("aria-pressed", "false");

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
    expect((await bridgeState(page)).restored).toEqual([{ slug: "organization/decisions/refund-threshold", claims: [expect.any(Number)], on: expect.any(String) }]);

    // A secondhand row: the goal, then who opposes it and who said so, as labelled parts.
    await page.getByTestId("organization-figure-secondhand").click();
    await expect(page.getByRole("listbox", { name: /Secondhand\s*1/ })).toBeVisible();
    const secondhand = page.getByTestId("organization-row");
    await expect(secondhand).toHaveCount(1);
    await expect(secondhand).toContainText("Faster refunds");
    await expect(secondhand).toContainText("Opposed by Finance · said by Claims team lead");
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

test("ruling twice and undoing the second leaves the first", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openOrganization(page, FIXTURE_OVERVIEW);
  const detail = page.getByTestId("organization-detail");

  await page.getByTestId("organization-gap-written-said").click();
  await detail.locator('[data-relation="decided_by"]').getByTestId("organization-answer").filter({ hasText: "Finance lead" }).getByTestId("organization-settle").click();
  await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "0");

  await page.getByTestId("organization-gap-written-seen").click();
  await detail.locator('[data-relation="takes"]').getByTestId("organization-answer").filter({ hasText: "2 days" }).getByTestId("organization-settle").click();
  await expect(page.getByTestId("organization-gap-written-seen")).toHaveAttribute("data-count", "0");

  // The second ruling's toast stands in front of the first.
  await page.locator('[data-sonner-toast][data-front="true"]').getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("organization-gap-written-seen")).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "0");
  const state = await bridgeState(page);
  expect(state.restored.map((row) => row.slug)).toEqual(["organization/work/refund-approval"]);
  const threshold = state.overview.documents.find((doc) => doc.slug === "organization/decisions/refund-threshold")!;
  const lead = threshold.relations.find((relation) => relation.says === "decided_by")!.answers.find((answer) => answer.answer === "Claims team lead")!;
  expect(lead.claims.every((claim) => typeof claim.ruledOut === "string")).toBe(true);
});

test("a folder that cannot be read says so with Read again, which then reads it", async ({ page }) => {
  await openOrganization(page, FIXTURE_OVERVIEW, { readsFail: true }, "failed");
  await expect(page.getByTestId("organization-failed")).toBeVisible();
  await expect(page.getByTestId("organization-gap-written-said")).toHaveCount(0);
  await letReadsSucceed(page);
  await page.getByTestId("organization-read-again").click();
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows");
  await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "1");
});

/** A claim whose quote the crate does not find in its source: set aside, never refused. */
const MISQUOTED = { where: "organization/roles/claims-team-lead claim 1", code: "quote-not-in-source", detail: "I run every refund" };
/** A link to a document the turn has not written yet: set aside, never refused. */
const UNLINKED = { where: "organization/roles/claims-team-lead claim 2", code: "target-missing", detail: "organization/units/claims" };
/** A write that adds or removes a ruling: refused. */
const RULING_CHANGED = { where: "organization/roles/claims-team-lead claim 1", code: "ruling-changed", detail: "" };
const ROLE_PATH = "organization/roles/claims-team-lead.md";
const ROLE_TEXT = "---\ntype: role\ntitle: Claims team lead\n---\n";
const STANDUP = "sources/2026-11-25-standup.md";
const REVIEW = "sources/2026-11-26-review.md";

type WriteOptions = { permissionFile: string; permissionText: string };

test.describe("organization read-the-sources turn", () => {
  async function openWithAgent(page: Page, overview: OrganizationOverviewJson, bridge: OrganizationBridgeOptions = {}, write?: WriteOptions): Promise<LibraryWorkHarness> {
    await seedFirstRunSeen(page);
    const harness = await installLibraryWorkHarness(page, {
      files: FOLDER, askBeforeEveryWrite: false,
      ...(write ? { scenario: "successful-write", writeMode: "auto", filePermission: true, ...write } : {}),
    });
    await stubOrganizationBridge(page, overview, bridge);
    // An organization folder opens on Organization, not the map.
    await page.goto("/en/?guides=off");
    await page.getByTestId("first-run-open").click();
    await page.waitForURL(/\/en\/organization\/$/, { timeout: 30_000 });
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows", { timeout: 30_000 });
    return harness;
  }

  async function prompts(page: Page, harness: LibraryWorkHarness): Promise<string[]> {
    const calls = (await harness.snapshot(page)).calls.filter((call) => call.method === "session/prompt");
    return calls.map((call) => (call.params as { params?: { prompt?: Array<{ text?: string }> } }).params?.prompt?.map((block) => block.text ?? "").join("\n") ?? "");
  }

  const lastPrompt = async (page: Page, harness: LibraryWorkHarness) => (await prompts(page, harness)).at(-1) ?? "";

  /** The `mcpServers` every session the dock opened was given. */
  async function sessionServers(page: Page, harness: LibraryWorkHarness): Promise<unknown[][]> {
    const calls = (await harness.snapshot(page)).calls.filter((call) => call.method === "session/new");
    return calls.map((call) => (call.params as { params?: { mcpServers?: unknown[] } }).params?.mcpServers ?? []);
  }

  /** A completed read of one folder file, as the adapter reports it. */
  const readOf = (path: string) => ({ toolCallId: `read-${path}`, title: `Read ${path}`, kind: "read", status: "completed" as const, rawInput: { file_path: path } });

  test("logs only the sources the turn read, says what changed from the two reads, and gives the session no concept tools", async ({ page }) => {
    // Before the turn: one claim and one disagreement fewer, and two sources nobody has read.
    const before = structuredClone(FIXTURE_OVERVIEW);
    const threshold = before.documents.find((doc) => doc.slug === "organization/decisions/refund-threshold")!;
    threshold.relations.find((relation) => relation.says === "decided_by")!.answers.pop();
    before.accountsDiffer = before.accountsDiffer.filter((row) => row.says !== "decided_by");
    before.sourcesUnread = [STANDUP, REVIEW];
    const harness = await openWithAgent(page, before);

    await expect(page.getByTestId("organization-unread-count")).toHaveText("2");
    await expect(page.getByTestId("organization-read-scope")).toHaveText("Reads the next 2 files in Sources");
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { message: "the request reaches the agent", timeout: 30_000 }).toContain(REVIEW);
    const request = await lastPrompt(page, harness);
    expect(request).toMatch(/```data\nsources\/2026-11-25-standup\.md\nsources\/2026-11-26-review\.md\n```/);
    expect(request).toContain("organization/roles/claims-team-lead | role | Claims team lead | Rui");
    // An organization folder's sessions carry no Atlas concept tools.
    expect(await sessionServers(page, harness)).toEqual([[]]);

    await expect(page.getByTestId("organization-drawing-working")).toBeVisible();
    await expect(page.getByTestId("app-nav-rail-item-organization")).toHaveAttribute("data-work-run", "running");
    await expect(page.getByTestId("organization-read-sources")).toBeDisabled();

    await harness.tool(page, readOf(STANDUP));
    await setOverview(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [REVIEW] });
    await harness.answer(page, "Done.");

    await expect(page.getByTestId("organization-after-turn")).toHaveText(
      "1 claims added · 1 new places where accounts differ · 0 things no longer unknown",
    );
    await expect(page.getByTestId("organization-drawing-working")).toHaveCount(0);
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "1");
    // The review was sent and never read: it stays unread.
    expect((await bridgeState(page)).logged).toEqual([{ sources: [STANDUP], writer: expect.stringMatching(/^agent:/) }]);
  });

  test("a cancelled turn logs nothing, though it read a source", async ({ page }) => {
    const harness = await openWithAgent(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] });
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    await harness.tool(page, readOf(STANDUP));
    await page.getByTestId("acp-chat-stop").click();
    await expect(page.getByTestId("organization-drawing-working")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("organization-read-sources")).toBeEnabled();
    expect((await bridgeState(page)).logged).toEqual([]);
  });

  test("a turn whose first write links a document not written yet is not refused", async ({ page }) => {
    const harness = await openWithAgent(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] }, { setAside: [UNLINKED] }, { permissionFile: ROLE_PATH, permissionText: ROLE_TEXT });
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    await harness.read(page);
    await harness.wait(page);
    await expect.poll(() => bridgeState(page).then((state) => state.judged)).toEqual([ROLE_PATH]);
    // The write goes the way of any vault write: applied, or a card; never refused before one.
    const allowed = async () => JSON.stringify((await harness.snapshot(page)).calls.find((call) => call.method === "response" && (call.params as { id?: unknown })?.id === 902)?.params ?? null).includes('"optionId":"allow"');
    await expect.poll(async () => (await allowed()) || (await page.getByTestId("acp-permission-card").count()) > 0, { timeout: 15_000 }).toBe(true);
    await expect(page.locator('[data-acp-entry="notice"]').filter({ hasText: "no document organization/units/claims exists" })).toHaveCount(0);
  });

  test("a turn that leaves a quote not in its source is followed by one repair turn, then the sentence", async ({ page }) => {
    const before = { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] };
    const harness = await openWithAgent(page, before);
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);

    await setOverview(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [], problems: [MISQUOTED] });
    await harness.answer(page, "Done.");
    await expect.poll(async () => (await prompts(page, harness)).length, { message: "the repair request is sent", timeout: 30_000 }).toBe(2);
    expect(await lastPrompt(page, harness)).toMatch(/```data\norganization\/roles\/claims-team-lead claim 1 \| the quote is not in its source word for word \("I run every refund"\); copy it exactly from the file\.\n```/);
    await expect(page.getByTestId("organization-after-turn")).toHaveCount(0);

    // The problem outlives the repair: it stays on the quiet line, and no second repair is sent.
    await harness.answer(page, "I could not find those words.");
    await expect(page.getByTestId("organization-after-turn")).toHaveText(
      "0 claims added · 0 new places where accounts differ · 0 things no longer unknown",
    );
    await expect(page.getByTestId("organization-repair")).toBeEnabled();
    await expect(page.getByTestId("organization-set-aside")).toContainText("Its quote is not in its source word for word");
    expect(await prompts(page, harness)).toHaveLength(2);

    await page.getByTestId("organization-repair").click();
    await expect.poll(async () => (await prompts(page, harness)).length, { timeout: 30_000 }).toBe(3);
    expect(await lastPrompt(page, harness)).toContain("organization/roles/claims-team-lead claim 1 | the quote is not in its source");
  });

  /** The agent's write was answered without a card, and not with allow; nothing reached the folder. */
  async function expectRefusedUnwritten(page: Page, harness: LibraryWorkHarness, path: string, sentence: string) {
    const notice = page.locator('[data-acp-entry="notice"]').filter({ hasText: sentence });
    await expect(notice).toBeVisible();
    await expect(page.getByTestId("acp-permission-card")).toHaveCount(0);
    const snapshot = await harness.snapshot(page);
    const answer = snapshot.calls.find((call) => call.method === "response" && (call.params as { id?: unknown })?.id === 902);
    expect(JSON.stringify(answer?.params ?? null)).not.toContain('"optionId":"allow"');
    expect(snapshot.writes.some((written) => written.relativePath === path)).toBe(false);
  }

  test("in the read-the-sources turn, a write that changes a ruling is refused with the reason", async ({ page }) => {
    const harness = await openWithAgent(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] }, { refused: [RULING_CHANGED], setAside: [MISQUOTED] }, { permissionFile: ROLE_PATH, permissionText: ROLE_TEXT });
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    await harness.read(page);
    await harness.wait(page);
    await expectRefusedUnwritten(page, harness, ROLE_PATH, "do not add or remove ruled_out; only a person does.");
    expect((await bridgeState(page)).judged).toEqual([ROLE_PATH]);
  });

  test("in the read-the-sources turn, a write in the folder but outside organization/ is refused", async ({ page }) => {
    const harness = await openWithAgent(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] }, {}, { permissionFile: STANDUP, permissionText: "# Standup\n\nRewritten.\n" });
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    await harness.read(page);
    await harness.wait(page);
    await expectRefusedUnwritten(page, harness, STANDUP, "This turn writes only under organization/.");
    expect((await bridgeState(page)).judged).toEqual([]);
  });

  test("a turn from the Wiki's dock in an organization folder meets the same judge, with no concept tools", async ({ page }) => {
    const harness = await openWithAgent(page, FIXTURE_OVERVIEW, { refused: [RULING_CHANGED] }, { permissionFile: ROLE_PATH, permissionText: ROLE_TEXT });
    await page.getByTestId("app-nav-rail-item-library").click();
    await openWikiPlace(page);
    await page.getByTestId("library-open-conversation").click();
    await expect(page.getByTestId("acp-chat-panel")).toHaveAttribute("data-acp-status", "ready");
    expect(await sessionServers(page, harness)).toEqual([[]]);
    await page.getByTestId("acp-chat-panel").getByRole("textbox").fill("Tidy the claims lead's page.");
    await page.getByTestId("acp-chat-send").click();
    await harness.read(page);
    await harness.wait(page);
    await expectRefusedUnwritten(page, harness, ROLE_PATH, "do not add or remove ruled_out; only a person does.");
    expect((await bridgeState(page)).judged).toEqual([ROLE_PATH]);
  });

  test("the Wiki's dock in a codebase folder keeps Atlas's concept tools", async ({ page }) => {
    await seedFirstRunSeen(page);
    const harness = await installLibraryWorkHarness(page, {});
    await openFolderFromFirstRun(page, "en");
    await page.goto("/en/library/?guides=off&e2e=1");
    await openWikiPlace(page);
    await page.getByTestId("library-open-conversation").click();
    await expect(page.getByTestId("acp-chat-panel")).toHaveAttribute("data-acp-status", "ready");
    const servers = await sessionServers(page, harness);
    expect(servers.at(-1)?.map((server) => (server as { name?: string }).name)).toContain("atlas-vault");
  });
});
