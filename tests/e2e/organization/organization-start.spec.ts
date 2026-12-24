import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { chooseDesktopFolder, DESKTOP_VAULT_ROOT, installDesktopRailRuntime, listDesktopFiles, mountDesktopVault, readDesktopFile, storefrontFiles } from "../desktop-rail-arrival-harness";
import { FIXTURE_FLOW, FIXTURE_MAP_GRAPH, FIXTURE_MEASURES, FIXTURE_OVERVIEW, stubOrganizationBridge } from "./organization-bridge";

/**
 * An organization folder nobody has read yet, with no agent on the computer: every screen offers who
 * reads and the way to write by hand, a source opens inside the app, and a folder switched to that
 * lacks the screen says so.
 */
const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");
const NOTHING_READ = {
  ...FIXTURE_OVERVIEW,
  documents: [], accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], sourcesUnread: [], problems: [], documentsRead: 0,
};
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
  await expect(page.getByTestId("organization-open-sources")).toHaveText(/^Show sources in /);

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

test("a switch to a folder whose menu lacks Automations or the Wiki opens its map and says so", async ({ page }) => {
  const codebaseRoot = "/Users/probe/storefront";
  await installDesktopRailRuntime(page, {}, undefined, {
    replaceFixture: true,
    folders: { [DESKTOP_VAULT_ROOT]: { "organization/_template.md": TEMPLATE, [`${LEAD}.md`]: LEAD_TEXT }, [codebaseRoot]: storefrontFiles() },
    vaultPick: DESKTOP_VAULT_ROOT,
  });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
  await mountDesktopVault(page, "en");
  const openFolder = async (root: string) => {
    await chooseDesktopFolder(page, root);
    await page.getByTestId("vault-switch-chip").first().click();
    await page.getByTestId("vault-switch-pick-other").click();
  };
  await page.getByTestId("app-nav-rail-item-automations").click();
  await page.waitForURL(/\/en\/automations\//);
  await openFolder(codebaseRoot);
  await expect(page).toHaveURL(/\/en\/topology\/?/u, { timeout: 30_000 });
  await expect(page.locator(toast).filter({ hasText: "storefront has no Automations in its menu, so this opened its map." })).toBeVisible();

  await page.getByTestId("app-nav-rail-item-library").click();
  await page.waitForURL(/\/en\/library\//);
  await openFolder(DESKTOP_VAULT_ROOT);
  await expect(page).toHaveURL(/\/en\/organization-map\/$/, { timeout: 30_000 });
  await expect(page.locator(toast).filter({ hasText: "has no Wiki in its menu, so this opened its map." })).toBeVisible();
});

test("a folder of notes used as an organization folder brings them along as sources, and Undo takes only the copies back", async ({ page }) => {
  const notes = { "2026-11-09-kickoff.md": "# Kickoff\n", "notes/standup.md": "# Standup\n" };
  await installDesktopRailRuntime(page, notes, undefined, { replaceFixture: true, writable: true });
  await stubOrganizationBridge(page, NOTHING_READ, { unreadFromFolder: true });
  await mountDesktopVault(page, "en");
  const before = (await listDesktopFiles(page))!.toSorted();
  await page.getByRole("button", { name: "Use as an organization folder" }).click();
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
