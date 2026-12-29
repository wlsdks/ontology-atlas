import { expect, test, type Page } from "@playwright/test";

import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { gitActs, goToPlace, installGitBridge, openGit, ORDER_EDITED, sideRow } from "./git-bridge";

/**
 * The one place to sync, over every place: it stands still from one to the next, holds every fact from
 * the smallest window to a wide one without one covering another, names what a push leaves out and
 * what stops a pull, and lets a person leave and come back to what they were reading.
 */

const WIDTHS: Array<[number, number]> = [
  [1040, 720],
  [1440, 900],
  [2400, 1200],
];

/** The smallest type step, `text-label`; nothing on the Git screen reads smaller. */
const LABEL_PX = 11.5;

const LONG_BRANCH = "feature/checkout-settlement-report-with-a-very-long-name-that-goes-on-and-on-2026-12-22";

/** A document whose diff is longer than any window here. */
const LONG_DIFF = `${[
  "diff --git a/domains/order.md b/domains/order.md",
  "index 1111111..2222222 100644",
  "--- a/domains/order.md",
  "+++ b/domains/order.md",
  "@@ -1,1 +1,121 @@",
  " # Order",
  ...Array.from({ length: 60 }, (_, line) => ["+", `+Paragraph ${line + 1} of what an order means.`]).flat(),
].join("\n")}\n`;

const commit = (shortHash: string, subject: string) => ({
  shortHash,
  hash: shortHash.padEnd(40, "0"),
  subject,
  relativeTime: "2 hours ago",
  isoTime: "2026-09-24T06:00:00.000Z",
  author: "stark",
  files: [{ path: "domains/order.md", status: "modified", kind: "domain", slug: "domains/order", renamedFrom: null }],
});

/** Where the frame stands. */
const places = (page: Page) =>
  page.evaluate(() => {
    const edges = (el: Element, held: readonly ("left" | "top" | "right" | "bottom")[] = ["left", "top", "right", "bottom"]) => {
      const box = el.getBoundingClientRect();
      return held.map((edge) => box[edge]);
    };
    const one = (id: string) => document.querySelector(`[data-testid="${id}"]`)!;
    return {
      branch: edges(one("git-branch")),
      facts: edges(one("git-band-facts")),
      presses: [...one("git-bar").querySelectorAll("button")].flatMap((press) => edges(press)),
      rail: [...document.querySelectorAll('[data-testid^="app-nav-rail-item-"]')].flatMap((tile) => edges(tile)),
    };
  });

for (const [width, height] of WIDTHS) {
  test(`the bar keeps its place from one entry of the sidebar to the next (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installGitBridge(page, { status: { branch: "fix/walk-seams", ahead: 99, changedCount: 1, changes: ORDER_EDITED }, changedFiles: 30 });
    await openGit(page);
    await expect(page.getByTestId("git-repository")).toBeAttached();
    const onChanges = await places(page);
    await goToPlace(page, "ontology");
    await expect(page.getByTestId("atlas-git-workbench")).toBeVisible();
    const onOntology = await places(page);
    for (const [part, before] of Object.entries(onChanges)) {
      const after = onOntology[part as keyof typeof onOntology];
      expect(after, `${part} is drawn on both alike`).toHaveLength(before.length);
      const moved = Math.max(...before.map((edge, index) => Math.abs(edge - after[index]!)));
      expect(moved, `${part} moved with the entry`).toBeLessThanOrEqual(0.1);
    }
  });

  test(`every fact stands whole beside a long branch name (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installGitBridge(page, { status: { branch: LONG_BRANCH, ahead: 104, behind: 0, changedCount: 0, changes: [] }, prePushHook: true });
    await openGit(page);
    await expect(page.getByTestId("git-band-facts")).toHaveText("104 commits to push");
    // A narrow bar leaves it to the hint of Push.
    await expect(page.locator('[data-fact="skips-hook"]')).toBeVisible({ visible: width > 1040 });
    await expect(page.getByTestId("git-push")).toContainText("104");
    await expect(page.getByTestId("git-branch")).toContainText("2026-12-22");
    const read = await page.evaluate((labelPx) => {
      const shown = (el: Element) => el.getClientRects().length > 0;
      const parts = [
        document.querySelector("[data-page-title]")!,
        ...document.querySelectorAll('[data-testid="git-branch"] :is([data-side-name], [data-testid="git-band-facts"])'),
        ...document.querySelectorAll('[data-fact="skips-hook"]'),
        document.querySelector('[data-testid="git-sync"]')!,
        ...document.querySelectorAll('[data-testid="git-side-open"]'),
      ].filter(shown);
      const boxes = parts.map((el) => el.getBoundingClientRect());
      const covered: string[] = [];
      for (let a = 0; a < boxes.length; a += 1)
        for (let b = a + 1; b < boxes.length; b += 1) {
          const [one, two] = [boxes[a]!, boxes[b]!];
          if (one.left < two.right - 0.5 && two.left < one.right - 0.5 && one.top < two.bottom - 0.5 && two.top < one.bottom - 0.5)
            covered.push(`${parts[a]!.textContent} / ${parts[b]!.textContent}`);
        }
      const cut = [...document.querySelectorAll('[data-fact]')].filter(shown).filter((el) => el.scrollWidth > el.clientWidth + 1);
      const small: string[] = [];
      const walker = document.createTreeWalker(document.querySelector('[data-testid="git-page"]')!, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (!node.textContent?.trim() || parent.closest(".sr-only") || !shown(parent)) continue;
        if (Number.parseFloat(getComputedStyle(parent).fontSize) < labelPx) small.push(node.textContent);
      }
      return { covered, cut: cut.map((el) => el.textContent), small, overflowX: document.documentElement.scrollWidth - innerWidth };
    }, LABEL_PX);
    expect(read.covered, "one part of the bar covers another").toEqual([]);
    expect(read.cut, "a fact is cut off").toEqual([]);
    expect(read.small, "text under the label step").toEqual([]);
    expect(read.overflowX).toBeLessThanOrEqual(0);
  });
}

