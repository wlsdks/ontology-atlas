import type { AccountRow } from "../../../../src/shared/lib/agent-accounts/agent-accounts-link";

import { CAPTURED_AT } from "./app-page";
import { wordsOf, type CaptureLocale } from "./words";

export const SHOP_ROOT = "/Users/dana/dev/shop";

/** What the Mac says of itself, in the bar at the foot of a window and on This computer. */
export const SHOP_MAC = { memoryUsedBytes: 21 * 1024 ** 3, memoryTotalBytes: 36 * 1024 ** 3, pressure: "normal", cpuCores: 5.2, coreCount: 12, gpuPercent: 8, loadAverage1: 4.6 } as const;

const HOUR_MS = 3_600_000;

/** The two Claude accounts of the shop: the terminal's, where its tasks run, and the one new tasks open on. */
export function shopAccounts(locale: CaptureLocale): AccountRow[] {
  const { work, own } = wordsOf(locale).accounts;
  const limit = (percent: number, hours: number) => ({ percent, resetsAt: CAPTURED_AT + hours * HOUR_MS });
  const account = (id: string, name: string, address: string, five: number, week: number, opensNewTasks: boolean): AccountRow => ({
    id, name, address, folder: id === "computer" ? null : `/Users/dana/.claude-${id}`, shellDecides: false, isSignedOut: false, folderIsThere: true, opensNewTasks, usedIn: [],
    usage: { is: "figures", fiveHour: limit(five, 2), weekly: limit(week, 76), readAt: CAPTURED_AT - 60_000 }, lastTold: null,
  });
  return [account("computer", work, "dana@shop.example", 62, 38, false), account("own", own, "dana@mail.example", 14, 9, true)];
}
