import { expect, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * Review's Unverified tab behind the desktop bridge, with the folder reader (`recorded_unknowns`)
 * answered by a stub. The stub never resolves `acp_start`, so a sent request stays waiting in the
 * dock and is read from the dock, not from an agent.
 */
const RUNTIME = {
  id: "claude-code", label: "Claude Agent", description: "", website: null, license: null, verified: true,
  icon: null, brandInk: null, launchKind: "npx", state: "ready", cliPath: "/opt/homebrew/bin/claude",
  adapterPath: null, adapterPackage: "@agentclientprotocol/claude-agent-acp", isolated: true,
};

export type Row = { slug: string; line: number | null; statement: string; state: string; paths: string[] };

/** Answers the folder reader with `rows`, over whichever desktop bridge the page already has. */
export async function stubUnknownRows(page: Page, rows: Row[]) {
  await page.addInitScript((answer) => {
    const internals = (window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const count = (states: string[]) => answer.rows.filter((row) => states.includes(row.state)).length;
    internals.invoke = (command, args = {}) =>
      command === "recorded_unknowns"
        ? new Promise((resolve) => setTimeout(() => resolve(answer), 40))
        : command === "recorded_unknown_counts"
          ? Promise.resolve({ unread: count(["unread"]), needsRun: count(["needsRun"]), forYou: count(["question", "raised"]), documentsRead: answer.documentsRead, documentsUnreadable: answer.documentsUnreadable })
          : inner(command, args);
  }, { rows, documentsRead: 14, documentsUnreadable: 1 });
}

export async function openUnknowns(page: Page, rows: Row[]) {
  await installDesktopRailRuntime(page, {}, { fast: [RUNTIME], probed: [RUNTIME] });
  await stubUnknownRows(page, rows);
  await mountDesktopVault(page);
  await page.goto("/en/changes/?view=unverified&guides=off");
  await expect(page.getByTestId("unknowns")).toHaveAttribute("data-unknowns-state", "rows", { timeout: 30_000 });
}
