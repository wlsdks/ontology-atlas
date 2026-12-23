import { expect, test, type Page } from "@playwright/test";

import type { NoteVaultPick, NoteVaultRow, NoteVaultScan } from "../../../src/shared/lib/vault-folder/native-vault/note-vault-protocol";
import {
  dropNoteVaultOnApp,
  installDesktopRailRuntime,
  listDesktopFiles,
  mountDesktopVault,
  offerNoteVault,
} from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";

/**
 * Bringing an Obsidian vault into the empty Library: a dropped vault, or the Obsidian tile, opens
 * a confirm with nothing ticked; nothing is copied before Copy, and then only the ticked folders.
 * Rust walks the vault; the harness answers its walk as `offerNoteVault` sets it.
 */

const VAULT_PATH = "/Users/probe/Obsidian/obsidian-vault";
const VAULT: NoteVaultPick = { vaultKey: "note-vault-e2e", name: "obsidian-vault" };

/** The test vault's notes by path in the vault; `Board.canvas` and the image are not copied. */
const NOTES: Record<string, string> = {
  "Home.md": "# Home\n\nWhere the project notes start: [[Projects/Index]] and [[Meetings/Index]].\n",
  "Ideas.md": "# Ideas\n\nA payment retry queue, maybe.\n",
  "\u{D55C}\u{AE00} \u{B178}\u{D2B8}.md": "# Note\n\nA note whose name is not ASCII.\n",
  "Areas/Research/Payment providers.md": "# Payment providers\n\nWhat each provider charges.\n",
  "Daily notes/2026-12-18.md": "# 2026-12-18\n\nPaired on the retry queue.\n",
  "Meetings/Index.md": "# Meetings\n\n[[Meeting 2026-12-01]]\n",
  "Meetings/Meeting 2026-12-01.md": "# Meeting 2026-12-01\n\nDecided: Alpha ships first.\n",
  "People/Kim Minji.md": "# Kim Minji\n\nOwns Project Alpha. See [[Ideas]].\n",
  "People/Lee Jun.md": "# Lee Jun\n\nReviews Beta.\n",
  "Projects/Index.md": "# Projects\n\n[[Project Alpha]]\n",
  "Projects/Project Alpha.md": "---\naliases: [Alpha]\n---\n# Project Alpha\n\nThe payment rewrite.\n",
  "Projects/Project Beta.md": "# Project Beta\n\nBuilds on [[Alpha]].\n",
  "Templates/Daily.md": "# {{date}}\n",
};

/** What Rust answers for the vault: top-level notes first, then first-level folders by lowercase name. */
function scanOf({ inGitWorkTree }: { inGitWorkTree: boolean }): { scan: NoteVaultScan; bodies: Record<string, string> } {
  const rows = new Map<string | null, NoteVaultRow>();
  const bodies: Record<string, string> = {};
  for (const [relative, body] of Object.entries(NOTES)) {
    const slash = relative.indexOf("/");
    const folder = slash < 0 ? null : relative.slice(0, slash);
    const path = `${VAULT_PATH}/${relative}`;
    bodies[path] = body;
    const row = rows.get(folder) ?? { folder, broughtBefore: false, files: [] };
    row.files.push({ path, relativePath: `obsidian/${VAULT.name}/${relative}`, size: new TextEncoder().encode(body).length, change: "new", replacePath: null });
    rows.set(folder, row);
  }
  const ordered = [...rows.values()].sort((left, right) =>
    left.folder === null ? -1 : right.folder === null ? 1 : left.folder.toLowerCase().localeCompare(right.folder.toLowerCase()),
  );
  return {
    bodies,
    scan: {
      vault: VAULT.name,
      landing: `sources/obsidian/${VAULT.name}`,
      state: "ready",
      inGitWorkTree,
      broughtBefore: false,
      rows: ordered,
      nameTaken: false, gone: 0, instructionCopies: [],
      icloudOnly: 0,
      skipped: [
        { relativePath: `obsidian/${VAULT.name}/Board.canvas`, reason: "notDocument" },
        { relativePath: `obsidian/${VAULT.name}/Attachments/architecture.png`, reason: "notDocument" },
      ],
      skippedCounts: { secretName: 0, licence: 0, notDocument: 2, agentInstructions: 0, unread: 0 },
      truncated: false,
    },
  };
}

