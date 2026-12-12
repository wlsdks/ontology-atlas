import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * The sync track's drawing at the window floor and the desk width: two lanes of one height, the
 * three columns side by side without overlap, every press on top of the lane line it sits on,
 * Pull's reach named once under it in a subfolder vault, the stations and captions on shared edges,
 * no text under the label step, and the order badges: numbered only when Pull is a fast-forward
 * (nothing committed to send), never when commits wait on both sides.
 */

/** The smallest type step, `text-label`; nothing on the Git screen reads smaller. */
const LABEL_PX = 11.5;

const CHANGES = [
  { path: "domains/order.md", status: "modified", kind: "domain", slug: "domains/order", renamedFrom: null },
  { path: "domains/billing.md", status: "modified", kind: "domain", slug: "domains/billing", renamedFrom: null },
];

const SIZES: Array<[number, number]> = [
  [1040, 720],
  [1512, 900],
];

for (const [width, height] of SIZES) {
  test(`the track's lanes, columns and presses hold their places (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installDesktopRailRuntime(page, {}, undefined, {
      // The vault is a subfolder of its repository, so Pull may change files outside it.
      gitStatus: { changedCount: 2, changes: CHANGES, ahead: 0, behind: 2, headHash: "f".repeat(40), repoRoot: "/Users/probe" },
    });
    await mountDesktopVault(page);
    await page.getByTestId("app-nav-rail-item-git").click();
    const track = page.getByTestId("atlas-git-track");
    await expect(track).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("html.route-crossfade")).toHaveCount(0);
    await expect(page.getByTestId("atlas-git-history-item").first()).toBeVisible({ timeout: 60_000 });

    const geometry = await track.evaluate((root, labelPx) => {
      const rect = (el: Element | null) => el?.getBoundingClientRect() ?? null;
      const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
      const laneLines = root.querySelectorAll("[data-lane]");
      const lanes = getComputedStyle(laneLines[0]!.parentElement!).gridTemplateRows.split(" ").map((row) => Math.round(Number.parseFloat(row)));
      const local = rect(q("git-track-local"))!;
      const remote = rect(q("git-track-remote"))!;
      const lanesBox = rect(root.querySelector("[data-lane]")?.parentElement ?? null)!;
      const onTop = (id: string) => {
        const el = q(id);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && el.contains(hit);
      };
      const caption = q("atlas-git-remote-pull-caption") as HTMLElement | null;
      /** Where a station's ink starts: its state mark, or its numeral when the count is zero. */
      const inkLeft = (id: string) => q(id)?.firstElementChild?.getBoundingClientRect().left ?? Number.NaN;
      const workbench = q("atlas-git-workbench")!;
      const walker = document.createTreeWalker(workbench, NodeFilter.SHOW_TEXT);
      const sizes: Array<[string, number]> = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (!node.textContent?.trim() || parent.closest(".sr-only, [aria-hidden='true'], .invisible")) continue;
        if (!parent.getClientRects().length) continue;
        sizes.push([node.textContent.trim().slice(0, 24), Number.parseFloat(getComputedStyle(parent).fontSize)]);
      }
      return {
        lanes,
        lineCount: laneLines.length,
        laneStep: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--git-lane-h")),
        columnsApart: local.right <= lanesBox.left + 1 && lanesBox.right <= remote.left + 1,
        presses: ["atlas-git-snapshot-button", "atlas-git-remote-push", "atlas-git-remote-pull", "atlas-git-remote-fetch"].map(
          (id) => [id, onTop(id)] as const,
        ),
        captionShown: !!caption && caption.getBoundingClientRect().width > 0 && caption.getBoundingClientRect().right <= window.innerWidth,
        pendingLeftOfPull: Math.abs(inkLeft("git-track-station-pending") - rect(q("atlas-git-remote-pull"))!.left),
        stationsLeft: Math.abs(rect(q("git-track-station-unpushed"))!.left - rect(q("git-track-station-remote"))!.left),
        smallText: sizes.filter(([, size]) => size < labelPx),
        badges: [...root.querySelectorAll("[data-order]")].map((el) => [el.getAttribute("data-testid"), el.getAttribute("data-order")]),
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    }, LABEL_PX);

    expect(geometry.lanes, "the track draws two lanes").toHaveLength(2);
    expect(geometry.lineCount, "each lane draws one line").toBe(2);
    expect(geometry.lanes[0], "the two lanes share one height").toBe(geometry.lanes[1]);
    expect(Math.abs(geometry.lanes[0] - geometry.laneStep), "a lane is the --git-lane-h step").toBeLessThanOrEqual(1);
    expect(geometry.columnsApart, "this computer, the lanes and the remote stand side by side").toBe(true);
    for (const [id, top] of geometry.presses) expect(top, `${id} is covered`).toBe(true);
    expect(geometry.captionShown, "Pull names its reach once, under it, in a subfolder vault").toBe(true);
    expect(geometry.pendingLeftOfPull, "the pending station's ink and Pull share a left edge").toBeLessThanOrEqual(1);
    expect(geometry.stationsLeft, "the two lanes' stations share a left edge").toBeLessThanOrEqual(1);
    expect(geometry.smallText, "no text reads under the label step").toEqual([]);
    // Nothing committed waits to be sent, so Pull fast-forwards first, then commit, then Push.
    expect(Object.fromEntries(geometry.badges)).toEqual({
      "atlas-git-remote-pull": "1",
      "atlas-git-snapshot-button": "2",
      "atlas-git-remote-push": "3",
    });
    expect(geometry.overflowX).toBeLessThanOrEqual(0);
  });
}

for (const [width, height] of [[1512, 900]] as const) {
  test(`commits waiting on both sides draw no order (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installDesktopRailRuntime(page, {}, undefined, {
      gitStatus: { changedCount: 2, changes: CHANGES, ahead: 1, behind: 2, headHash: "f".repeat(40) },
    });
    await mountDesktopVault(page);
    await page.getByTestId("app-nav-rail-item-git").click();
    const track = page.getByTestId("atlas-git-track");
    await expect(track).toBeVisible({ timeout: 60_000 });
    await expect(track.locator("[data-order]")).toHaveCount(0);
    // Push waits on Pull and says so once, right-aligned under it.
    const caption = page.getByTestId("atlas-git-remote-push-caption");
    await expect(caption).toBeVisible();
    const [captionBox, pushBox] = await Promise.all([caption.boundingBox(), page.getByTestId("atlas-git-remote-push").boundingBox()]);
    expect(Math.abs(captionBox!.x + captionBox!.width - (pushBox!.x + pushBox!.width))).toBeLessThanOrEqual(1);
  });
}

for (const [width, height] of SIZES) {
  test(`a refused Pull reads to its last word, the setting that stopped it (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installDesktopRailRuntime(page, {}, undefined, { gitStatus: { ahead: 1, behind: 1 } });
    await page.addInitScript(() => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const original = internals.invoke;
      internals.invoke = (command, args) =>
        command === "git_pull" ? Promise.reject("network-local-command-config: remote.<name>.uploadpack") : original(command, args);
    });
    await mountDesktopVault(page);
    await page.getByTestId("app-nav-rail-item-git").click();
    await page.getByTestId("atlas-git-remote-pull").click();
    const error = page.getByTestId("atlas-git-remote-error");
    await expect(error).toContainText("remote.<name>.uploadpack");
    const hidden = await error.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]);
    expect(hidden, "the line is cut off").toEqual([0, 0]);
    const [errorBox, trackBox] = await Promise.all([error.boundingBox(), page.getByTestId("atlas-git-track").boundingBox()]);
    expect(errorBox!.y + errorBox!.height, "the line leaves the track's band").toBeLessThanOrEqual(trackBox!.y + trackBox!.height + 1);
  });
}
