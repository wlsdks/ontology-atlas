import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { stubOrganizationBridge, type OrganizationBridgeOptions, type OrganizationOverviewJson } from "./organization-bridge";

/**
 * The Organization screen behind the desktop bridge. The organization commands answer the
 * overview the crate computed for its committed fixture folder (`organization-bridge.ts`); the
 * folder the app opens holds one typed document, so its rail draws every tile and it opens on Today.
 */
export const AGENT_RUNTIME = {
  id: "claude-code", label: "Claude Agent", description: "", website: null, license: null, verified: true,
  icon: null, brandInk: null, launchKind: "npx", state: "ready", cliPath: "/opt/homebrew/bin/claude",
  adapterPath: null, adapterPackage: "@agentclientprotocol/claude-agent-acp", isolated: true,
};

const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");
export const ORGANIZATION_FOLDER = {
  "organization/_template.md": TEMPLATE,
  "organization/roles/claims-team-lead.md": "---\ntype: role\ntitle: Claims team lead\n---\n\nLeads the claims team.\n",
  "sources/2026-11-25-standup.md": "# Standup\n\nThe ledger request is still open.\n",
};

/** From Today, where a folder with a typed document opens, to Organization by its tile. */
async function goToOrganization(page: Page) {
  await page.waitForURL(/\/en\/today\/$/, { timeout: 30_000 });
  await page.getByTestId("app-nav-rail-item-organization").click();
  await page.waitForURL(/\/en\/organization\/$/);
}

/** Opens the organization folder, which arrives on Today. */
export async function openToday(page: Page, overview: OrganizationOverviewJson, options: OrganizationBridgeOptions = {}) {
  await installDesktopRailRuntime(page, ORGANIZATION_FOLDER, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
  await stubOrganizationBridge(page, overview, options);
  await mountDesktopVault(page);
  await page.waitForURL(/\/en\/today\/$/, { timeout: 30_000 });
}

export async function openOrganization(page: Page, overview: OrganizationOverviewJson, options: OrganizationBridgeOptions = {}, state = "rows") {
  await openToday(page, overview, options);
  await goToOrganization(page);
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", state, { timeout: 30_000 });
}

/** A folder with a unit or a seat opens on the org chart; this moves to the list, as the switch does. */
export async function showList(page: Page) {
  await page.getByTestId("organization-view-list").click();
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-view", "list");
}

type WriteOptions = { permissionFile: string; permissionText: string };
type AgentOptions = Pick<NonNullable<Parameters<typeof installLibraryWorkHarness>[1]>, "runtimeIds" | "listsConversations" | "pastSessions">;

/** Opens the organization folder on its list with the work harness installed and an agent ready. */
export async function openWithAgent(page: Page, overview: OrganizationOverviewJson, bridge: OrganizationBridgeOptions = {}, write?: WriteOptions, agents: AgentOptions = {}): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {
    files: ORGANIZATION_FOLDER, askBeforeEveryWrite: false, ...agents,
    ...(write ? { scenario: "successful-write", writeMode: "auto", filePermission: true, ...write } : {}),
  });
  await stubOrganizationBridge(page, overview, bridge);
  await page.goto("/en/?guides=off");
  await page.getByTestId("first-run-open").click();
  await goToOrganization(page);
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-state", "rows", { timeout: 30_000 });
  await showList(page);
  return harness;
}
