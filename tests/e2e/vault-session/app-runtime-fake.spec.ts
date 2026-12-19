import { createHash } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import {
  DESKTOP_VAULT_ROOT,
  addExternalFile,
  atlasSampleFiles,
  chooseDesktopFolder,
  chooseSourceFiles,
  chooseSourceFolder,
  installDesktopRailRuntime,
  listDesktopFiles,
  readDesktopBytes,
  readDesktopFile,
  removeDesktopFile,
  renameDesktopFile,
  storefrontFiles,
  writeDesktopFile,
} from "../desktop-rail-arrival-harness";

/**
 * The faked app runtime is the substrate every other spec stands on, so each thing the slice
 * promises is proved here once: several folders by path, writes that outlive a reload, create,
 * remove and rename, both source pickers, and a source's text read by the app's own Rust code.
 */

const ALPHA = "/Users/probe/alpha-folder";
const BETA = "/Users/probe/beta-folder";

const project = (title: string) =>
  ["---", `uid: ${title === "Alpha Shop" ? "aaaaaaaa" : "bbbbbbbb"}-0000-4000-8000-000000000001`, "kind: project", `title: ${title}`, "---", "", `# ${title}`, ""].join("\n");

const FOLDERS = {
  [ALPHA]: { "project.md": project("Alpha Shop") },
  [BETA]: { "project.md": project("Beta Studio"), "notes/one.md": "# One\n" },
};

/** Calls the native bridge exactly as the app's bridge files do. */
async function native<T>(page: Page, command: string, args: Record<string, unknown>): Promise<T> {
  return page.evaluate(
    ({ name, params }) =>
      (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string, a: Record<string, unknown>): Promise<unknown> } }).__TAURI_INTERNALS__.invoke(name, params),
    { name: command, params: args },
  ) as Promise<T>;
}

async function nativeError(page: Page, command: string, args: Record<string, unknown>): Promise<string> {
  return page.evaluate(
    ({ name, params }) =>
      (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string, a: Record<string, unknown>): Promise<unknown> } }).__TAURI_INTERNALS__
        .invoke(name, params)
        .then(() => "resolved", (error: unknown) => String(error instanceof Error ? error.message : error)),
    { name: command, params: args },
  );
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
});

test("two folders are served by path, and the test chooses which one the picker returns", async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: FOLDERS, vaultPick: ALPHA });
  await page.goto("/en/?guides=off", { waitUntil: "domcontentloaded" });

  expect(await native(page, "list_vault_directory", { rootPath: ALPHA, relativePath: "" })).toEqual([{ name: "project.md", kind: "file" }]);
  expect(await native(page, "list_vault_directory", { rootPath: BETA, relativePath: "" })).toEqual(
    expect.arrayContaining([
      { name: "notes", kind: "directory" },
      { name: "project.md", kind: "file" },
    ]),
  );
  expect(await nativeError(page, "read_vault_text_file", { rootPath: "/Users/probe/not-served", relativePath: "project.md" })).toContain("No such file or directory");
  expect(await native(page, "pick_vault_directory", {})).toBe(ALPHA);

  await chooseDesktopFolder(page, BETA);
  expect(await native(page, "pick_vault_directory", {})).toBe(BETA);
  await chooseDesktopFolder(page, null);
  expect(await native(page, "pick_vault_directory", {}), "a cancelled dialog answers nothing").toBeNull();

  await chooseDesktopFolder(page, ALPHA);
  await page.getByTestId("first-run-open").click();
  await expect(page.getByTestId("vault-switch-chip")).toHaveAttribute("aria-label", /alpha-folder/, { timeout: 60_000 });
  await expect(page.locator("main")).toContainText("Alpha Shop", { timeout: 30_000 });
  await expect(page.locator("main")).not.toContainText("Beta Studio");

  await chooseDesktopFolder(page, BETA);
  await page.getByTestId("vault-switch-chip").click();
  await page.getByTestId("vault-switch-pick-other").click();
  await expect(page.getByTestId("vault-switch-chip")).toHaveAttribute("aria-label", /beta-folder/, { timeout: 60_000 });
  await expect(page.locator("main")).toContainText("Beta Studio", { timeout: 30_000 });
});

