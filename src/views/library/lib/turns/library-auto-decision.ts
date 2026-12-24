import { automaticWikiWriteAllowed, judgePageWrite } from "@/features/library";

import { checkInTime, type JudgePageWrite } from "./check-in-time";
import type { LiveLibraryFolder } from "./library-folder-mirror";
import { wikiWriteOf, type NamedWrite } from "./wiki-write";

/**
 * Leaves a wiki page write to the app's write rules, as `fits`, only when the write mode is `auto`
 * from the request to the end of its check, the page is no saved answer, the page as it is on disk
 * and the text the tool would leave fit the wiki contract, and every source it cites is on disk.
 * Those rules still ask where they would ask about any other file. Any other edit of a wiki page
 * keeps its card, even where they would apply it unasked: the mode is `ask`, the open folder is no
 * longer the turn's, or no good verdict came in time. Null is a request that writes no wiki page.
 */
export async function libraryAutoDecision(
  request: NamedWrite,
  turnRoot: string,
  liveFolder: () => LiveLibraryFolder,
  judge: JudgePageWrite = judgePageWrite,
): Promise<{ ask: true } | { fits: string } | null> {
  const write = wikiWriteOf(request, turnRoot);
  if (write.state === "none") return null;
  // The write rules apply no other kind of request to a file unasked.
  const keepsCard = request.toolKind === "edit" ? { ask: true as const } : null;
  const isAutomatic = () => liveFolder().writeMode === "auto" && liveFolder().vaultRoot === turnRoot;
  if (write.state === "unjudged" || liveFolder().vaultRoot !== turnRoot) return keepsCard;
  // A path named only in the request's own list may not be the only file it writes.
  const mayApply = isAutomatic() && request.filePath !== null && automaticWikiWriteAllowed(write.path);
  if (!mayApply && write.sameFolder) return keepsCard;
  const { rawInput, toolKind } = request;
  const verdict = await checkInTime(judge, turnRoot, { filePath: write.filePath, rawInput, toolKind });
  if (verdict === "elsewhere") return null;
  return mayApply && isAutomatic() && verdict?.ok ? { fits: verdict.path } : keepsCard;
}
