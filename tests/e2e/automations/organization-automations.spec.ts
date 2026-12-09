import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { navigateInApp } from "../navigate-in-app";
import { AGENT_RUNTIME, ORGANIZATION_FOLDER } from "../organization/organization-screen-harness";

const GOLDEN = path.resolve(import.meta.dirname, "../../../src-tauri/crates/automation-flow/tests/fixtures/golden");
const READY_MADE = ["after-a-meeting", "weekly-note", "promise-follow-up", "scope-answer-no", "product-team-note", "handover"];
/** What `ready_made_automations` answers: each ready-made file judged, as the crate's goldens hold it. */
const listed = (name: string) => ({ path: `automations/${name}.md`, name, answer: JSON.parse(readFileSync(path.join(GOLDEN, `${name}.json`), "utf8")) });

/** A file the judge refuses beside the one added, so the list shows both. */
const REFUSED = {
  path: "automations/old-draft.md",
  name: "old-draft",
  answer: { state: "refused", refusals: [{ refusal: "unknownChoice", block: "differs", field: "test", choice: "maybe-empty" }], more: 0 },
};

type AutomationBridge = { adds: Array<Record<string, unknown>>; readyMadeReads: number; listing: { automations: unknown[]; notListed: number } };

/**
 * The automation commands behind the faked app runtime: the folder starts with none, and an add
 * records what the page sent and makes the next listing hold the added file and a refused one.
 */
async function stubAutomations(page: Page, { addRefusedAs = null }: { addRefusedAs?: string | null } = {}) {
  await page.addInitScript(({ readyMade, refused, addRefusedAs }) => {
    const target = window as unknown as { __automations: AutomationBridge; __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } };
    target.__automations = { adds: [], readyMadeReads: 0, listing: { automations: [], notListed: 0 } };
    const internals = target.__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    internals.invoke = (command, args = {}) => {
      const state = target.__automations;
      if (command === "list_automations") return Promise.resolve(state.listing);
      if (command === "ready_made_automations") {
        state.readyMadeReads += 1;
        return Promise.resolve(readyMade);
      }
      if (command === "add_ready_made_automation") {
        state.adds.push(args);
        if (addRefusedAs) return Promise.reject(addRefusedAs);
        const added = readyMade.find((automation) => automation.name === args.name);
        state.listing = { automations: [added, refused], notListed: 0 };
        return Promise.resolve(null);
      }
      return inner(command, args);
    };
  }, { readyMade: READY_MADE.map(listed), refused: REFUSED, addRefusedAs });
}

const bridge = (page: Page) => page.evaluate(() => (window as unknown as { __automations: AutomationBridge }).__automations);

async function openOrganizationAutomations(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, ORGANIZATION_FOLDER, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
}

test("an organization folder's Automations shows its block automations and adds a ready-made one by its name alone", async ({ page }) => {
  await openOrganizationAutomations(page);
  await stubAutomations(page);
  await mountDesktopVault(page);
  await navigateInApp(page, "/en/automations/");

  const screen = page.getByTestId("organization-automations");
  await expect(screen).toHaveAttribute("data-automations-state", "empty", { timeout: 30_000 });
  // The codebase folder's screen, its lanes and its builder, is not drawn here.
  await expect(page.getByTestId("automations")).toHaveCount(0);
  await expect(page.getByTestId("automations-new")).toHaveCount(0);

  const fits = page.getByTestId("ready-made-fits");
  await expect(fits).toHaveAttribute("data-name", "after-a-meeting");
  await expect(fits.getByTestId("automation-chain-block")).toHaveCount(8);
  await expect(fits.getByTestId("automation-chain-line")).toHaveCount(8);
  await expect(fits.getByTestId("ready-made-sentence")).toContainText("When a source file arrives");
  await expect(page.getByTestId("ready-made-other")).toHaveCount(5);
  await expect(page.getByTestId("organization-automations-not-run")).toBeVisible();

  await fits.getByTestId("ready-made-add").click();
  await expect(screen).toHaveAttribute("data-automations-state", "list");
  const { adds, readyMadeReads } = await bridge(page);
  // A folder that holds an automation draws no ready-made one, so the re-read after the add asks for none.
  expect(readyMadeReads).toBe(1);
  expect(adds).toHaveLength(1);
  // The page names the automation and the app's language; the text is Rust's.
  expect(Object.keys(adds[0]!).sort()).toEqual(["locale", "name", "rootPath"]);
  expect(adds[0]!.name).toBe("after-a-meeting");
  expect(adds[0]!.locale).toBe("en");

  const rows = page.getByTestId("organization-automation-row");
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId("organization-automation")).toContainText("automations/after-a-meeting.md");
  await expect(page.getByTestId("organization-automation-sentence")).toContainText("asks you first, then makes the draft “Meeting summary” in Deliverables");
  // All six columns are in sight beside the list: the blocks narrow to the column, nothing scrolls away.
  const chain = page.getByTestId("organization-automation").getByTestId("automation-chain-frame");
  await expect(chain).not.toHaveAttribute("data-hidden");
  expect(await chain.evaluate((frame) => frame.scrollWidth <= frame.clientWidth)).toBe(true);
  await expect(chain.getByTestId("automation-chain-block").filter({ hasText: "Ask me" })).toContainText("Draft a summary of what differs from the record?");

  await rows.filter({ hasText: "old-draft.md" }).click();
  await expect(page.getByTestId("organization-automation-refusals")).toContainText("“maybe-empty” is not a choice for “test”");
});

test("a ready-made automation whose file the folder already holds is left as it is, and the screen says so beside its button", async ({ page }) => {
  await openOrganizationAutomations(page);
  await stubAutomations(page, { addRefusedAs: "automation-already-there" });
  await mountDesktopVault(page);
  await navigateInApp(page, "/en/automations/");

  const screen = page.getByTestId("organization-automations");
  await expect(screen).toHaveAttribute("data-automations-state", "empty", { timeout: 30_000 });
  const fits = page.getByTestId("ready-made-fits");
  await fits.getByTestId("ready-made-add").click();

  await expect(fits.getByTestId("ready-made-add-failed")).toContainText("automations/after-a-meeting.md");
  await expect(screen).toHaveAttribute("data-automations-state", "empty");
  await expect(fits.getByTestId("ready-made-add")).toBeEnabled();
});
