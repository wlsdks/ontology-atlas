import { GitBranch } from "lucide-react";
import { useTranslations } from "use-intl";

import { Button } from "@/shared/ui";

import type { RenamedNotice } from "../../model/branch-acts";
import { NoticeCard } from "./NoticeCard";

/** What a branch is called now and was called before, and the way back. */
export function RenamedNoticeCard({ notice, isBusy, onUndo, onClose }: { notice: RenamedNotice; isBusy: boolean; onUndo: () => void; onClose: () => void }) {
  const t = useTranslations("atlasGit.rename");
  const { id, from, to, isBack } = notice;
  return (
    <NoticeCard
      testId="git-renamed-notice"
      icon={GitBranch}
      title={isBack ? t("undone", { to }) : t("done", { from, to })}
      about={id}
      takesFocus
      presses={isBack ? null : <Button size="sm" variant="outline" busy={isBusy} data-testid="git-rename-undo" onClick={onUndo}>{t("undo")}</Button>}
      onClose={onClose}
    >
      {null}
    </NoticeCard>
  );
}
