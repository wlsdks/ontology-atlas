import { expect, test, type CDPSession, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { heldListeners } from "../heap-census";
import { syntheticVault } from "../hex-board-vaults";
import { waitForDomQuiet, waitForPageSettled } from "../settle";

const DOCS = syntheticVault(990, 10);

const STOPS: { go: { rail?: string; tab?: string; push?: string; keys?: string }; url?: RegExp; ready: string }[] = [
  { go: { rail: "architecture" }, url: /\/architecture\//, ready: '[data-testid="harness-scroll"]' },
  { go: { rail: "library" }, url: /\/library\//, ready: '[data-testid="library-workspace-panel"]' },
  { go: { push: "/en/docs/" }, url: /^(?=.*\/docs\/)(?=.*[?&]slug=)/, ready: '[data-testid="map-documents-panel"]' },
  // A codebase folder's rail has no Automations tile; the router reaches it as its address does.
  { go: { push: "/en/automations/" }, url: /\/automations\//, ready: '[data-testid="automations-list"],[data-testid="automations-empty-workbench"]' },
  // Domains opens from Map's View menu or its key.
  { go: { keys: "gp" }, url: /\/project\//, ready: '[data-testid="project-detail-body"]' },
  { go: { rail: "agents" }, url: /\/agents\//, ready: '[data-testid="agents-page"]' },
  { go: { tab: "agents-tab-models" }, ready: '[data-testid="ai-connection-view"]' },
  { go: { rail: "git" }, url: /\/git\//, ready: '[data-testid="git-page"]' },
  { go: { push: "/en/guide/" }, url: /\/guide\//, ready: '[data-testid="gateway-doc-body"]' },
];

async function visit(page: Page, stop: (typeof STOPS)[number]): Promise<void> {
  const { go } = stop;
  if (go.rail) await page.getByTestId(`app-nav-rail-item-${go.rail}`).click();
  else if (go.tab) await page.getByTestId(go.tab).click();
  else if (go.push) await routerPush(page, go.push);
  else if (go.keys) for (const key of go.keys) await page.keyboard.press(key);
  if (stop.url) await expect(page).toHaveURL(stop.url);
  await page.locator(stop.ready).first().waitFor();
  await waitForDomQuiet(page);
}

/** A client-side navigation through the router's own history: the router sets `__TSR_ROUTER__` for its devtools. */
async function routerPush(page: Page, url: string): Promise<void> {
  await page.evaluate(
    (to) => (window as unknown as { __TSR_ROUTER__: { history: { push: (u: string) => void } } }).__TSR_ROUTER__.history.push(to),
    url,
  );
}

async function mapHoldsTheFolder(page: Page, hangTimeout?: number): Promise<void> {
  await page.waitForFunction(
    (count) =>
      Number(document.querySelector('[data-testid="ontology-map"]')?.getAttribute("data-source-node-count")) >= count,
    Math.floor(Object.keys(DOCS).length * 0.9),
    { timeout: hangTimeout },
  );
  await waitForPageSettled(page);
}

async function backToMap(page: Page): Promise<void> {
  await routerPush(page, "/en/topology/?guides=off");
  await mapHoldsTheFolder(page);
}

async function census(cdp: CDPSession): Promise<{ nodes: number; listeners: number }> {
  const listeners = await heldListeners(cdp);
  const { nodes } = await cdp.send("Memory.getDOMCounters");
  return { nodes, listeners };
}

test("three tours of every destination leave the map's DOM and listeners flat", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1512, height: 949 });
  await installDesktopRailRuntime(page, DOCS, undefined, { replaceFixture: true });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.enable");
  await mountDesktopVault(page);
  await page.goto("/en/topology/?guides=off");
  await mapHoldsTheFolder(page, 90_000);

  const afterTour: { nodes: number; listeners: number }[] = [];
  for (let tour = 1; tour <= 3; tour += 1) {
    for (const stop of STOPS) await visit(page, stop);
    await backToMap(page);
    afterTour.push(await census(cdp));
  }

  const [first, , third] = afterTour;
  const summary = afterTour.map((c, i) => `tour ${i + 1}: ${c.nodes} nodes, ${c.listeners} listeners`).join("; ");
  expect(first.listeners, "the snapshot names the listeners of a mounted map").toBeGreaterThan(0);
  expect(third.nodes, summary).toBeLessThanOrEqual(Math.ceil(first.nodes * 1.05));
  expect(third.listeners, summary).toBeLessThanOrEqual(Math.ceil(first.listeners * 1.05));
});
