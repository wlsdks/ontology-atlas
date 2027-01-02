import { RefreshCw } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";
import { Button, IconButton } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { Github } from "../../model/github/use-github";
import { useCommitAge } from "../../model/use-commit-age";
import { HEAD_NAME } from "../HeadLine";
import { useIsSideFolded } from "../PlacesOver";
import { ALONE_ONLY } from "../row-place";
import { SwitchedOff, SwitchedOn } from "../SwitchMark";
import { useCost, useMoment, useQuestionsLeft } from "./use-github-words";

/** So few questions left are worth a sentence. */
const FEW_LEFT = 10;
const MINUTE_MS = 60_000;

/** Whose answer stands below and from when, and at its end the switch, which no state moves. */
export function GithubHead({ github, isSwitchKept, onFollow }: {
  github: Github;
  /** The last press of the switch did what it said. */
  isSwitchKept: boolean;
  onFollow: (isOn: boolean) => void;
}) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const { place, repository, isFollowed, limitedUntil, failures } = github;
  const isAnswered = place?.answer != null;
  const isLimited = limitedUntil !== null;
  const isAsking = github.isAsking("runs");
  const isSideFolded = useIsSideFolded();
  const askNow = () => void github.askRuns();
  const press = isFollowed ? (
    <IconButton label={t("askAgain")} size="sm" tone="secondary" hoverInk="strong" hoverSurface="lift" data-testid="git-github-ask" disabled={isLimited || isAsking} onClick={askNow} className={cn("shrink-0", isSideFolded ? "size-7" : "size-8")}>
      <RefreshCw size={ICON_SIZE.md} aria-hidden />
    </IconButton>
  ) : (
    <Button size="sm" variant="outline" data-testid="git-github-ask" disabled={isLimited} busy={isAsking} busyLabel={t("asking")} onClick={askNow} className={isSideFolded ? "h-7" : undefined}>{t("askAgain")}</Button>
  );
  return (
    <>
      <header className={cn("flex items-center pr-5", isSideFolded ? "h-7 gap-2" : "h-18 gap-3")}>
        {isSideFolded ? (
          <>
            {repository === null ? null : <span title={repository} className={cn("max-w-3/5 truncate text-body text-[color:var(--color-text-primary)]", ALONE_ONLY)}>{repository}</span>}
            {isAnswered ? <AskedAt github={github} askedAt={place.answer!.askedAt} className="min-w-0 flex-1" /> : <span className="flex-1" />}
          </>
        ) : (
          <div className="min-w-0 flex-1">
            <h2 title={repository ?? undefined} className={cn("truncate", HEAD_NAME)}>{repository ?? t("place")}</h2>
            {isAnswered ? <AskedAt github={github} askedAt={place.answer!.askedAt} className="mt-0.5" /> : null}
          </div>
        )}
        {!isAnswered ? null : isLimited ? press : <Tooltip content={cost}>{press}</Tooltip>}
        {repository !== null && (isAnswered || isFollowed || failures.size > 0) ? <FollowSwitch isOn={isFollowed} isSwitching={github.isSwitching} onSet={onFollow} className={isSideFolded ? "h-7" : "h-8"} /> : null}
      </header>
      {isSwitchKept ? null : <p role="alert" data-testid="git-github-not-set" className="pr-5 pb-2.5 text-body text-pretty text-[color:var(--color-text-secondary)]">{t("follow.notSet")}</p>}
    </>
  );
}

/** That Atlas asks GitHub by itself while the page shows this repository. */
function FollowSwitch({ isOn, isSwitching, onSet, className }: { isOn: boolean; isSwitching: boolean; onSet: (isOn: boolean) => void; className: string }) {
  const t = useTranslations("atlasGit.github.follow");
  return (
    <Tooltip content={t("hint")}>
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-busy={isSwitching || undefined}
        data-testid="git-github-follow"
        onClick={() => onSet(!isOn)}
        className={cn("-mr-2 flex shrink-0 items-center gap-2 rounded-chip px-2 text-body text-[color:var(--color-text-primary)] transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]", className)}
      >
        {t("name")}
        {isOn ? <SwitchedOn /> : <SwitchedOff />}
      </button>
    </Tooltip>
  );
}

function AskedAt({ github: { isFollowed, limitedUntil }, askedAt, className }: { github: Github; askedAt: string; className: string }) {
  const t = useTranslations("atlasGit.github");
  const momentOf = useMoment();
  const ageOf = useCommitAge();
  const nowMs = useVisibleClock(MINUTE_MS);
  const left = useQuestionsLeft();
  const when = momentOf(askedAt);
  const isScarce = !isFollowed && left !== null && left.left <= FEW_LEFT;
  const says =
    limitedUntil !== null
      ? t(isFollowed ? "follow.used" : "follow.usedOff", { when, time: momentOf(limitedUntil) })
      : isFollowed
        ? nowMs - Date.parse(askedAt) < MINUTE_MS ? t("follow.justNow") : t("asked", { when: ageOf(askedAt) })
        : isScarce
          ? `${t("asked", { when })}. ${t("fewLeft", left)}`
          : t("asked", { when });
  return <p role={limitedUntil === null ? undefined : "status"} title={says} data-testid="git-github-asked" className={cn("truncate text-body text-[color:var(--color-text-secondary)]", className)}>{says}</p>;
}
