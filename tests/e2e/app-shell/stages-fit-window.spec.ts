import { expect, test, type Locator, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { waitForAnimationsDone, waitForBoxStill } from "../settle";

/**
 * Day-one and empty stages fit the smallest window the app opens (1040x720): the pane holding the
 * stage does not scroll, and the stage's primary action is inside the window. A stage that stacks
 * past the window reads as unfinished, so it adapts (two columns, a smaller or no artwork) instead.
 */

const SMALLEST_WINDOW = { width: 1040, height: 720 } as const;
const PROJECT = "---\nkind: project\nslug: shop\ntitle: Shop\n---\n";
const FOUND_DOCUMENT = "# Architecture overview\n\nOne decision and the figure behind it, long enough to be a real file.\n";

const MOVED_FROM = "/Users/probe/Documents/customer-projects/online-stores/todo-shop";
const MOVED = {
  "project.md": PROJECT,
  ".ontology-atlas/project-sources.json": JSON.stringify({
    contractVersion: 1,
    bindings: [{ projectSlug: "shop", sourceId: "todo-shop", rootPath: MOVED_FROM, kind: "git", boundAt: "2026-12-01T00:00:00.000Z" }],
  }),
};

const STAGES = [
  {
    name: "the empty Wiki with a document found in the folder",
    route: "library",
    files: { "project.md": PROJECT, "architecture/overview.md": FOUND_DOCUMENT },
    stage: "[data-testid='library-start-stage']",
    actions: ["library-found-copy-all", "library-start-add-files"],
  },
  {
    name: "the empty Wiki",
    route: "library",
    files: { "project.md": PROJECT },
    stage: "[data-testid='library-start-stage']",
    actions: ["library-start-add-files"],
  },
  { name: "Harness with no repository", route: "architecture", files: { "project.md": PROJECT }, stage: "[data-testid='harness-unread-stage']", actions: [] },
  { name: "Automations with none yet", route: "automations", files: { "project.md": PROJECT }, stage: "[data-testid='automations-empty-workbench']", actions: ["automation-start-recheckConcepts", "automation-start-reviewOntology", "automation-start-checkMap"] },
  { name: "Workshop with no repository", route: "work-status", files: { "project.md": PROJECT }, stage: "[data-testid='work-status-stage']", actions: [] },
  { name: "Harness whose code folder was moved", route: "architecture", files: MOVED, stage: "[data-testid='harness-unread-stage']", actions: [], says: MOVED_FROM },
  { name: "Running whose code folder was moved", route: "work-status", files: MOVED, stage: "[data-testid='work-status-stage']", actions: [], says: MOVED_FROM },
] as const;

/** How far the nearest scrolling ancestor of the stage can scroll; 0 when the stage fits its pane. */
function scrollableOverflow(stage: Locator): Promise<number> {
  return stage.evaluate((element) => {
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return Math.max(0, node.scrollHeight - node.clientHeight);
    }
    return Math.max(0, document.documentElement.scrollHeight - innerHeight);
  });
}

async function expectInWindow(page: Page, action: Locator, label: string) {
  const box = await action.boundingBox();
  expect(box, `${label} is not drawn`).not.toBeNull();
  expect(box!.y, `${label} starts above the window`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${label} ends below the window`).toBeLessThanOrEqual(page.viewportSize()!.height);
}

test.describe("stages fit the smallest window", () => {
  for (const entry of STAGES) {
    test(`${entry.name} fits 1040x720 with its action in view`, async ({ page }) => {
      await page.setViewportSize(SMALLEST_WINDOW);
      await installDesktopRailRuntime(page, entry.files, undefined, { replaceFixture: true, writable: true, proposeSources: true, goneCodeFolders: [MOVED_FROM] });
      // The folder holds no agent file of its own, so nothing stands in the place of the stage.
      await page.addInitScript(() => {
        const runtime = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, ...rest: unknown[]): Promise<unknown> } }).__TAURI_INTERNALS__;
        const inner = runtime.invoke.bind(runtime);
        runtime.invoke = (command, ...rest) => (command === "scan_agent_files" ? Promise.reject("harness-no-opened-project") : inner(command, ...rest));
      });
      await mountDesktopVault(page, "en");
      await page.goto(`/en/${entry.route}/?guides=off`);
      const stage = page.locator(entry.stage);
      await expect(stage).toBeVisible();
      if ("says" in entry) await expect(stage).toContainText(entry.says);
      const actions = entry.actions.length > 0
        ? entry.actions.map((id) => ({ label: id, locator: stage.getByTestId(id) }))
        : [{ label: "the stage's action", locator: stage.locator("[data-feature-stage-action]") }];
      for (const action of actions) await expect(action.locator).toBeVisible();
      await waitForAnimationsDone(stage);
      await waitForBoxStill(stage);

      expect(await scrollableOverflow(stage), "the pane holding the stage scrolls").toBe(0);
      for (const action of actions) await expectInWindow(page, action.locator, action.label);
    });
  }
});
