import { expect, test, type Page } from "@playwright/test";
import { openWikiPlace } from "../library/wiki-place";

import type { VectorStatus } from "../../../src/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors";
import { seedFirstRunSeen } from "../first-run-seed";
import { goToMap, rail, startCheck } from "../library/library-check-run-fixture";
import {
  installLibraryWorkHarness,
  LIBRARY_VECTOR_FAILURES,
  LIBRARY_VECTOR_SCRIPT,
  type LibraryVectorsScript,
  type LibraryWorkHarness,
} from "../library-work-harness";
import { openFolderFromFirstRun } from "../open-folder";
import { waitForAnimationsDone } from "../settle";

const FILES = {
  "project.md": "---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n",
  "wiki/architecture.md": "---\ntitle: Architecture\nstatus: draft\n---\n\n## Summary\n\nHow the launch is built.\n",
  "sources/architecture.docx": "Architecture evidence\n",
};

const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";

const card = (page: Page) => page.getByTestId("work-run-card");
const ring = (page: Page) => page.getByTestId("app-nav-rail-ring-library");
const deskLine = (page: Page) => page.getByTestId("meaning-desk-line");

async function openFolder(page: Page, vectors: LibraryVectorsScript = {}, locale = "en"): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files: FILES, vectors });
  await openFolderFromFirstRun(page, locale);
  return harness;
}

/** Client-side, so the app session (and every run it holds) survives the move. */
async function goTo(page: Page, destination: "map" | "library" | "architecture" | "changes") {
  await rail(page).getByTestId(`app-nav-rail-item-${destination}`).click();
  if (destination === "map") await expect(page).toHaveURL(/\/topology\//);
  else await expect(page).toHaveURL(new RegExp(`/${destination}/`));
}

/** The Wiki's desk is its home: the Wiki place, then its home row, leaves Sources or an open page for it. */
async function goToDesk(page: Page) {
  await goTo(page, "library");
  await openWikiPlace(page);
  await page.getByTestId("library-index-home").click();
  await expect(deskLine(page)).toBeVisible();
}

/** Download and prepare, pressed in the setup dialog the desk line opens. */
async function pressDownloadAndPrepare(page: Page) {
  await goToDesk(page);
  await page.getByTestId("meaning-desk-setup").click();
  await page.getByTestId("meaning-setup-primary").click();
  await expect(page.getByTestId("meaning-setup-dialog")).toHaveCount(0);
}

/** The folder chose the built-in model in an earlier launch, so Resume has a source to resume. */
async function seedBuiltinChoice(page: Page) {
  await page.addInitScript(([key, value]) => {
    if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
  }, ["ontology-atlas:vault-vectors:v1", JSON.stringify({ [VAULT_ROOT]: { source: { kind: "builtin" }, paused: false } })]);
}

async function emit(harness: LibraryWorkHarness, page: Page, status: VectorStatus) {
  await harness.emitVectorStatus(page, status);
}

test.describe("search by meaning in the long-work seat", () => {
  test("a pressed preparation follows the person to the map, keeps one card across tabs, and stands down on the desk", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    const harness = await openFolder(page);
    await pressDownloadAndPrepare(page);
    await emit(harness, page, LIBRARY_VECTOR_SCRIPT.preparing);
    await expect(card(page), "the desk is the job's stage").toHaveCount(0);

    await goTo(page, "map");
    await expect(card(page)).toHaveAttribute("data-run-kind", "meaning");
    await expect(card(page)).toHaveAttribute("data-state", "open");
    await expect(page.getByTestId("work-run-figures")).toHaveText("312 of 2,000 files");
    await expect(page.getByTestId("work-run-file")).toHaveAttribute("title", "wiki/architecture.md");
    await expect(page.getByTestId("work-run-line")).toContainText("architecture.md");

    await card(page).evaluate((element) => element.setAttribute("data-probe-identity", "kept"));
    await goTo(page, "architecture");
    await goTo(page, "changes");
    await expect(card(page), "the same element survives two tabs").toHaveAttribute("data-probe-identity", "kept");

    await goToDesk(page);
    await expect(card(page)).toHaveCount(0);
    await expect(deskLine(page)).toContainText("312 of 2,000 files");
  });

  test("a finish with the card open offers Ask a question, which lands in the desk's field; a hidden finish says nothing", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    const harness = await openFolder(page);
    await pressDownloadAndPrepare(page);
    await emit(harness, page, LIBRARY_VECTOR_SCRIPT.preparingMeasured);
    await goTo(page, "map");
    // The finish must land on an open card: the address arrives before the map mounts it.
    await expect(card(page)).toHaveAttribute("data-state", "open");
    await emit(harness, page, LIBRARY_VECTOR_SCRIPT.ready);
    await expect(card(page)).toHaveAttribute("data-phase", "ready");
    await expect(page.getByTestId("work-run-figures")).toHaveText("2,000 files");
    await expect(page.getByTestId("work-run-line")).toHaveText("Ready to search by meaning");
    await page.getByTestId("work-run-ask").click();
    await expect(page).toHaveURL(/\/library\//);
    await expect(page.getByTestId("question-desk-input")).toBeFocused();
    await expect(card(page)).toHaveCount(0);

    await page.getByTestId("meaning-desk-line").waitFor();
    await emit(harness, page, LIBRARY_VECTOR_SCRIPT.stopped);
    await page.getByTestId("meaning-desk-resume").click();
    await emit(harness, page, LIBRARY_VECTOR_SCRIPT.preparingMeasured);
    await goTo(page, "map");
    await page.getByTestId("work-run-hide").click();
    await emit(harness, page, LIBRARY_VECTOR_SCRIPT.ready);
    await goTo(page, "architecture");
    await expect(card(page), "nothing waits unseen").toHaveCount(0);
    await expect(ring(page)).toHaveCount(0);
    await expect(rail(page).getByTestId("app-nav-rail-badge-library")).toHaveCount(0);
  });

});

