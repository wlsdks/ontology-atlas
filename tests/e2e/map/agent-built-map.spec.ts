import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

import "../atlas-map-probe";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { openFolderFromFirstRun } from "../open-folder";
import { waitForMapStill } from "../settle";
import type { DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";

/**
 * A first map as an agent builds it from the start card, with the agent dock open beside the map:
 * the watcher brings the first concepts in one batch, then the agent's relation writes and a few
 * more concepts grow the map past that first fit.
 */

const PROJECT = "projects/framo";
const DOMAINS = ["accounts", "catalog", "checkout", "payments", "shipping", "notifications"] as const;
const FIRST_CAPABILITIES_PER_DOMAIN = 5;
const LATER_CAPABILITIES = ["checkout/split-tender", "payments/refund-batches", "shipping/label-printing", "catalog/bulk-import", "accounts/two-factor", "notifications/digest", "checkout/gift-wrap", "payments/chargebacks"];
const FIRST_ELEMENTS = ["api-gateway", "order-store", "payment-adapter", "search-index", "mailer", "label-service", "session-store", "event-bus"];
const LATER_ELEMENTS = ["fraud-scorer", "pdf-renderer", "import-queue", "otp-sender", "digest-scheduler"];

const uid = (slug: string) => {
  const hex = createHash("sha256").update(slug).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const list = (slugs: readonly string[]) => `[${slugs.join(", ")}]`;
const title = (slug: string) => slug.split("/").at(-1)!.split("-").map((word) => word[0]!.toUpperCase() + word.slice(1)).join(" ");
const note = (slug: string, fields: readonly string[]) =>
  ["---", `uid: ${uid(slug)}`, `slug: ${slug}`, ...fields, `title: ${title(slug)}`, "---", "", `# ${title(slug)}`, ""].join("\n");

const domainSlug = (domain: string) => `domains/${domain}`;
const capabilitySlug = (domain: string, index: number) => `capabilities/${domain}-${index + 1}`;
const laterCapabilitySlug = (name: string) => `capabilities/${name.replace("/", "-")}`;
const elementSlug = (name: string) => `elements/${name}`;

interface Concepts {
  capabilities: Map<string, string[]>;
  elements: Map<string, string>;
}

function concepts(withLater: boolean): Concepts {
  const capabilities = new Map<string, string[]>(DOMAINS.map((domain) => [domain, Array.from({ length: FIRST_CAPABILITIES_PER_DOMAIN }, (_, index) => capabilitySlug(domain, index))]));
  const elements = new Map<string, string>(FIRST_ELEMENTS.map((name, index) => [elementSlug(name), DOMAINS[index % DOMAINS.length]!]));
  if (withLater) {
    for (const name of LATER_CAPABILITIES) capabilities.get(name.split("/")[0]!)!.push(laterCapabilitySlug(name));
    LATER_ELEMENTS.forEach((name, index) => elements.set(elementSlug(name), DOMAINS[(index + 2) % DOMAINS.length]!));
  }
  return { capabilities, elements };
}

/** The concepts with their containment only: what the agent writes first. */
function firstBatch(): Record<string, string> {
  const { capabilities, elements } = concepts(false);
  const files: Record<string, string> = {
    [`${PROJECT}.md`]: note(PROJECT, ["kind: project", `domains: ${list(DOMAINS.map(domainSlug))}`]),
  };
  for (const domain of DOMAINS) {
    files[`${domainSlug(domain)}.md`] = note(domainSlug(domain), ["kind: domain", `capabilities: ${list(capabilities.get(domain)!)}`]);
    for (const capability of capabilities.get(domain)!) files[`${capability}.md`] = note(capability, ["kind: capability", `domain: ${domainSlug(domain)}`]);
  }
  for (const [element, domain] of elements) files[`${element}.md`] = note(element, ["kind: element", `domain: ${domainSlug(domain)}`]);
  return files;
}

/** Each capability's relations across domains, one file each, as the agent writes them next. */
function relationEdits(withLater: boolean): Record<string, string> {
  const { capabilities, elements } = concepts(withLater);
  const allCapabilities = DOMAINS.flatMap((domain) => capabilities.get(domain)!);
  const elementSlugs = [...elements.keys()];
  const files: Record<string, string> = {};
  allCapabilities.forEach((capability, index) => {
    const domain = DOMAINS.find((candidate) => capabilities.get(candidate)!.includes(capability))!;
    const dependencies = [allCapabilities[(index + 7) % allCapabilities.length]!, allCapabilities[(index + 13) % allCapabilities.length]!];
    files[`${capability}.md`] = note(capability, [
      "kind: capability",
      `domain: ${domainSlug(domain)}`,
      `elements: ${list([elementSlugs[index % elementSlugs.length]!])}`,
      `dependencies: ${list(dependencies)}`,
    ]);
  });
  return files;
}

/** The few concepts the agent adds last, with the domains that now hold them. */
function laterConcepts(): Record<string, string> {
  const { capabilities, elements } = concepts(true);
  const first = firstBatch();
  const files: Record<string, string> = {};
  for (const domain of DOMAINS) {
    files[`${domainSlug(domain)}.md`] = note(domainSlug(domain), ["kind: domain", `capabilities: ${list(capabilities.get(domain)!)}`]);
  }
  for (const [path, text] of Object.entries(relationEdits(true))) if (!(path in first)) files[path] = text;
  for (const [element, domain] of elements) if (!(`${element}.md` in first)) files[`${element}.md`] = note(element, ["kind: element", `domain: ${domainSlug(domain)}`]);
  return files;
}

const FIRST_TOTAL = Object.keys(firstBatch()).length;
const GROWN_TOTAL = FIRST_TOTAL + LATER_CAPABILITIES.length + LATER_ELEMENTS.length;

async function startFirstMap(page: Page): Promise<LibraryWorkHarness> {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await installLibraryWorkHarness(page, { files: { "README.md": "# Framo\n\nAn online shop.\n" } });
  await openFolderFromFirstRun(page, "en");
  await page.goto("/en/topology/?guides=off&e2e=1");
  await page.getByTestId("start-step-cta-analyze").click();
  await expect(page.getByTestId("acp-chat-panel")).toBeVisible();
  await expect.poll(async () => (await harness.snapshot(page)).calls.filter((call) => call.method === "session/prompt").length).toBe(1);
  return harness;
}

async function readsOf(harness: LibraryWorkHarness, page: Page, path: string): Promise<number> {
  const { calls } = await harness.snapshot(page);
  return calls.filter((call) => call.method === "read_vault_text_file" && String((call.params as { relativePath?: unknown })?.relativePath ?? "").endsWith(path)).length;
}

/**
 * Waits until the map draws `total` concepts of a folder read whole. The scope readout says this on
 * a bare map, but it steps aside while the agent dock is open, so the map's own probe is read.
 */
async function waitForConcepts(page: Page, total: number) {
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-vault-load-progress]") === null ? window.__atlasMap?.nodes().length ?? 0 : -1), `the map draws the ${total} concepts of a folder read whole`).toBe(total);
  await waitForMapStill(page, { what: "camera" });
  await waitForMapStill(page);
}

/** How far the drawn discs reach past the free map, in canvas pixels, on each side. */
async function spill(page: Page) {
  return page.evaluate(() => {
    const dial = window.__atlasMap!.dial!() as DialProbe;
    const free = dial.freeRect;
    const discs = dial.discs;
    return {
      left: Math.max(0, free.minX - Math.min(...discs.map((disc) => disc.x - disc.r))),
      right: Math.max(0, Math.max(...discs.map((disc) => disc.x + disc.r)) - free.maxX),
      top: Math.max(0, free.minY - Math.min(...discs.map((disc) => disc.y - disc.r))),
      bottom: Math.max(0, Math.max(...discs.map((disc) => disc.y + disc.r)) - free.maxY),
    };
  });
}

test("a map the agent grows past its first fit is fitted again beside the open dock", async ({ page }) => {
  test.setTimeout(120_000);
  const harness = await startFirstMap(page);

  await harness.writeFiles(page, firstBatch());
  await waitForConcepts(page, FIRST_TOTAL);
  // One file per write, as the agent saves them: each rebuild keeps the domains where they were.
  for (const [path, text] of Object.entries(relationEdits(false))) {
    const readsBefore = await readsOf(harness, page, path);
    await harness.writeFiles(page, { [path]: text });
    await expect.poll(() => readsOf(harness, page, path)).toBeGreaterThan(readsBefore);
  }
  await expect.poll(() => page.evaluate(() => (window.__atlasMap!.dial!() as DialProbe).flows.length)).toBeGreaterThan(0);
  await waitForConcepts(page, FIRST_TOTAL);
  await harness.writeFiles(page, laterConcepts());
  await waitForConcepts(page, GROWN_TOTAL);

  expect(page.url(), "nothing was selected").not.toContain("p=");
  expect(await spill(page), "every disc stays inside the free map").toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
});

test("the agent reading the project leaves the map unselected and the camera where it was", async ({ page }) => {
  test.setTimeout(120_000);
  const harness = await startFirstMap(page);
  await harness.writeFiles(page, firstBatch());
  await waitForConcepts(page, FIRST_TOTAL);
  const before = await page.evaluate(() => window.__atlasMap!.cameraTarget!());

  await harness.tool(page, { toolCallId: "read-project", title: "mcp__atlas-vault__get_concepts", kind: "other", status: "completed", rawInput: { slugs: [PROJECT] } });
  await expect(page.getByTestId("acp-turn-work-count"), "the panel has taken the read into its turn").toHaveText("1 action");
  await waitForMapStill(page, { what: "camera" });

  const selection = await page.evaluate(() => window.__atlasMap!.selection().nodeId);
  const after = await page.evaluate(() => window.__atlasMap!.cameraTarget!());
  expect(selection, "the agent's read selects nothing").toBeNull();
  expect(page.url(), "the address names no selection").not.toContain("p=");
  expect(after, "the camera stays where it was").toEqual(before);
});
