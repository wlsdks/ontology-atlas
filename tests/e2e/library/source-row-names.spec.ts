import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";

/** The Sources list names the file first: its folder gives way before a letter of the name does. */

const LONG = "Shipping guide for islands and remote areas, revised December 2026.md";

async function rowsOf(page: Page, paths: string[]) {
  await seedFirstRunSeen(page);
  await installDesktopRailRuntime(
    page,
    { "project.md": "---\nkind: project\nslug: rows\ntitle: Rows\n---\n", ...Object.fromEntries(paths.map((path) => [`sources/${path}`, `What ${path} says.\n`])) },
    undefined,
    { replaceFixture: true },
  );
  await mountDesktopVault(page, "en");
  await page.goto("/en/library/?guides=off&tab=sources");
  await expect(page.getByTestId("library-source-list").getByRole("button")).toHaveCount(paths.length);
  /** What a person sees of one row: whether the name is whole, the end that stays, and the folder if it is drawn. */
  return (path: string) =>
    page.getByTestId(`library-source-sources/${path}`).evaluate((row) => {
      const name = row.querySelector('[data-testid="library-source-name"]')!;
      const folder = row.querySelector('[data-testid="library-source-folder"]');
      const line = name.parentElement!.getBoundingClientRect();
      return {
        isWhole: [...name.children].every((piece) => piece.scrollWidth <= piece.clientWidth),
        end: name.lastElementChild!.textContent,
        folder: folder && folder.getBoundingClientRect().top < line.bottom - 1 ? folder.textContent : null,
      };
    });
}

test("the folder leaves before the name is cut, and a cut name keeps its extension", async ({ page }) => {
  const seen = await rowsOf(page, [`obsidian/notes/${LONG}`, "obsidian/notes/September minutes.md", "obsidian/notes/Tax.md", "obsidian/rules/Refunds.md"]);
  expect(await seen(`obsidian/notes/${LONG}`)).toEqual({ isWhole: false, end: "2026.md", folder: null });
  expect(await seen("obsidian/notes/September minutes.md")).toMatchObject({ isWhole: true, folder: null });
  // The folder every source shares is not written.
  expect(await seen("obsidian/notes/Tax.md")).toMatchObject({ isWhole: true, folder: "notes" });
});

test("a name two sources share keeps the folder that tells them apart, however long it is", async ({ page }) => {
  const paths = [`obsidian/notes/${LONG}`, `obsidian/2025/${LONG}`, "obsidian/rules/Refund rules.md", "obsidian/notes/Refund rules.md"];
  const seen = await rowsOf(page, paths);
  expect((await seen(paths[0]!)).folder).toBe("notes");
  expect((await seen(paths[1]!)).folder).toBe("2025");
  expect(await seen(paths[2]!)).toMatchObject({ isWhole: true, folder: "rules" });
});

test("one folder for every source is not written", async ({ page }) => {
  const seen = await rowsOf(page, ["obsidian/shop/a.md", "obsidian/shop/b.md"]);
  expect((await seen("obsidian/shop/a.md")).folder).toBeNull();
});
