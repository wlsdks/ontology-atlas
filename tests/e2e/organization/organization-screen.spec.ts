import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { openWikiPlace } from "../library/wiki-place";
import { bridgeState, FIXTURE_FLOW, FIXTURE_OVERVIEW, setOverview, stubOrganizationBridge, type OrganizationBridgeOptions, type OrganizationOverviewJson } from "./organization-bridge";
import { ORGANIZATION_FOLDER, showList } from "./organization-screen-harness";

test.describe("organization screen", () => {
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
type AgentOptions = Pick<NonNullable<Parameters<typeof installLibraryWorkHarness>[1]>, "runtimeIds">;

/** Opens the organization folder on its list with the work harness installed and an agent ready. */
async function openWithAgent(page: Page, overview: OrganizationOverviewJson, bridge: OrganizationBridgeOptions = {}, write?: WriteOptions, agents: AgentOptions = {}): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {
    files: ORGANIZATION_FOLDER, askBeforeEveryWrite: false, ...agents,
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

  test("Stop on the card of a read left running reaches the agent", async ({ page }) => {
    const before = structuredClone(FIXTURE_OVERVIEW);
    before.sourcesUnread = [STANDUP];
    const harness = await openWithAgent(page, before);
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    await page.getByTestId("app-nav-rail-item-flow").click();
    await expect(page.getByTestId("organization")).toHaveCount(0);
    const card = page.locator('[data-testid="work-run-card"][data-state="open"]');
    await card.getByTestId("work-run-stop").click();
    await expect.poll(async () => (await harness.snapshot(page)).calls.filter((call) => call.method === "session/cancel").length).toBe(1);
    await expect(card).toHaveCount(0);
  });

  test("a read cut off by picking another agent is read by that one, and the sentence follows it", async ({ page }) => {
    const before = { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] };
    const harness = await openWithAgent(page, before, {}, undefined, { runtimeIds: ["claude-acp", "codex-acp"] });
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    const asked = await lastPrompt(page, harness);
    await page.getByTestId("acp-chat-runtime").click();
    await page.getByRole("option", { name: "Codex", exact: true }).click();
    await expect.poll(() => prompts(page, harness), { timeout: 30_000 }).toEqual([asked, asked]);
    await expect(page.getByTestId("organization-after-turn")).toHaveCount(0);
    await setOverview(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [] });
    await harness.answer(page, "Done.");
    await expect(page.getByTestId("organization-after-turn")).toHaveText(
      "0 claims added · 0 new places where accounts differ · 0 things no longer unknown",
    );
    expect(await prompts(page, harness)).toHaveLength(2);
  });

  for (const [name, screen, press, atWork, after] of [
    ["Measures", "measures", (page: Page) => page.getByTestId("measures-find-more").click(), '[data-testid="measures-find-more"][data-finding]', "measures-arrival"],
    ["Flow", "flow", (page: Page) => page.getByTestId("flow-find").click(), '[data-testid="flow-find"][data-finding]', "flow-arrival"],
    ["Deliverables", "deliverables", async (page: Page) => {
      await page.getByTestId("deliverables-write").first().click();
      await page.getByTestId("deliverables-write-kind").first().click();
    }, '[data-testid="deliverable-row-writing"]', null],
  ] as const) {
    test(`a request of ${name} cut off by picking another agent is followed there to its end`, async ({ page }) => {
      const works = (FIXTURE_FLOW as unknown as { processes: Array<{ slug: string; title: string }> }).processes
        .filter(({ slug }) => !FIXTURE_OVERVIEW.documents.some((document) => document.slug === slug))
        .map(({ slug, title }) => ({ ...FIXTURE_OVERVIEW.documents[0]!, slug, type: "work", title, relations: [] }));
      const harness = await openWithAgent(page, { ...FIXTURE_OVERVIEW, documents: [...FIXTURE_OVERVIEW.documents, ...works] }, {}, undefined, { runtimeIds: ["claude-acp", "codex-acp"] });
      await page.locator(`a[href*="/${screen}/"]`).first().click();
      await press(page);
      await expect.poll(async () => (await prompts(page, harness)).length).toBe(1);
      const asked = await lastPrompt(page, harness);
      await page.getByTestId("acp-chat-runtime").click();
      await page.getByRole("option", { name: "Codex", exact: true }).click();
      await expect.poll(() => prompts(page, harness)).toEqual([asked, asked]);
      await expect(page.locator(atWork)).toBeVisible();
      await harness.answer(page, "Done.");
      await expect(page.locator(atWork)).toHaveCount(0);
      if (after) await expect(page.getByTestId(after)).toBeVisible();
      expect(await prompts(page, harness)).toHaveLength(2);
    });
  }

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
    // folder, so its name, the reveal and a line saying it could not be read show.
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
