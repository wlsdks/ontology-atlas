import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { chooseDesktopFolder, DESKTOP_VAULT_ROOT, emitNativeEvent, installDesktopRailRuntime, listDesktopFiles, mountDesktopVault, readDesktopFile, storefrontFiles } from "../desktop-rail-arrival-harness";
import type { LibraryWorkHarness } from "../library-work-harness";
import { bridgeState, FIXTURE_FLOW, FIXTURE_MAP_GRAPH, FIXTURE_MEASURES, FIXTURE_OVERVIEW, setOverview, stubOrganizationBridge, type OrganizationBridgeWindow } from "./organization-bridge";
import { AGENT_RUNTIME, fakeJobs, nothingRead, openStartWithAgent } from "./organization-screen-harness";

/**
 * An organization folder nobody has read yet, with no agent on the computer: every screen offers who
 * reads and the way to write by hand, a source opens inside the app, and a folder switched to that
 * lacks the screen says so.
 */
const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");
const NOTHING_READ = nothingRead();
const NO_FLOW = { ...FIXTURE_FLOW, processes: [], withoutSteps: [] };
const NO_GOALS = { ...FIXTURE_MEASURES, goals: [], goalsWithout: [] };
const LEAD = "organization/roles/claims-team-lead";
const LEAD_TEXT = "---\ntype: role\ntitle: Claims team lead\nsummary: Claims team lead\nclaims:\n  - says: held_by\n    value: Kim\n    basis: seen\n    when: 2026-11-12\n    source: sources/a.md\n    quote: \"Kim leads\"\n---\n\n## Summary\n";
const toast = "[data-sonner-toast]";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("without an agent every empty screen offers one and the way by hand, and Back returns to the screen", async ({ page }) => {
  await installDesktopRailRuntime(page, { "organization/_template.md": TEMPLATE, "sources/standup.md": "# Standup\n\nThe ledger request is still open.\n" }, undefined, { replaceFixture: true, writable: true });
  await stubOrganizationBridge(page, NOTHING_READ, { unreadFromFolder: true, mapGraph: { nodes: [], links: [] }, flow: NO_FLOW, measures: NO_GOALS });
  await mountDesktopVault(page, "en");
  await page.waitForURL(/\/en\/teach\/$/);
  await page.getByTestId("app-nav-rail-item-organization").click();
  await page.waitForURL(/\/en\/organization\/$/);

  await expect(page.getByTestId("organization-agent-setup")).toHaveText("Connect an agent");
  await expect(page.getByTestId("organization-add-by-hand")).toBeVisible();
  await expect(page.getByTestId("organization-start-says")).toHaveText("No AI is connected to read them yet. Your sources stay here.");

  await test.step("a source just added opens inside the app, from its toast and from the list", async () => {
    await page.getByTestId("organization-add-sources").click();
    await page.getByTestId("organization-note-text").fill("Refunds above 500 go to finance.");
    await page.getByTestId("organization-note-save").click();
    await page.locator(toast).getByRole("button", { name: "Open", exact: true }).click();
    const source = page.getByTestId("organization-source-quote");
    await expect(source).toContainText("Refunds above 500 go to finance.");
    await page.keyboard.press("Escape");
    await expect(source).toHaveCount(0);
    await page.locator('[data-testid="organization-waiting-source"][data-source="sources/standup.md"]').click();
    await expect(source).toContainText("The ledger request is still open.");
    await page.keyboard.press("Escape");
    await expect(source).toHaveCount(0);
  });

  await test.step("Today asks for a commitment: Escape leaves the form on the map, and Back returns to Today", async () => {
    // No tile until a typed document exists; the key still opens it.
    await expect(page.getByTestId("app-nav-rail-item-today")).toHaveCount(0);
    await page.keyboard.press("g");
    await page.keyboard.press("t");
    await expect(page.getByTestId("today-agent-setup")).toBeVisible();
    await page.getByTestId("today-add-by-hand").click();
    await page.waitForURL(/\/en\/organization-map\/$/);
    const form = page.getByTestId("organization-map-add-node");
    await expect(form.locator('[data-testid="organization-map-add-node-type"][data-type="commitment"]')).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("organization-map-add-node-title")).toBeFocused();
    await expect(page.getByTestId("organization-map-add-node-kind")).toHaveText("Something one side asked of or promised the other, and by when.");
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/organization-map\/$/);
    await page.goBack();
    await expect(page.getByTestId("today-nothing-read")).toBeVisible();
    // Forward is not a second press: the map opens without the form.
    await page.goForward();
    await expect(page.getByTestId("organization-map-empty")).toBeVisible();
    await expect(form).toHaveCount(0);
  });

  await test.step("Flow asks for work, Measures for a goal, and Deliverables for a unit", async () => {
    for (const [screen, key, kind] of [["flow", "f", "work"], ["measures", "e", "goal"], ["deliverables", "v", "unit"]] as const) {
      await page.keyboard.press("g");
      await page.keyboard.press(key);
      await expect(page.getByTestId(`${screen}-agent-setup`)).toBeVisible();
      await page.getByTestId(`${screen}-add-by-hand`).click();
      await expect(page.locator(`[data-testid="organization-map-add-node-type"][data-type="${kind}"]`)).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("Escape");
    }
  });
});

