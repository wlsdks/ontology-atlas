import type { AcpAutoDecision } from "@/features/acp-session";
import { automaticWikiWriteAllowed, judgePageWrite, wikiPagePathOf } from "@/features/library";

import { checkInTime, type JudgePageWrite } from "./check-in-time";
import type { LiveLibraryFolder } from "./library-folder-mirror";

export interface LibraryWriteRequest {
  filePath: string | null;
  rawInput: Record<string, unknown>;
  toolKind: string | null;
}

/**
 * Allows a wiki page write without a card, noting that it fits, only when, at this request, the
 * write mode is `auto`, the page as it is on disk and the text the tool would leave fit the wiki
 * contract, and every source it cites is on disk. With the mode at `ask`, a page write keeps its
 * card even where the app's write rules would apply it unasked. Anything else Atlas cannot read or
 * judge is left to those rules.
 */
export async function libraryAutoDecision(
  request: LibraryWriteRequest,
  turnRoot: string,
  live: LiveLibraryFolder,
  judge: JudgePageWrite = judgePageWrite,
): Promise<AcpAutoDecision> {
  if (live.vaultRoot !== turnRoot) return null;
  const page = wikiPagePathOf(request.filePath, turnRoot);
  if (page && request.toolKind === "edit" && live.writeMode !== "auto") return { ask: true };
  if (live.writeMode !== "auto" || !page || !automaticWikiWriteAllowed(page)) return null;
  const verdict = await checkInTime(judge, turnRoot, request);
  return verdict?.ok ? page : null;
}
