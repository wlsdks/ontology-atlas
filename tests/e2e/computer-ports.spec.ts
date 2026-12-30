import { expect, test, type Page } from "@playwright/test";

import { CALM, openResources, outsidePort } from "./monitor-resources-fixture";
import { askedOf, bridgeCalls, failOnConsoleNoise, mainRow, row, setEnded, setLoad, setRows, setStop } from "./work-status-bridge";

/** The ports of This computer: one server without a session, found by its port and stopped once. */

failOnConsoleNoise();

const tries = async (page: Page) => (await askedOf(page, "work_status_ports_free")).length;
const left = outsidePort(3748, null, { script: "serve.mjs", folder: ["sample"], worktreeId: "sample", stopPid: 12 });
const AIRPLAY = outsidePort(5000, "ControlCenter", { ports: [5000, 7000], holder: { kind: "macos" }, isServer: false, isAirplay: true });
const PORTS = [left, outsidePort(3749, null, { script: "docs.mjs", folder: ["sample"], worktreeId: "sample", stopPid: 13, startedAt: left.startedAt! - 600 }), AIRPLAY];
const open = async (page: Page) => {
  await openResources(page, { ...CALM, ports: PORTS });
  await page.getByTestId("monitor-see-all").click();
  await expect(page.getByTestId("computer-views")).toBeVisible();
};
const openTab = (page: Page) => page.getByRole("tab", { name: "Ports" }).click();
const title = (page: Page) => page.getByTestId("computer-area-title");

