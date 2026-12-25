import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";
import { fakeOperations } from "../fake-operations";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { FIXTURE_OVERVIEW, stubOrganizationBridge, type OrganizationBridgeOptions, type OrganizationOverviewJson } from "./organization-bridge";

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

/** What the crate answers for a folder that holds sources nobody has read, and no document. */
export const nothingRead = (sourcesUnread: string[] = []): OrganizationOverviewJson => ({
  ...FIXTURE_OVERVIEW,
  documents: [], accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], workBands: [], unattached: [], sourcesUnread, problems: [], documentsRead: 0,
});

/** Answers the jobs taught in the folder, each with one rule. */
export async function fakeJobs(page: Page, names: readonly string[]) {
  const jobs = names.map((name) => ({ name, jobPath: `organization/rules/${name}.md`, lastDay: null, work: null }));
  const rule = { number: 1, about: "Limit", question: null, words: "Refunds stop at 500.", decidedBy: "Owner", typedBy: "Owner", day: "2026-12-24", replaces: null, isJobSentence: true };
  await fakeOperations(page, {
    organization_jobs: () => ({ jobs, notRead: [] }),
    organization_job: ({ jobPath }) => ({ jobPath, name: jobs.find((job) => job.jobPath === jobPath)!.name, rules: [rule], notRead: [] }),
  });
}

/** Opens Organization on `overview`, which holds no document, with an agent ready and `jobs` taught. */
export async function openStartWithAgent(page: Page, overview: OrganizationOverviewJson, { jobs = [], locale = "en" }: { jobs?: string[]; locale?: string } = {}): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const files = { "organization/_template.md": TEMPLATE, ...Object.fromEntries(overview.sourcesUnread.map((source) => [source, "# Source\n"])) };
  const harness = await installLibraryWorkHarness(page, { files, askBeforeEveryWrite: false });
  await stubOrganizationBridge(page, overview);
  await fakeJobs(page, jobs);
  await page.goto(`/${locale}/?guides=off`);
  await page.getByTestId("first-run-open").click();
  await page.waitForURL(/\/teach\/$/, { timeout: 30_000 });
  await page.getByTestId("app-nav-rail-item-organization").click();
  await expect(page.getByTestId("organization-empty")).toBeVisible({ timeout: 30_000 });
  return harness;
}
