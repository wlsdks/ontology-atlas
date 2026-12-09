import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * The sync track's drawing at the window floor and the desk width: two lanes of one height, the
 * three columns side by side without overlap, every press on top of the lane line it sits on,
 * Pull's repository-wide reach on the button, and the order badges: numbered only when Pull is a
 * fast-forward (nothing committed to send), never when commits wait on both sides.
 */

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
      gitStatus: { changedCount: 2, changes: CHANGES, ahead: 0, behind: 2, headHash: "f".repeat(40) },
    });
    await mountDesktopVault(page);
    await page.getByTestId("app-nav-rail-item-git").click();
    const track = page.getByTestId("atlas-git-track");
    await expect(track).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("html.route-crossfade")).toHaveCount(0);

    const geometry = await track.evaluate((root) => {
      const rect = (el: Element | null) => el?.getBoundingClientRect() ?? null;
      const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
      const lanes = [...root.querySelectorAll("[data-lane]")].map((lane) => Math.round(lane.getBoundingClientRect().height));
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
      const scope = q("git-track-pull-scope") as HTMLElement | null;
      return {
        lanes,
        laneStep: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--git-lane-h")),
        columnsApart: local.right <= lanesBox.left + 1 && lanesBox.right <= remote.left + 1,
        presses: ["atlas-git-snapshot-button", "atlas-git-remote-push", "atlas-git-remote-pull", "atlas-git-remote-fetch"].map(
          (id) => [id, onTop(id)] as const,
        ),
        scopeShown: !!scope && scope.getBoundingClientRect().width > 0 && scope.scrollWidth <= scope.clientWidth + 1,
        badges: [...root.querySelectorAll("[data-order]")].map((el) => [el.getAttribute("data-testid"), el.getAttribute("data-order")]),
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });

    expect(geometry.lanes, "the track draws two lanes").toHaveLength(2);
    expect(geometry.lanes[0], "the two lanes share one height").toBe(geometry.lanes[1]);
    expect(Math.abs(geometry.lanes[0] - geometry.laneStep), "a lane is the --git-lane-h step").toBeLessThanOrEqual(1);
    expect(geometry.columnsApart, "this computer, the lanes and the remote stand side by side").toBe(true);
    for (const [id, top] of geometry.presses) expect(top, `${id} is covered`).toBe(true);
    expect(geometry.scopeShown, "Pull names its repository-wide reach in full").toBe(true);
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
  });
}
