import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { HandStateSnapshot, PickRow } from "../../../../src/features/mac-hand/contract";
import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from "../../../../tests/e2e/desktop-rail-arrival-harness";
import { fakeOperations, fakeStream } from "../../../../tests/e2e/fake-operations";
import { speakOf } from "./app-page";
import { SHOP_ROOT } from "./shop-work";
import type { SiteWords } from "./site-words";
import type { CaptureLocale } from "./words";

export interface SiteShot { locale: CaptureLocale; words: SiteWords }
/** A window of the app: its size, and what brings it to the moment the picture shows. `held`: settling would undo that. */
export interface SiteWindow { size: { width: number; height: number }; open: (page: Page, shot: SiteShot) => Promise<"held" | void> }

const SAMPLES = path.resolve(import.meta.dirname, "../../../../samples");

/** The sample shop's notes by path, in the page's language. */
export function shopNotes(locale: CaptureLocale): Record<string, string> {
  const root = path.join(SAMPLES, locale === "en" ? "storefront" : `storefront.${locale}`);
  return Object.fromEntries((readdirSync(root, { recursive: true }) as string[]).filter((file) => file.endsWith(".md")).map((file) => [file, readFileSync(path.join(root, file), "utf8")]));
}

/** The app with the sample shop's folder to open. */
export async function installShop(page: Page, locale: CaptureLocale, more: Record<string, string> = {}, agents?: Parameters<typeof installDesktopRailRuntime>[2]): Promise<void> {
  speakOf(page, [[DESKTOP_VAULT_ROOT, SHOP_ROOT]]);
  await installDesktopRailRuntime(page, {}, agents, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: { ...shopNotes(locale), ...more } } });
}

/** Atlas Hand, on and allowed, which the Mac app has and no stand-in for the app offers by itself. */
export async function offerHand(page: Page, picks: PickRow[] = []): Promise<void> {
  const present: HandStateSnapshot = {
    isOffered: true, switch: { isOn: true, isKept: true, stopped: null }, control: { isShown: true, hasKeys: false }, isListAddedTo: true, trouble: null,
    permission: "allowed", everyApp: { isAllowed: false, isKept: true }, picks, asks: [], atWork: [], records: [],
  };
  await fakeStream(page, "hand_state", () => present);
  await fakeOperations(page, { hand_is_offered: () => true });
}

/** What fades in by the page's clock, which stands still in a picture, is shown whole. */
export async function finishFades(page: Page): Promise<void> {
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getAnimations().forEach((each) => each.finish()));
}


/** Answers `command` with `answers[command]`, over the stand-ins installed before. */
const answer = (said: Record<string, unknown>) => {
  type Invoke = (command: string, input?: unknown, options?: unknown) => Promise<unknown>;
  const shell = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
  const below = shell.invoke.bind(shell);
  shell.invoke = (command, input, options) => (Object.hasOwn(said, command) ? Promise.resolve(structuredClone(said[command])) : below(command, input, options));
};
export const answering = (page: Page, answers: Record<string, unknown>) => page.addInitScript(answer, answers);
/** The same on the page that already stands. */
export const answerNow = (page: Page, answers: Record<string, unknown>) => page.evaluate(answer, answers);
