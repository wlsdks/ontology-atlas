import { useTranslations } from "use-intl";

import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { gitErrorMessage } from "@/shared/lib/git/tauri-git";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { Button } from "@/shared/ui";
import { KeptTexts, NOTICE_LINES, NoticeCard } from "@/widgets/git-repository";

import type { PullNotice } from "../../model/pull-notice";

const HASH_SHOWN = 10;

/** After a Pull: whether it happened, and where the uncommitted work is that it could not leave in place. */
export function PullNoticeCard({ notice: { pull, ending, reason, edits, kept }, failureLookup, takesFocus, onOpenStash, onClose }: { notice: PullNotice; failureLookup: FailureLookup; takesFocus: boolean; onOpenStash: (hash: string) => void; onClose: () => void }) {
  const t = useTranslations("atlasGit");
  const { state: copied, copy } = useCopyFeedback();
  const stashes = edits.filter((each) => each.in === "stash");
  const [stash] = stashes;
  const told = stashes.filter(({ from }) => from !== "cut-off");
  const commits = edits.filter((each) => each.in === "commit");
  const keptWords = t("pullNotice.kept");
  const hasEdits = edits.length > 0;
  const title = ending !== null ? t(`pullNotice.${ending}`) : hasEdits ? t("pullNotice.aside") : keptWords;
  return (
    <NoticeCard
      testId="git-pull-notice"
      title={title}
      about={pull}
      takesFocus={takesFocus}
      presses={
        <>
          {commits.length === 0 ? null : (
            <Button size="sm" variant="outline" onClick={() => void copy(commits.map(({ hash }) => hash).join("\n"))}>
              {copied === "copied" ? t("copied") : copied === "failed" ? t("copyFailed") : t("pullNotice.copy")}
            </Button>
          )}
          {stash === undefined ? null : <Button size="sm" variant="outline" onClick={() => onOpenStash(stash.hash)}>{t("act.found.show")}</Button>}
        </>
      }
      onClose={onClose}
    >
      {reason === null ? null : <p data-part="reason" className="wrap-anywhere text-pretty text-[color:var(--color-text-primary)]">{gitErrorMessage(reason, failureLookup)}</p>}
      {hasEdits ? (
        <ul className={NOTICE_LINES}>
          {told.length === 0 ? null : <li data-part="stash" className="text-pretty">{t(ending === "pulled" && told.some(({ from }) => from === "now") ? "pullNotice.inStashOverlapped" : "pullNotice.inStash")}</li>}
          {told.length === stashes.length ? null : <li data-part="stash" className="text-pretty">{t(told.length === 0 ? "pullNotice.earlierAlone" : "pullNotice.earlierToo")}</li>}
          {commits.map(({ hash, from }) => <li key={hash} data-part="commit" className="wrap-anywhere text-pretty">{t(from === "cut-off" ? "pullNotice.earlierInCommit" : "pullNotice.inCommit", { commit: hash.slice(0, HASH_SHOWN) })}</li>)}
        </ul>
      ) : null}
      {kept.length === 0 ? null : (
        <>
          {title === keptWords ? null : <p className="mt-2 text-[color:var(--color-text-primary)]">{keptWords}</p>}
          <KeptTexts texts={kept} testId="git-pull-kept" />
        </>
      )}
    </NoticeCard>
  );
}