test("a typed port names who has it, one yes sends one stop, and no port is tried off the tab", async ({ page }) => {
  await open(page);
  expect(await tries(page)).toBe(0);
  await openTab(page);
  await expect(page.getByTestId("ports-field")).toBeFocused();
  await expect(page.getByTestId("ports-server")).toHaveCount(2);
  // The server started last is open by itself, and nobody is said to have started it.
  await expect(title(page)).toHaveText("3748serve.mjs");
  await expect(page.getByTestId("computer-area")).toContainText("Not found");

  await page.keyboard.type("9999");
  await expect(title(page)).toHaveText("9999Nothing uses it");
  await page.keyboard.press("Escape");
  await page.keyboard.type("3748");
  await expect(title(page)).toHaveText("3748serve.mjs");
  await setStop(page, { kind: "still-running", ports: [3748] });
  await page.getByTestId("ports-stop").click();
  await expect(page.getByTestId("ports-stop-cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("ports-stop")).toBeFocused();
  // In a narrow window Stop stands lower, after Copy, and still gets the keyboard back.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByTestId("ports-stop").click();
  await expect(page.getByTestId("ports-stop-cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("ports-stop")).toBeFocused();
  await page.getByTestId("ports-stop").click();
  // measurement window: a press answers nothing for half a second, and the page shows no sign of its end.
  await page.waitForTimeout(600);
  await page.getByTestId("ports-stop-confirm").click();
  await expect(page.getByTestId("ports-area-outcome")).toContainText("still running");
  await expect(page.getByTestId("ports-outcome")).toContainText("still running");
  await expect(page.getByTestId("ports-stop")).toHaveCount(0);
  expect((await bridgeCalls(page)).stopsAsked).toEqual([12]);

  await page.getByRole("tab", { name: "At a glance" }).click();
  await expect(page.getByTestId("ports-field")).toHaveCount(0);
  const atLeave = await tries(page);
  // measurement window: longer than one sample of five seconds, in which nothing may be tried.
  await page.waitForTimeout(6_000);
  expect(await tries(page)).toBe(atLeave);
});

test("a server stopped here keeps its worktree and its times, and stays once the next reading tells it too", async ({ page }) => {
  await open(page);
  await openTab(page);
  // Without a port in the address, the older server would open by itself once this one is gone.
  await expect(title(page)).toHaveText("3748serve.mjs");
  await setStop(page, { kind: "stopped", memoryBytes: null });
  await page.getByTestId("ports-stop").click();
  // measurement window: a press answers nothing for half a second, and the page shows no sign of its end.
  await page.waitForTimeout(600);
  // Its port is free from the stop on, before any reading says so.
  await setLoad(page, { ...CALM, ports: PORTS.slice(1) });
  await page.getByTestId("ports-stop-confirm").click();
  const area = page.getByTestId("computer-area");
  const ended = page.getByTestId("ports-ended");
  await expect(ended).toHaveText(/3748serve\.mjssampleStopped \d+:\d\d$/);
  await expect(page.getByTestId("ports-server")).toHaveCount(1);
  await expect(page.getByTestId("ports-area-outcome")).toHaveText(/3748/);
  await expect(area).toContainText(/Worktree\s*sample/);
  await expect(area).toContainText("Nothing uses it");
  await expect(page.locator("[data-ports-heading]")).toBeFocused();
  const before = await ended.innerText();
  const told = new Date().toISOString();
  await setEnded(page, [{ ports: [3748], name: null, runtime: "node", script: "serve.mjs", folder: ["sample"], worktreeId: "sample", startedAt: new Date(left.startedAt! * 1000).toISOString(), ended: { kind: "between", lastSeenAt: new Date(Date.now() - 900_000).toISOString(), missedAt: told } }]);
  const asked = (await askedOf(page, "work_status_servers_ended")).length;
  await expect.poll(async () => (await askedOf(page, "work_status_servers_ended")).length, { timeout: 15_000 }).toBeGreaterThan(asked);
  await expect(ended).toHaveCount(1);
  expect(await ended.innerText()).toBe(before);
  await expect(title(page)).toHaveText("3748serve.mjs");
});

test("a name finds a server, the arrows walk the rows, and AirPlay's port leads to its setting", async ({ page }) => {
  await open(page);
  await openTab(page);
  await expect(page.getByTestId("ports-server")).toHaveCount(2);
  await expect(page.getByTestId("ports-field")).toBeFocused();
  await page.keyboard.type("docs");
  await expect(title(page)).toHaveText("3749docs.mjs");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("ports-server").filter({ hasText: "3749" }).getByRole("button")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveText("3748serve.mjs");
  await expect(page.getByTestId("ports-field")).toHaveValue("");

  await page.getByTestId("ports-field").fill("nobody");
  await expect(title(page)).toHaveText("Nothing by that name");
  await page.getByTestId("ports-clear").click();
  await page.locator('[data-testid="ports-common-port"][data-port="5000"]').click();
  await page.getByTestId("ports-open-airplay").click();
  await expect.poll(async () => (await askedOf(page, "airplay_settings_open")).length).toBe(1);
  await expect(page.getByTestId("ports-leave-on")).toContainText("5001");
});

test("says that no server runs only once the servers were read", async ({ page }) => {
  await open(page);
  await openTab(page);
  await setLoad(page, { ...CALM, ports: null });
  await expect(page.getByTestId("ports-no-servers")).toHaveText("Ports not read");
  await expect(page.getByTestId("computer-area")).not.toContainText("No server is running");
  await expect(page.getByTestId("ports-common-port")).toHaveCount(8);
  await setLoad(page, { ...CALM, ports: [AIRPLAY] });
  await expect(page.getByTestId("ports-no-servers")).toHaveText("No server is running");
});

test("tells two servers of one port apart, and a port set aside for a worktree is offered to no other", async ({ page }) => {
  await open(page);
  const at = (agoMin: number) => new Date(Date.now() - agoMin * 60_000).toISOString();
  await setEnded(page, [{ ports: [3748], name: null, runtime: "node", script: "older.mjs", folder: ["sample"], worktreeId: "sample", startedAt: at(50), ended: { kind: "between", lastSeenAt: at(40), missedAt: at(30) } }]);
  await openTab(page);
  const ended = page.getByTestId("ports-ended");
  await expect(ended).toContainText(/Stopped (by|between)/);
  await ended.getByRole("button").click();
  await expect(title(page)).toHaveText("3748older.mjs");
  await expect(page.getByTestId("computer-area")).toContainText("serve.mjs uses it");
  await page.getByTestId("ports-server").filter({ hasText: "3748" }).getByRole("button").click();
  await expect(title(page)).toHaveText("3748serve.mjs");

  await page.getByTestId("ports-next-port").filter({ hasText: "3001" }).locator("[data-port-row]").press("Enter");
  await expect(page.getByTestId("ports-next-area")).toContainText("2999");
  await expect(page.getByTestId("ports-next-area")).not.toContainText("3002");
});

test("twelve worktrees stand, one with a server first, and the rest behind a fold", async ({ page }) => {
  await open(page);
  await setRows(page, [mainRow(), ...Array.from({ length: 13 }, (_, index) => row(`feat/part-${index + 1}`)), row("sample")]);
  await openTab(page);
  const next = page.getByTestId("ports-next-port");
  await expect(next).toHaveCount(12);
  await expect(next.first()).toContainText("sample");
  // Another project's server, in a folder of a worktree's name, puts that worktree no higher.
  await setLoad(page, { ...CALM, ports: [{ ...left, folder: ["shops", "sample"] }, PORTS[1]!, AIRPLAY, outsidePort(8791, null, { script: "web.mjs", folder: ["elsewhere", "feat-part-12"] })] });
  await expect(page.getByTestId("ports-server")).toHaveCount(3);
  // Its row has the name the next ports have, and the other's says where it is.
  await expect(page.getByTestId("ports-server").filter({ hasText: "3748" })).not.toContainText("shops");
  await expect(page.getByTestId("ports-server").filter({ hasText: "8791" })).toContainText("elsewhere/feat-part-12");
  await expect(next.filter({ hasText: "8791" })).toHaveCount(0);
  await expect(next.filter({ hasText: "feat-part-12" })).toHaveCount(0);
  await page.getByTestId("ports-next-more").click();
  await expect(next).toHaveCount(15);
  await page.getByTestId("ports-next-more").click();
  await expect(next).toHaveCount(12);
  // The last one's port, which is behind the fold.
  await page.getByTestId("ports-field").fill("part-13");
  await expect(title(page)).toContainText("feat-part-13");
  await expect(next).toHaveCount(15);
});