test("Today leads with unread sources, and a description written in the panel changes the summary line alone, and Undo puts the file back", async ({ page }) => {
  await installDesktopRailRuntime(page, { "organization/_template.md": TEMPLATE, [`${LEAD}.md`]: LEAD_TEXT }, undefined, { replaceFixture: true, writable: true });
  const overview = { ...FIXTURE_OVERVIEW, documents: FIXTURE_OVERVIEW.documents.map((document) => (document.slug === LEAD ? { ...document, summary: document.title } : document)) };
  await stubOrganizationBridge(page, overview, { mapGraph: FIXTURE_MAP_GRAPH });
  await mountDesktopVault(page, "en");
  await page.waitForURL(/\/en\/today\/$/);
  await test.step("Today leads with what nobody has read, and each opens in place", async () => {
    const unread = page.getByTestId("today-unread");
    await expect(unread.getByRole("heading")).toHaveText("1 source is waiting to be read");
    await expect(unread.getByTestId("organization-waiting-source")).toHaveCount(1);
    const headline = (await unread.boundingBox())!.y;
    expect(headline).toBeLessThan((await page.getByRole("heading", { name: /To check first/ }).boundingBox())!.y);
  });
  await page.getByTestId("app-nav-rail-item-organizationMap").click();
  await expect(page.getByTestId("organization-map-page")).toHaveAttribute("data-organization-map-state", "ready");
  await page.keyboard.press("/");
  await page.keyboard.type("Claims team lead");
  await page.keyboard.press("Enter");
  const description = page.getByTestId("organization-map-panel-description");
  await expect(description).toHaveText("Say what this is in a sentence or two");
  // One Escape puts the field away and leaves the panel.
  await description.click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("organization-map-panel")).toBeVisible();
  await description.click();
  await page.keyboard.type("Approves refunds up to 500.");
  await page.keyboard.press("Enter");
  const saved = page.locator(toast).filter({ hasText: "Description saved" });
  await expect(saved).toBeVisible();
  const written = (await readDesktopFile(page, `${LEAD}.md`))!;
  expect(written.split("\n").filter((line) => !LEAD_TEXT.split("\n").includes(line))).toEqual([expect.stringMatching(/^summary: "?Approves refunds up to 500\."?$/)]);
  await saved.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => readDesktopFile(page, `${LEAD}.md`)).toBe(LEAD_TEXT);
});

