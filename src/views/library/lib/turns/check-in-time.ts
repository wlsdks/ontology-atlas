import type { PageWriteRequest, PageWriteVerdict } from "@/features/library";
import { withTimeout } from "@/shared/lib/scheduling/with-timeout";

/** The app's verdict on a page write, read from the folder at the request; null means Atlas asks. */
export type JudgePageWrite = (vaultRoot: string, request: PageWriteRequest) => Promise<PageWriteVerdict | null>;

/** How long an agent's request and the person beside it wait for the check; the app sets no limit of its own. */
export const PAGE_CHECK_LIMIT_MS = 5_000;

/** The verdict, or null when the check fails or is not back in time: the request goes on without it. */
export function checkInTime(judge: JudgePageWrite, vaultRoot: string, request: PageWriteRequest): Promise<PageWriteVerdict | null> {
  // eslint-disable-next-line no-restricted-syntax -- null asks the person, and their card says the page could not be checked
  return withTimeout(judge(vaultRoot, request), PAGE_CHECK_LIMIT_MS).catch(() => null);
}
