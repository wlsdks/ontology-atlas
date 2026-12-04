import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { stubOrganizationBridge, type OrganizationBridgeOptions, type OrganizationOverviewJson } from "./organization-bridge";

/**
 * The Organization screen behind the desktop bridge. The organization commands answer the
 * overview the crate computed for its committed fixture folder (`organization-bridge.ts`); the
 * folder the app opens holds only what makes it an organization folder.
 */
export const AGENT_RUNTIME = {
  id: "claude-code", label: "Claude Agent", description: "", website: null, license: null, verified: true,
  icon: null, brandInk: null, launchKind: "npx", state: "ready", cliPath: "/opt/homebrew/bin/claude",
  adapterPath: null, adapterPackage: "@agentclientprotocol/claude-agent-acp", isolated: true,
};

const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");
export const ORGANIZATION_FOLDER = {
  "organization/_template.md": TEMPLATE,
  "sources/2026-11-25-standup.md": "# Standup\n\nThe ledger request is still open.\n",
};

export async function openOrganization(page: Page, overview: OrganizationOverviewJson, options: OrganizationBridgeOptions = {}, state = "rows") {
  await installDesktopRailRuntime(page, ORGANIZATION_FOLDER, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
  await stubOrganizationBridge(page, overview, options);
  await mountDesktopVault(page);
  await page.waitForURL(/\/en\/organization\/$/);
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", state, { timeout: 30_000 });
}

/** A folder with a unit or a seat opens on the org chart; this moves to the list, as the switch does. */
export async function showList(page: Page) {
  await page.getByTestId("organization-view-list").click();
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-view", "list");
}
