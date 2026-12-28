import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { mergedCommits, type GitPastCommit } from "@/shared/lib/git/repository/history";
import { controlClass, RowButton } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { readSubject } from "../../lib/read-subject";

/** What a merge brought, commit by commit, folded so its files are near. A merge of one commit shows none. */
export function BroughtCommits({ vaultPath, merge, onOpen }: { vaultPath: string; merge: string; onOpen: (hash: string) => void }) {
  const t = useTranslations("atlasGit");
  const [brought, setBrought] = useState<{ commits: readonly GitPastCommit[]; more: boolean } | null>(null);
  const [isOpen, setOpen] = useState(false);
  const listId = useId();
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
  return (
    <section data-testid="git-brought-commits" className="mt-1 max-w-(--git-measure)">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={() => setOpen(!isOpen)}
        className={controlClass({ shape: "link", tone: "strong", className: "h-8 gap-1.5 text-body font-[var(--font-weight-emphasis)] tabular-nums" })}
      >
        {t("commit.brought", { count: more ? `${commits.length}+` : commits.length })}
        <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("text-[color:var(--color-text-tertiary)] transition-transform", isOpen && "-rotate-180")} />
      </button>
      <ul id={listId} hidden={!isOpen} className="-mx-2.5">
        {commits.map((commit) => {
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
    </section>
  );
}
