import { expect, test, type Locator, type Page } from "@playwright/test";

import { readFileSync } from "node:fs";

import type { workRuns } from "../../../src/features/work-run";
import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness } from "../library-work-harness";
import { waitForAnimationsDone, waitForBoxStill } from "../settle";
import { goToMap, startCheck } from "../library/library-check-run-fixture";

/** Nine points across the card: each must hit the card itself, not a surface drawn over it. */
async function topmostAtNinePoints(card: Locator) {
  return card.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const misses: string[] = [];
    for (const x of [0.1, 0.5, 0.9]) for (const y of [0.15, 0.5, 0.85]) {
      const hit = document.elementFromPoint(box.left + box.width * x, box.top + box.height * y);
      if (!hit || !element.contains(hit)) misses.push(`${x},${y}: ${hit?.getAttribute("data-testid") ?? hit?.tagName ?? "nothing"}`);
    }
    return misses;
  });
}

/** Controls a person can reach outside the card whose centre the card is drawn over; a closed dock's are inert. */
function controlsUnderCard(card: Locator) {
  return card.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [role='button'], [role='tab']")]
      .filter((control) => !element.contains(control) && !control.closest("[inert], [aria-hidden='true']"))
      .flatMap((control) => {
        const rect = control.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return [];
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (x < box.left || x > box.right || y < box.top || y > box.bottom) return [];
        const hit = document.elementFromPoint(x, y);
        return hit && element.contains(hit) ? [`${control.getAttribute("data-testid") ?? control.textContent?.trim() ?? control.tagName}`] : [];
      });
  });
}

const overlaps = (a: DOMRect | null, b: DOMRect | null) =>
  a !== null && b !== null && a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** The smallest window the app allows and one wide one. */
const SIZES = [
  { width: 1040, height: 720 },
  { width: 1920, height: 1080 },
] as const;