test("a write survives a reload and the seed is not laid over it again", async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: FOLDERS, vaultPick: ALPHA });
  await page.goto("/en/?guides=off", { waitUntil: "domcontentloaded" });

  await native(page, "write_vault_text_file", { rootPath: ALPHA, relativePath: "project.md", content: "# Rewritten\n", over: { text: await readDesktopFile(page, "project.md", ALPHA) } });
  await writeDesktopFile(page, "capabilities/ship.md", "# Ship\n", ALPHA);
  await removeDesktopFile(page, "project.md", BETA);
  await native(page, "ensure_vault_directory", { rootPath: ALPHA, relativePath: "empty/inside" });

  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await readDesktopFile(page, "project.md", ALPHA), "the seed was laid over a write").toBe("# Rewritten\n");
  expect(await readDesktopFile(page, "capabilities/ship.md", ALPHA)).toBe("# Ship\n");
  expect(await readDesktopFile(page, "project.md", BETA), "the seed revived a removed file").toBeNull();
  expect(await readDesktopFile(page, "notes/one.md", BETA), "an untouched seed file is still served").toBe("# One\n");
  expect(await native(page, "vault_path_exists", { rootPath: ALPHA, relativePath: "empty/inside", kind: "directory" })).toBe(true);

  // A navigation in the same tab is a new document too.
  await page.goto("/en/library/?guides=off", { waitUntil: "domcontentloaded" });
  expect(await readDesktopFile(page, "project.md", ALPHA)).toBe("# Rewritten\n");
});

test("a file is created once, removed, and renamed, as the native commands answer", async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: FOLDERS, vaultPick: ALPHA });
  await page.goto("/en/?guides=off", { waitUntil: "domcontentloaded" });

  expect(await native(page, "create_vault_text_file", { rootPath: ALPHA, relativePath: "notes/new.md", content: "# New\n" })).toBe(true);
  expect(await native(page, "create_vault_text_file", { rootPath: ALPHA, relativePath: "notes/new.md", content: "# Other\n" }), "create never replaces").toBe(false);
  expect(await readDesktopFile(page, "notes/new.md", ALPHA)).toBe("# New\n");

  await renameDesktopFile(page, "notes/new.md", "notes/renamed.md", ALPHA);
  expect(await listDesktopFiles(page, ALPHA)).toEqual(["notes/renamed.md", "project.md"]);
  expect(await readDesktopFile(page, "notes/renamed.md", ALPHA)).toBe("# New\n");
  await expect(renameDesktopFile(page, "notes/new.md", "notes/again.md", ALPHA)).rejects.toThrow(/No such file/);
  await expect(renameDesktopFile(page, "notes/renamed.md", "project.md", ALPHA)).rejects.toThrow(/File exists/);

  expect(await nativeError(page, "remove_vault_entry", { rootPath: BETA, relativePath: "notes", over: "newFile" })).toContain("a folder is not removed");
  expect(await nativeError(page, "remove_vault_entry", { rootPath: BETA, relativePath: "notes/one.md" }), "a removal that states nothing").toContain("over");
  expect(await nativeError(page, "remove_vault_entry", { rootPath: BETA, relativePath: "notes/one.md", over: { text: "older" } })).toContain("changed on disk");
  await native(page, "remove_vault_entry", { rootPath: BETA, relativePath: "notes/one.md", over: { text: "# One\n" } });
  expect(await native(page, "vault_path_exists", { rootPath: BETA, relativePath: "notes/one.md", kind: "file" })).toBe(false);
  await native(page, "remove_vault_entry", { rootPath: ALPHA, relativePath: "notes/renamed.md", over: { text: "# New\n" } });
  expect(await listDesktopFiles(page, ALPHA)).toEqual(["project.md"]);
  expect(await nativeError(page, "remove_vault_entry", { rootPath: ALPHA, relativePath: "", over: "newFile" })).toContain("vault root");

  const bytes = Uint8Array.of(0x23, 0x20, 0xb0, 0xe1, 0x0a);
  await writeDesktopFile(page, "planning/legacy.md", bytes, ALPHA);
  expect(await readDesktopBytes(page, "planning/legacy.md", ALPHA)).toEqual([...bytes]);
  expect(await readDesktopFile(page, "planning/legacy.md", ALPHA), "bytes that are not UTF-8 have no text").toBeNull();
  expect(await nativeError(page, "read_vault_text_file", { rootPath: ALPHA, relativePath: "planning/legacy.md" })).toContain("UTF-8");
});

