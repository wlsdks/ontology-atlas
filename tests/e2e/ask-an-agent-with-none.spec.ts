import { expect, test, type Page } from "@playwright/test";

import { installMapCheckBridge, PAY, words } from "./automations-map-check-fixture";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";

type Stub = {
  __agent: { state: string };
  __TAURI_INTERNALS__: { invoke: (command: string, ...rest: unknown[]) => Promise<unknown> };
};

/** The stand-in agent, installed and signed out until the test signs it in. */
async function signAgentOut(page: Page) {
  await page.addInitScript(() => {
    const stub = window as unknown as Stub;
    stub.__agent = { state: "login-needed" };
    const base = stub.__TAURI_INTERNALS__.invoke;
    stub.__TAURI_INTERNALS__.invoke = async (command, ...rest) => {
      if (command === "agent_sign_in") return { is: "program", path: null, version: null, signIn: { is: stub.__agent.state === "ready" ? "signedIn" : "signedOut", address: null }, before: null, sameAs: null };
      const answer = await base(command, ...rest);
      return command === "acp_detect_runtimes" ? (answer as object[]).map((agent) => ({ ...agent, state: stub.__agent.state })) : answer;
    };
  });
}

test("Review's Ask an agent keeps its request in the panel's box until somebody can answer it", async ({ page }) => {
  const t = words("en", "changeBriefing.review");
  await installMapCheckBridge(page);
  await signAgentOut(page);
  await openFolderFromFirstRun(page, "en");
  await navigateInApp(page, "/en/changes/");
  await page.getByTestId("review-wrong").click({ timeout: 30_000 });
  await page.getByTestId("review-ask-agent").click();
  await expect(page).toHaveURL(/\/topology\//);

  const panel = page.getByTestId("vault-agent-panel");
  const request = new RegExp(`Pay an invoice[\\s\\S]*${PAY.path}`);
  await expect(panel.getByRole("textbox")).toHaveValue(request);
  await expect(panel.getByTestId("agent-choose-connection")).toBeVisible();
  await expect(panel.getByTestId("vault-agent-seat")).toHaveText(words("en", "vaultAgentPanel")("locked.draftWaits"));

  await panel.getByTestId("vault-agent-claude-in-terminal").click();
  await expect(page).toHaveURL(/\/agents\//);
  await navigateInApp(page, "/en/topology/");
  await expect(panel.getByRole("textbox")).toHaveValue(request);

  await navigateInApp(page, "/en/changes/");
  await expect(page.getByTestId("review-question")).toContainText(t("asks", { concept: "Pay an invoice" }));
  await page.evaluate(() => { (window as unknown as Stub).__agent.state = "ready"; });
  await navigateInApp(page, "/en/topology/");
  const box = page.getByRole("textbox", { name: words("en", "agentTalk")("composerLabel"), exact: true });
  await expect(box).toHaveValue(request);
});
