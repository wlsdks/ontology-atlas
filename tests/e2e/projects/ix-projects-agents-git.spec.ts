import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { RUNTIME, activeTestId, box } from "./ix-projects-agents-git-harness";

test.describe("interaction sweep — projects, agents, git", () => {
  test.beforeEach(async ({ page }) => {
    await installDesktopRailRuntime(page, {}, { fast: [RUNTIME], probed: [RUNTIME] });
    await mountDesktopVault(page);
  });

  for (const entry of ["rail", "direct"] as const) {
    test(`Git arrival through ${entry} places the next keyboard step inside its page`, async ({ page }) => {
      if (entry === "rail") await page.getByTestId("app-nav-rail-item-git").click();
      else await page.goto("/ko/git/?focus=main&guides=off");
      await expect(page.getByTestId("git-page")).toBeVisible();
      await expect(page.getByTestId("git-page")).toHaveAttribute("data-stage", "ready");
      await expect.poll(() => page.getByTestId("git-page").evaluate((main) => {
        const active = document.activeElement;
        return active === main || (active?.matches("h1") === true && main.contains(active));
      })).toBe(true);
      await page.keyboard.press("Tab");
      expect(await page.getByTestId("git-page").evaluate((main) => main.contains(document.activeElement))).toBe(true);
      await expect(page).not.toHaveURL(/[?&]focus=main/);
    });
  }

  test("git's discard keeps its document's lines, takes focus, closes on Escape and hands focus back", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 949 });
    await page.goto("/ko/git/?tab=ontology&guides=off");
    const discard = page.getByTestId("atlas-git-discard");
    await expect(discard).toBeVisible({ timeout: 30_000 });
    const reader = page.getByTestId("atlas-git-change-groups");
    const doorBox = await box(discard);

    await discard.click();
    const step = page.getByTestId("atlas-git-discard-step");
    await expect(step).toBeVisible();
    expect(await activeTestId(page), "the discard step took no focus").toBe("atlas-git-discard-cancel");
    const stepBox = await box(step);
    // The reader header's content box: the step lines up with the document's name and path.
    const headerBox = await reader.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      const left = Number.parseFloat(css.paddingLeft);
      return { x: Math.round(r.left + left), width: Math.round(r.width - left - Number.parseFloat(css.paddingRight)) };
    });
    // One slot: under the metadata, left-aligned, the column's full width (the restore shape).
    expect(Math.abs(stepBox.x - headerBox.x), "the discard card is not left-aligned with its document").toBeLessThanOrEqual(1);
    expect(Math.abs(stepBox.width - headerBox.width), "the discard card does not span its document").toBeLessThanOrEqual(1);
    const confirm = await box(page.getByTestId("atlas-git-discard-confirm"));
    const cancel = await box(page.getByTestId("atlas-git-discard-cancel"));
    expect([confirm.height, cancel.height, doorBox.height]).toEqual([32, 32, 32]);
    expect(new Set([confirm.fontSize, cancel.fontSize, doorBox.fontSize]).size, "the discard pair and its door use two type sizes").toBe(1);

    await page.keyboard.press("Escape");
    await expect(step).toHaveCount(0);
    expect(await activeTestId(page), "Escape dropped focus").toBe("atlas-git-discard");
  });

  test("an info hint opened by keyboard focus closes on Escape and keeps the focus", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/ko/agents/?tab=agents&guides=off");
    const note = page.getByTestId("app-settings-runtimes-disk-note");
    await expect(note).toBeAttached({ timeout: 30_000 });
    const panel = page.getByRole("tooltip").filter({ has: note });
    const button = panel.locator("..").getByRole("button");
    await button.focus();
    await expect.poll(() => panel.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    // Shown by focus, the panel must not catch clicks meant for the rows it covers.
    expect(await panel.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
    await page.keyboard.press("Escape");
    await expect.poll(() => panel.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
    await expect(button, "Escape moved focus off the hint").toBeFocused();
  });

  test("the add-connector dialog hands focus back to its opener, and an empty search answers first", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/ko/agents/?tab=mcp&mcp=connectors&guides=off");
    const opener = page.getByTestId("connectors-add-open");
    await expect(opener).toBeVisible({ timeout: 30_000 });
    await opener.focus();
    await page.keyboard.press("Enter");
    const search = page.getByTestId("connectors-search");
    await expect(search).toBeFocused();

    await search.fill("zzzqq");
    const none = page.getByTestId("connectors-add-none");
    await expect(none).toBeVisible();
    // No particle that fits only vowel-final queries: the sentence reads right after any word.
    await expect(none).toContainText("「zzzqq」에 맞는 게 없어요");
    await expect(page.getByTestId("connectors-found-section")).toHaveCount(0);
    const groups = await box(page.getByTestId("connectors-add-groups"));
    const noneBox = await box(none);
    expect(noneBox.y - groups.y, "the empty answer is not the first thing in the list").toBeLessThanOrEqual(1);

    // One door to the by-hand form: the card's, not the card's and the fold's.
    const noneCustom = page.getByTestId("connectors-add-none-custom");
    await expect(noneCustom).toBeVisible();
    await expect(page.getByTestId("connectors-custom-toggle"), "two doors to the same form").toHaveCount(0);
    await noneCustom.click();
    await expect(page.getByTestId("connectors-custom-name"), "the door left the keyboard behind").toBeFocused();
    await expect(noneCustom, "the used door stayed on screen").toHaveCount(0);
    await expect(page.getByTestId("connectors-custom-toggle")).toHaveAttribute("aria-expanded", "true");
    // The form's two adds are one step, and it speaks in the dialog's own register.
    const variableAdd = await box(page.getByTestId("connectors-custom-variable-add"));
    const customAdd = await box(page.getByTestId("connectors-custom-add"));
    expect([variableAdd.height, variableAdd.fontSize]).toEqual([customAdd.height, customAdd.fontSize]);
    await expect(page.getByTestId("connectors-add-dialog")).not.toContainText("십시오");

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("connectors-add-dialog")).toHaveCount(0);
    expect(await activeTestId(page), "closing the dialog dropped focus").toBe("connectors-add-open");

    await opener.click();
    await page.getByTestId("connectors-add-close").click();
    await expect(page.getByTestId("connectors-add-dialog")).toHaveCount(0);
    expect(await activeTestId(page)).toBe("connectors-add-open");
  });
});