test("a folder change keeps a screen the new rail draws, and else opens that folder's first screen and names it", async ({ page }) => {
  test.setTimeout(120_000);
  const [code, fresh, typed] = ["/Users/probe/storefront", "/Users/probe/new-shop", DESKTOP_VAULT_ROOT];
  await installDesktopRailRuntime(page, {}, undefined, {
    replaceFixture: true,
    folders: { [code]: { ...storefrontFiles(), "wiki/refund-limit.md": "---\ntitle: Refund limit\n---\n\n# Refund limit\n\nRefunds stop at 500.\n" }, [fresh]: { "organization/_template.md": TEMPLATE }, [typed]: { "organization/_template.md": TEMPLATE, [`${LEAD}.md`]: LEAD_TEXT } },
    vaultPick: code,
  });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
  await mountDesktopVault(page, "en");
  const notices = page.locator(toast).filter({ hasText: "does not have the screen you were on" });
  const openFolder = async (root: string) => {
    await chooseDesktopFolder(page, root);
    // Git names the open folder by its tab and opens another from the press beside it; every other screen by the chip.
    const isOnGit = new URL(page.url()).pathname.includes("/git/");
    await page.getByTestId(isOnGit ? "project-tab-add" : "vault-switch-chip").first().click();
    await page.getByTestId(isOnGit ? "project-tab-pick" : "vault-switch-pick-other").click();
    const name = root.split("/").at(-1)!;
    const chip = page.getByTestId("vault-switch-chip").filter({ hasText: name });
    const tab = page.locator('[data-testid="project-tab"][aria-selected="true"]:not([aria-busy])').filter({ hasText: name });
    await expect(chip.or(tab).first()).toBeVisible({ timeout: 30_000 });
  };
  const key = { automations: "u", library: "l", topology: "m", today: "t", "organization-map": "n", git: "g" } as const;
  const landing = { teach: "Teach the AI", today: "Today", topology: "Map" } as const;
  const steps: [from: string, screen: keyof typeof key, to: string, opens: keyof typeof landing | null][] = [
    [code, "automations", fresh, "teach"], [code, "library", fresh, "teach"], [code, "topology", fresh, "teach"],
    [typed, "today", fresh, "teach"], [typed, "organization-map", fresh, "teach"], [typed, "automations", fresh, "teach"],
    [code, "library", typed, "today"], [code, "topology", typed, "today"], [code, "automations", typed, null],
    [typed, "today", code, "topology"], [typed, "organization-map", code, "topology"], [typed, "automations", code, "topology"],
    [code, "git", fresh, null],
  ];
  let open = code;
  for (const [from, screen, to, opens] of steps) {
    await test.step(`${screen} of ${from} into ${to}`, async () => {
      if (open !== from) await openFolder(from);
      await page.waitForTimeout(250); // measurement window: the arrival settles before the key, as a person's would
      await page.keyboard.press("Escape");
      await page.keyboard.press("g");
      await page.keyboard.press(key[screen]);
      await expect(page).toHaveURL(new RegExp(`/en/${screen}/`));
      if (screen === "library") {
        // The switch closes the open page, which rewrites the address of the same visit.
        await page.getByRole("button", { name: "Refund limit" }).first().click();
        await expect(page).toHaveURL(/refund-limit/);
      }
      await page.evaluate(() => { document.querySelectorAll("[data-sonner-toast] [data-close-button]").forEach((button) => (button as HTMLElement).click()); });
      await openFolder(to);
      open = to;
      if (opens === null) {
        await expect(page).toHaveURL(new RegExp(`/en/${screen}/`));
        return;
      }
      await expect(page).toHaveURL(new RegExp(`/en/${opens}/`), { timeout: 30_000 });
      await expect(notices.filter({ hasText: `${to.split("/").at(-1)} does not have the screen you were on, so this opened ${landing[opens]}.` }).first()).toBeVisible();
      await expect(page.locator('[data-testid^="app-nav-rail-item-"][aria-current="page"]')).toHaveCount(1);
    });
  }
});

test("a folder of notes used as an organization folder brings them along as sources, and Undo takes only the copies back", async ({ page }) => {
  const notes = { "2026-11-09-kickoff.md": "# Kickoff\n", "notes/standup.md": "# Standup\n" };
  await installDesktopRailRuntime(page, notes, undefined, { replaceFixture: true, writable: true });
  await stubOrganizationBridge(page, NOTHING_READ, { unreadFromFolder: true });
  await mountDesktopVault(page, "en");
  const before = (await listDesktopFiles(page))!.toSorted();
  await page.getByRole("button", { name: "Use as an FDE folder" }).click();
  await page.waitForURL(/\/en\/teach\/$/);
  const said = page.locator(toast).filter({ hasText: "2 documents were copied into sources; the originals are untouched." });
  await expect(said).toBeVisible();
  await page.getByTestId("app-nav-rail-item-organization").click();
  await expect(page.getByTestId("organization-waiting-source")).toHaveCount(2);
  expect(await listDesktopFiles(page)).toEqual(expect.arrayContaining([...before, "sources/2026-11-09-kickoff.md", "sources/notes/standup.md", "organization/_template.md"]));
  await said.getByRole("button", { name: "Undo" }).click();
  await page.waitForURL(/\/en\/topology\/?/u);
  await expect.poll(async () => (await listDesktopFiles(page))!.toSorted()).toEqual(before);
});

