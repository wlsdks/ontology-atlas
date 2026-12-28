import type { GitPastCommit } from "@/shared/lib/git/repository/history";

const KINDS = ["feat", "fix", "docs", "test", "refactor", "perf", "chore", "build", "ci", "style", "revert"] as const;
/** The type a conventional commit names first. */
export type CommitKind = (typeof KINDS)[number];

export interface ReadSubject {
  kind: CommitKind | null;
  scope: string | null;
  /** The subject without its type, scope and pull request. */
  title: string;
  pullRequest: number | null;
}

const PREFIXED = new RegExp(`^(${KINDS.join("|")})(?:\\(([^()]+)\\))?!?:\\s+(\\S.*)$`);
const NUMBER_AT_END = /^(.*\S)\s+\(#(\d+)\)$/;
const NAMED_BY_GITHUB = /^Merge pull request #(\d+) from /;

/** Git's own two titles of a merge, without what it adds after them, as of a person's words. */
const MERGE_BY_GIT = /^Merge (?:remote-tracking branch|branch) '([^']+)'(?: into \S+)?$/;

/** What a merge that Git named starts with in the list. */
export const MERGED = "Merge ";

/** A merge's title in the list: of one that Git named, what was merged alone, as where it went stands over the list. */
export const mergedAlone = (title: string): string => title.replace(MERGE_BY_GIT, `${MERGED}$1`);

/** A subject's parts, each said once on a row. A subject in no known form is its own title. */
export function readSubject({ subject, pullRequestTitle }: Pick<GitPastCommit, "subject" | "pullRequestTitle">): ReadSubject {
  const byGitHub = pullRequestTitle === null ? null : NAMED_BY_GITHUB.exec(subject);
  const whole = byGitHub && pullRequestTitle ? pullRequestTitle : subject;
  const numbered = NUMBER_AT_END.exec(whole);
  const words = numbered?.[1] ?? whole;
  const prefixed = PREFIXED.exec(words);
  const number = byGitHub?.[1] ?? numbered?.[2];
  return {
    kind: (prefixed?.[1] as CommitKind | undefined) ?? null,
    scope: prefixed?.[2] ?? null,
    title: prefixed?.[3] ?? words,
    pullRequest: number === undefined ? null : Number(number),
  };
}
