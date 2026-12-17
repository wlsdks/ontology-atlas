import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { chooseDesktopFolder, DESKTOP_VAULT_ROOT, dropOnApp, installDesktopRailRuntime, listDesktopFiles, mountDesktopVault, storefrontFiles, writeDesktopFile } from "../desktop-rail-arrival-harness";
import { bridgeState, FIXTURE_OVERVIEW, setOverview, stubOrganizationBridge } from "./organization-bridge";
import { AGENT_RUNTIME } from "./organization-screen-harness";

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
  test("the FDE starter makes an organization folder in a chosen empty folder and lands on its stage", async ({ page }) => {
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
    await page.waitForURL(/\/en\/organization\/$/, { timeout: 30_000 });
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "empty", { timeout: 30_000 });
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
    await expect.poll(() => railOrder(page), { timeout: 30_000 }).toContain("today");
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
    await page.waitForURL(/\/en\/organization\/$/);
    const screen = page.getByTestId("organization");
    await expect(screen).toHaveAttribute("data-organization-state", "empty", { timeout: 30_000 });
    // Open sources shows the folder's own sources folder in the file manager, and the page stays.
    await page.getByTestId("organization-open-sources").click();
    await expect.poll(async () => (await bridgeState(page)).commands).toContain("reveal_sources_folder");
    await expect(page).toHaveURL(/\/en\/organization\/$/);

    // The stage's one action opens Add sources, where files go in with the Wiki's own words.
    await page.getByTestId("organization-add-sources-stage").click();
    const dialog = page.getByTestId("organization-add-sources-dialog");
    await expect(dialog.getByTestId("organization-copy-note")).toHaveText("Files outside the sources folder are copied in. The original files are not moved or deleted.");
    await dialog.getByTestId("organization-add-files").click();
    await expect(page.locator("[data-sonner-toast]").first()).toContainText("1 source added");
    await expect(dialog).toHaveCount(0);
    await expect(screen).toHaveAttribute("data-organization-state", "sources");
    // With no document yet the header still holds the way to add more.
    await expect(page.getByTestId("organization-add-sources")).toBeVisible();
    await expect(page).toHaveURL(/\/en\/organization\/$/);
    await expect(page.getByTestId("organization-unread-count")).toHaveText("1");
    await expect(page.getByTestId("organization-read-sources")).toBeEnabled();
    expect(await listDesktopFiles(page)).toContain("sources/2026-11-30-kickoff.md");

    // Once documents are written, a drop anywhere copies in with the Wiki's feedback: here on the List.
    await setOverview(page, FIXTURE_OVERVIEW);
    await writeDesktopFile(page, "organization/roles/claims-team-lead.md", ROLE);
    await expect(screen).toHaveAttribute("data-organization-state", "rows", { timeout: 30_000 });
    await page.getByTestId("organization-view-list").click();
    await expect(screen).toHaveAttribute("data-organization-view", "list");
    await dropOnApp(page, {
      files: [{ name: "2026-12-01-review.md", body: "# Review\n\nRefunds over 500 go to finance.\n" }],
      folder: { name: "notes", files: { "signing.pem": "not a document" } },
    });
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "1 source added" })).toBeVisible();
    await expect(page.getByTestId("library-copy-skipped")).toHaveAttribute("data-skipped-count", "1");
    await expect(screen).toHaveAttribute("data-organization-view", "list");
    expect(await listDesktopFiles(page)).toContain("sources/2026-12-01-review.md");
    await expect(page.getByTestId("organization-unread-count")).toHaveText("2");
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
