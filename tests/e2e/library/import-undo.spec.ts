import { expect, test, type Page } from "@playwright/test";

import {
  chooseSourceFiles,
  dropOnApp,
  installDesktopRailRuntime,
  listDesktopFiles,
  mountDesktopVault,
  writeDesktopFile,
} from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";

/**
 * Taking an import back: the copies go and the rest of the folder stays, whichever way they came in,
 * from the notice, from the band over the first of them, and from the Sources list after the person
 * left the Library. What the undo itself may remove is Rust's (`import_undo/tests.rs`).
 */

const PROJECT = { "project.md": "---\nkind: project\nslug: import-undo\ntitle: Import undo\n---\n" };
const WITH_SOURCE = { ...PROJECT, "sources/kept.txt": "Here before the import.\n" };
const note = (name: string) => ({ name, body: `What ${name} says, in a few plain words.\n` });
const PICKED = "/Users/probe/Downloads/picked.txt";

async function openLibrary(page: Page, folder: Record<string, string> = PROJECT) {
  await seedFirstRunSeen(page);
  await installDesktopRailRuntime(page, folder, undefined, {
    replaceFixture: true,
    writable: true,
    externalFiles: { [PICKED]: "Picked by hand.\n" },
  });
  await mountDesktopVault(page, "en");
  await page.goto("/en/library/?guides=off&tab=sources");
}
const emptyStage = (page: Page) => page.getByTestId("library-start-stage");

const sources = async (page: Page) => ((await listDesktopFiles(page)) ?? []).filter((path) => path.startsWith("sources/")).sort();
const notice = (page: Page) => page.locator("[data-sonner-toast]");

test.describe("an import is taken back", () => {
  test("from the notice, twice, back to the empty Library", async ({ page }) => {
    await openLibrary(page);
    for (let time = 0; time < 2; time += 1) {
      await expect(emptyStage(page)).toBeVisible();
      await dropOnApp(page, { files: [note("one.txt"), note("two.txt"), note("three.txt")] });
      await expect(notice(page).filter({ hasText: "3 sources added" })).toBeVisible();
      expect(await sources(page)).toHaveLength(3);
      await notice(page).getByRole("button", { name: "Undo" }).click();
      await expect(notice(page).filter({ hasText: "Took back 3 added sources" })).toBeVisible();
      await expect(notice(page).getByRole("button", { name: "Undo" })).toHaveCount(0);
      expect(await sources(page)).toEqual([]);
    }
    await expect(emptyStage(page)).toBeVisible();
  });

  test("from the Sources list after the person left the Library, naming the copy somebody changed", async ({ page }) => {
    await openLibrary(page);
    await expect(emptyStage(page)).toBeVisible();
    await dropOnApp(page, { files: [note("one.txt"), note("two.txt")] });
    await expect(page.getByTestId("library-import-undo")).toHaveText("Undo adding 2 sources");
    await page.getByRole("link", { name: "Map", exact: true }).click();
    await expect(page.getByTestId("library-page")).toHaveCount(0);
    await writeDesktopFile(page, "sources/two.txt", "Rewritten by hand since.\n");
    await page.getByRole("link", { name: "Wiki", exact: true }).click();
    await page.getByTestId("library-import-undo").click();

    const said = notice(page).filter({ hasText: "Took back 1 source, kept 1" });
    await expect(said).toContainText("two.txt: changed since it was added");
    expect(await sources(page)).toEqual(["sources/two.txt"]);
    await expect(page.getByTestId("library-import-undo")).toHaveCount(0);
  });

  test("names every copy it kept, none of them cut off", async ({ page }) => {
    const names = ["minutes of the settlement review.txt", "questions for the finance team.txt", "what the customer asked for.txt"];
    await openLibrary(page);
    await expect(emptyStage(page)).toBeVisible();
    await dropOnApp(page, { files: names.map(note) });
    await expect(notice(page).filter({ hasText: "3 sources added" })).toBeVisible();
    for (const name of names) await writeDesktopFile(page, `sources/${name}`, "Rewritten by hand since.\n");
    await notice(page).getByRole("button", { name: "Undo" }).click();
    const reasons = notice(page).locator("[data-description]").filter({ hasText: names[2]! });
    await expect(reasons).toBeVisible();
    expect(await reasons.evaluate((words) => words.scrollWidth - words.clientWidth)).toBeLessThanOrEqual(0);
    expect(await reasons.evaluate((words) => words.scrollHeight - words.clientHeight)).toBeLessThanOrEqual(0);
  });

  test("from the band over a file added by hand, back to the Sources home", async ({ page }) => {
    await openLibrary(page, WITH_SOURCE);
    await chooseSourceFiles(page, [PICKED]);
    await page.getByTestId("library-add-sources").click();
    await page.getByTestId("library-add-files").click();
    await expect(page.getByTestId("library-just-added")).toContainText("1 source added");
    await expect(page.getByTestId("library-import-undo")).toHaveCount(0);
    await page.getByTestId("library-just-added-undo").click();
    await expect(page.getByTestId("library-source-reader")).toHaveCount(0);
    await expect(notice(page)).toHaveCount(1);
    await expect(notice(page)).toContainText("Took back 1 added source");
    expect(await sources(page)).toEqual(["sources/kept.txt"]);
  });
});
