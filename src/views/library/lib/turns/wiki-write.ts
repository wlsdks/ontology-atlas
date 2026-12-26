import { foldedSegment, PATH_SEPARATOR, pathsNamedBy, segmentsBelow } from "@/features/acp-session";
import type { PageWriteRequest } from "@/features/library";
import { WIKI_DIR } from "@/shared/lib/library/wiki-page-schema";

/** A permission request as far as it says what it writes and where. */
export interface NamedWrite extends PageWriteRequest {
  /** The files an edit names in its own list, beside its path arguments. */
  statedPaths?: readonly string[];
}

/**
 * What a request does to the wiki, by every path it names. `page` is one page the app can judge:
 * `path` is `wiki/<slug>.md`, `filePath` its name in the request, and `sameFolder` is false where the
 * request spells the folder in another letter case, so only the disk knows whether it is the wiki.
 * `unjudged` names a page no check can answer for: a move, several files, or a path with `..` or a
 * backslash in it.
 */
export type WikiWrite =
  | { state: "none" }
  | { state: "page"; path: string; filePath: string; sameFolder: boolean }
  | { state: "unjudged"; path: string };

const NONE: WikiWrite = { state: "none" };

/** Kinds of request that leave no page text behind. */
const LEAVES_NO_TEXT: ReadonlySet<string | null> = new Set(["read", "search", "fetch", "think", "delete", "execute"]);

const isWikiFolder = (segment: string) => foldedSegment(segment) === WIKI_DIR;
const isAbsolute = (path: string) => /^(?:[\\/]|[A-Za-z]:)/.test(path);

interface NamedPath {
  /** The path as the request spells it. */
  asked: string;
  /** Its steps below the folder without the empty and `.` ones, or from the disk's root when it climbs with `..`; null outside the folder. */
  steps: string[] | null;
  climbs: boolean;
}

function readPath(asked: string, vaultRoot: string): NamedPath {
  const spelled = asked.split(PATH_SEPARATOR).filter(Boolean);
  const climbs = isAbsolute(asked) && spelled.includes("..");
  const steps = climbs ? spelled : segmentsBelow(vaultRoot, asked)?.filter((step) => step !== ".") ?? null;
  return { asked, steps, climbs };
}

/** A Markdown file in the wiki folder; where a link may lie under `..`, any `wiki` on the way counts. */
function namesPage({ steps, climbs }: NamedPath): boolean {
  if (!steps || steps.length < 2 || !/\.md$/i.test(steps[steps.length - 1])) return false;
  return climbs ? steps.some(isWikiFolder) : isWikiFolder(steps[0]);
}

/** The one place a request is recognised as a wiki page write, for the card, the automatic answer and a scheduled run. */
export function wikiWriteOf(request: NamedWrite, vaultRoot: string): WikiWrite {
  if (LEAVES_NO_TEXT.has(request.toolKind)) return NONE;
  const isMove = request.toolKind === "move";
  // A move names its target under a key no adapter agrees on, so each of its texts is read as a path.
  const texts = isMove ? Object.values(request.rawInput).filter((value): value is string => typeof value === "string") : [];
  const named = [...pathsNamedBy(request), ...texts].map((path) => readPath(path, vaultRoot));
  const page = named.find(namesPage);
  if (!page?.steps) return NONE;
  const files = new Set(named.map(({ asked, steps }) => (steps ? steps.join("/") : asked)));
  if (isMove || page.climbs || files.size > 1 || page.asked.includes("\\")) {
    return { state: "unjudged", path: page.climbs ? page.asked : page.steps.join("/") };
  }
  const [folder, ...below] = page.steps;
  return { state: "page", path: [WIKI_DIR, ...below].join("/"), filePath: page.asked, sameFolder: folder === WIKI_DIR };
}

/** Whether a request changes a file of the folder that is no page of the wiki. */
export function writesOutsideTheWiki(request: NamedWrite, vaultRoot: string): boolean {
  if (LEAVES_NO_TEXT.has(request.toolKind)) return false;
  return wikiWriteOf(request, vaultRoot).state === "none" && pathsNamedBy(request).some((path) => segmentsBelow(vaultRoot, path) !== null);
}
