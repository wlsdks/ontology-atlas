import { expect, test, type Page } from "@playwright/test";

import type { LibraryWorkHarness } from "../library-work-harness";
import { openWikiPlace } from "../library/wiki-place";
import { bridgeState, FIXTURE_FLOW, FIXTURE_OVERVIEW, setOverview } from "./organization-bridge";
import { openWithAgent, showList } from "./organization-screen-harness";

test.describe("organization screen", () => {
});

/** A claim whose quote the crate does not find in its source: set aside. */
const MISQUOTED = { where: "organization/roles/claims-team-lead claim 1", code: "quote-not-in-source", detail: "I run every refund" };
const ROLE_PATH = "organization/roles/claims-team-lead.md";
const STANDUP = "sources/2026-11-25-standup.md";
const REVIEW = "sources/2026-11-26-review.md";
const WRITTEN = "organization/units/ledger-desk.md";

test.describe("organization read-the-sources turn", () => {
  const prompts = async (_page: Page, harness: LibraryWorkHarness): Promise<string[]> => harness.agents.asked;

  const lastPrompt = async (page: Page, harness: LibraryWorkHarness) => (await prompts(page, harness)).at(-1) ?? "";

  /** Whether each conversation the dock opened was handed Atlas's own server. */
  const atlasServers = (harness: LibraryWorkHarness) => harness.agents.calls.flatMap((call) => (call.method === "opened" ? [call.params.atlasServer.kind] : []));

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
    expect(atlasServers(harness)).toEqual(["nobody"]);
    // The conversation shows the request as one line; what was sent opens whole in a dialog.
    const dock = page.getByTestId("organization-agent-dock");
    await expect(dock.locator('[data-talk-entry="user"] p:first-child')).toHaveText("Read 2 new sources");
    await dock.getByTestId("talk-request-full").click();
    await expect(page.getByTestId("talk-request-dialog")).toContainText(request.trim().split("\n")[0]);
    await expect(page.getByTestId("talk-request-dialog")).toContainText("sources/2026-11-26-review.md");
    await page.getByTestId("talk-request-dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("talk-request-dialog")).toHaveCount(0);
    // Away from the list while it runs: the end of the turn keeps the person where they are.
    await page.getByTestId("organization-view-chart").click();
    await expect(page.getByTestId("organization-reading")).toHaveCount(0);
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

    await expect(page.getByTestId("app-nav-rail-item-organization")).not.toHaveAttribute("data-work-run", "running");
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-view", "chart");
    await expect(page).toHaveURL(/[?&]view=chart(&|$)/);
    // The sentence of what changed waits on the list for when they return there.
    await showList(page);
    await expect(page.getByTestId("organization-after-turn")).toHaveText(
      "1 claim added, 1 new where answers differ",
    );
    await expect(page.getByTestId("organization-reading")).toHaveCount(0);
    await page.getByTestId("organization-differ").click();
    await page.getByTestId("organization-pair-menu").getByRole("combobox").click();
    await expect(page.getByRole("option", { name: "On paper and Said" })).toContainText("2");
    await page.keyboard.press("Escape");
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
    await expect.poll(async () => (await harness.snapshot(page)).calls.filter((call) => call.method === "stopped").length).toBe(1);
    await expect(card).toHaveCount(0);
  });

  test("a read goes on to its end when another agent is picked meanwhile, and the sentence follows it", async ({ page }) => {
    const before = { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] };
    const harness = await openWithAgent(page, before, {}, undefined, { runtimeIds: ["claude-acp", "codex-acp"] });
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    const asked = await lastPrompt(page, harness);
    await page.getByTestId("talk-runtime").click();
    await page.getByRole("group", { name: "Codex", exact: true }).getByRole("option").first().click();
    await expect(page.getByTestId("talk-folder-busy").filter({ visible: true })).toContainText("Claude Code");
    await expect(page.getByTestId("organization-after-turn")).toHaveCount(0);
    await setOverview(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [] });
    await harness.answer(page, "Done.");
    await expect(page.getByTestId("organization-after-turn")).toHaveText(
      "0 claims added, 0 new where answers differ, 0 things no longer unknown",
    );
    expect(await prompts(page, harness), "the other agent is not asked for it again").toEqual([asked]);
  });

  for (const [name, screen, press, atWork, after] of [
    ["Measures", "measures", (page: Page) => page.getByTestId("measures-find-more").click(), '[data-testid="measures-find-more"][data-finding]', "measures-arrival"],
    ["Flow", "flow", (page: Page) => page.getByTestId("flow-find").click(), '[data-testid="flow-find"][data-finding]', "flow-arrival"],
    ["Deliverables", "deliverables", async (page: Page) => {
      await page.getByTestId("deliverables-write").first().click();
      await page.getByTestId("deliverables-write-kind").first().click();
    }, '[data-testid="deliverable-row-writing"]', null],
  ] as const) {
    test(`a request of ${name} goes on when another agent is picked meanwhile, and is followed to its end`, async ({ page }) => {
      const works = (FIXTURE_FLOW as unknown as { processes: Array<{ slug: string; title: string }> }).processes
        .filter(({ slug }) => !FIXTURE_OVERVIEW.documents.some((document) => document.slug === slug))
        .map(({ slug, title }) => ({ ...FIXTURE_OVERVIEW.documents[0]!, slug, type: "work", title, relations: [] }));
      const harness = await openWithAgent(page, { ...FIXTURE_OVERVIEW, documents: [...FIXTURE_OVERVIEW.documents, ...works] }, {}, undefined, { runtimeIds: ["claude-acp", "codex-acp"] });
      await page.locator(`a[href*="/${screen}/"]`).first().click();
      await press(page);
      await expect.poll(async () => (await prompts(page, harness)).length).toBe(1);
      const asked = await lastPrompt(page, harness);
      await page.getByTestId("talk-runtime").click();
      await page.getByRole("group", { name: "Codex", exact: true }).getByRole("option").first().click();
      await expect(page.getByTestId("talk-folder-busy").filter({ visible: true })).toContainText("Claude Code");
      await expect(page.locator(atWork)).toBeVisible();
      await harness.answer(page, "Done.");
      await expect(page.locator(atWork)).toHaveCount(0);
      if (after) await expect(page.getByTestId(after)).toBeVisible();
      expect(await prompts(page, harness), "the other agent is not asked for it again").toEqual([asked]);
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

    // The problem outlives the repair: it stays among the records set aside, and no second repair is sent.
    await harness.answer(page, "I could not find those words.");
    await expect(page.getByTestId("organization-after-turn")).toHaveText(
      "0 claims added, 0 new where answers differ, 0 things no longer unknown",
    );
    await page.getByTestId("organization-set-aside").click();
    await expect(page.getByTestId("organization-repair")).toBeEnabled();
    await expect(page.getByTestId("organization-row").first()).toContainText("Its quote is not in its source word for word");
    expect(await prompts(page, harness)).toHaveLength(2);

    await page.getByTestId("organization-repair").click();
    await expect.poll(async () => (await prompts(page, harness)).length, { timeout: 30_000 }).toBe(3);
    expect(await lastPrompt(page, harness)).toContain("organization/roles/claims-team-lead claim 1 | the quote is not in its source");
  });

  test("a write that Atlas held back in the read-the-sources turn is said with its reason, and asks nothing", async ({ page }) => {
    const harness = await openWithAgent(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] });
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    await harness.tool(page, { toolCallId: "held", title: `Write ${ROLE_PATH}`, kind: "edit", status: "pending", rawInput: { file_path: ROLE_PATH } });
    const { now } = harness.agents;
    now.tell({ kind: "step-judged", id: now.step("held"), heldBack: { kind: "persons-words", file: ROLE_PATH, words: "ruling" }, notes: [] });
    now.became("held", "refused");
    await expect(page.locator('[data-talk-entry="notice"]')).toContainText(`${ROLE_PATH}. Only a person rules an answer out or takes that back.`);
    await expect(page.getByTestId("talk-permission-card")).toHaveCount(0);
  });

  test("the Conversation button on another screen opens the screen whose turn runs", async ({ page }) => {
    const harness = await openWithAgent(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP] });
    await page.getByTestId("organization-read-sources").click();
    await expect.poll(() => lastPrompt(page, harness), { timeout: 30_000 }).toContain(STANDUP);
    await page.getByTestId("app-nav-rail-item-deliverables").click();
    await expect(page).toHaveURL(/\/en\/deliverables\//);
    await page.getByTestId("moru").click();
    await expect(page).toHaveURL(/\/en\/organization\//);
    await expect(page.getByTestId("organization-agent-dock-frame")).toHaveAttribute("data-dock-state", "open");
  });

  test("a turn from the Wiki's dock in an organization folder is handed no concept tools", async ({ page }) => {
    const harness = await openWithAgent(page, FIXTURE_OVERVIEW);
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
    await page.getByTestId("moru").click();
    await expect(page.getByTestId("agent-talk-panel")).toHaveAttribute("data-talk-status", "ready");
    await page.getByTestId("agent-talk-panel").getByRole("textbox").fill("Tidy the claims lead's page.");
    await page.getByTestId("talk-send").click();
    await expect.poll(() => atlasServers(harness)).toEqual(["nobody"]);
  });
});
