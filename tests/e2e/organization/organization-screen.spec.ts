import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { openWikiPlace } from "../library/wiki-place";
import { bridgeState, FIXTURE_OVERVIEW, letReadsSucceed, setOverview, stubOrganizationBridge, type OrganizationBridgeOptions, type OrganizationOverviewJson } from "./organization-bridge";
import { openOrganization, ORGANIZATION_FOLDER, showList } from "./organization-screen-harness";

/** How sure two of Refund threshold's standing answers are, as `organization_certainty` would say. */
const THRESHOLD = "organization/decisions/refund-threshold";
const CERTAINTY = {
  today: "2026-12-05",
  windowDays: 30,
  answers: [
    {
      slug: THRESHOLD, says: "decided_by", answer: "Finance lead", to: "organization/roles/finance-lead", step: "differ",
      voices: [], newest: "2026-11-12", daysOld: 23, fresh: true,
      differing: [
        { answer: "Claims team lead", to: "organization/roles/claims-team-lead", voices: [] },
        { answer: "Finance lead", to: "organization/roles/finance-lead", voices: [] },
      ],
    },
  ],
};

test.describe("organization screen", () => {
  test("arrives on the largest pair, shows a disagreement's answers with their claims, and a ruling moves the count until Undo", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, FIXTURE_OVERVIEW, { certainty: CERTAINTY });
    await showList(page);

    // On paper against Said holds the most places, a relation and a fact; it is selected.
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "written-said");
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("aria-pressed", "true");
    for (const [pair, count] of [["written-said", 2], ["said-seen", 1], ["written-seen", 1]] as const) {
      await expect(page.getByTestId(`organization-gap-${pair}`)).toHaveAttribute("data-count", String(count));
    }
    // A self-loop with no places is not drawn, like the other two.
    await expect(page.getByTestId("organization-gap-said-said")).toHaveCount(0);
    await expect(page.getByTestId("organization-figure-paper")).toHaveAttribute("data-count", "3");
    await expect(page.getByTestId("organization-figure-secondhand")).toHaveAttribute("data-count", "1");
    await expect(page.getByTestId("organization-figure-notKnown")).toHaveAttribute("data-count", "5");
    await expect(page.getByTestId("organization-figure-pastDue")).toHaveAttribute("data-count", "1");

    // Nothing waits to be read: no read action, and no sentence about the agent's traffic at rest.
    await expect(page.getByTestId("organization-read-sources")).toHaveCount(0);
    await expect(page.getByTestId("organization-read-note")).toHaveCount(0);

    // The list is named by its heading: the pair's two marks and how many places.
    await expect(page.getByRole("listbox", { name: /On paper\s*≠\s*Said\s*2/ })).toBeVisible();
    await expect(page.getByTestId("organization-everything")).toHaveText("Show everything");
    await expect(page.getByTestId("organization-everything")).toHaveAttribute("aria-pressed", "false");

    const rows = page.getByTestId("organization-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Who decides");
    await expect(rows.nth(1)).toContainText("refunds a month");
    await expect(rows.nth(1)).not.toContainText("fact:");
    await expect(rows.first()).toContainText("Claims team lead");
    await expect(rows.first()).toContainText("Finance lead");

    const detail = page.getByTestId("organization-detail");
    await expect(detail.getByTestId("organization-detail-title")).toHaveText("Refund threshold");
    const decidedBy = detail.locator('[data-relation="decided_by"]');
    await expect(decidedBy).toHaveAttribute("data-marked", "true");
    const finance = decidedBy.getByTestId("organization-answer").filter({ hasText: "Finance lead" });
    // How sure the answer is sits beside it, named by its step, with why as its title.
    const step = finance.getByRole("img", { name: "Accounts differ" });
    await expect(step).toHaveAttribute("title", "Accounts differ: Claims team lead, Finance lead");
    await expect(detail.locator('[data-relation="about"]').getByTestId("step-mark")).toHaveCount(0);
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
    await expect(page.getByText("Ruled out the other answer")).toBeVisible();
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "1");
    await expect(lead).toHaveAttribute("data-standing", "false");
    await expect(lead.getByTestId("organization-answer-retired")).toContainText("Ruled out");
    expect((await bridgeState(page)).overview.accountsDiffer.some((row) => row.says === "decided_by")).toBe(false);

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "2");
    expect((await bridgeState(page)).restored).toEqual([{ slug: "organization/decisions/refund-threshold", claims: [expect.any(Number)], on: expect.any(String) }]);

    // A secondhand row: the goal, then who opposes it and who said so, as labelled parts.
    await page.getByTestId("organization-figure-secondhand").click();
    await expect(page.getByRole("listbox", { name: /Secondhand\s*1/ })).toBeVisible();
    const secondhand = page.getByTestId("organization-row");
    await expect(secondhand).toHaveCount(1);
    await expect(secondhand).toContainText("Faster refunds");
    await expect(secondhand).toContainText("Opposed by Finance · said by Claims team lead");
  });
});

