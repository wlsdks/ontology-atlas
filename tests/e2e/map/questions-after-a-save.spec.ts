import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, writeDesktopFile } from "../desktop-rail-arrival-harness";
import { FLAT_VIEW, MODEL_VIEW } from "../../../src/shared/lib/open-vault/view-layout/map-wire";
import { MAP_CHAT_DOOR } from "../map-chat-door";
import { waitForMapSettled } from "../settle";
import { openMapOnApp, READY_AGENT } from "./open-map-on-app";

/**
 * What one saved file makes the map ask Rust. Each question costs a turn of the folder and a thread
 * the new map is waiting for, so each is asked once a revision and a closed surface asks none.
 */
const FILES = {
  "shop.md": "---\nkind: project\ntitle: Shop\ndomains: [domains/orders]\n---\n",
  "domains/orders.md": "---\nkind: domain\ntitle: Orders\n---\n",
  "capabilities/refund.md": "---\nkind: capability\ntitle: Refund\ndomain: domains/orders\n---\n",
};

const QUESTIONS = ["open_vault_validation", "open_vault_health", "open_vault_doc_dates", "open_vault_evidence_states", "open_vault_changes", "open_vault_tree_facts", "open_vault_layout"];

interface Call { command: string; asks?: string; view?: number }

const callsFrom = (page: Page, from: number) =>
  page.evaluate((at) => (window as unknown as { __nativeCalls: Call[] }).__nativeCalls.slice(at).map(({ command, asks, view }) => ({ command, asks, view })), from);

async function asked(page: Page, from: number): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const { command, asks, view } of await callsFrom(page, from)) {
    if (!QUESTIONS.includes(command)) continue;
    const name = [command.replace("open_vault_", ""), asks ?? view].filter((part) => part !== undefined).join(" ");
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
}

async function save(page: Page, name: string): Promise<Record<string, number>> {
  const from = (await callsFrom(page, 0)).length;
  await writeDesktopFile(page, `capabilities/${name}.md`, `---\nkind: capability\ntitle: ${name}\ndomain: domains/orders\n---\n`);
  await expect.poll(() => page.evaluate((id) => window.__atlasMap!.nodes().some((node) => node.id === id), `capability:${name}`)).toBe(true);
  await waitForMapSettled(page);
  return asked(page, from);
}

async function openMap(page: Page, index: "expanded" | "collapsed"): Promise<void> {
  await installDesktopRailRuntime(page, FILES, READY_AGENT, { replaceFixture: true });
  await openMapOnApp(page, `/en/topology/?e2e=1&guides=off&index=${index}`);
  await waitForMapSettled(page);
}

const CLOSED_SURFACES = ["health", "validation gaps", "doc_dates recent-notes"];

test("one saved file asks each question once, and none for a closed surface", async ({ page }) => {
  await openMap(page, "expanded");
  const counts = await save(page, "exchange");
  expect(Object.entries(counts).filter(([, times]) => times > 1), "questions asked twice for one save").toEqual([]);
  expect(Object.keys(counts).filter((name) => CLOSED_SURFACES.includes(name)), "questions of closed surfaces").toEqual([]);
  expect(counts["validation counts"], "the open INDEX says how many documents cannot be read").toBe(1);
});

test("a folder is laid out once as it opens, the talk's words arriving meanwhile", async ({ page }) => {
  await openMap(page, "expanded");
  await expect(page.getByTestId(MAP_CHAT_DOOR), "the talk and its words are here").toBeVisible();
  await waitForMapSettled(page);
  expect((await asked(page, 0))[`layout ${FLAT_VIEW}`]).toBe(1);
});

test("a folded INDEX does not count the folder's problems", async ({ page }) => {
  await openMap(page, "collapsed");
  const counts = await save(page, "exchange");
  expect(counts[`layout ${MODEL_VIEW}`], "the map was drawn from the saved folder").toBe(1);
  expect(counts).not.toHaveProperty("validation counts");
});