test("a job taught here opens from the start body over the one left open, and the first file keeps the focus on the next press", async ({ page }) => {
  await installDesktopRailRuntime(page, { "organization/_template.md": TEMPLATE }, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true, writable: true });
  await stubOrganizationBridge(page, NOTHING_READ, { unreadFromFolder: true });
  await fakeJobs(page, ["Refunds", "Bookings", "Quotes", "Rota", "Stock", "Weekly note"]);
  await mountDesktopVault(page, "en");
  await page.waitForURL(/\/en\/teach\/$/);
  const openJob = page.getByRole("tab", { selected: true });
  await expect(openJob).toHaveText("Bookings");
  await page.getByTestId("app-nav-rail-item-organization").click();

  const body = page.getByTestId("organization-empty");
  const rows = page.getByTestId("organization-start-job");
  await expect(rows).toHaveText(["Bookings", "Quotes", "Refunds", "Rota", "Stock"]);
  await expect(page.getByTestId("organization-start-all-jobs")).toHaveText("Show all (6)");
  await rows.nth(2).click();
  await page.waitForURL(/\/en\/teach\/$/);
  await expect(openJob).toHaveText("Refunds");
  await page.goBack();
  await expect(body).toBeVisible();
  // Forward is not a second press: another job may stand open by then.
  await page.goForward();
  await expect(openJob).toHaveText("Refunds");
  await page.goBack();

  await test.step("a file held over the window is answered in the cell, and the first note hands the focus on", async () => {
    const says = page.getByTestId("organization-start-says");
    await expect(says).toHaveText("They are only copied into this folder. The AI reads them when you press for it afterwards.");
    await emitNativeEvent(page, "source-drop", { phase: "over" });
    await expect(says).toHaveText("Drop to copy into this folder.");
    await emitNativeEvent(page, "source-drop", { phase: "leave" });
    await expect(says).toContainText("only copied");
    const cell = (await page.getByTestId("organization-start-cell").boundingBox())!;
    await page.getByTestId("organization-add-sources-stage").focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("organization-note-text").fill("Refunds above 500 go to finance.");
    await page.getByTestId("organization-note-save").click();
    await expect(page.getByTestId("organization-waiting-source")).toHaveCount(1);
    await expect(page.getByTestId("organization-read-sources")).toBeFocused();
    expect((await page.getByTestId("organization-start-cell").boundingBox())!.height).toBe(cell.height);
    await expect(says).toHaveText("Claude Code reads them. What it reads is sent to its AI service, and Atlas keeps no record of that transfer.");
  });
});

