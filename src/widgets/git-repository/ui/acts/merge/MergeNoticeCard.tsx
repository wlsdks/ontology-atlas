import { useTranslations } from "use-intl";

import type { MergeNotice } from "../../../model/branch-acts";
import { useNamedFiles } from "../../../model/use-refusal-words";
import { GitsWords } from "../../form/GitsWords";
import { KeptTexts } from "../KeptTexts";
import { NOTICE_LINES, NoticeCard } from "../NoticeCard";

/** What a merge left in the folder or beside it, where the page it opened has no place to say so. */
export function MergeNoticeCard({ notice: { id, ended, notWritten, left, kept, said }, onClose }: { notice: MergeNotice; onClose: () => void }) {
  const t = useTranslations("atlasGit");
  const named = useNamedFiles();
  const isMerged = ended === "merged";
  const lines = [
    ...(notWritten === null ? [t("act.unseen")] : notWritten.length > 0 ? [t("act.merged.notWritten", { files: named(notWritten) })] : []),
    ...(!isMerged && kept.length === 0 ? [t(left.length === 0 ? "act.merged.nothing" : "act.merged.asBefore")] : []),
    ...(left.length > 0 ? [t("act.merged.givenUpLeft", { files: named(left) })] : []),
  ];
  return (
    <NoticeCard testId="git-merge-notice" title={t(isMerged ? "act.merged.here" : "act.merged.givenUp")} about={id} takesFocus presses={null} onClose={onClose}>
      {lines.length === 0 ? null : (
        <ul className={NOTICE_LINES}>
          {lines.map((words) => <li key={words} className="wrap-anywhere text-pretty">{words}</li>)}
        </ul>
      )}
      {kept.length === 0 ? null : (
        <>
          <p className="mt-2 text-[color:var(--color-text-primary)]">{t(isMerged ? "act.merged.cutOffKept" : "act.merged.givenUpKept")}</p>
          <KeptTexts texts={kept} testId="git-merge-kept" />
        </>
      )}
      <GitsWords lines={said} />
    </NoticeCard>
  );
}