test("a folder that cannot be read says so with Read again, which then reads it", async ({ page }) => {
  await openOrganization(page, FIXTURE_OVERVIEW, { readsFail: true }, "failed");
  await expect(page.getByTestId("organization-failed")).toBeVisible();
  await expect(page.getByTestId("organization-gap-written-said")).toHaveCount(0);
  await letReadsSucceed(page);
  await page.getByTestId("organization-read-again").click();
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows");
  await showList(page);
  await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "2");
});

/** A claim whose quote the crate does not find in its source: set aside, never refused. */
const MISQUOTED = { where: "organization/roles/claims-team-lead claim 1", code: "quote-not-in-source", detail: "I run every refund" };
/** A write that adds or removes a ruling: refused. */
const RULING_CHANGED = { where: "organization/roles/claims-team-lead claim 1", code: "ruling-changed", detail: "" };
const ROLE_PATH = "organization/roles/claims-team-lead.md";
const ROLE_TEXT = "---\ntype: role\ntitle: Claims team lead\n---\n";
const STANDUP = "sources/2026-11-25-standup.md";
const REVIEW = "sources/2026-11-26-review.md";
const WRITTEN = "organization/units/ledger-desk.md";

type WriteOptions = { permissionFile: string; permissionText: string };

/** Opens the organization folder on its list with the work harness installed and an agent ready. */
async function openWithAgent(page: Page, overview: OrganizationOverviewJson, bridge: OrganizationBridgeOptions = {}, write?: WriteOptions): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {
    files: ORGANIZATION_FOLDER, askBeforeEveryWrite: false,
    ...(write ? { scenario: "successful-write", writeMode: "auto", filePermission: true, ...write } : {}),
  });
  await stubOrganizationBridge(page, overview, bridge);
  // An organization folder opens on Organization, not the map.
  await page.goto("/en/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.waitForURL(/\/en\/organization\/$/, { timeout: 30_000 });
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows", { timeout: 30_000 });
  await showList(page);
  return harness;
}

