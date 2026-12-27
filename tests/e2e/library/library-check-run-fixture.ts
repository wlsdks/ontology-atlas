import { expect, type Page } from "@playwright/test";

import { agentsOf } from "../agent-talks";
import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { openFolderFromFirstRun } from "../open-folder";
import { openWikiPlace } from "./wiki-place";

const wikiPage = (title: string) => `---\ntitle: ${title}\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - sources/architecture.docx\nsource_hash:\n  sources/architecture.docx: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: ${title}.\n---\n\n## Summary\n\n${title}.\n\n## Facts\n\n- A fact. [[src:sources/architecture.docx#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`;

export const CHECK_FILES: Record<string, string> = {
  "project.md": "---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n",
  "sources/architecture.docx": "Architecture evidence\n",
  "wiki/alpha.md": wikiPage("Alpha"),
  "wiki/beta.md": wikiPage("Beta"),
  "wiki/gamma.md": wikiPage("Gamma"),
};

/** The answer the brief asks for: prose, then the one machine-readable block with three findings. */
export const THREE_FINDINGS = [
  "Three findings.",
  "",
  "```json",
  JSON.stringify({
    counts: { disagreement: 1, superseded: 1, missingLink: 1, nameWithoutPage: 0, uncertain: 0 },
    findings: [
      { code: "disagreement", pages: ["wiki/alpha", "wiki/beta"], summary: "Alpha and Beta give two launch dates." },
      { code: "superseded", pages: ["wiki/gamma"], summary: "Gamma keeps a plan a later page replaced." },
      { code: "missing-link", pages: ["wiki/alpha", "wiki/gamma"], summary: "Alpha and Gamma do not link each other." },
    ],
    nodeCandidates: [],
  }),
  "```",
].join("\n");

/** Offers an update of Atlas, as the installed app would find one. */
async function offerAnUpdate(page: Page, needsMacOS: string | null) {
  await page.addInitScript((needsMacOS) => {
    // The update feed serves macOS only (`feedServesPlatform`), so the stubbed app reports a Mac
    // wherever the browser runs; a Linux runner would otherwise never ask for the offered update.
    Object.defineProperty(Navigator.prototype, "platform", { configurable: true, get: () => "MacIntel" });
    type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
    const shell = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
    const below = shell.invoke.bind(shell);
    shell.invoke = async (command, args) => {
      if (command === "plugin:updater|check") return { rid: 1, currentVersion: "2.3.1", version: "9.0.0", date: null, body: "Notes.", rawJson: {} };
      // The macOS the offered update needs when this Mac runs an older one (`update_offer.rs`).
      if (command === "update_required_system_version") return needsMacOS;
      return below(command, args);
    };
  }, needsMacOS);
}

const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";

let reads = 0;

/** One completed read of `path` in the check's turn. */
export async function readPage(page: Page, path: string): Promise<void> {
  reads += 1;
  agentsOf(page).now.tool({ toolCallId: `read-${reads}`, title: "Read", kind: "read", status: "completed", rawInput: { file_path: `${VAULT_ROOT}/${path}` } });
}

/** The check's turn fails before any report. */
export const failTurn = async (page: Page) => agentsOf(page).now.fails("server");

/** Agents opened while the check ran, beside its own, and how many the app ended. */
export const otherSessions = async (page: Page) => {
  const agents = agentsOf(page);
  return { opened: agents.count("opened") - 1, stopped: agents.count("ended") };
};

/** What the page did to its agents, in order. */
export const harnessCalls = async (page: Page) => agentsOf(page).calls.map((call) => call.method);

export const rail = (page: Page) => page.getByTestId("app-nav-rail");

/** Opens the folder, presses Check wiki in the Library and waits for the agent to receive the brief. */
export async function startCheck(
  page: Page,
  options: { offerUpdate?: boolean; updateNeedsMacOS?: string; locale?: string } = {},
): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files: CHECK_FILES });
  if (options.offerUpdate) await offerAnUpdate(page, options.updateNeedsMacOS ?? null);
  await openFolderFromFirstRun(page, options.locale ?? "en");
  await rail(page).getByTestId("app-nav-rail-item-library").click();
  await openWikiPlace(page);
  await page.getByTestId("library-open-report").click();
  await page.getByTestId("library-check-report-lint").click();
  await expect.poll(() => harnessCalls(page), { message: "the check's brief reaches the agent" }).toContain("asked");
  /*
   * Check results draws the run in place; back at the Library home the card speaks for it. Below
   * 1280 the opened conversation is drawn over the page (`LibraryAgentDock`), so a person puts it
   * away first. Escape leads home even while the open dock has folded the index.
   */
  if ((page.viewportSize()?.width ?? 1280) < 1280) {
    await page.getByTestId("library-agent-dock").getByTestId("talk-dock-close").click();
    await expect(page.getByTestId("library-agent-dock-frame")).toHaveAttribute("data-dock-state", "put-away");
  }
  await page.getByTestId("library-page").focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("library-page")).toHaveAttribute("data-library-state", "nothing-open");
  return harness;
}

export async function goToMap(page: Page) {
  await rail(page).getByTestId("app-nav-rail-item-map").click();
  await expect(page).toHaveURL(/\/topology\//);
}