test("both source pickers answer what the test chose, and the import copies from outside the folder", async ({ page }) => {
  const notes = "/Users/probe/Downloads/Checkout notes.md";
  const wire = "/Users/probe/Downloads/wire.png";
  const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x00, 0xff);
  await installDesktopRailRuntime(page, {}, undefined, {
    replaceFixture: true,
    folders: FOLDERS,
    vaultPick: ALPHA,
    externalFiles: { [notes]: "# Checkout notes\n" },
  });
  await page.goto("/en/?guides=off", { waitUntil: "domcontentloaded" });
  await addExternalFile(page, wire, png);

  expect(await nativeError(page, "pick_source_directory", {}), "an unchosen dialog is unstubbed, not a silent cancel").toContain("unstubbed");
  await chooseSourceFolder(page, "/Users/probe/code/storefront");
  expect(await native(page, "pick_source_directory", {})).toBe("/Users/probe/code/storefront");
  await chooseSourceFolder(page, null);
  expect(await native(page, "pick_source_directory", {}), "a cancelled folder dialog answers nothing").toBeNull();

  await chooseSourceFiles(page, []);
  expect(await native(page, "pick_source_files", {}), "a cancelled file dialog answers no paths").toEqual([]);
  await chooseSourceFiles(page, [notes, wire]);
  const picked = await native<string[]>(page, "pick_source_files", {});
  expect(picked).toEqual([notes, wire]);

  const copy = (sourcePaths: string[]) =>
    native<{ pickedName: string; status: string; relativePath: string | null; reason: string | null }[]>(page, "import_source_files", {
      rootPath: ALPHA,
      sourcePaths,
    });
  const first = await copy(picked);
  expect(first.map(({ pickedName, status, relativePath }) => [pickedName, status, relativePath])).toEqual([
    ["Checkout notes.md", "added", "sources/Checkout notes.md"],
    ["wire.png", "added", "sources/wire.png"],
  ]);
  expect(await readDesktopBytes(page, "sources/wire.png", ALPHA), "the image is copied byte for byte").toEqual([...png]);
  expect((await copy([notes]))[0].status, "bytes already there are not copied twice").toBe("duplicate");

  await addExternalFile(page, "/Users/probe/Other/Checkout notes.md", "# A different note with the same name\n");
  const renamed = await copy(["/Users/probe/Other/Checkout notes.md"]);
  expect(renamed[0]).toMatchObject({ status: "renamed", relativePath: "sources/Checkout notes (2).md" });

  expect((await copy(["/Users/probe/Other/missing.md"]))[0]).toMatchObject({ status: "failed" });

  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await listDesktopFiles(page, ALPHA), "the copies outlive a reload").toEqual([
    "project.md",
    "sources/Checkout notes (2).md",
    "sources/Checkout notes.md",
    "sources/wire.png",
  ]);
  expect(await native<string[]>(page, "pick_source_files", {}), "the chosen answers outlive a reload").toEqual([notes, wire]);
});

const FEES = "# Fees\n\nCards settle on T+2.\nTransfers settle the same day.\n\n## Refunds\n\nRefunds follow the card.\n";

