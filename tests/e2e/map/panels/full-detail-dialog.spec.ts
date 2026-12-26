import { expect, test, type Page } from "@playwright/test";
import { activeTestId, arrive, pickDomain } from "../map-canvas-interaction-harness";
import { waitForAnimationsDone } from "../../settle";
import sidecars from "../../../fixtures/project-source-sidecars.json" with { type: "json" };
import { installDesktopRailRuntime, mountDesktopVault } from "../../desktop-rail-arrival-harness";

const VIEWPORT = { width: 1512, height: 982 };

async function openFullDetail(page: Page) {
  const domain = await pickDomain(page);
  await page.mouse.click(domain.x, domain.y);
  const entry = page.getByTestId("map-detail-panel-open-full-detail");
  await expect(entry).toBeVisible();
  await entry.click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByTestId("full-detail") });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("full detail on the dogfood vault", () => {
  test.setTimeout(150000);

  test("opens as a centred modal over the map and closes back to its button on Escape, even while it still enters", async ({ page }) => {
    await arrive(page, VIEWPORT);
    const dialog = await openFullDetail(page);
    await waitForAnimationsDone(dialog);
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByTestId("full-detail-title")).toBeFocused();
    await expect(page.locator('[data-surface-role="map-canvas"]')).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.width).toBeLessThan(VIEWPORT.width);
    expect(Math.abs(box.x + box.width / 2 - VIEWPORT.width / 2)).toBeLessThanOrEqual(1);
    expect(box.y).toBeGreaterThan(0);
    expect(box.y + box.height).toBeLessThan(VIEWPORT.height);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => activeTestId(page)).toBe("map-detail-panel-open-full-detail");

    // An Escape pressed while the sheet still enters closes it and returns focus too.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.getByTestId("map-detail-panel-open-full-detail").click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("map-detail-panel")).toBeVisible();
    await expect.poll(() => activeTestId(page)).toBe("map-detail-panel-open-full-detail");

    // Back closes the sheet alone: the concept behind it stays chosen.
    const chosen = page.url();
    await page.getByTestId("map-detail-panel-open-full-detail").click();
    await expect(dialog).toBeVisible();
    await page.evaluate(() => window.history.back());
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("map-detail-panel")).toBeVisible();
    await expect.poll(() => page.url()).toBe(chosen);
  });
});

