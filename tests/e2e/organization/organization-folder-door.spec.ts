import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { ON_A_MAC } from "../browsers-of-each-system";
import { chooseDesktopFolder, DESKTOP_VAULT_ROOT, dropOnApp, installDesktopRailRuntime, listDesktopFiles, mountDesktopVault, storefrontFiles, writeDesktopFile } from "../desktop-rail-arrival-harness";
import { bridgeState, FIXTURE_OVERVIEW, setOverview, stubOrganizationBridge, FIXTURE_FLOW } from "./organization-bridge";
import { AGENT_RUNTIME, openOrganization } from "./organization-screen-harness";

// This computer stands on the rail on a Mac alone.
test.use({ userAgent: ON_A_MAC });

const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");

const ROLE = `---
type: role
title: Claims team lead
summary: The seat that approves refunds up to 500.
claims:
  - says: held_by
    value: Kim
    basis: said
    by: organization/roles/claims-team-lead
    when: 2026-11-12
    source: sources/2026-11-12-claims-lead.md
    quote: "I have led claims since spring"
---
## Summary

## Open questions

## My reading
`;

const ORGANIZATION_FOLDER = {
  "organization/_template.md": TEMPLATE,
  "organization/roles/claims-team-lead.md": ROLE,
  "sources/2026-11-12-claims-lead.md": "# Claims lead\n\nI have led claims since spring.\n",
};

/** What the crate answers for a folder that holds only the template, before any source arrives. */
const NOTHING_READ = {
  ...FIXTURE_OVERVIEW,
  documents: [], accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], sourcesUnread: [], problems: [], documentsRead: 0,
};

async function railOrder(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid="app-nav-rail"] [data-testid^="app-nav-rail-item-"]')
    .evaluateAll((items) => items.map((item) => item.getAttribute("data-testid")!.replace("app-nav-rail-item-", "")));
}

