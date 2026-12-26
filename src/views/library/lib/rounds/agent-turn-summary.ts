import { cutText } from "@/shared/lib/cut-text";

const ANSWER_MAX_CHARS = 280;
/** A recheck reply holds one answer per concept; anything longer is not one Atlas reads. */
const REPLY_MAX_CHARS = 256 * 1024;

export interface AgentTurnSummary {
  written: string[];
  refused: string[];
  called: string[];
  answer: string | null;
  /** The last message whole, for a reply Atlas parses. */
  reply: string | null;
  /**
   * Files a completed `analyze_repo_structure` call read through `sourceReads` as source text
   * (an outline reads none), with the `rootPath` the call named.
   */
  sourceReads: SourceRead[];
}

export interface SourceRead {
  path: string;
  root: string | null;
}

export function sourceReadsOf(rawInput: unknown): SourceRead[] {
  const input = rawInput as { sourceReads?: unknown; rootPath?: unknown } | null;
  const reads = input?.sourceReads;
  if (!Array.isArray(reads)) return [];
  const root = typeof input?.rootPath === "string" && input.rootPath.trim() ? input.rootPath.trim() : null;
  return reads.flatMap((read) => {
    const { path, mode } = (read ?? {}) as { path?: unknown; mode?: unknown };
    if (mode === "outline" || typeof path !== "string" || !path.trim()) return [];
    return [{ path: path.trim().replace(/^\.\//, ""), root }];
  });
}

/** The agent's last message, short for the ledger and whole for a reply Atlas parses. */
export const lastWords = (last: string | null): Pick<AgentTurnSummary, "answer" | "reply"> => ({
  answer: last === null ? null : cutText(last.replace(/\s+/g, " ").trim(), ANSWER_MAX_CHARS),
  reply: last && last.length <= REPLY_MAX_CHARS ? last : null,
});
