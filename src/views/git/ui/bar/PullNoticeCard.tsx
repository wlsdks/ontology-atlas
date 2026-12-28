import { useTranslations } from "use-intl";

import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { Button } from "@/shared/ui";
import { NOTICE_LINES, NoticeCard } from "@/widgets/git-repository";

import type { PullNotice } from "../../model/pull-notice";

/** A merge cut off over a big folder can leave thousands of texts; the rest is counted. */
const TEXTS_NAMED = 50;
const HASH_SHOWN = 10;

/** After a Pull: whether it happened, and where the uncommitted work is that it could not leave in place. */
export function PullNoticeCard({ notice: { pull, ending, edits, kept }, takesFocus, onOpenStash, onClose }: { notice: PullNotice; takesFocus: boolean; onOpenStash: (hash: string) => void; onClose: () => void }) {
  const t = useTranslations("atlasGit");
  const { state: copied, copy } = useCopyFeedback();
  const stash = edits.find((each) => each.in === "stash");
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
      {hasEdits ? (
        <ul className={NOTICE_LINES}>
          {stash === undefined ? null : <li data-part="stash" className="text-pretty">{t(ending === "overlapped" ? "pullNotice.inStashOverlapped" : "pullNotice.inStash")}</li>}
          {commits.map(({ hash }) => <li key={hash} data-part="commit" className="wrap-anywhere text-pretty">{t("pullNotice.inCommit", { commit: hash.slice(0, HASH_SHOWN) })}</li>)}
        </ul>
      ) : null}
      {kept.length === 0 ? null : (
        <>
          {title === keptWords ? null : <p className="mt-2 text-[color:var(--color-text-primary)]">{keptWords}</p>}
          <ul data-testid="git-pull-kept" className="mt-1 flex max-h-40 flex-col gap-1.5 overflow-y-auto text-[color:var(--color-text-secondary)]">
            {kept.slice(0, TEXTS_NAMED).map(({ name, heldBy }) => (
              <li key={heldBy} className="wrap-anywhere">
                {name === "" ? null : <span className="block text-[color:var(--color-text-primary)]">{name}</span>}
                <span className="block font-mono text-label select-text">{heldBy}</span>
              </li>
            ))}
            {kept.length > TEXTS_NAMED ? <li>{t("pullNotice.more", { count: kept.length - TEXTS_NAMED })}</li> : null}
          </ul>
        </>
      )}
    </NoticeCard>
  );
}
