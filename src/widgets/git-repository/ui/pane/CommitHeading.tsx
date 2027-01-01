import type { ReactNode } from "react";
import { Check, Clock, Copy, GitPullRequest, User, type LucideIcon } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import type { GitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { CloseButton, controlClass } from "@/shared/ui";
import { GIT_HEAD_LINE } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { asParagraphs } from "../../lib/commit-body";
import { readSubject } from "../../lib/read-subject";
import { BroughtCommits } from "./BroughtCommits";
import { CommitBody } from "./CommitBody";

/** `--soft` keeps what was staged but is not on the disk; a reset without it would lose that. */
const TAKE_BACK = "git reset --soft HEAD~1";
const QUIET = "text-[color:var(--color-text-tertiary)]";

/** What a commit says of itself: what it did, the facts of it, and why. */
export function CommitHeading({ vaultPath, commit, takesBack, onOpen, onClose }: {
  vaultPath: string;
  commit: GitRepositoryCommit;
  takesBack: boolean;
  onOpen: (hash: string) => void;
  onClose: (() => void) | null;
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
  const names = commit.coAuthors.join(", ");
  const body = asParagraphs(commit.body);
  const Copied = state === "copied" ? Check : Copy;
  return (
    <header data-testid="git-commit-heading" className={cn(GIT_HEAD_LINE, "px-5 pt-3 pb-3.5 @max-fold/page:px-(--git-edge)")}>
      <div className="flex items-start gap-3">
        <h2 className="max-w-(--git-measure) min-w-0 flex-1 pt-0.5 text-title font-[var(--font-weight-strong)] break-words text-[color:var(--color-text-primary)]">{title}</h2>
        {onClose === null ? null : <CloseButton label={t("commit.close")} data-testid="git-commit-close" onClick={onClose} className="-mt-1 -mr-1.5 ml-auto shrink-0" />}
      </div>
      <ul data-testid="git-commit-facts" className="mt-1 flex flex-wrap items-center gap-x-4 text-body text-[color:var(--color-text-secondary)]">
        {kind === null ? null : (
          <li className="flex h-6.5 items-center">
            <span className="font-[var(--font-weight-emphasis)]">{kind}</span>
            {scope === null ? null : <span className="text-[color:var(--color-text-tertiary)]">({scope})</span>}
          </li>
        )}
        <Fact glyph={User}>
          {names === "" ? null : <span className="sr-only">{t("commit.byWith", { author: commit.author, names })}</span>}
          <span aria-hidden={names === "" ? undefined : true} className="min-w-0 truncate">{commit.author}</span>
          {/* Two accounts of one person often have one name. */}
          <span data-author-email="" title={commit.authorEmail} className={cn("min-w-0 truncate", QUIET)}>{commit.authorEmail}</span>
          {names === "" ? null : <span aria-hidden className={cn("min-w-0 truncate", QUIET)}>+ {names}</span>}
        </Fact>
        <Fact glyph={Clock}><time dateTime={commit.isoTime}>{when}</time></Fact>
        {pullRequest === null ? null : <Fact glyph={GitPullRequest}><span className="tabular-nums">#{pullRequest}</span></Fact>}
        <li className="flex h-6.5 items-center gap-2">
          <button
            type="button"
            title={commit.hash}
            aria-label={`${t("commit.copyHash")}: ${commit.shortHash}`}
            onClick={() => void copy(commit.hash)}
            className={controlClass({ shape: "chip", size: "sm", tone: "secondary", hoverInk: "strong", hoverSurface: "lift", className: "h-6.5 min-h-6.5 gap-2 border-[color:var(--color-border-strong)] px-2 py-0 font-mono text-label" })}
          >
            <Copied aria-hidden size={ICON_SIZE.md} className="text-[color:var(--color-text-tertiary)]" />
            {commit.shortHash}
          </button>
          <span role="status" className={state === "copied" ? "sr-only" : "text-label"}>{state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : null}</span>
        </li>
      </ul>
      <div className="max-w-(--git-measure)">
        {body === "" || body === title || body === commit.subject ? null : <CommitBody text={`${body}${commit.bodyCut ? " …" : ""}`} />}
        {commit.merge ? <BroughtCommits vaultPath={vaultPath} merge={commit.hash} onOpen={onOpen} /> : null}
        {takesBack ? <p className="mt-2.5 text-body text-[color:var(--color-text-tertiary)]">{t("history.takeBack", { command: TAKE_BACK })}</p> : null}
        {commit.parentNotFetched ? <p className="mt-2.5 text-body text-[color:var(--color-text-secondary)]">{t("history.parentNotFetched")}</p> : null}
      </div>
    </header>
  );
}

/** Its picture says which fact it is. */
function Fact({ glyph: Glyph, children }: { glyph: LucideIcon; children: ReactNode }) {
  return (
    <li className="flex h-6.5 min-w-0 items-center gap-2">
      <Glyph aria-hidden size={ICON_SIZE.md} className="shrink-0 text-[color:var(--color-text-tertiary)]" />
      {children}
    </li>
  );
}