/** Opens the fake on a folder holding `sources/fees.md`, and answers what each reply must say of that file. */
async function openWithFees(page: Page) {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: { [ALPHA]: { ...FOLDERS[ALPHA], "sources/fees.md": FEES } }, vaultPick: ALPHA });
  await page.goto("/en/?guides=off", { waitUntil: "domcontentloaded" });
  const file = { rootPath: ALPHA, relativePath: "sources/fees.md" };
  const factsOf = async (bytes: string | Uint8Array) => ({
    format: "text",
    sha256: createHash("sha256").update(bytes).digest("hex"),
    byteLength: Buffer.from(bytes).length,
    mtimeMs: (await native<{ lastModified: number }>(page, "read_vault_text_file", file)).lastModified,
  });
  return { file, factsOf };
}

test("a source's units are read by the app's own code from the file as it is now", async ({ page }) => {
  const { file, factsOf } = await openWithFees(page);
  const before = await factsOf(FEES);
  expect(await native(page, "read_source_units", file)).toEqual({
    ...before,
    stopped: false,
    units: [
      { anchor: "l1", text: "# Fees", kind: "line" },
      { anchor: "l3", text: "Cards settle on T+2.", kind: "line" },
      { anchor: "l4", text: "Transfers settle the same day.", kind: "line" },
      { anchor: "l6", text: "## Refunds", kind: "line" },
      { anchor: "l8", text: "Refunds follow the card.", kind: "line" },
    ],
  });

  await writeDesktopFile(page, "sources/fees.md", "Cards settle on T+1.\n", ALPHA);
  const after = await factsOf("Cards settle on T+1.\n");
  expect(after.mtimeMs).toBeGreaterThan(before.mtimeMs);
  expect(await native(page, "read_source_units", file)).toEqual({
    ...after,
    stopped: false,
    units: [{ anchor: "l1", text: "Cards settle on T+1.", kind: "line" }],
  });
});

test("a source's passage is the one its anchor names", async ({ page }) => {
  const { file, factsOf } = await openWithFees(page);
  const passage = await native<{ cited: { text: string }[]; before: unknown[]; after: unknown[] }>(page, "read_source_passage", { ...file, anchor: "l4" });
  expect(passage).toMatchObject({ ...(await factsOf(FEES)), state: "resolved", unitCount: 5 });
  expect(passage.cited.map(({ text }) => text)).toEqual(["Transfers settle the same day."]);
  expect([passage.before.length, passage.after.length]).toEqual([2, 2]);
  expect(await native(page, "read_source_passage", { ...file, anchor: "l40" })).toMatchObject({ state: "unresolved", cited: [] });
});

test("a source's outline is its headings", async ({ page }) => {
  const { file, factsOf } = await openWithFees(page);
  expect(await native(page, "read_source_outline", file)).toMatchObject({
    ...(await factsOf(FEES)),
    headings: [
      { anchor: "l1", title: "Fees" },
      { anchor: "l6", title: "Refunds" },
    ],
  });
});

test("a source the app refuses is refused with the app's own code", async ({ page }) => {
  await openWithFees(page);
  await writeDesktopFile(page, "sources/plan.docx", Uint8Array.of(0x50, 0x4b, 0xff, 0x00), ALPHA);
  for (const command of ["read_source_units", "read_source_passage", "read_source_outline"]) {
    const refused = await nativeError(page, command, { rootPath: ALPHA, relativePath: "sources/plan.docx", anchor: "p1" });
    expect(refused, command).toBe("source-damaged: it is too short to be a ZIP file");
  }
  expect(await nativeError(page, "read_source_units", { rootPath: ALPHA, relativePath: "sources/gone.md" })).toBe("No such file or directory (os error 2)");
});

test("the Storefront and Atlas sample folders are served as the folder they are", async ({ page }) => {
  const storefront = storefrontFiles();
  const atlas = atlasSampleFiles();
  expect(Object.keys(storefront).length).toBeGreaterThan(5);
  expect(Object.keys(atlas).length).toBeGreaterThan(50);

  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: { [DESKTOP_VAULT_ROOT]: storefront, [BETA]: atlas } });
  await page.goto("/en/?guides=off", { waitUntil: "domcontentloaded" });
  expect(await listDesktopFiles(page, DESKTOP_VAULT_ROOT)).toEqual(Object.keys(storefront).sort());
  expect(await listDesktopFiles(page, BETA)).toEqual(Object.keys(atlas).sort());
});