test.describe("source repair target", () => {
  const documents = [
    { slug: "storefront", frontmatter: { kind: "project", title: "Storefront", domains: ["domains/order"] } },
    { slug: "domains/order", frontmatter: { kind: "domain", title: "Order", capabilities: ["capabilities/checkout"] } },
    { slug: "capabilities/checkout", frontmatter: { kind: "capability", title: "Checkout", domain: "domains/order", elements: ["elements/checkout"] } },
    { slug: "elements/checkout", frontmatter: { kind: "element", title: "Checkout implementation", domain: "domains/order", path: "src/missing-checkout.ts" } },
  ];
  const otherDocuments = [
    { slug: "other", frontmatter: { kind: "project", title: "Other", domains: ["domains/other"] } },
    { slug: "domains/other", frontmatter: { kind: "domain", title: "Other domain", capabilities: ["capabilities/foreign"] } },
    { slug: "capabilities/foreign", frontmatter: { kind: "capability", title: "Foreign", domain: "domains/other", path: "src/missing-checkout.ts" } },
  ];
  const files = Object.fromEntries([...documents, ...otherDocuments].map((doc, index) => [
    `${doc.slug}.md`,
    `---\nuid: 11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}\nslug: ${doc.slug}\n${Object.entries(doc.frontmatter).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n\n${doc.frontmatter.title} responsibility.\n`,
  ]));
  /**
   * The project-sources sidecar for one repair case, a recorded file: its receipt carries hashes of the
   * documents above (with `path:` set to the missing file), measured at a fixed time.
   */
  function sidecar(caseName: keyof typeof sidecars.repair) {
    return JSON.stringify(sidecars.repair[caseName]);
  }

  // A receipt whose repair target is deleted or belongs to another project is refused, not opened
  // (`project-source-repair.test.ts`); the browser walks the one target a person can repair.
  test("source repair opens its affected concept, and the project's handoff names it without the private root", async ({ page }) => {
    const target = "elements/checkout";
    await page.setViewportSize({ width: 1512, height: 949 });
    await installDesktopRailRuntime(page, { ...files, ".ontology-atlas/project-sources.json": sidecar(target as keyof typeof sidecars.repair) }, undefined, { replaceFixture: true });
    await mountDesktopVault(page);
    await page.goto("/en/topology/?e2e=1&guides=off&p=project%3Astorefront", { waitUntil: "domcontentloaded" });
    const receipt = page.getByTestId("map-project-source-receipt");
    await expect(receipt).toBeVisible();
    if (process.env.REPAIR_CAPTURE_DIR) await page.screenshot({ path: `${process.env.REPAIR_CAPTURE_DIR}/${target.replace("/", "-")}-before.png` });
    await expect(page.getByTestId("map-project-source-remedy")).toContainText("src/missing-checkout.ts");
    const repair = page.getByRole("button", { name: "Fix code location", exact: true });
    await repair.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("full-detail").getByTestId("full-detail-title")).toHaveText("Checkout implementation");
    await expect(page.getByTestId("full-detail")).toHaveAttribute("data-fulldetail-node", "element:checkout");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("full-detail")).toHaveCount(0);
    await page.goto("/en/topology/?e2e=1&guides=off&p=project%3Astorefront", { waitUntil: "domcontentloaded" });
    await expect(receipt).toHaveAttribute("data-source-action", "repair_source_path");
    await page.getByRole("button", { name: "Details", exact: true }).click();
    const fullDetail = page.getByTestId("full-detail");
    await expect(fullDetail.getByTestId("full-detail-title")).toHaveText("Storefront");
    await expect(fullDetail).toContainText("nextActionTarget: elements/checkout");
    await expect(fullDetail).toContainText("missingSourcePath: src/missing-checkout.ts");
    await expect(fullDetail).not.toContainText("/private/source-repair-fixture");
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await fullDetail.getByTestId("full-detail-handoff-copy").click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("nextActionTarget: elements/checkout");
    expect(copied).toContain("missingSourcePath: src/missing-checkout.ts");
    expect(copied).not.toContain("/private/source-repair-fixture");
    await fullDetail.getByRole("button", { name: "Fix code location", exact: true }).click();
    await expect(fullDetail.getByTestId("full-detail-title")).toHaveText("Checkout implementation");
    if (process.env.REPAIR_CAPTURE_DIR) await page.screenshot({ path: `${process.env.REPAIR_CAPTURE_DIR}/${target.replace("/", "-")}-after.png` });
  });

  test("keeps a long missing filename readable inside the repair panel", async ({ page }) => {
    const sourcePath = `src/${"missing".repeat(45)}.ts`;
    await page.setViewportSize({ width: 1512, height: 949 });
    await installDesktopRailRuntime(page, {
      ...files,
      "elements/checkout.md": files["elements/checkout.md"].replace("src/missing-checkout.ts", sourcePath),
      ".ontology-atlas/project-sources.json": sidecar("long-missing-filename"),
    }, undefined, { replaceFixture: true });
    await mountDesktopVault(page);
    await page.goto("/en/topology/?e2e=1&guides=off&p=project%3Astorefront", { waitUntil: "domcontentloaded" });
    const reason = page.getByTestId("map-project-source-why");
    await expect(reason).toContainText(sourcePath);
    const bounds = await reason.evaluate((element) => ({ width: element.clientWidth, content: element.scrollWidth }));
    console.log(`[source-repair] long path width ${bounds.width}, content ${bounds.content}`);
    expect(bounds.content).toBeLessThanOrEqual(bounds.width);
  });
});

