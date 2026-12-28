import { expect, type Page } from "@playwright/test";

import { roundFingerprint, type RoundRecord } from "../../../src/entities/library-round/model/round-record";
import { MACHINE_APPROVALS_STORAGE_KEY, serializeApprovals } from "../../../src/shared/lib/connectors/machine-approvals-format";
import { agentsOf } from "../agent-talks";
import { seedFirstRunSeen } from "../first-run-seed";
import { CHECK_FILES } from "../library/library-check-run-fixture";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { navigateInApp } from "../navigate-in-app";
import { openFolderFromFirstRun } from "../open-folder";

const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";

/** An ontology review the clock never reaches on its own: every run here is a "Run now". */
const REVIEW: RoundRecord = {
  id: "r-review",
  name: "Source gaps",
  kind: "ontology",
  cadence: { every: "6h" },
  enabled: true,
  query: "",
  createdAt: "2026-11-01T00:00:00.000Z",
  nextDueAt: "2099-01-01T00:00:00.000Z",
};

/** The brief's first words tell the scheduled review's session from the wiki check's. */
const REVIEW_BRIEF = "unattended Ontology refinement review";

const reviewOf = (page: Page) => agentsOf(page).talks.find(({ opening }) => opening.message?.includes(REVIEW_BRIEF));

let reads = 0;

/** One completed read in the scheduled review's turn. */
export async function reviewReads(page: Page, path: string): Promise<void> {
  await expect.poll(() => reviewOf(page)?.isWorking ?? false).toBe(true);
  reads += 1;
  reviewOf(page)!.tool({ toolCallId: `read-${reads}`, title: "Read", kind: "read", status: "completed", rawInput: { file_path: `${VAULT_ROOT}/${path}` } });
}

/** The scheduled review's agent answers and ends its turn. */
export async function reviewAnswers(page: Page, text: string): Promise<void> {
  await expect.poll(() => reviewOf(page)?.isWorking ?? false).toBe(true);
  reviewOf(page)!.answers(text);
}

export async function reviewSession(page: Page) {
  const talk = reviewOf(page);
  if (!talk) return null;
  const was = (method: "stopped" | "ended") => agentsOf(page).calls.some((call) => call.method === method && call.params.terminal === talk.terminal);
  return { prompt: talk.opening.message, stopped: was("ended"), cancelled: was("stopped") };
}

export const rail = (page: Page) => page.getByTestId("app-nav-rail");

/** The Library check's folder with one ontology review this Mac allowed, opened on its map. */
export async function openFolderWithReview(page: Page, options: { locale?: string; offerUpdate?: boolean } = {}): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  await page.addInitScript(({ key, value, offerUpdate }) => {
    if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
    // The update feed serves macOS only, so a Linux runner would otherwise never offer one.
    if (offerUpdate) Object.defineProperty(Navigator.prototype, "platform", { configurable: true, get: () => "MacIntel" });
  }, {
    key: MACHINE_APPROVALS_STORAGE_KEY,
    value: serializeApprovals([["round", VAULT_ROOT, REVIEW.id, roundFingerprint(REVIEW)]]),
    offerUpdate: options.offerUpdate ?? false,
  });
  const harness = await installLibraryWorkHarness(page, {
    files: { ...CHECK_FILES, ".ontology-atlas/rounds.json": `${JSON.stringify({ v: 1, rounds: [REVIEW] }, null, 2)}\n` },
  });
  await openFolderFromFirstRun(page, options.locale ?? "en");
  return harness;
}

/**
 * Opens Automations in the open folder's locale. A codebase folder's rail has no Automations tile,
 * so it goes by address, without a reload, as `g u` and the run doors do.
 */
export async function openAutomations(page: Page) {
  const locale = new URL(page.url()).pathname.split("/")[1];
  await navigateInApp(page, `/${locale}/automations/`);
  await expect(page).toHaveURL(/\/automations\//);
}

/** Presses Run now on the review in Automations and waits for its brief to reach the agent. */
export async function runReviewNow(page: Page) {
  await openAutomations(page);
  await page.getByTestId("automations-tab-ontology").click();
  const row = page.getByTestId(`automation-${REVIEW.id}`);
  await row.getByTestId("automations-run-now").click();
  await expect.poll(async () => (await reviewSession(page))?.prompt ?? null, { message: "the review's brief reaches the agent" }).not.toBeNull();
}

export async function goToMap(page: Page) {
  await rail(page).getByTestId("app-nav-rail-item-map").click();
  await expect(page).toHaveURL(/\/topology\//);
}