test.describe("a reading that began without a document", () => {
  const [FIRST, SECOND] = ["sources/2026-11-25-standup.md", "sources/2026-11-26-\u1112\u116c\u110b\u1174.md"] as const;
  const cancels = async (page: Page, harness: LibraryWorkHarness) => (await harness.snapshot(page)).calls.filter(({ method }) => method === "stopped").length;
  const isAsked = (page: Page, harness: LibraryWorkHarness) => expect.poll(async () => (await harness.snapshot(page)).calls.filter(({ method }) => method === "asked").length, { timeout: 30_000 }).toBe(1);
  const readOf = (path: string) => ({ toolCallId: `read-${path}`, title: `Read ${path}`, kind: "read", status: "completed" as const, rawInput: { file_path: path } });
  const states = (page: Page) => page.getByTestId("organization-waiting-source").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-source-state")));

  test("marks what was read, keeps the body while a file is added after the first document, and opens the list at its end", async ({ page }) => {
    const harness = await openStartWithAgent(page, nothingRead([FIRST, SECOND]));
    const says = page.getByTestId("organization-start-says");
    const screen = page.getByTestId("organization");
    await page.getByTestId("organization-read-sources").dblclick();
    await isAsked(page, harness);
    // The second press of a double press is not a Stop.
    expect(await cancels(page, harness)).toBe(0);
    await expect(page.getByTestId("organization-stop")).toBeFocused();
    await expect(says).toHaveText("Reading 2 sources");
    await harness.tool(page, readOf(SECOND));
    await expect(says).toHaveText("Claude Code has read 1 of 2 sources.");
    expect(await states(page)).toEqual(["waits", "read"]);

    // The agent's first document is in the folder by now, and a note added reads the folder again.
    const note = "sources/notes/2026-12-25.md";
    await setOverview(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [FIRST, note] });
    await page.getByTestId("organization-add-sources").click();
    await page.getByTestId("organization-note-text").fill("Refunds above 500 go to finance.");
    await page.getByTestId("organization-note-save").click();
    await expect(says).toHaveText("Claude Code has read 1 of 2 sources. 1 more waits and can be read after this.");
    expect(await states(page)).toEqual(["waits", "read", "next"]);
    await expect(screen).toHaveAttribute("data-organization-state", "sources");
    await harness.answer(page, "Done.");
    await expect(screen).toHaveAttribute("data-organization-state", "rows");
    await expect(page.getByTestId("organization-empty")).toHaveCount(0);
  });

  test("left and opened again it still says so, and the list comes at its end without a press", async ({ page }) => {
    const harness = await openStartWithAgent(page, nothingRead([FIRST, SECOND]));
    await page.getByTestId("organization-read-sources").click();
    await isAsked(page, harness);
    await harness.tool(page, readOf(FIRST));
    await page.getByTestId("app-nav-rail-item-teach").click();
    await expect(page.getByTestId("organization")).toHaveCount(0);
    await page.getByTestId("app-nav-rail-item-organization").click();
    await expect(page.getByTestId("organization-start-says")).toHaveText("Reading your sources");
    await expect(page.getByTestId("organization-stop")).toBeEnabled();
    expect(await states(page)).toEqual(["waits", "waits"]);
    await setOverview(page, { ...FIXTURE_OVERVIEW, sourcesUnread: [SECOND] });
    // The log takes a moment to write, and the folder is read only once it is written.
    const begun = await page.evaluate(() => {
      type Shell = OrganizationBridgeWindow & { __TAURI_INTERNALS__: { invoke(command: string, ...rest: unknown[]): Promise<unknown> } };
      const { __TAURI_INTERNALS__: internals, __organization: state } = window as unknown as Shell;
      const below = internals.invoke.bind(internals);
      internals.invoke = async (command, ...rest) => {
        const answer = await below(command, ...rest);
        if (command !== "organization_log_read") return answer;
        await new Promise((resolve) => setTimeout(resolve, 200));
        state.commands.push("log written");
        return answer;
      };
      return state.commands.length;
    });
    await harness.answer(page, "Done.");
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows");
    const { commands, logged } = await bridgeState(page);
    expect(logged).toMatchObject([{ sources: [FIRST] }]);
    expect(commands.slice(begun).filter((command) => command === "log written" || command === "organization_overview").slice(0, 2)).toEqual(["log written", "organization_overview"]);
  });

  test("Stop with nothing written leaves the files to be read again, and the focus on the press that reads", async ({ page }) => {
    const harness = await openStartWithAgent(page, nothingRead([FIRST, SECOND]));
    await page.getByTestId("organization-read-sources").click();
    await isAsked(page, harness);
    await harness.tool(page, readOf(FIRST));
    await expect.poll(() => states(page)).toEqual(["read", "waits"]);
    // The press is deaf for its first 600 ms.
    await expect.poll(async () => {
      await page.getByTestId("organization-stop").press("Enter");
      return cancels(page, harness);
    }).toBe(1);
    await expect(page.getByTestId("organization-read-sources")).toBeFocused();
    await expect(page.getByTestId("organization-unread-count")).toHaveText("2");
    expect((await bridgeState(page)).logged).toEqual([]);
  });
});
