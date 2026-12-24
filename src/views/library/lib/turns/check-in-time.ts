import type { HeldPageView, PageJudgement, PageWriteRequest } from "@/features/library";
import { withTimeout } from "@/shared/lib/scheduling/with-timeout";

/** The app's verdict on a page write, read from the folder at the request or from a pass's own `held` view of it. */
export type JudgePageWrite = (vaultRoot: string, request: PageWriteRequest, held?: HeldPageView) => Promise<PageJudgement>;

/** How long an agent's request, and the person or the run beside it, wait for the check; the app sets no limit of its own. */
export const PAGE_CHECK_LIMIT_MS = 5_000;

/** The verdict, or null when the check fails or is not back in time: the page is then not known to fit. */
export function checkInTime(judge: JudgePageWrite, vaultRoot: string, request: PageWriteRequest, held?: HeldPageView): Promise<PageJudgement> {
  // eslint-disable-next-line no-restricted-syntax -- null asks the person, whose card says the page could not be checked, and refuses a run's write
  return withTimeout(judge(vaultRoot, request, held), PAGE_CHECK_LIMIT_MS).catch(() => null);
}
