import { expect, test } from "@playwright/test";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { dogfoodVaultFiles } from "./dogfood-vault-files";
import { activeTestId, arrive, capture, pickDomain } from "./map-canvas-interaction-harness";
import { waitForAnimationsDone, waitForMapStill, waitFrames } from "../settle";

test.describe("map canvas focus on the dogfood vault", () => {
    test.setTimeout(150000);
    test("MC-01: the context menu takes focus, walks with the arrows, and gives focus back to the canvas", async ({ page }) => {
        await arrive(page, { width: 1512, height: 949 });
        const domain = await pickDomain(page);
        await page.mouse.click(domain.x, domain.y, { button: "right" });
        const menu = page.getByTestId("map-context-menu");
        await expect(menu).toBeVisible();
        await expect(menu).toHaveAttribute("aria-label", /.+/);
        // Focus lands on the first item, inside the menu.
        await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("menuitem");
        const focusedItem = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="map-context-menu"] [role="menuitem"]')].indexOf(document.activeElement!));
        const firstItem = await focusedItem();
        await page.keyboard.press("ArrowDown");
        // The arrow is handled once focus has moved to another item; a map walk would open its panel on the same key.
        await expect.poll(focusedItem).not.toBe(firstItem);
        await waitFrames(page, 2);
        // The arrow moved inside the menu; the map did not walk and open a panel behind it.
        expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="map-context-menu"]') !== null)).toBe(true);
        await expect(page.getByTestId("map-detail-panel")).toHaveCount(0);
        await capture(page, "mc01-ctx-arrowdown");
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
        await expect.poll(() => activeTestId(page)).toBe("ontology-map-canvas");
    });
    test("full detail closed by its scrim or its close button preserves the selected concept and its inspector", async ({ page }) => {
        await arrive(page, { width: 1512, height: 949 });
        const domain = await pickDomain(page);
        await page.mouse.click(domain.x, domain.y);
        const panel = page.getByTestId("map-detail-panel");
        await expect(panel).toBeVisible();
        const selected = await panel.getAttribute("data-selected-node-id");
        expect(selected).toBeTruthy();
        const selectedAddress = new URL(page.url()).searchParams.get("p");
        for (const action of ["scrim", "close"] as const) {
            await test.step(`closed by its ${action}`, async () => {
                await page.getByTestId("map-detail-panel-open-full-detail").click();
                const fullDetail = page.getByTestId("topology-full-detail-positioner");
                await expect(fullDetail).toBeVisible();
                await waitForAnimationsDone(fullDetail);
                // The scrim is the dialog's parent; a click on its corner lands outside the sheet.
                if (action === "scrim") await page.mouse.click(8, 8);
                else await page.getByTestId("full-detail-close").click();
                await expect(fullDetail).toHaveCount(0);
                await expect(panel).toHaveAttribute("data-selected-node-id", selected!);
                await expect.poll(() => new URL(page.url()).searchParams.get("p")).toBe(selectedAddress);
                await expect(page.getByTestId("map-detail-panel-open-full-detail")).toBeFocused();
            });
        }
    });
    test("MC-10: INDEX fold and INDEX search hand focus back", async ({ page }) => {
        await arrive(page, { width: 1512, height: 949 });
        // (f) Esc in a non-empty INDEX search clears it and keeps the caret there.
        const search = page.getByTestId("topology-index-search");
        await search.fill("지도");
        await search.press("Escape");
        await expect(search).toHaveValue("");
        expect(await activeTestId(page)).toBe("topology-index-search");
        // (c) folding INDEX lands on the tab; unfolding lands on the fold button.
        await page.getByTestId("topology-index-fold").click();
        await expect.poll(() => activeTestId(page)).toBe("topology-index-tab");
        await page.getByTestId("topology-index-tab").click();
        await expect.poll(() => activeTestId(page)).toBe("topology-index-fold");
    });
    test("MC-17: every picker view is kept in the address", async ({ page }) => {
        await arrive(page, { width: 1512, height: 949 });
        for (const view of ["3d", "neural", "hex"] as const) {
            await page.getByTestId("topology-view-3d").click();
            await page.getByTestId(`topology-view-3d-choice-${view}`).click();
            await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe(view);
        }
        await page.getByTestId("topology-view-3d").click();
        await page.getByTestId("topology-view-3d-choice-flat").click();
        await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBeNull();
    });
    // Which retired view, and whether it was stored or addressed, is decided by
    // `map-view-preferences.test.ts` and `url-state.test.ts`. This case is the upgrade a person
    // meets: a pick an older version stored opens a working map, adds no history entry, and the
    // next pick drops it.
    test("MC-18: a retired view pick stored by an older version opens a working map", async ({ page }) => {
        await page.addInitScript(() => {
            for (const key of ["hex-board", "structure", "view3d", "territories"])
                window.localStorage.setItem(`atlas.appearance.${key}`, key === "territories" ? "on" : "off");
        });
        await page.setViewportSize({ width: 1512, height: 949 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        await installDesktopRailRuntime(page, dogfoodVaultFiles(), undefined, { replaceFixture: true });
        await page.goto("/ko/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
        await page.getByTestId("first-run-open").click();
        await expect(page.getByTestId("topology-map-view")).toHaveAttribute("data-map-view", "map");
        await expect(page.getByTestId("widget-error-fallback")).toHaveCount(0);
        await expect(page.getByTestId("topology-view-3d")).toContainText("평면");
        const history = await page.evaluate(() => window.history.length);
        await waitForMapStill(page);
        expect(await page.evaluate(() => window.history.length), "arrival added a history entry").toBe(history);
        const domain = await pickDomain(page);
        await page.mouse.click(domain.x, domain.y);
        await expect(page.getByTestId("map-detail-panel")).toBeVisible();
        await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBeNull();
        await page.getByTestId("topology-view-3d").click();
        await page.getByTestId("topology-view-3d-choice-3d").click();
        await expect.poll(() => page.evaluate(() => window.localStorage.getItem("atlas.appearance.territories"))).toBeNull();
    });
});
