import { test } from "@playwright/test";
import { openBoard } from "./worktree-board-fixture";
const S = "/private/tmp/claude-501/s/671521074744/scratchpad/pictures";
for (const [name, width, height] of [["1728", 1728, 1085], ["1920", 1920, 1050], ["1280", 1280, 800]] as const) test("look " + name, async ({ page }) => {
  await openBoard(page, { locale: "ko", width, height });
  const row = page.getByTestId("board-row").filter({ hasText: "프로젝트 목록 구분" });
  await page.waitForTimeout(1200);
  await row.click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: S + "/panel-" + name + ".png" });
  await page.getByTestId("board-meeting-compare").click();
  await page.getByTestId("compare-says").waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: S + "/compare-" + name + ".png" });
});
