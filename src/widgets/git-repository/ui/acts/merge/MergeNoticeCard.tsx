import { useTranslations } from "use-intl";

import type { MergeNotice } from "../../../model/branch-acts";
import { GitsWords } from "../../form/GitsWords";
import { KeptTexts, NoticeFiles } from "../KeptTexts";
import { NOTICE_LINES, NoticeCard } from "../NoticeCard";

/** What a merge, or the undoing of one, left in the folder or beside it, where the page has no other place to say so. */
export function MergeNoticeCard({ notice: { id, ended, elsewhere, notWritten, left, changed, kept, said }, onClose }: { notice: MergeNotice; onClose: () => void }) {
  const t = useTranslations("atlasGit.act");
  const isUnseen = notWritten === null;
  const landed = elsewhere === null ? null : { on: elsewhere.branch === null ? "commit" : "branch", branch: elsewhere.branch ?? "" };
  const title =
    ended === "undone" ? t(isUnseen ? "merged.undoneUnseen" : "merged.undoneBut")
    : ended === "only-files" ? t("merged.undonePartly")
    : ended === "given-up" ? t("merged.givenUp")
    : landed === null ? t("merged.here")
    : t(ended === "stopped" ? "merged.stoppedElsewhere" : "merged.elsewhere", landed);
  // The undoing names them in its title; after the others they need a sentence of their own.
  const notWrittenWords = ended === "undone" ? null : t(ended === "only-files" ? "merged.notBack" : "merged.notWritten");
  const differs = left.length + changed.length + kept.length > 0;
  const lines = [
    ...(ended === "only-files" ? [t("merged.branchMayStay")] : []),
    ...(isUnseen && ended !== "undone" ? [t("unseen")] : []),
    ...(ended !== "given-up" ? [] : !differs ? [t("merged.nothing")] : changed.length + kept.length === 0 ? [t("merged.asBefore")] : []),
  ];
  return (
    <NoticeCard testId="git-merge-notice" title={title} about={id} takesFocus presses={null} onClose={onClose}>
      {/* The reason first: what Git said, then what became of the files. */}
      <GitsWords lines={said} />
      {lines.length === 0 ? null : (
        <ul className={NOTICE_LINES}>
          {lines.map((words) => <li key={words} className="wrap-anywhere text-pretty">{words}</li>)}
        </ul>
      )}
      <NoticeFiles files={notWritten ?? []} heading={notWrittenWords} testId="git-merge-not-written" />
      <NoticeFiles files={changed} heading={t("merged.changedMeanwhile")} testId="git-merge-changed" />
      <NoticeFiles files={left} heading={t("merged.leftBehind")} testId="git-merge-left" />
      <KeptTexts texts={kept} heading={t(ended === "merged" ? "merged.cutOffKept" : "merged.givenUpKept")} testId="git-merge-kept" />
    </NoticeCard>
  );
}
