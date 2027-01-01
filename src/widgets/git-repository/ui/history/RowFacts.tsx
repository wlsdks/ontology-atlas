import { useFormatter } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { readSubject } from "../../lib/read-subject";

/** On what a narrow list says of a commit in place of its columns. */
export const NOT_IN_COLUMNS = "@min-[52rem]/list:hidden";

/** Where the history has the page to itself: what each commit is about, which other person made it, when and its hash, each in a column of its own. */
export function RowFacts({ commit, otherAuthor }: { commit: GitPastCommit; otherAuthor: string | null }) {
  const format = useFormatter();
  const { kind, scope } = readSubject(commit);
  const at = new Date(commit.isoTime);
  const when = format.dateTime(at, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: "2-digit" }),
  });
  const about = kind === null ? "" : scope === null ? kind : `${kind}(${scope})`;
  return (
    <span data-testid="git-row-facts" className={cn("hidden shrink-0 items-center gap-4 text-label text-[color:var(--color-text-tertiary)] @min-[52rem]/list:flex")}>
      <span title={about} className="w-32 truncate">{about}</span>
      <span title={otherAuthor ?? undefined} className="w-28 truncate">{otherAuthor}</span>
      <time dateTime={commit.isoTime} className="w-36 truncate tabular-nums">{when}</time>
      <span className="w-20 truncate font-mono">{commit.shortHash}</span>
    </span>
  );
}
