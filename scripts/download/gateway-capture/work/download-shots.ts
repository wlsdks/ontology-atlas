import { readFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "@playwright/test";

import { installMapCheckBridge, installWorkStatusBridge, navigateInApp, openFolderFromFirstRun, VAULT_ROOT, workRows } from "./app-fixtures";
import { appPage, CAPTURED_AT, settle, shoot, type Clip } from "./app-page";
import { SHOP_ROOT, shopWork } from "./shop-work";
import { wordsOf, type CaptureLocale, type CaptureWords } from "./words";

/** The app's smallest window: there the report takes the largest share of the picture. */
const SMALL_WINDOW = { width: 1040, height: 720 };
/** The first screen cuts a line off in the smallest window, so it is shot in a larger one. */
const START_WINDOW = { width: 1136, height: 786 };
/** The start pane's Open part, from its heading to the example map, measured from the Browse button. */
const OPEN_PART = { width: 453, height: 227, aboveBrowse: 126 };
/** The box a task is typed in, down to the line that asks for the report; below it stands the request in full. */
const TASK_BOX: Clip = { x: 343, y: 269, width: 697, height: 230 };

/** The app's own words, so a crop that loses one fails the run. */
const appWords = (locale: CaptureLocale, part: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, `../../../../messages/${locale}/${part}.json`), "utf8"));

interface Shot { baseUrl: string; locale: CaptureLocale; words: CaptureWords["shop"] }

export interface DownloadShots {
  pictures: Record<"download-report" | "download-start" | "download-task", Buffer>;
}

/** A page whose stand-ins speak of the store's folder, with the app's own Large text setting on. */
async function shopPage(browser: Browser, { baseUrl, locale, words }: Shot): Promise<Page> {
  const page = await appPage(browser, { baseUrl, locale, scale: 3, window: SMALL_WINDOW });
  await page.addInitScript(() => localStorage.setItem("atlas.appearance.text-size", "large"));
  const add = page.addInitScript.bind(page);
  page.addInitScript = ((script: unknown, argument?: unknown) =>
    typeof script === "function" ? add(`(${script.toString()})(${JSON.stringify(argument)})`.replaceAll(VAULT_ROOT, SHOP_ROOT)) : add(script as string)) as typeof page.addInitScript;
  await installMapCheckBridge(page, { docs: { "domains/billing.md": `---\nkind: domain\ntitle: ${words.payments}\n---\n` } });
  return page;
}

/** The finished task in the smallest window: the changed files opened, beside the agent's report. */
async function shootReport(browser: Browser, shot: Shot): Promise<Buffer> {
  const page = await shopPage(browser, shot);
  const { words, locale } = shot;
  const work = shopWork(locale, words, "allowed", CAPTURED_AT);
  await installWorkStatusBridge(page, work.rows, work.activity, { ...work.options, over: true });
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/work-status/`);
  await workRows(page).filter({ hasText: words.ship }).getByRole("button").first().click();
  await settle(page);
  await page.getByTestId("work-panel-list").click();
  await settle(page);
  await page.getByTestId("work-panel-result").click();
  await settle(page);
  await page.locator('[data-testid="talk-steps"][data-act="changed"] button').first().click();
  await settle(page);
  const picture = await shoot(page, `download-report.${locale}`, { x: 0, y: 0, ...SMALL_WINDOW }, [words.shipAsked, words.shipDone, words.leftOutSeen, "src/coupon.mjs", "shop"]);
  await page.context().close();
  return picture;
}

/** The first screen's Open part: a task needs a repository opened there, not a map made under New. */
async function shootStart(browser: Browser, { baseUrl, locale }: Shot): Promise<Buffer> {
  const page = await appPage(browser, { baseUrl, locale, scale: 2, window: START_WINDOW });
  await installMapCheckBridge(page, { docs: {} });
  await page.goto(`/${locale}/?guides=off`);
  await page.getByTestId("first-run-open").waitFor();
  await settle(page);
  const { choose } = appWords(locale, "vaultSwitch");
  const { example } = appWords(locale, "firstRun");
  const browse = (await page.getByTestId("first-run-open").boundingBox())!;
  const { width, height, aboveBrowse } = OPEN_PART;
  const picture = await shoot(page, `download-start.${locale}`, { x: 0, y: browse.y - aboveBrowse, width, height }, [choose.openAction, example.row]);
  await page.context().close();
  return picture;
}

/** The first task typed in a folder that has none yet. */
async function shootTask(browser: Browser, shot: Shot): Promise<Buffer> {
  const page = await shopPage(browser, shot);
  const { words, locale } = shot;
  const { rows, options } = shopWork(locale, words, "waits", CAPTURED_AT);
  await installWorkStatusBridge(page, rows.filter((row) => row.mainCheckout), {}, {
    ...options, sessions: [], tasks: [], standings: [], asks: [], ends: [], talks: {}, changes: undefined, over: true,
  });
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/work-status/`);
  await page.getByTestId("work-new").click();
  await page.getByTestId("work-new-task").getByTestId("work-box-text").fill(words.shipAsked);
  await settle(page);
  const { startWork } = appWords(locale, "workStatus");
  const picture = await shoot(page, `download-task.${locale}`, TASK_BOX, ["Claude Code", startWork.start, startWork.askReport]);
  await page.context().close();
  return picture;
}

/** The pictures of `/download`: what a finished task looks like, then the two steps that lead to one. */
export async function captureDownload(browser: Browser, { baseUrl, locale }: { baseUrl: string; locale: CaptureLocale }): Promise<DownloadShots> {
  const words = wordsOf(locale).shop;
  // The sample's English task name does not fit the smallest window's bar in Large text.
  const shot = { baseUrl, locale, words: locale === "en" ? { ...words, ship: "Shipping" } : words };
  const [report, start, task] = await Promise.all([shootReport(browser, shot), shootStart(browser, shot), shootTask(browser, shot)]);
  return { pictures: { "download-report": report, "download-start": start, "download-task": task } };
}