test.describe("the work card in the shell's notice seat", () => {
  for (const size of SIZES) {
    test(`at ${size.width}×${size.height} stands down on Check results, covers nothing, sits under no notice, and the update waits for it`, async ({ page }) => {
      await page.setViewportSize(size);
      const harness = await startCheck(page, { offerUpdate: true });
      await expect(page.getByTestId("work-run-card"), "the Library outside Check results is elsewhere").toBeVisible();

      await page.getByTestId("library-open-report").click();
      await expect(page.getByTestId("library-check-stage")).toBeVisible();
      await expect(page.getByTestId("work-run-card")).toHaveCount(0);

      await goToMap(page);
      const card = page.getByTestId("work-run-card");
      await expect(card).toHaveAttribute("data-state", "open");
      await waitForAnimationsDone(card);
      expect(await topmostAtNinePoints(card), "something covers the card").toEqual([]);
      await expect.poll(() => controlsUnderCard(card), { message: "the card covers a control of the map" }).toEqual([]);
      await expect(page.getByTestId("app-update-toast")).toHaveCount(0);

      await harness.mutateSource(page, "wiki/alpha.md", "---\ntitle: Alpha\n---\n\nEdited elsewhere.\n");
      const notice = page.locator("[data-sonner-toast]").first();
      await expect(notice, "an edit made outside Atlas raises a notice").toBeVisible();
      await waitForAnimationsDone(notice);
      expect(overlaps(await notice.boundingBox() as DOMRect | null, await card.boundingBox() as DOMRect | null), "the notice stands over the card").toBe(false);
      expect(await topmostAtNinePoints(card), "the notice covers the card").toEqual([]);

      await page.getByTestId("work-run-hide").click();
      await expect(card).toHaveCount(0);
      await expect(page.getByTestId("app-update-toast"), "the update notice takes the seat once the card is put away").toBeVisible();
      await expect.poll(() => controlsUnderCard(page.getByTestId("app-update-toast")), { message: "the update notice covers a control of the map" }).toEqual([]);
    });
  }

  test("stays under a press while a panel arrives beside it, and steps aside on the release", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    await startCheck(page);
    await goToMap(page);
    const card = page.getByTestId("work-run-card");
    await waitForAnimationsDone(card);
    const press = async (target: Locator) => {
      await target.hover();
      await page.mouse.down();
    };
    const panel = (arrives: boolean) => page.evaluate(async (add) => {
      const frame = document.querySelector('[data-testid="work-run-live"]')!.parentElement!;
      if (add) {
        const wall = document.createElement("div");
        wall.id = "arriving-panel";
        wall.dataset.toastWall = "right";
        wall.style.cssText = "position:fixed;top:0;right:0;width:320px;height:100%;pointer-events:none";
        frame.append(wall);
      } else document.getElementById("arriving-panel")!.remove();
      for (let frames = 0; frames < 10; frames += 1) await new Promise(requestAnimationFrame);
    }, arrives);
    const stood = (await card.boundingBox())!;

    await press(card.getByTestId("work-run-title"));
    await panel(true);
    expect(await card.boundingBox(), "the pressed card keeps its place").toEqual(stood);
    await page.mouse.up();
    await expect.poll(async () => (await card.boundingBox())!.x, { message: "the released card steps aside" }).toBeLessThanOrEqual(stood.x - 300);
    await panel(false);
    await expect.poll(async () => (await card.boundingBox())!.x).toBe(stood.x);

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await panel(true);
    const gliding = (await card.boundingBox())!;
    // It goes on to the left before the press lands, so its left end is the part still under the pointer.
    await page.mouse.move(gliding.x + 24, gliding.y + 24);
    await page.mouse.down();
    const caught = await card.boundingBox();
    await panel(false);
    expect(await card.boundingBox(), "a card pressed on its way stops there").toEqual(caught);
    await page.mouse.up();
    await expect.poll(async () => (await card.boundingBox())!.x).toBe(stood.x);

    await press(card.getByTestId("work-run-hide"));
    await panel(true);
    await page.mouse.up();
    await expect(card, "the press on Hide counts").toHaveCount(0);
  });

  // English runs longest and Korean wraps as CJK does; Japanese and Chinese add no other shape.
  for (const locale of ["en", "ko"] as const) {
    test(`says whole in ${locale} that an update needs a newer macOS, and offers nothing to install`, async ({ page }) => {
      await page.setViewportSize({ width: 1040, height: 720 });
      await startCheck(page, { offerUpdate: true, updateNeedsMacOS: "26.0.1", locale });
      await goToMap(page);
      await page.getByTestId("work-run-hide").click();
      const notice = page.getByTestId("app-update-toast");
      await expect(notice).toHaveAttribute("data-phase", "unsupported");
      await waitForAnimationsDone(notice);
      await expect(notice.getByTestId("app-update-title")).toContainText("macOS 26.0.1");
      await expect(notice.getByTestId("app-update-action")).toHaveCount(0);
      const cut = await notice.evaluate((element) =>
        ["app-update-title", "app-update-detail"].flatMap((id) => {
          const line = element.querySelector<HTMLElement>(`[data-update-layer="current"] [data-testid="${id}"]`);
          if (!line) return [`${id}: missing`];
          return line.scrollWidth > line.clientWidth || line.scrollHeight > line.clientHeight ? [`${id}: ${line.textContent}`] : [];
        }));
      expect(cut, "the notice cuts its sentence").toEqual([]);
    });

    test(`says an unreadable report whole in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 1512, height: 900 });
      const harness = await startCheck(page, { locale });
      await goToMap(page);
      await harness.answer(page, "Prose with no list in it.");
      const card = page.getByTestId("work-run-card");
      await expect(card).toHaveAttribute("data-phase", "unreadable");
      await waitForAnimationsDone(card);
      const cut = await card.evaluate((element) =>
        ["work-run-title", "work-run-detail"].flatMap((id) => {
          const line = element.querySelector<HTMLElement>(`[data-work-run-layer="current"] [data-testid="${id}"]`);
          if (!line) return [`${id}: missing`];
          return line.scrollWidth > line.clientWidth || line.scrollHeight > line.clientHeight ? [`${id}: ${line.textContent}`] : [];
        }));
      expect(cut, "the card cuts its sentence").toEqual([]);
    });
  }
});

type ProbeWindow = { __atlasWorkRuns?: typeof workRuns };

/** A folder whose map holds no concept yet, where the start steps stand under the card. */
const MAPPING_FILES = { "README.md": "# Launch\n\nHow the launch is built.\n" };

/**
 * Opens the folder with `?e2e`, so the session's runs answer the test, and plants a mapping run on
 * its second request: the row that drives one belongs to the map conversation, not to this card.
 */
async function plantMappingRun(page: Page, locale = "en") {
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, { files: MAPPING_FILES });
  await page.goto(`/${locale}/?e2e=1`);
  await page.getByTestId("first-run-open").click();
  const mapHeading = (JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as { navRail: { map: string } }).navRail.map;
  await expect(page.getByRole("heading", { name: mapHeading, level: 1 })).toBeVisible({ timeout: 30_000 });
  // A mapping run carries the open folder's root path, as the map's conversation keys it.
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as ProbeWindow).__atlasWorkRuns?.read().folderRoot))).toBe(true);
  return page.evaluate(() => {
    const runs = (window as unknown as ProbeWindow).__atlasWorkRuns!;
    const folder = runs.read().folderRoot!;
    const figures = (uncovered: number, percent: number) => ({ abilitiesUncovered: uncovered, abilitiesTotal: 1240, share: { mapped: 1240 - uncovered, total: 1240, percent } });
    const now = Date.now();
    runs.beginMapping({ folder, folderName: "launch", project: "project", agent: "Claude Code", figures: figures(1012, 18), startedAt: now - 130_000 });
    runs.endMappingBatch(folder, { outcome: { kind: "completed" }, figures: figures(828, 33), draft: false, at: now - 10_000 });
    runs.observeMappingWork(folder, { kind: "reading", label: null, target: "src/routes/checkout/payment-intent.ts", asking: false }, now);
    return folder;
  });
}

test.describe("a mapping run in the notice seat", () => {
  for (const size of SIZES) {
    test(`at ${size.width}×${size.height} covers no control while it runs and once a request put nothing new on the map`, async ({ page }) => {
      await page.setViewportSize(size);
      const folder = await plantMappingRun(page);
      const card = page.getByTestId("work-run-card");
      await expect(card).toHaveAttribute("data-run-kind", "mapping");
      await waitForAnimationsDone(card);
      // The start screen rises clear of the card a frame after it lands, gliding unless the launch
      // cover still holds transitions off; read what lies under the card once it rests.
      await waitForBoxStill(page.getByTestId("map-start"));
      expect(await topmostAtNinePoints(card), "something covers the card").toEqual([]);
      await expect.poll(() => controlsUnderCard(card), { message: "the running card covers a control" }).toEqual([]);

      await page.evaluate((key) => {
        const runs = (window as unknown as ProbeWindow).__atlasWorkRuns!;
        const figures = { abilitiesUncovered: 828, abilitiesTotal: 1240, share: { mapped: 412, total: 1240, percent: 33 } };
        runs.endMappingBatch(key, { outcome: { kind: "completed" }, figures, draft: false, at: Date.now() });
      }, folder);
      await expect(card).toHaveAttribute("data-phase", "stopped");
      await expect(card.getByTestId("work-run-continue")).toBeVisible();
      await waitForAnimationsDone(card);
      expect(await topmostAtNinePoints(card), "something covers the stopped card").toEqual([]);
      expect(await controlsUnderCard(card), "the stopped card covers a control").toEqual([]);
      const cut = await card.evaluate((element) =>
        [...element.querySelectorAll<HTMLElement>('[data-work-run-layer="current"] button')].flatMap((button) => {
          const box = button.getBoundingClientRect();
          const frame = element.getBoundingClientRect();
          return box.right > frame.right || button.scrollWidth > button.clientWidth ? [button.textContent ?? ""] : [];
        }));
      expect(cut, "a door runs past the card").toEqual([]);
    });
  }
  test("rises again when the card moves up without a glide", async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    await plantMappingRun(page);
    const card = page.getByTestId("work-run-card");
    await waitForAnimationsDone(card);
    await waitForBoxStill(page.getByTestId("map-start"));
    await expect.poll(() => controlsUnderCard(card)).toEqual([]);
    const stood = (await card.boundingBox())!;

    await page.addStyleTag({ content: "[data-work-run-card] { transition: none !important; }" });
    await page.evaluate(() => {
      const line = document.createElement("div");
      line.dataset.toastWall = "bottom";
      line.style.cssText = "position:fixed;right:0;bottom:0;width:400px;height:120px;pointer-events:none";
      document.querySelector('[data-testid="work-run-live"]')!.parentElement!.append(line);
    });
    await expect.poll(async () => (await card.boundingBox())!.y, { message: "the card rises above the line" }).toBeLessThan(stood.y);
    await expect.poll(() => controlsUnderCard(card), { message: "the risen card covers a control" }).toEqual([]);
  });
});