test.describe("organization read-the-sources turn", () => {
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
  /** A completed write of one folder file, as the adapter reports it. */
  const writeOf = (path: string) => ({ toolCallId: `write-${path}`, title: `Write ${path}`, kind: "edit", status: "completed" as const, rawInput: { file_path: path } });
  const addedToasts = (page: Page) => page.locator("[data-sonner-toast]").filter({ hasText: "Added" });

  test("logs only the sources the turn read, says what changed from the two reads, and gives the session no concept tools", async ({ page }) => {
    // Before the turn: one claim and one disagreement fewer, and two sources nobody has read.
    const before = structuredClone(FIXTURE_OVERVIEW);
    const threshold = before.documents.find((doc) => doc.slug === "organization/decisions/refund-threshold")!;
    threshold.relations.find((relation) => relation.says === "decided_by")!.answers.pop();
    before.accountsDiffer = before.accountsDiffer.filter((row) => row.says !== "decided_by");
    before.sourcesUnread = [STANDUP, REVIEW];
    const harness = await openWithAgent(page, before);

    await expect(page.getByTestId("organization-unread-count")).toHaveText("2");
    // Both waiting sources go in one press, so no line promises a list the count already gives.
    await expect(page.getByTestId("organization-read-note")).toBeVisible();
    await expect(page.getByTestId("organization-read-scope")).toHaveCount(0);
    await page.getByTestId("organization-read-sources").click();
    // While it reads, the page says how far it has come where the sentence of what changed will stand.
    await expect(page.getByTestId("organization-reading")).toHaveText("Reading 2 sources");
    await expect(page.getByTestId("organization-read-sources")).toHaveCount(0);
    await expect(page.getByTestId("organization-read-note")).toHaveCount(0);
    await expect.poll(() => lastPrompt(page, harness), { message: "the request reaches the agent", timeout: 30_000 }).toContain(REVIEW);
    const request = await lastPrompt(page, harness);
    expect(request).toMatch(/```data\nsources\/2026-11-25-standup\.md\nsources\/2026-11-26-review\.md\n```/);
    expect(request).toContain("organization/roles/claims-team-lead | role | Claims team lead | Rui");
    expect(request).toContain("organization/work/refund-approval | work | Refund approval |  | refunds a month | \n");
    // An organization folder's sessions carry no Atlas concept tools.
    expect(await sessionServers(page, harness)).toEqual([[]]);
    // The conversation shows the request as one line; what was sent opens whole in a dialog.
    const dock = page.getByTestId("organization-agent-dock");
    await expect(dock.locator('[data-acp-entry="user"]')).toHaveText("Read 2 new sources");
    await dock.getByTestId("acp-chat-request-full").click();
    await expect(page.getByTestId("acp-chat-request-dialog")).toContainText(request.trim().split("\n")[0]);
    await expect(page.getByTestId("acp-chat-request-dialog")).toContainText("sources/2026-11-26-review.md");
    await page.getByTestId("acp-chat-request-dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("acp-chat-request-dialog")).toHaveCount(0);
    await expect(page.getByTestId("organization-drawing-working")).toBeVisible();
    // Away from the list while it runs: the end of the turn keeps the person where they are.
    await page.getByTestId("organization-view-chart").click();
    await expect(page.getByTestId("organization-drawing-working")).toHaveCount(0);
    await expect(page.getByTestId("app-nav-rail-item-organization")).toHaveAttribute("data-work-run", "running");
    await expect(page.getByTestId("organization-read-sources")).toHaveCount(0);

    // A document the turn writes is counted on the page, not announced by a toast of its own; one
    // that arrives beside it from elsewhere still is.
    await harness.tool(page, writeOf(WRITTEN));
    await harness.writeFiles(page, {
      [WRITTEN]: "---\ntype: unit\ntitle: Ledger desk\n---\n",
      "organization/units/front-desk.md": "---\ntype: unit\ntitle: Front desk\n---\n",
    });
    await expect(addedToasts(page)).toHaveCount(1);
    await expect(addedToasts(page)).toContainText("Front desk");
    await showList(page);
    await expect(page.getByTestId("organization-reading")).toHaveText("1 document written so far");
    await page.getByTestId("organization-view-chart").click();
    await harness.tool(page, readOf(STANDUP));
    await setOverview(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [REVIEW] });
    await harness.answer(page, "Done.");

    await expect(page.getByTestId("organization-drawing-working")).toHaveCount(0);
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-view", "chart");
    await expect(page).toHaveURL(/[?&]view=chart(&|$)/);
    // The sentence of what changed waits on the list for when they return there.
    await showList(page);
    await expect(page.getByTestId("organization-after-turn")).toHaveText(
      "1 claim added · 1 new place where accounts differ",
    );
    await expect(page.getByTestId("organization-drawing-working")).toHaveCount(0);
    await expect(page.getByTestId("organization-gap-written-said")).toHaveAttribute("data-count", "2");
    // The review was sent and never read: it stays unread.
    expect((await bridgeState(page)).logged).toEqual([{ sources: [STANDUP], writer: expect.stringMatching(/^agent:/) }]);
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
    // A quote's source opens in place, and Escape gives focus back to it. This one is not in the
    // folder, so only its name and the reveal show.
    const source = page.getByTestId("organization-claim-source").first();
    await source.click();
    const dialog = page.getByTestId("organization-source-quote");
    await expect(dialog.getByTestId("organization-source-quote-title")).toHaveText(await source.innerText());
    await expect(dialog.getByTestId("organization-source-quote-reveal")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(source).toBeFocused();
    // The rail has no Wiki here; its address still opens it.
    await expect(page.getByTestId("app-nav-rail-item-library")).toHaveCount(0);
    await page.evaluate(() => {
      history.pushState(null, "", "/en/library/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForURL(/\/en\/library\//);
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
});
