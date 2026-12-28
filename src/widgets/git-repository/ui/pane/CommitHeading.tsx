import { useFormatter, useTranslations } from "use-intl";

import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import type { GitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { controlClass } from "@/shared/ui";

import { asParagraphs } from "../../lib/commit-body";
import { readSubject } from "../../lib/read-subject";
import { BroughtCommits } from "./BroughtCommits";

/** `--soft` keeps what was staged but is not on the disk; a reset without it would lose that. */
const TAKE_BACK = "git reset --soft HEAD~1";

/** What a commit says of itself: what it did, the facts of it, and why. */
export function CommitHeading({ vaultPath, commit, takesBack, onOpen }: {
  vaultPath: string;
  commit: GitRepositoryCommit;
  takesBack: boolean;
  onOpen: (hash: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const { state, copy } = useCopyFeedback();
  const { kind, scope, title, pullRequest } = readSubject(commit);
  const at = new Date(commit.isoTime);
  const when = format.dateTime(at, {
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
  return (
    <header data-testid="git-commit-heading" className="px-5 pt-3.5 pb-4 @max-fold/page:px-(--git-edge)">
      <h2 className="max-w-(--git-measure) text-title font-[var(--font-weight-strong)] break-words text-[color:var(--color-text-primary)]">{title}</h2>
      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-3.5 text-body text-[color:var(--color-text-tertiary)]">
        {kind === null ? null : (
          <span>
            <span className="text-[color:var(--color-text-secondary)]">{kind}</span>
            {scope === null ? null : `(${scope})`}
          </span>
        )}
        {pullRequest === null ? null : <span className="tabular-nums">#{pullRequest}</span>}
        <span title={commit.authorEmail}>{commit.coAuthors.length > 0 ? t("commit.byWith", { author: commit.author, names: commit.coAuthors.join(", ") }) : commit.author}</span>
        <time dateTime={commit.isoTime}>{when}</time>
        <button
          type="button"
          title={commit.hash}
          aria-label={`${t("commit.copyHash")}: ${commit.shortHash}`}
          onClick={() => void copy(commit.hash)}
          className={controlClass({ shape: "link", tone: "muted", hoverInk: "strong", className: "font-mono text-label" })}
        >
          {commit.shortHash}
        </button>
        <span role="status">{state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : null}</span>
      </p>
      {commit.body ? (
        <p className="mt-2.5 max-w-(--git-measure) text-body-lg text-pretty break-words whitespace-pre-wrap text-[color:var(--color-text-secondary)]">
          {asParagraphs(commit.body)}
          {commit.bodyCut ? " …" : null}
        </p>
      ) : null}
      {commit.merge ? <BroughtCommits vaultPath={vaultPath} merge={commit.hash} onOpen={onOpen} /> : null}
      {takesBack ? <p className="mt-2.5 max-w-(--git-measure) text-body text-[color:var(--color-text-tertiary)]">{t("history.takeBack", { command: TAKE_BACK })}</p> : null}
      {commit.parentNotFetched ? <p className="mt-2.5 max-w-(--git-measure) text-body text-[color:var(--color-text-secondary)]">{t("history.parentNotFetched")}</p> : null}
    </header>
  );
}
