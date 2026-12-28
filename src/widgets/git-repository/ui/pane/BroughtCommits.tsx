import { useEffect, useId, useState } from "react";
import { useTranslations } from "use-intl";

import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { mergedCommits, type GitPastCommit } from "@/shared/lib/git/repository/history";
import { controlClass, RowButton } from "@/shared/ui";

import { readSubject } from "../../lib/read-subject";

/** As many as say what a merge was before its files are read. */
const SHOWN_FIRST = 5;

/** What a merge brought, commit by commit: the first few, and the rest on a press. A merge of one commit shows none. */
export function BroughtCommits({ vaultPath, merge, onOpen }: { vaultPath: string; merge: string; onOpen: (hash: string) => void }) {
  const t = useTranslations("atlasGit");
  const [brought, setBrought] = useState<{ commits: readonly GitPastCommit[]; more: boolean } | null>(null);
  const [showsAll, setShowsAll] = useState(false);
  const headingId = useId();
  useEffect(() => {
    let isOver = false;
    mergedCommits(vaultPath, merge, 0).then(
      (page) => {
        if (!isOver) setBrought(page);
      },
      (error: unknown) => reportWebviewError("unhandledrejection", error),
    );
    return () => {
      isOver = true;
    };
  }, [vaultPath, merge]);
  if (!brought || brought.commits.length < 2) return null;
  const { commits, more } = brought;
  const left = commits.length - SHOWN_FIRST;
  return (
    <section aria-labelledby={headingId} data-testid="git-brought-commits" className="mt-3 max-w-(--git-measure)">
      <h3 id={headingId} className="flex h-8 items-center text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] tabular-nums">
        {more ? t("history.foundMore", { count: commits.length }) : t("history.brought", { count: commits.length })}
      </h3>
      <ul className="-mx-2.5">
        {commits.slice(0, showsAll ? undefined : SHOWN_FIRST).map((commit) => {
          const { scope, title } = readSubject(commit);
          return (
            <li key={commit.hash}>
              <RowButton size="sm" onClick={() => onOpen(commit.hash)} className="h-7 gap-3.5 rounded-chip px-2.5 py-0 text-body hover:bg-[color:var(--color-overlay-1)]">
                <span title={title} className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{title}</span>
                {scope === null ? null : <span className="max-w-2/5 shrink-0 truncate text-[color:var(--color-text-tertiary)]">{scope}</span>}
              </RowButton>
            </li>
          );
        })}
      </ul>
      {!showsAll && left > 0 ? (
        <button type="button" onClick={() => setShowsAll(true)} className={controlClass({ shape: "link", size: "lg", tone: "secondary", hoverInk: "strong", className: "text-body" })}>
          {t("docHistoryMore", { count: more ? `${left}+` : left })}
        </button>
      ) : null}
    </section>
  );
}