async function openEmptyLibrary(page: Page) {
  await seedFirstRunSeen(page);
  await installDesktopRailRuntime(page, { "project.md": "---\nkind: project\nslug: notes-project\ntitle: Notes project\n---\n" }, undefined, {
    replaceFixture: true,
    writable: true,
  });
  await mountDesktopVault(page, "en");
  await page.goto("/en/library/?guides=off");
  await expect(page.getByTestId("library-start-stage")).toBeVisible();
}

const copiesAsked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.filter((call) => call.command === "import_offered_sources").length);

test.describe("an Obsidian vault comes in as sources", () => {
  test("a dropped vault opens its confirm with nothing ticked, and only the ticked folder is copied", async ({ page }) => {
    await openEmptyLibrary(page);
    await offerNoteVault(page, { pick: VAULT, ...scanOf({ inGitWorkTree: false }) });
    await dropNoteVaultOnApp(page, VAULT);

    const confirm = page.getByTestId("library-import-note-vault");
    await expect(confirm).toHaveAttribute("data-state", "ready");
    await expect(page.getByRole("heading", { name: "Bring notes from obsidian-vault" })).toBeVisible();
    const rows = confirm.getByTestId("library-import-note-vault-row");
    await expect(rows).toHaveCount(7);
    for (const row of await rows.all()) await expect(row).not.toBeChecked();
    await expect(confirm.getByTestId("library-import-note-vault-copy")).toBeDisabled();
    await page.setViewportSize({ width: 1040, height: 520 });
    const bare = () => confirm.getByTestId("library-import-note-vault-copy").evaluate((button) => {
      const dialog = button.closest("[role=dialog]")!.getBoundingClientRect();
      return Math.round(dialog.bottom - button.parentElement!.getBoundingClientRect().bottom);
    });
    await expect.poll(bare, { message: "nothing of the list shows below the buttons" }).toBeLessThanOrEqual(1);
    await expect(confirm.getByTestId("library-import-note-vault-copy")).toHaveText("Copy notes");
    await expect(confirm.getByTestId("library-import-note-vault-git")).toHaveCount(0);
    expect(await copiesAsked(page)).toBe(0);

    await confirm.getByText("Projects", { exact: true }).click();
    const copy = confirm.getByTestId("library-import-note-vault-copy");
    await expect(copy).toHaveText("Copy 3 notes");
    expect(await copiesAsked(page)).toBe(0);
    await copy.click();

    await expect(page.getByTestId("library-import-dialog")).toHaveCount(0);
    await expect
      .poll(async () => ((await listDesktopFiles(page)) ?? []).filter((path) => path.startsWith("sources/")))
      .toEqual([
        "sources/obsidian/obsidian-vault/Projects/Index.md",
        "sources/obsidian/obsidian-vault/Projects/Project Alpha.md",
        "sources/obsidian/obsidian-vault/Projects/Project Beta.md",
      ]);
  });

  test("the Obsidian tile is first, and the Git line shows when the open folder is in a Git work tree", async ({ page }) => {
    await openEmptyLibrary(page);
    await offerNoteVault(page, { pick: VAULT, ...scanOf({ inGitWorkTree: true }) });
    await page.getByTestId("library-start-import").click();

    const tiles = page.getByTestId("library-import-service");
    await expect(tiles.first()).toHaveAttribute("data-service", "noteVault");
    await tiles.first().click();

    const confirm = page.getByTestId("library-import-note-vault");
    await expect(confirm).toHaveAttribute("data-state", "ready");
    await expect(confirm.getByTestId("library-import-note-vault-git")).toContainText("sources/obsidian/obsidian-vault");
    for (const row of await confirm.getByTestId("library-import-note-vault-row").all()) await expect(row).not.toBeChecked();
    expect(await copiesAsked(page)).toBe(0);

    // Focus rests on the table's heading, without a ring; the first Tab reaches Select all.
    const heading = confirm.getByRole("heading", { level: 3, name: /Folders to bring/ });
    await expect(heading).toBeFocused();
    expect(await heading.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("none");
    await page.keyboard.press("Tab");
    await expect(confirm.getByTestId("library-import-note-vault-select-all")).toBeFocused();

    const layout = await confirm.evaluate((step) => {
      const rect = (element: Element) => element.getBoundingClientRect();
      const list = step.querySelector('[data-testid="library-import-note-vault-rows"]')!;
      const counts = [...step.querySelectorAll('[data-testid="library-import-note-vault-count"]')];
      const boxes = [...step.querySelectorAll('[data-testid="library-import-note-vault-row"]')];
      const notes = [...step.querySelectorAll("p")];
      return {
        texts: counts.map((cell) => cell.textContent),
        rights: counts.map((cell) => rect(cell).right),
        headLeft: rect(step.querySelector('[data-testid="library-import-note-vault-select-all"]')!).left,
        rowLefts: boxes.map((box) => rect(box).left),
        gitRule: getComputedStyle(step.querySelector('[data-testid="library-import-note-vault-git"]')!).borderLeftWidth,
        above: notes.filter((p) => p.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).length,
        below: notes.filter((p) => p.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_PRECEDING).length,
      };
    });
    for (const text of layout.texts) expect(text).toMatch(/^\d+$/);
    for (const right of layout.rights) expect(Math.abs(right - layout.rights[0])).toBeLessThanOrEqual(1);
    for (const left of layout.rowLefts) expect(Math.abs(left - layout.headLeft)).toBeLessThanOrEqual(1);
    expect(layout.gitRule).toBe("0px");
    expect(layout.above).toBeLessThanOrEqual(2);
    expect(layout.below).toBeLessThanOrEqual(2);
  });

  test("what the vault holds and Atlas leaves out is named before the press", async ({ page }) => {
    await openEmptyLibrary(page);
    const { scan, bodies } = scanOf({ inGitWorkTree: true });
    const projects = scan.rows.find((row) => row.folder === "Projects")!;
    projects.broughtBefore = true;
    projects.files[1].change = "edited";
    projects.files[2].change = "changed";
    await offerNoteVault(page, {
      pick: VAULT,
      bodies,
      scan: {
        ...scan,
        broughtBefore: true,
        gone: 1,
        instructionCopies: ["CLAUDE.md"],
        skipped: [
          { relativePath: "Design tokens/", reason: "secretName" },
          { relativePath: "People/passwords.md", reason: "secretName" },
          { relativePath: "CLAUDE.md", reason: "agentInstructions" },
          { relativePath: "Linked", reason: "unread" },
        ],
        skippedCounts: { secretName: 2, licence: 0, notDocument: 0, agentInstructions: 1, unread: 1 },
      },
    });
    await dropNoteVaultOnApp(page, VAULT);

    const confirm = page.getByTestId("library-import-note-vault");
    await expect(confirm).toHaveAttribute("data-state", "ready");
    const lines = confirm.getByTestId("library-import-note-vault-left-out-row");
    await expect(lines).toHaveCount(4);
    await expect(lines.nth(0)).toContainText("Projects/Project Alpha.md");
    await expect(lines.nth(1)).toContainText("all of Design tokens, People/passwords.md");
    expect(await copiesAsked(page)).toBe(0);
    await expect(confirm.getByTestId("library-import-note-vault-copy")).toHaveText("Bring 2 changes");
  });
});
