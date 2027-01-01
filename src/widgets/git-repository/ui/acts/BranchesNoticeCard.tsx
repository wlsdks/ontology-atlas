import { GitBranch } from "lucide-react";
import { useTranslations } from "use-intl";

import { Button } from "@/shared/ui";

import type { BranchesNotice } from "../../model/branch-acts";
import { NOTICE_LINES, NoticeCard } from "./NoticeCard";

/** A sentence names this many before it counts the rest. */
const NAMED = 5;
const REASONS = ["moved", "open-in", "not-merged", "reserved", "locked", "gone"] as const;
const NOT_BACK = ["name-taken", "commit-gone"] as const;

/** Which branches were deleted or brought back, which ones were not and why, and the way back for all that `canComeBack`. */
export function BranchesNoticeCard({ notice, canComeBack, isBusy, onUndo, onClose }: { notice: BranchesNotice; canComeBack: number; isBusy: boolean; onUndo: () => void; onClose: () => void }) {
  const t = useTranslations("atlasGit.deleteBranches");
  const tAct = useTranslations("atlasGit.act");
  const namesOf = (names: readonly string[]) => names.slice(0, NAMED).join(", ") + (names.length > NAMED ? ` ${tAct("moreFiles", { count: names.length - NAMED })}` : "");
  const count = notice.kind === "deleted" ? canComeBack : notice.restored.length;
  const title = notice.kind === "deleted" ? (count === 0 ? t("nothing") : t("done", { count })) : count === 0 ? t("notUndone") : t("undone", { count });
  const lines =
    notice.kind === "restored"
      ? NOT_BACK.flatMap((reason) => {
          const names = notice.left.flatMap(({ name, because }) => (because === reason ? [name] : []));
          return names.length === 0 ? [] : [t(`notBack.${reason}`, { names: namesOf(names) })];
        })
      : REASONS.flatMap((reason) => {
          const names = notice.left.flatMap(({ name, because }) => (because.kind === reason ? [name] : []));
          return names.length === 0 ? [] : [t(`left.${reason}`, { names: namesOf(names), branch: notice.against })];
        });
  return (
    <NoticeCard
      testId="git-branches-notice"
      icon={GitBranch}
      title={title}
      about={notice.id}
      takesFocus
      presses={canComeBack > 0 ? <Button size="sm" variant="outline" busy={isBusy} data-testid="git-branches-undo" onClick={onUndo}>{t("undo")}</Button> : null}
      onClose={onClose}
    >
      {lines.length === 0 ? null : (
        <ul className={NOTICE_LINES}>
          {lines.map((words) => <li key={words} className="wrap-anywhere text-pretty">{words}</li>)}
        </ul>
      )}
    </NoticeCard>
  );
}
