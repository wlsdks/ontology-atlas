import type { AcpAutoDecision } from "@/features/acp-session";
import { automaticWikiWriteAllowed, judgePageWrite } from "@/features/library";

import { checkInTime, type JudgePageWrite } from "./check-in-time";
import type { LiveLibraryFolder } from "./library-folder-mirror";
import { wikiWriteOf, type NamedWrite } from "./wiki-write";

/**
 * Allows a wiki page write without a card, noting that it fits, only when, at this request, the
 * write mode is `auto`, the page is no saved answer, the page as it is on disk and the text the tool
 * would leave fit the wiki contract, and every source it cites is on disk. Any other edit of a wiki
 * page keeps its card, even where the app's write rules would apply it unasked: the mode is `ask`,
 * the open folder is no longer the turn's, or no good verdict came in time. Null leaves a request to
 * those rules, which only a request that writes no wiki page gets.
 */
export async function libraryAutoDecision(
  request: NamedWrite,
  turnRoot: string,
  live: LiveLibraryFolder,
  judge: JudgePageWrite = judgePageWrite,
): Promise<AcpAutoDecision> {
  const write = wikiWriteOf(request, turnRoot);
  if (write.state === "none") return null;
  // The write rules apply no other kind of request to a file unasked.
  const keepsCard = request.toolKind === "edit" ? { ask: true as const } : null;
  if (write.state === "unjudged" || live.vaultRoot !== turnRoot) return keepsCard;
  // A path named only in the request's own list may not be the only file it writes.
  const mayApply = live.writeMode === "auto" && request.filePath !== null && automaticWikiWriteAllowed(write.path);
  if (!mayApply && write.sameFolder) return keepsCard;
  const { rawInput, toolKind } = request;
  const verdict = await checkInTime(judge, turnRoot, { filePath: write.filePath, rawInput, toolKind });
  if (verdict === "elsewhere") return null;
  return mayApply && verdict?.ok ? verdict.path : keepsCard;
}