test.describe("source role request", () => {
  const documents = [
    { slug: "storefront", frontmatter: { kind: "project", title: "Storefront", domains: ["domains/order"] } },
    { slug: "domains/order", frontmatter: { kind: "domain", title: "Order", capabilities: ["capabilities/checkout"] } },
    { slug: "capabilities/checkout", frontmatter: { kind: "capability", title: "Checkout", domain: "domains/order", elements: ["elements/cart"] } },
    { slug: "elements/cart", frontmatter: { kind: "element", title: "Cart", domain: "domains/order" } },
  ];
  const files = Object.fromEntries(documents.map((doc, index) => [
    `${doc.slug}.md`,
    `---\nuid: 11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}\nslug: ${doc.slug}\n${Object.entries(doc.frontmatter).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n\n${doc.frontmatter.title} body.\n`,
  ]));
  // No document names a `path`, so the receipt asks for code locations. The sidecar is a recorded file:
  // its receipt carries hashes of the four documents above, measured at a fixed time.
  const sidecar = JSON.stringify(sidecars.roleRequest);
  const vault = { ...files, ".ontology-atlas/project-sources.json": sidecar };
  const RUNTIME = { id: "codex-acp", label: "Codex", verified: true, isolated: true, icon: null, brandInk: null, description: "", website: null, license: null, launchKind: "npx", cliPath: "/fixture/cli", adapterPath: null, adapterPackage: "@agentclientprotocol/codex-acp", state: "ready" };
  const REQUEST_OPENING = "Find the capabilities and elements in this folder whose `path` is empty.";

  async function openProjectPanel(page: Page) {
    await page.setViewportSize({ width: 1512, height: 949 });
    await mountDesktopVault(page);
    await page.goto("/en/topology/?e2e=1&guides=off&p=project%3Astorefront", { waitUntil: "domcontentloaded" });
    const panel = page.getByTestId("map-project-source-receipt");
    await expect(panel).toHaveAttribute("data-source-action", "record_source_role");
    return panel;
  }

  const REQUEST_PATTERN = new RegExp(`^${REQUEST_OPENING.replace(/[.`]/g, "\\$&")}`);
  const sentAnything = async (page: Page) =>
    (await page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.map((call) => call.command))).includes("talk_open");

  test("a folder with no code locations hands the request to the ready in-app agent, from the panel and from full detail", async ({ page }) => {
    await installDesktopRailRuntime(page, vault, { fast: [RUNTIME], probed: [RUNTIME] }, { replaceFixture: true });
    await openProjectPanel(page);
    const composer = page.getByTestId("acp-chat-panel").getByRole("textbox");

    await page.getByTestId("map-project-source-action").click();
    await expect(composer).toHaveValue(REQUEST_PATTERN);
    await expect(page.getByTestId("full-detail")).toHaveCount(0);
    // Seating a request never sends it.
    expect(await sentAnything(page)).toBe(false);

    await test.step("the same step inside the project's full detail closes the dialog over the chat", async () => {
      // The chat stands over the project's panel: close it, emptied, as a person would.
      await composer.fill("");
      await page.getByTestId("analysis-workbench-close").click();
      await expect(page.getByTestId("acp-chat-panel")).toBeHidden();
      await page.getByRole("button", { name: "Details", exact: true }).click();
      const fullDetail = page.getByTestId("full-detail");
      await fullDetail.getByRole("button", { name: "Ask the agent", exact: true }).click();
      await expect(fullDetail).toHaveCount(0);
      await expect(composer).toHaveValue(REQUEST_PATTERN);
      expect(await sentAnything(page)).toBe(false);
    });
  });

  test("without an in-app agent the same step copies the request", async ({ page }) => {
    await installDesktopRailRuntime(page, vault, undefined, { replaceFixture: true });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await openProjectPanel(page);

    const action = page.getByTestId("map-project-source-action");
    await expect(action).toHaveText("Copy the request");
    await action.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(REQUEST_OPENING);
    await expect(page.getByTestId("full-detail")).toHaveCount(0);
  });
});