/** The hint as it is drawn; its panel holds the same words once more for a screen reader. */
const branchHint = (page: Page) => page.locator('.atlas-tooltip > [data-testid="git-branch-hint"]');

for (const [width, height] of WIDTHS.slice(0, 2))
  for (const locale of ["en", "ko", "ja", "zh"])
    test(`the branch says where it goes, clear of the presses (${width}, ${locale})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await installGitBridge(page, { status: { branch: LONG_BRANCH, upstream: `origin/${LONG_BRANCH}`, ahead: 2 } });
      await mountDesktopVault(page, locale);
      await page.getByTestId("app-nav-rail-item-git").click();
      await page.getByTestId("git-bar").waitFor();
      await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
      await page.getByTestId("git-branch").hover();
      const hint = branchHint(page);
      await expect(hint).toBeVisible();
      await expect(hint).toHaveText([`${LONG_BRANCH} → origin/${LONG_BRANCH}`]);
      const box = await hint.evaluate(async (text) => {
        const panel = text.closest<HTMLElement>(".atlas-tooltip")!;
        await Promise.all(panel.getAnimations().map((each) => each.finished));
        const { left, right, top, bottom, width: wide } = panel.getBoundingClientRect();
        const beside = [...document.querySelectorAll('[data-testid="git-sync"] button, [data-testid="git-branch"]')];
        const covered = beside.filter((el) => {
          const part = el.getBoundingClientRect();
          return part.width > 0 && part.left < right && left < part.right && part.top < bottom && top < part.bottom;
        });
        return { left, right, wide, cut: panel.scrollWidth - panel.clientWidth, covered: covered.map((el) => el.textContent) };
      });
      expect(box.cut, "words run out of the hint").toBeLessThanOrEqual(0);
      expect(box.wide, "wider than a hint is").toBeLessThanOrEqual(320);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.covered, "the hint lies over a part of the bar").toEqual([]);
    });

test("what lies under the branch's hint takes a press all the same", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await installGitBridge(page, { status: { branch: "main" } });
  await openGit(page);
  await page.getByTestId("git-branch").hover();
  const hint = (await branchHint(page).boundingBox())!;
  const field = page.getByTestId("git-commit-search").or(page.getByTestId("git-commit-title")).first();
  const under = (await field.boundingBox())!;
  expect(hint.x, "the hint is not over the field any more").toBeLessThan(under.x + under.width);
  await page.mouse.move(under.x + under.width - 6, under.y + under.height / 2, { steps: 12 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(field).toBeFocused();
  await expect(branchHint(page)).toHaveCount(0);
});

test("on no branch the hint keeps to the commit, whose own notice says how to get a branch", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installGitBridge(page, { status: { branch: "HEAD", detached: true, upstream: null, ahead: null, behind: null, headShortHash: "f3e793f" } });
  await openGit(page);
  await page.getByTestId("git-branch").hover();
  await expect(branchHint(page)).toHaveText(["f3e793f"]);
});

test("the presses of the bar are one row: one height, one round corner, one line of icons and one of words", async ({ page }) => {
  for (const [width, height] of [[1040, 720], [1728, 1085]] as const) {
    await page.setViewportSize({ width, height });
    if (width === 1040) {
      await installGitBridge(page, { status: { ahead: 2, behind: 3 } });
      await openGit(page);
    }
    await expect(page.getByTestId("git-pull"), "one press at most is due").toHaveAttribute("data-due", "");
    await expect(page.locator("[data-due]")).toHaveCount(1);
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="git-sync"] button, [data-testid="git-branch-acts"] button')].map((press) => {
        const box = press.getBoundingClientRect();
        const middle = (el: Element) => { const { top, bottom } = el.getBoundingClientRect(); return Math.round(top + bottom); };
        return [box.top, box.height, getComputedStyle(press).borderRadius, getComputedStyle(press).borderTopWidth, middle(press.querySelector("svg")!), middle(press.lastElementChild!)].join(" ");
      }),
    );
    expect(rows).toHaveLength(5);
    expect(new Set(rows).size, rows.join("\n")).toBe(1);
  }
});

test("the bar says that Push skips the pre-push hook, and the press says it whole to the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installGitBridge(page, { status: { ahead: 2 }, prePushHook: true });
  await openGit(page);
  await expect(page.locator('[data-fact="skips-hook"]')).toHaveText("Skips the pre-push hook");
  const push = page.getByTestId("git-push");
  // Chromium shows focus rings, and so the hint, only after a key was the last input.
  await page.keyboard.press("Tab");
  await push.focus();
  await expect(page.getByRole("tooltip").filter({ hasText: "pre-push" }).first()).toBeVisible();
});

test("a refused Pull names both files in its way, whole", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await installGitBridge(page, {
    status: { ahead: 0, behind: 2, changedCount: 1, changes: ORDER_EDITED },
    pull: { answer: { ok: false, inWay: ["docs/ontology/capabilities/settlement-report.md", "notes/release.md"] } },
  });
  await openGit(page);
  await page.getByTestId("git-pull").click();
  const answer = page.getByTestId("git-answer");
  await expect(answer).toContainText("docs/ontology/capabilities/settlement-report.md, notes/release.md");
  expect(await answer.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]), "the answer is cut off").toEqual([0, 0]);
  expect(await gitActs(page)).toEqual(["git_pull"]);
});

test("a refused Pull reads to its last word, the setting that stopped it", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await installGitBridge(page, { status: { ahead: 0, behind: 1 }, pull: { error: "network-local-command-config: remote.<name>.uploadpack" } });
  await openGit(page);
  await page.getByTestId("git-pull").click();
  const answer = page.getByTestId("git-answer");
  await expect(answer).toContainText("remote.<name>.uploadpack");
  expect(await answer.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])).toEqual([0, 0]);
});

test("a press that cannot act keeps the focus and says why, and starts nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installGitBridge(page, { status: { ahead: 1, behind: 1 } });
  await openGit(page);
  const push = page.getByTestId("git-push");
  await push.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("git-bar-told")).toHaveText("Pull first, then you can push.");
  await expect(push).toBeFocused();
  expect(await gitActs(page)).toEqual([]);
});

test("leaving Git and coming back finds the entry, the open commit and its place", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installGitBridge(page, {}, { commits: [commit("c0ffee1", "Say when an order ships"), commit("c0ffee2", "Explain a declined payment")], documentDiffs: { "domains/order.md": LONG_DIFF } });
  await openGit(page);
  await goToPlace(page, "ontology");
  const commits = page.getByTestId("atlas-git-history-item");
  await commits.nth(1).click();
  await expect(commits.nth(1)).toHaveAttribute("aria-expanded", "true");
  const reader = page.getByTestId("atlas-git-evidence");
  await expect(page.getByTestId("atlas-git-history-detail")).toBeVisible();
  await expect(page.getByText("Paragraph 60 of what an order means.")).toBeAttached();
  const scrolled = await reader.evaluate((el) => {
    const scroller = [el, ...el.querySelectorAll("*")].find((part) => part.scrollHeight > part.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(part).overflowY));
    if (!scroller) return 0;
    scroller.scrollTop = 480;
    return scroller.scrollTop;
  });
  expect(scrolled, "the reader has nothing to scroll, so this proves nothing").toBe(480);

  await page.getByTestId("app-nav-rail-item-library").or(page.getByTestId("app-nav-rail-item-architecture")).first().click();
  await expect(page.getByTestId("git-page")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();

  await expect(page).toHaveURL(/[?&]tab=ontology/);
  await expect(sideRow(page, "ontology")).toHaveAttribute("aria-current", "true");
  await expect(commits.nth(1)).toHaveAttribute("aria-expanded", "true");
  await expect
    .poll(() => reader.evaluate((el) => Math.max(...[el, ...el.querySelectorAll("*")].map((part) => part.scrollTop))))
    .toBe(scrolled);
});
