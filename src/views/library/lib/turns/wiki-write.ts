import { foldedSegment, PATH_SEPARATOR, pathsNamedBy, segmentsBelow } from "@/features/acp-session";
import type { PageWriteRequest } from "@/features/library";
import { WIKI_DIR } from "@/shared/lib/library/wiki-page-schema";

/** A permission request as far as it says what it writes and where. */
export interface NamedWrite extends PageWriteRequest {
  /** The files an edit names in its own list, beside its path arguments. */
  statedPaths?: readonly string[];
}

/** Kinds of request that leave no page text behind. */
const LEAVES_NO_TEXT: ReadonlySet<string | null> = new Set(["read", "search", "fetch", "think", "delete", "execute"]);

const isWikiFolder = (segment: string) => foldedSegment(segment) === WIKI_DIR;
const isAbsolute = (path: string) => /^(?:[\\/]|[A-Za-z]:)/.test(path);

/** Whether a path names a Markdown file in the wiki folder; where a link may lie under `..`, any `wiki` on the way counts. */
function namesPage(asked: string, vaultRoot: string): boolean {
  const spelled = asked.split(PATH_SEPARATOR).filter(Boolean);
  const climbs = isAbsolute(asked) && spelled.includes("..");
  const steps = climbs ? spelled : segmentsBelow(vaultRoot, asked)?.filter((step) => step !== ".") ?? [];
  if (steps.length < 2 || !/\.md$/i.test(steps[steps.length - 1])) return false;
  return climbs ? steps.some(isWikiFolder) : isWikiFolder(steps[0]);
}

/** Whether a request changes a file of the folder that is no page of the wiki. */
export function writesOutsideTheWiki(request: NamedWrite, vaultRoot: string): boolean {
  if (LEAVES_NO_TEXT.has(request.toolKind)) return false;
  // A move may name its target under any key, so each of its texts is read as a path.
  const texts = request.toolKind === "move" ? Object.values(request.rawInput).filter((value): value is string => typeof value === "string") : [];
  const named = pathsNamedBy(request);
  return ![...named, ...texts].some((path) => namesPage(path, vaultRoot)) && named.some((path) => segmentsBelow(vaultRoot, path) !== null);
}