test.describe("organization folder door", () => {
  test("the FDE starter makes an organization folder in a chosen empty folder and lands on Teach the AI, whose rail grows with the first typed document", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const emptyRoot = "/Users/probe/claims-engagement";
    await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: { [emptyRoot]: {} }, vaultPick: emptyRoot });
    await stubOrganizationBridge(page, NOTHING_READ, { unreadFromFolder: true });
    await page.goto("/en/?guides=off");

    await page.getByTestId("first-run-organization").click();
    const steps = page.getByTestId("new-folder-steps");
    await expect(steps).toHaveAttribute("data-step", "where");
    await expect(steps.getByRole("heading", { level: 1 })).toHaveText("New FDE folder");
    // An FDE folder has one shape, so only where it goes is asked.
    await expect(page.getByTestId("first-run-shape-map")).toHaveCount(0);
    expect(await listDesktopFiles(page, emptyRoot)).toEqual([]);

    // The stage says what Create writes before anything is written.
    await expect(page.locator('[data-testid="door-scene"] [data-scene-row="organization/_template.md"]').last()).toHaveAttribute("data-written", "true");
    await page.getByTestId("first-run-create").click();
    expect(await listDesktopFiles(page, emptyRoot)).toEqual([]);
    await page.getByTestId("new-folder-create").click();
    await page.waitForURL(/\/en\/teach\/$/, { timeout: 30_000 });
    await expect(page.getByTestId("app-nav-rail-item-teach")).toHaveAttribute("data-active", "true");
    expect(await railOrder(page)).toEqual(["teach", "organization", "git", "agents", "thisComputer"]);
    expect(await listDesktopFiles(page, emptyRoot)).toContain("organization/_template.md");
  });

  test("the switcher's New opens the same steps in one dialog, which closes before the folder opens", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const emptyRoot = "/Users/probe/claims-engagement";
    await installDesktopRailRuntime(page, {}, undefined, { folders: { [emptyRoot]: {} } });
    await stubOrganizationBridge(page, NOTHING_READ, { unreadFromFolder: true });
    await mountDesktopVault(page, "en");
    expect(await railOrder(page)).not.toContain("today");

    const chip = page.getByTestId("vault-switch-chip");
    await chip.click();
    const popover = page.getByTestId("vault-switch-popover");
    // New and Open come before the recent folders, in the File-menu order.
    await expect(popover.getByTestId("vault-switch-new")).toHaveText("New…");
    await expect(popover.getByTestId("vault-switch-pick-other")).toHaveText("Open…");
    await popover.getByTestId("vault-switch-new").click();
    const dialog = page.getByTestId("new-folder-dialog");
    await expect(dialog).toBeVisible();
    await expect(popover).toBeHidden();
    // Escape closes it, writes nothing and gives focus back to the chip.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(chip).toBeFocused();

    await chip.click();
    await page.getByTestId("vault-switch-new").click();
    await dialog.getByTestId("first-run-organization").click();
    await chooseDesktopFolder(page, emptyRoot);
    await dialog.getByTestId("first-run-create").click();
    await dialog.getByTestId("new-folder-create").click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => railOrder(page), { timeout: 30_000 }).toEqual(["teach", "organization", "git", "agents", "thisComputer"]);
    await expect(page).toHaveURL(/\/en\/teach\/$/);
    // The person asked for this folder, so nothing tells them which screen it lacks.
    await expect(page.getByTestId("app-nav-rail-item-teach")).toHaveAttribute("data-active", "true");
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "does not have the screen you were on" })).toHaveCount(0);
    expect(await listDesktopFiles(page, emptyRoot)).toContain("organization/_template.md");
  });

  test("an empty organization folder takes files on its own stage, offers to read them in place, and takes a drop on any view", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const picked = "/Users/probe/Documents/2026-11-30-kickoff.md";
    await installDesktopRailRuntime(page, { "organization/_template.md": TEMPLATE }, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, {
      replaceFixture: true,
      writable: true,
      externalFiles: { [picked]: "# Kickoff\n\nThe claims lead approves refunds up to 500.\n" },
      sourcePick: { files: [picked] },
    });
    await stubOrganizationBridge(page, NOTHING_READ, { unreadFromFolder: true });
    await mountDesktopVault(page, "en");
    await page.waitForURL(/\/en\/teach\/$/);
    await page.getByTestId("app-nav-rail-item-organization").click();
    await page.waitForURL(/\/en\/organization\/$/);
    const screen = page.getByTestId("organization");
    await expect(screen).toHaveAttribute("data-organization-state", "empty", { timeout: 30_000 });
    // The stage's one action opens Add sources, where files go in with the Wiki's own words.
    await page.getByTestId("organization-add-sources-stage").click();
    const dialog = page.getByTestId("organization-add-sources-dialog");
    // The dialog shows the folder's own sources folder in the file manager, and the page stays.
    await dialog.getByTestId("organization-add-open-sources").click();
    await expect.poll(async () => (await bridgeState(page)).commands).toContain("reveal_sources_folder");
    await expect(dialog.getByTestId("organization-copy-note")).toHaveText("Files outside the sources folder are copied in. The original files are not moved or deleted.");
    await dialog.getByTestId("organization-add-files").click();
    const added = page.locator("[data-sonner-toast]").filter({ hasText: "1 source added" });
    await expect(added).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // The notice takes it back, and the same file goes in again.
    await added.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Took back 1 added source" })).toBeVisible();
    await expect(screen).toHaveAttribute("data-organization-state", "empty");
    expect(await listDesktopFiles(page)).not.toContain("sources/2026-11-30-kickoff.md");
    await expect(added).toHaveCount(0);
    await page.getByTestId("organization-add-sources-stage").click();
    await dialog.getByTestId("organization-add-files").click();
    await expect(added).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(screen).toHaveAttribute("data-organization-state", "sources");
    // With no document yet the way to add more stands under the name of the sources.
    await expect(page.getByTestId("organization-add-sources")).toBeVisible();
    await expect(page).toHaveURL(/\/en\/organization\/$/);
    await expect(page.getByTestId("organization-unread-count")).toHaveText("1");
    await expect(page.getByTestId("organization-read-sources")).toBeEnabled();
    expect(await listDesktopFiles(page)).toContain("sources/2026-11-30-kickoff.md");

    // Once documents are written, a drop anywhere copies in with the Wiki's feedback: here on the List.
    await setOverview(page, FIXTURE_OVERVIEW);
    await writeDesktopFile(page, "organization/roles/claims-team-lead.md", ROLE);
    await expect(screen).toHaveAttribute("data-organization-state", "rows", { timeout: 30_000 });
    // The first typed document brings the other tiles at once, and the page stays.
    await expect.poll(() => railOrder(page)).toEqual(["teach", "today", "organizationMap", "flow", "organization", "measures", "deliverables", "git", "agents", "thisComputer"]);
    await page.getByTestId("organization-view-list").click();
    await expect(screen).toHaveAttribute("data-organization-view", "list");
    await dropOnApp(page, {
      files: [{ name: "2026-12-01-review.md", body: "# Review\n\nRefunds over 500 go to finance.\n" }],
      folder: { name: "notes", files: { "signing.pem": "not a document" } },
    });
    // The first file's notice may still be up behind this one.
    await expect(page.locator('[data-sonner-toast][data-front="true"]')).toContainText("1 source added");
    await expect(page.getByTestId("library-copy-skipped")).toHaveAttribute("data-skipped-count", "1");
    await expect(screen).toHaveAttribute("data-organization-view", "list");
    expect(await listDesktopFiles(page)).toContain("sources/2026-12-01-review.md");
    await expect(page.getByTestId("organization-unread-count")).toHaveText("2");

    // Its automations do not run yet: the key opens what was made, and the rail still offers none.
    await page.keyboard.press("g");
    await page.keyboard.press("u");
    await expect(page).toHaveURL(/\/en\/automations\/$/);
    await expect(page.getByTestId("app-nav-rail-item-automations")).toHaveCount(0);
  });

  test("switching to a codebase folder on Organization moves to its map, and reads and sends nothing", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const codebaseRoot = "/Users/probe/storefront";
    await installDesktopRailRuntime(page, {}, undefined, {
      replaceFixture: true,
      folders: { [DESKTOP_VAULT_ROOT]: ORGANIZATION_FOLDER, [codebaseRoot]: { ...storefrontFiles(), "sources/2026-11-30-notes.md": "# Notes\n\nThe ledger request is still open.\n" } },
      vaultPick: DESKTOP_VAULT_ROOT,
    });
    await stubOrganizationBridge(page, { ...FIXTURE_OVERVIEW, sourcesUnread: ["sources/2026-11-30-notes.md"] });
    await mountDesktopVault(page, "en");
    await page.waitForURL(/\/en\/today\/$/);
    await page.getByTestId("app-nav-rail-item-organization").click();
    await page.waitForURL(/\/en\/organization\/$/);
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows");

    await chooseDesktopFolder(page, codebaseRoot);
    await page.getByTestId("vault-switch-chip").click();
    await page.getByTestId("vault-switch-pick-other").click();
    await expect(page).toHaveURL(/\/en\/topology\/?/u, { timeout: 30_000 });
    await expect(page.getByTestId("organization")).toHaveCount(0);
    await expect(page.getByTestId("organization-read-sources")).toHaveCount(0);
    expect((await bridgeState(page)).overviewReads.filter((root) => root === codebaseRoot)).toEqual([]);
  });
});

