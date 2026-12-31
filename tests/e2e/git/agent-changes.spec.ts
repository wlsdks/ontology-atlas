import { expect, test, type Page } from "@playwright/test";

import type { AgentChangesTakeBackInput } from "../../../src/shared/contract/agent-changes";
import { changesOf, fileOf, linesOf, requestOf } from "../../helpers/agent-changes";
import { fakeOperations } from "../fake-operations";
import { FIT_LOCALES } from "../locales";
import { goToPlace, installGitBridge, openGit, sideRow } from "./git-bridge";
import { answerRepository, recordedChanges } from "./repository-answers";

/** What agents of tasks changed, on the Git screen: seen by ticket, task and agent, taken back and brought back. */

const PRICE = "src/price.ts";
const LONG = "src/checkout/settlement/report/a-very-long-name-that-goes-on-and-on-for-the-monthly-settlement.report.ts";

async function open(page: Page, locale = "en"): Promise<AgentChangesTakeBackInput[]> {
  const asked: AgentChangesTakeBackInput[] = [];
  let isTaken = false;
  await installGitBridge(page);
  await answerRepository(page, { changes: [recordedChanges("nothing changed")] });
  await fakeOperations(page, {
    agent_changes: () =>
      changesOf(
        [
          requestOf("later", { agent: "codex", ticket: null, taskTitle: "Tidy the report", files: [fileOf(LONG)] }),
          requestOf("first", { files: [fileOf(PRICE, { isTakenBack: isTaken }), fileOf("src/tax.ts", { how: "added", isTakenBack: isTaken })] }),
        ],
        isTaken ? [{ id: "back", at: "2026-12-31T02:00:00.000Z", folder: "/work/shop-tax", files: [PRICE, "src/tax.ts"], requests: ["first"], bringsBack: false, isTakenBack: false }] : [],
      ),
    agent_changes_file: () => ({ kind: "read", shows: linesOf("const tax = 0;", "const tax = 0.1;") }),
    agent_changes_take_back: {
      offer: (input) => {
        asked.push(input);
        return {
          shown: {
            folders: [{
              folder: "/work/shop-tax",
              isHere: false,
              files: [
                { path: PRICE, becomes: { kind: "taken-back", shows: linesOf("const tax = 0.1;", "const tax = 0;") } },
                { path: "src/tax.ts", becomes: { kind: "removed", shows: null } },
                { path: LONG, becomes: { kind: "stays", why: { kind: "changed-since", by: ["later"] } } },
              ],
            }],
          },
        };
      },
      press: () => {
        isTaken = !isTaken;
        return [{ kind: "done", did: { folder: "/work/shop-tax", files: 2, moved: [], stagedApart: [], id: "back" } }];
      },
    },
  });
  await openGit(page, locale);
  await goToPlace(page, "agents");
  await expect(page.getByTestId("git-agents-facts")).toBeVisible();
  return asked;
}

test("a request is taken back after its lines were shown, and comes back", async ({ page }) => {
  const asked = await open(page);
  await expect(page.getByTestId("git-agents-page").getByTestId("changed-lines").first()).toContainText("const tax = 0.1;");
  await page.getByTestId("git-take-back").click();
  const question = page.getByTestId("git-take-back-question");
  await expect(question.locator('[data-becomes="stays"]')).toContainText(LONG);
  await question.getByTestId("git-take-back-go").click();
  await expect(question).toBeHidden();
  await expect(page.getByTestId("git-take-back-said")).toBeVisible();
  await expect(page.getByTestId("git-take-back")).toBeDisabled();
  await page.getByTestId("git-agents-taken-back").locator("[data-row-index]").click();
  await question.getByTestId("git-take-back-go").click();
  await expect(page.getByTestId("git-take-back")).toBeEnabled();
  expect(asked.map(({ picked }) => picked)).toEqual([["first"], ["back"]]);
});

test("the arrows walk the list, and the place stands in the address", async ({ page }) => {
  // In a smaller window the side slides away with the choice.
  await page.setViewportSize({ width: 1728, height: 1000 });
  await open(page);
  await expect(page).toHaveURL(/tab=agents/);
  await expect(sideRow(page, "agents")).toHaveAttribute("aria-current", "true");
  const rows = page.getByTestId("git-agents-list").locator("[data-row-index]");
  await rows.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
});

for (const locale of FIT_LOCALES) {
  test(`nothing is cut at the side in ${locale}, in a wide window or a small one`, async ({ page }) => {
    await open(page, locale);
    for (const width of [1440, 820]) {
      await page.setViewportSize({ width, height: 900 });
      const cut = await page.getByTestId("git-agents").evaluate((box) => [...box.querySelectorAll<HTMLElement>("button, h2, p")].filter((each) => each.offsetParent !== null && each.getBoundingClientRect().right > window.innerWidth + 1).map((each) => each.textContent));
      expect(cut).toEqual([]);
    }
  });
}
