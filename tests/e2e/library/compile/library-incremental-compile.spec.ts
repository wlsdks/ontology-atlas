import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { seedFirstRunSeen } from "../../first-run-seed";
import { compileTurnFiles } from "../../../helpers/compile-turn-player";
import { installLibraryWorkHarness } from "../../library-work-harness";
import { openWikiPlace } from "../wiki-place";

const files = compileTurnFiles("release-date");
const existingPath = "wiki/research/release-date.md";
const captureEvidence = async (browser: import("@playwright/test").Page, name: string) => {
  const directory = process.env.ATLAS_INCREMENTAL_EVIDENCE;
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  await browser.screenshot({ path: directory + "/" + name + ".png", animations: "disabled" });
  writeFileSync(directory + "/" + name + "-ax.txt", await browser.locator("body").ariaSnapshot());
};

test("a current source write-up revises an outdated related page; approval updates its existing path", async ({ page: browser }) => {
  await seedFirstRunSeen(browser);
  const harness = await installLibraryWorkHarness(browser, {
    files,
    localTurn: "release-date",
  });
  await browser.goto("/en/?guides=off");
  await browser.getByTestId("first-run-open").click();
  await browser.getByTestId("app-nav-rail-item-library").click();
  await browser.getByTestId("library-open-sources").click();
  /* The waiting line sits under the guide's Compile step; Escape returns the walk to the home. */
  await browser.getByTestId("library-guide-open").click();
  await expect(browser.getByText("1 existing page needs rechecking", { exact: false }).first()).toBeVisible();
  await browser.keyboard.press("Escape");
  await openWikiPlace(browser);
  await browser.getByRole("button", { name: /Release research/ }).first().click();
  await captureEvidence(browser, "01-before-compile");
  await browser.getByTestId("library-index-home").click();
  await browser.getByTestId("library-open-sources").click();
  /* Every source has a page, so the band says done; the recheck is the guide's Compile step. */
  await browser.getByTestId("library-guide-open").click();
  await expect(browser.getByTestId("library-stage-compile-button")).toBeEnabled();
  await browser.getByTestId("library-stage-compile-button").click();
  await browser.keyboard.press("Escape");
  await expect(browser.getByTestId("library-guide-popover")).toHaveCount(0);
  const card = browser.getByTestId("library-local-compile-card");
  await expect(card).toBeVisible();
  await expect(browser.getByTestId("library-work-current")).toContainText("wiki/research/release-date");
  await expect(card).toContainText(existingPath);
  await expect(card.getByTestId("library-local-compile-preview")).toContainText("Release is September 22.");
  await captureEvidence(browser, "02-ready-proposal");
  await browser.getByRole("radio", { name: "Previous page" }).click();
  await expect(card.getByTestId("library-local-compile-preview")).toContainText("Release is September 15.");
  await browser.getByRole("radio", { name: "Proposed page" }).click();
  await expect(card.getByTestId("library-local-compile-preview")).toContainText("Release is September 22.");
  expect((await harness.snapshot(browser)).files[existingPath]).toBe(files[existingPath]);
  await browser.getByTestId("library-local-compile-allow").click();
  await expect(browser.getByTestId("library-local-compile-written")).toBeVisible();
  /* And the sentence is gone: the local review holds the pane, so no popover prints it. */
  await expect(browser.getByText("1 existing page needs rechecking", { exact: false })).toHaveCount(0);
  await expect(browser.getByTestId("library-guide-popover")).toHaveCount(0);
  const saved = await harness.snapshot(browser);
  expect(saved.files[existingPath]).toContain("Release is September 22.");
  expect(saved.files[existingPath]).toContain(createHash("sha256").update(files["sources/release.md"]!).digest("hex"));
  expect(saved.files["wiki/release.md"]).toBe(files["wiki/release.md"]);
  expect(saved.writes.filter((entry) => entry.relativePath === existingPath)).toHaveLength(1);
  expect(Object.keys(saved.files).filter((path) => path.startsWith("wiki/") && !path.includes("/_")).sort()).toEqual([existingPath, "wiki/release.md"].sort());
  await browser.getByTestId("library-local-review-back").click();
  await browser.getByRole("button", { name: /Release research/ }).first().click();
  await expect(browser.getByText("Release is September 22.", { exact: false }).last()).toBeVisible();
});
