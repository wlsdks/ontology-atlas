import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GithubFailure } from "@/shared/contract/git-history";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { Github } from "../../model/github/use-github";
import { useMoment } from "./use-github-words";

export interface NoAnswerWords {
  title: string | null;
  body: string;
}

/** Why GitHub did not answer. A limit goes before all else, for nothing can be asked until it is over. */
export function useNoAnswerWords(): (failure: GithubFailure, repository: string, isFollowed: boolean) => NoAnswerWords {
  const t = useTranslations("atlasGit.github");
  const momentOf = useMoment();
  return (failure, repository, isFollowed) => {
    switch (failure.kind) {
      case "limited":
        return { title: failure.resetsAt === null ? null : t("limit.title", { time: momentOf(failure.resetsAt) }), body: t(isFollowed && failure.resetsAt !== null ? "limit.followed" : "limit.body") };
      case "not-found":
        return { title: t("private.title", { repository }), body: t("private.body") };
      default:
        return { title: t("offline.title"), body: t(isFollowed ? "offline.followed" : "offline.body") };
    }
  };
}

/** What keeps the place without a new answer, whichever press met it. */
export function standingFailure({ limitedUntil, failures }: Github): GithubFailure | null {
  if (limitedUntil !== null) return { kind: "limited", resetsAt: limitedUntil };
  return failures.get("runs") ?? failures.get("deployments") ?? null;
}

/** Over an answer from before, which stays. */
export function NoAnswerStrip({ title, body }: NoAnswerWords) {
  return (
    <div role="alert" data-testid="git-github-strip" className="mr-2.5 mb-2.5 -ml-(--git-row-out) flex gap-2.5 rounded-card bg-[color:var(--color-overlay-2)] py-2.5 pr-4 pl-[calc(var(--git-row-out)+0.125rem)] text-body">
      <TriangleAlert aria-hidden size={ICON_SIZE.md} className="mt-0.75 shrink-0 text-[color:var(--color-status-warning)]" />
      <div className="max-w-(--git-measure) min-w-0 text-pretty break-keep">
        {title === null ? null : <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</p>}
        <p className="mt-0.5 text-[color:var(--color-text-secondary)]">{body}</p>
      </div>
    </div>
  );
}

/** Where the rows would stand: what the place is for, or why it has nothing. */
export function GithubLead({ title, body = null, isAlert = false, children }: { title: string | null; body?: ReactNode; isAlert?: boolean; children?: ReactNode }) {
  return (
    <div data-testid="git-github-lead" className="max-w-[35rem] pt-9 pr-5">
      <div role={isAlert ? "alert" : undefined} className="text-pretty break-keep">
        {title === null ? null : <h3 className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</h3>}
        {body === null ? null : <p className="mt-2 text-body leading-body-lg text-[color:var(--color-text-secondary)]">{body}</p>}
      </div>
      {children ? <div className="mt-4.5 flex items-center gap-3">{children}</div> : null}
    </div>
  );
}