test.describe("two runs in one seat", () => {
});

/** The card's box, its presses' left edges, and the presses the box cuts. */
async function cardGeometry(page: Page) {
  const box = card(page);
  await waitForAnimationsDone(box);
  return box.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const buttons = [...element.querySelectorAll<HTMLElement>('[data-work-run-layer="current"] button')];
    const presses = buttons.filter((button) => button.dataset.testid !== "work-run-more");
    return {
      size: `${Math.round(rect.width)}x${Math.round(rect.height)}`,
      presses: presses.map((button) => Math.round(button.getBoundingClientRect().left - rect.left)),
      cut: buttons
        .filter((button) => button.scrollWidth > button.clientWidth || button.getBoundingClientRect().right > rect.right - 4)
        .map((button) => button.textContent),
    };
  });
}

// Copy length differs by language and room by window: the smallest window in English and a
// wide one in Korean cover both without the full cross.
for (const [locale, widths] of [["en", [1040]], ["ko", [1512]]] as const) {
  for (const width of widths) {
    test(`keeps one box across every phase of both runs in ${locale} at ${width}, and 1 more running moves no press`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await seedBuiltinChoice(page);
      const harness = await startCheck(page, { locale });
      await goToMap(page);
      // Moru's code comes once the first map is painted, and the card gives up his place in it as he stands.
      await expect(card(page)).toHaveAttribute("data-moru-here", "");
      const sizes = new Map<string, string>();
      const record = async (name: string, phase: string) => {
        await expect(card(page)).toHaveAttribute("data-phase", phase);
        const geometry = await cardGeometry(page);
        sizes.set(name, geometry.size);
        expect(geometry.cut, `${name}: a press is cut`).toEqual([]);
        return geometry;
      };
      await record("check running", "running");

      // Resume is the press that puts the preparation on the card, beside the check still running.
      await emit(harness, page, LIBRARY_VECTOR_SCRIPT.preparing);
      await goToDesk(page);
      await page.getByTestId("meaning-desk-stop").click();
      await page.getByTestId("meaning-desk-resume").click();
      await goToMap(page);
      await emit(harness, page, LIBRARY_VECTOR_SCRIPT.preparingMeasured);
      const more = page.getByTestId("work-run-more");
      await expect(more).toBeVisible();
      const beside = await record("preparing beside the check", "preparing");

      await more.click();
      await page.locator('[id^="work-runs-tab-check:"]').click();
      await page.getByTestId("work-runs-stop").click();
      await page.keyboard.press("Escape");
      await expect(more).toHaveCount(0);
      const alone = await record("preparing alone", "preparing");
      expect(alone.presses, "the presses keep their places when 1 more running goes").toEqual(beside.presses);

      for (const [phase, status] of [
        ["modelDownloading", LIBRARY_VECTOR_SCRIPT.downloading],
        ["modelConverting", LIBRARY_VECTOR_SCRIPT.converting],
        ["waitingTurn", LIBRARY_VECTOR_SCRIPT.waitingTurn],
        ["preparing", LIBRARY_VECTOR_SCRIPT.preparingMeasured],
        ["ready", LIBRARY_VECTOR_SCRIPT.ready],
      ] as const) {
        await emit(harness, page, status);
        await record(phase, phase);
      }
      await emit(harness, page, LIBRARY_VECTOR_SCRIPT.preparing);
      await emit(harness, page, LIBRARY_VECTOR_FAILURES.write);
      await record("failed", "failed");

      const shapes = new Set(sizes.values());
      expect(shapes.size, [...sizes].map(([name, size]) => `${name}: ${size}`).join("\n")).toBe(1);
      test.info().annotations.push({ type: "box", description: `${locale}@${width}: ${[...shapes][0]}` });
    });
  }
}
