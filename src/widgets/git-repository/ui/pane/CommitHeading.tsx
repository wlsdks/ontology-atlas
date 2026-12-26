import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "use-intl";

import type { GitCommitPath, GitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { controlClass, RowButton } from "@/shared/ui";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

import { asParagraphs } from "../../lib/commit-body";
import { LineCounts } from "../files/LineCounts";

/** The files a commit names before the rest wait for a press. */
const FIRST_FILES = 10;

/** `--soft` keeps what was staged but is not on the disk; a reset without it would lose that. */
const TAKE_BACK = "git reset --soft HEAD~1";

const NO_PATHS: readonly GitCommitPath[] = [];

const partsOf = (path: string) => {
  const at = path.lastIndexOf("/");
  return { folder: at === -1 ? "" : path.slice(at === -1 ? 0 : path.lastIndexOf("/", at - 1) + 1, at), name: path.slice(at + 1) };
};

/** What a commit says of itself, and its files: a press goes to a file's lines below. */
export function CommitHeading({ commit, listsFiles, takesBack, onFile }: { commit: GitRepositoryCommit; listsFiles: boolean; takesBack: boolean; onFile: (path: string) => void }) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const [showsAll, setShowsAll] = useState(false);
  const paths = listsFiles ? commit.paths : NO_PATHS;
  const namedTwice = useMemo(() => {
    const seen = new Set<string>();
    return new Set(paths.map((file) => partsOf(file.path).name).filter((name) => seen.has(name) || !seen.add(name)));
  }, [paths]);
  const files: readonly GitCommitPath[] = showsAll ? paths : paths.slice(0, FIRST_FILES);
  const author = `${commit.author} · ${commit.authorEmail}`;
  const at = new Date(commit.isoTime);
  const when = format.dateTime(at, {
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
  return (
    <header data-testid="git-commit-heading" className="border-b border-[color:var(--color-divider)] pt-6 pr-(--git-edge) pb-5 pl-6 @max-fold/page:pl-(--git-edge)">
      <h2 className="max-w-(--git-measure) text-title font-[var(--font-weight-strong)] break-words text-[color:var(--color-text-primary)]">{commit.subject}</h2>
      {commit.body ? (
        <p className="mt-2 max-w-(--git-measure) text-body-lg break-words whitespace-pre-wrap text-[color:var(--color-text-secondary)]">
          {asParagraphs(commit.body)}
          {commit.bodyCut ? " …" : null}
        </p>
      ) : null}
      <p className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-body text-[color:var(--color-text-tertiary)]">
        <span className="font-mono text-label text-[color:var(--color-text-secondary)]">{commit.shortHash}</span>
        <span>{commit.coAuthors.length > 0 ? t("commit.byWith", { author, names: commit.coAuthors.join(", ") }) : author}</span>
        <time dateTime={commit.isoTime}>{when}</time>
      </p>
      {takesBack ? <p className="mt-2 max-w-(--git-measure) text-body text-[color:var(--color-text-tertiary)]">{t("history.takeBack", { command: TAKE_BACK })}</p> : null}
      {commit.parentNotFetched ? <p className="mt-4 max-w-(--git-measure) text-body text-[color:var(--color-text-secondary)]">{t("history.parentNotFetched")}</p> : null}
      {files.length > 0 ? (
        <ul className="-mx-2 mt-4 grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-x-6">
          {files.map((file) => (
            <li key={file.path} className="min-w-0">
              <RowButton size="sm" onClick={() => onFile(file.path)} className="h-7 w-full gap-3 rounded-chip px-2 py-0 hover:bg-[color:var(--color-overlay-1)]">
                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                  <MiddleCutName path={file.path} keepEnd={14} testId="git-commit-file" className="font-mono text-body text-[color:var(--color-text-secondary)]" />
                  {namedTwice.has(partsOf(file.path).name) ? (
                    <span className="shrink-0 font-mono text-label text-[color:var(--color-text-tertiary)]">{partsOf(file.path).folder}</span>
                  ) : null}
                </span>
                <LineCounts added={file.added} removed={file.removed} className="text-label" />
              </RowButton>
            </li>
          ))}
        </ul>
      ) : null}
      {paths.length > files.length ? (
        <button
          type="button"
          onClick={() => setShowsAll(true)}
          className={controlClass({ shape: "link", size: "lg", tone: "secondary", underline: "rest", hoverInk: "strong", className: "mt-1.5" })}
        >
          {t("docHistoryMore", { count: paths.length - files.length })}
        </button>
      ) : null}
    </header>
  );
}