test.describe("organization flow", () => {
  const [CLAIMS] = FIXTURE_FLOW.processes;

  /** The fixture folder's overview with the flow folder's work beside its documents, so a work can be asked about. */
  const OVERVIEW = {
    ...FIXTURE_OVERVIEW,
    documents: [
      ...FIXTURE_OVERVIEW.documents,
      ...[...FIXTURE_FLOW.processes, ...FIXTURE_FLOW.withoutSteps].map((work) => ({ slug: work.slug, type: "work", title: work.title, summary: work.title, relations: [], openQuestions: [], hasReading: false })),
    ],
  };

  test.describe("organization flow", () => {
    test("at the smallest window, the key stands under the drawing and beside an open step's panel, covering neither", async ({ page }) => {
      await page.setViewportSize({ width: 1040, height: 720 });
      await openOrganization(page, OVERVIEW);
      await page.getByTestId("app-nav-rail-item-flow").click();
      await expect(page.getByTestId("flow")).toHaveAttribute("data-flow-state", "ready", { timeout: 30_000 });
      const key = page.getByTestId("flow-key");
      const pane = page.getByTestId("flow-pane");
      const gapUnderDrawing = async () => {
        const [keyBox, paneBox] = [await key.boundingBox(), await pane.boundingBox()];
        return keyBox!.y - (paneBox!.y + paneBox!.height);
      };
      expect(await gapUnderDrawing()).toBeGreaterThanOrEqual(0);

      await page.getByTestId("flow-step").nth(1).click();
      const panel = page.getByTestId("flow-panel");
      await expect(panel).toBeVisible();
      expect(await gapUnderDrawing()).toBeGreaterThanOrEqual(0);
      const names = await key.locator("li").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().right));
      const panelLeft = await panel.evaluate((element) => element.getBoundingClientRect().left);
      expect(Math.max(...names)).toBeLessThanOrEqual(panelLeft);
    });

    test("an organization folder's rail reaches Flow, which draws the process with two steps hollow, holds the seen account in front, and opens a step from the keyboard", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openOrganization(page, OVERVIEW);
      await page.getByTestId("app-nav-rail-item-flow").click();
      await page.waitForURL(/\/en\/flow\/$/);
      const screen = page.getByTestId("flow");
      await expect(screen).toHaveAttribute("data-flow-state", "ready", { timeout: 30_000 });
      await expect(screen).toHaveAttribute("data-flow-process", CLAIMS!.slug);
      await expect(page.getByTestId("flow-process-title")).toHaveText(CLAIMS!.title);

      // Five steps, the two only the manual has drawn hollow.
      const steps = page.getByTestId("flow-step");
      await expect(steps).toHaveCount(5);
      await expect(page.locator('[data-testid="flow-step"][data-hollow]')).toHaveCount(2);

      // Holding Seen in the key keeps the three seen steps and the two seen arrows at full ink; the rest recede, none hidden.
      const seen = page.locator('[data-testid="flow-key-basis"][data-basis="seen"]');
      await seen.click();
      await expect(seen).toHaveAttribute("aria-pressed", "true");
      await page.mouse.move(0, 0);
      await expect(page.getByTestId("flow-process-view")).toHaveAttribute("data-flow-held", "seen");
      await expect(page.locator('[data-testid="flow-step"][data-ink="full"]')).toHaveCount(3);
      await expect(page.locator('[data-testid="flow-arrow"][data-ink="full"]')).toHaveCount(2);
      await expect(page.locator('[data-testid="flow-arrow"][data-ink="full"]').first()).toHaveAttribute("data-bases", /seen/);
      await expect(page.getByTestId("flow-arrow")).toHaveCount(CLAIMS!.arrows.length);
      // Pressed again it lets go; the focus moving on lets go of what it showed.
      await seen.click();
      await expect(seen).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByTestId("flow-process-view")).not.toHaveAttribute("data-flow-held", /./);

      // The keyboard walks the steps in order, opens one, and Escape hands the focus back to it.
      await steps.first().focus();
      await expect(page.locator('[data-testid="flow-step"][data-ink="receded"]')).toHaveCount(0);
      await page.keyboard.press("ArrowRight");
      const second = steps.nth(1);
      await expect(second).toBeFocused();
      await expect(second).toHaveAccessibleName(/^Step 2 of 5, Check the policy, done by Claims handler$/);
      await page.keyboard.press("Enter");
      const panel = page.getByTestId("flow-panel");
      await expect(page.getByTestId("flow-panel-title")).toHaveText("Check the policy");
      await expect(page.getByTestId("flow-panel-title")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
      await expect(second).toBeFocused();

      // The step the manual names no doer for stands in the process's one doer's row, said so.
      await expect(steps.last()).toHaveAccessibleName(/^Step 5 of 5, Pay the claim, done by Claims team lead, as the whole process is; not stated for this step$/);

      // Reading the drawing starts no agent.
      expect((await bridgeState(page)).commands).not.toContain("talk_open");
    });
  });
});

test("at the largest text the rail draws every English label whole", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await page.addInitScript(() => {
    window.localStorage.setItem("atlas.appearance.text-size", "larger");
    window.localStorage.setItem("atlas.appearance.rail-names", "names");
  });
  await openOrganization(page, FIXTURE_OVERVIEW);
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "larger");
  await expect(page.getByTestId("app-nav-rail-item-organization")).toBeVisible();
  const cut = await page.getByTestId("app-nav-rail").evaluate((rail) => {
    const box = rail.getBoundingClientRect();
    const words = document.createTreeWalker(rail, NodeFilter.SHOW_TEXT);
    const outside: string[] = [];
    let read = 0;
    for (let node = words.nextNode(); node; node = words.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const drawn = range.getBoundingClientRect();
      if (drawn.width === 0) continue;
      read += 1;
      if (drawn.left < box.left || drawn.right > box.right) outside.push(`${node.textContent}: ${Math.round(drawn.width)}px`);
    }
    return { read, outside };
  });
  expect(cut.read, "the rail drew no label").toBeGreaterThan(5);
  expect(cut.outside).toEqual([]);
});
