import { createHash } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * The Sources home's progress band and its state presses, drawn from a real folder: 37 sources, 10
 * with a wiki page dated on three days, 27 waiting; four of the waiting ones and two of the written
 * ones carry Hangul names, so a Hangul search narrows a filtered list.
 */

const TOTAL = 37;
const COMPILED = 10;
const HANGUL_WAITING = 4;
const HANGUL_COMPILED = 2;

function localDate(daysAgo: number): string {
  const day = new Date(Date.now() - daysAgo * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

function oneSourceVault(): Record<string, string> {
  const path = "sources/refund-policy-2026.md";
  const body = "# Refund policy\n\nRefunds close after 30 days.\n";
  return {
    "project.md": "---\nkind: project\nslug: one-demo\ntitle: One demo\n---\n\n# One demo\n",
    [path]: body,
    "wiki/refund-policy.md": [
      "---",
      "title: Refund policy, 2026",
      "created_by: agent:claude",
      `compiled_at: ${localDate(0)}`,
      "sources:",
      `  - ${path}`,
      "source_hash:",
      `  ${path}: ${createHash("sha256").update(body).digest("hex")}`,
      "status: draft",
      "summary: Refunds close after 30 days.",
      "---",
      "",
      "## Summary",
      "",
      "Refunds close after 30 days.",
      "",
      "## Facts",
      "",
      `- Thirty days. [[src:${path}#p1]]`,
      "",
      "## Decisions",
      "",
      "## Open questions",
      "",
      "## Not in sources",
      "",
    ].join("\n"),
  };
}

function buildVault(): Record<string, string> {
  const files: Record<string, string> = {
    "project.md": "---\nkind: project\nslug: progress-demo\ntitle: Progress demo\n---\n\n# Progress demo\n",
  };
  for (let i = 0; i < TOTAL; i += 1) {
    const compiled = i < COMPILED;
    const hangul = compiled ? i < HANGUL_COMPILED : i < COMPILED + HANGUL_WAITING;
    const name = `${hangul ? "회의록" : "memo"}-${String(i + 1).padStart(2, "0")}.md`;
    const path = `sources/${name}`;
    const body = `# ${name}\n\nOne decision, one figure.\n`;
    files[path] = body;
    if (!compiled) continue;
    const hash = createHash("sha256").update(body).digest("hex");
    files[`wiki/page-${i + 1}.md`] = [
      "---",
      `title: Page ${i + 1}`,
      "created_by: agent:claude",
      `compiled_at: ${localDate([4, 2, 0][i % 3]!)}`,
      "sources:",
      `  - ${path}`,
      "source_hash:",
      `  ${path}: ${hash}`,
      "status: draft",
      "summary: One decision.",
      "---",
      "",
      "## Summary",
      "",
      "One decision.",
      "",
      "## Facts",
      "",
      `- A figure. [[src:${path}#p1]]`,
      "",
      "## Decisions",
      "",
      "## Open questions",
      "",
      "## Not in sources",
      "",
    ].join("\n");
  }
  return files;
}

async function openSources(page: Page, { vault = buildVault(), locale = "en" }: { vault?: Record<string, string>; locale?: string } = {}) {
  // Tall enough that the windowed list draws every row, so a count of rows is a count of the list.
  await page.setViewportSize({ width: 1440, height: 2000 });
  await installDesktopRailRuntime(page, vault, undefined, { replaceFixture: true, writable: true });
  await mountDesktopVault(page, locale);
  await page.goto(`/${locale}/library/?tab=sources`);
  await page.locator('[data-testid="library-page"][data-library-state="nothing-open"]').waitFor({ timeout: 25_000 });
  // Hashes are read lazily; the band counts once no source is still being checked.
  await expect(page.getByTestId("library-source-states-checking")).toHaveCount(0, { timeout: 25_000 });
}

const rows = (page: Page) => page.getByTestId("library-source-list").locator("li > button[data-row-index]");

test.describe("source progress on the Sources home", () => {
  test("a state press filters the list; Show all and Escape clear it", async ({ page }) => {
    await openSources(page);
    await expect(rows(page)).toHaveCount(TOTAL);
    const band = page.getByTestId("library-progress");

    // The presses live in the band, in bar order; the column draws no state line of its own.
    await expect(band.getByTestId("library-source-states")).toBeVisible();
    await expect(page.getByTestId("library-index").getByTestId("library-source-states")).toHaveCount(0);
    const order = await band.locator("[data-testid^='library-source-states-'][aria-pressed]").evaluateAll((presses) =>
      presses.map((press) => press.getAttribute("data-testid")),
    );
    expect(order).toEqual(["library-source-states-compiled", "library-source-states-not-compiled"]);

    const waiting = page.getByTestId("library-source-states-not-compiled");
    await expect(waiting).toHaveText(new RegExp(`^no wiki page\\D*${TOTAL - COMPILED}$`));
    await waiting.click();
    await expect(waiting).toHaveAttribute("aria-pressed", "true");
    await expect(rows(page)).toHaveCount(TOTAL - COMPILED);
    await expect(page.getByTestId("library-source-state-compiled")).toHaveCount(0);

    // The clear press is a glyph whose name is the Show all sentence.
    const all = page.getByTestId("library-source-states-all");
    await expect(all).toHaveAccessibleName(`Show all ${TOTAL}`);
    await expect(all).toHaveAttribute("title", `Show all ${TOTAL}`);
    await all.click();
    await expect(rows(page)).toHaveCount(TOTAL);
    await expect(waiting).toHaveAttribute("aria-pressed", "false");
    // At rest its slot stays, invisible and out of reach.
    await expect(all).toHaveAttribute("aria-hidden", "true");
    await expect(all).toHaveAttribute("tabindex", "-1");

    // Escape clears it too.
    await waiting.click();
    await expect(rows(page)).toHaveCount(TOTAL - COMPILED);
    await page.keyboard.press("Escape");
    await expect(rows(page)).toHaveCount(TOTAL);
    await expect(waiting).toHaveAttribute("aria-pressed", "false");

    await page.getByTestId("library-source-states-compiled").click();
    await expect(rows(page)).toHaveCount(COMPILED);
    await page.keyboard.press("Escape");

    // The filter narrows what the search left; the counts are the folder's, and so is Show all.
    await page.getByTestId("library-search").fill("회의록");
    await expect(page.getByTestId("library-source-list")).not.toHaveAttribute("data-phase", "reading");
    await expect(rows(page)).toHaveCount(HANGUL_WAITING + HANGUL_COMPILED);
    await waiting.click();
    await expect(rows(page)).toHaveCount(HANGUL_WAITING);
    await expect(all).toHaveAccessibleName(`Show all ${TOTAL}`);
    await all.click();
    await expect(rows(page)).toHaveCount(HANGUL_WAITING + HANGUL_COMPILED);
  });

  for (const locale of ["en", "ko"]) {
    /*
     * The home is exactly the band and the overview, at every desktop width: the band is 124px
     * beside the panel and 136px when the pane stacks, its last cell stands on the panel's edges,
     * the overview takes the rest of the pane with no canvas, and nothing overflows.
     */
    test(`one source reads 100% with no chart, and the home is band and overview (${locale})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openSources(page, { vault: oneSourceVault(), locale });
      const band = page.getByTestId("library-progress");
      await expect(band.getByTestId("library-progress-percent")).toHaveText("100%");
      // The noun follows the total and the verb the count.
      if (locale === "en") await expect(band.getByTestId("library-progress-sentence")).toHaveText("1 of 1 source has a wiki page");
      await expect(band.getByTestId("library-progress-chart")).toHaveCount(0);
      // One state has no legend: the number, the sentence and the bar say it. Its row stays as a reserve.
      await expect(band.getByTestId("library-source-states")).toHaveCount(0);
      expect((await band.getByTestId("library-source-states-reserve").boundingBox())!.height).toBe(24);
      // The app's smallest window, where the pane stacks, and one wide window.
      for (const width of [1040, 1920]) {
        await page.setViewportSize({ width, height: 901 });
        await expect(page.getByTestId("sources-overview")).toBeVisible();
        // Reduced motion leaves every property a near-zero transition, so a new height lands one frame after the resize.
        await expect.poll(async () => (await band.boundingBox())!.height, { message: `band at ${width}` }).toBe(width >= 1512 ? 124 : 136);
        const geometry = await page.evaluate(() => {
          const box = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect() ?? null;
          const overflow = [...document.querySelectorAll('[data-testid="library-progress"] *, [data-testid="sources-overview"] *, [data-testid="library-doors"] *')]
            .filter((node) => (node as HTMLElement).offsetWidth > 0)
            // A page sheet's format tab sits past its paper edge by design; it is a drawing, not cut text.
            .filter((node) => !node.closest('.sr-only, [data-testid="library-progress-bar"], [data-sheet]'))
            .filter((node) => node.scrollWidth > node.clientWidth + 0.5)
            .map((node) => node.getAttribute("data-testid") ?? node.tagName);
          const action = box("library-progress-action")!;
          const panel = box("sources-panel")!;
          return {
            band: box("library-progress")!.height,
            actionOffPanel: Math.max(Math.abs(action.left - panel.left), Math.abs(action.right - panel.right)),
            overview: box("sources-overview")!.height,
            pane: box("library-reader-landing")!.height,
            canvases: document.querySelectorAll('[data-testid="library-reader-landing"] canvas').length,
            overflow,
          };
        });
        expect(geometry.band, `band at ${width}`).toBe(width >= 1512 ? 124 : 136);
        if (width >= 1512) expect(geometry.actionOffPanel, `the action cell on the panel's edges at ${width}`).toBeLessThanOrEqual(0.5);
        expect(geometry.overview / geometry.pane, `overview share at ${width}`).toBeGreaterThanOrEqual(0.75);
        expect(geometry.canvases, `canvases at ${width}`).toBe(0);
        expect(geometry.overflow, `overflow at ${width}`).toEqual([]);
        // No work lane above the pane and no doors row inside it: the doors are in the page header.
        await expect(page.getByTestId("library-work-lane")).toHaveCount(0);
        await expect(page.getByTestId("library-home-strip")).toHaveCount(0);
        await expect(page.getByTestId("library-doors")).toBeVisible();
        await expect(page.getByTestId("library-questions-open")).toHaveCount(1);
        // The header's pills cast no shadow across its border into the band.
        const shadows = await page.getByTestId("library-doors").locator("button").evaluateAll((buttons) =>
          buttons.filter((button) => (button as HTMLElement).offsetWidth > 0).map((button) => getComputedStyle(button).boxShadow),
        );
        expect(shadows.length).toBeGreaterThan(0);
        // Tailwind composes `shadow-none` as transparent layers; each layer must draw nothing.
        const drawn = shadows.flatMap((shadow) => (shadow === "none" ? [] : shadow.split(/,(?![^(]*\))/)))
          .filter((layer) => !layer.includes("rgba(0, 0, 0, 0)"));
        expect(drawn).toEqual([]);
        // No chevron disclosure anywhere on the Sources home.
        await expect(page.getByTestId("library-reader-landing").locator("svg.lucide-chevron-down, svg.lucide-chevron-right")).toHaveCount(0);
      }
    });
  }

});
