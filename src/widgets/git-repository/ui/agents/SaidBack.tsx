import { cn } from "@/shared/lib/cn";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import { useTranslations } from "use-intl";

import { Button } from "@/shared/ui";

import type { SaidBack as Said } from "../../model/agents/use-take-back";
import { NOTICE_LINES, NoticeCard } from "../acts/NoticeCard";
import { useAgentsWords } from "./use-agents-words";

/** What the last press came to, with its way back. */
export function SaidBack({ said, onReturn, onOpenWork, onClose }: { said: Said; /** Leads to the task whose folder it is in; `null` where no single one is listed. */ onOpenWork: (() => void) | null; onReturn: () => void; onClose: () => void }) {
  const { t } = useAgentsWords();
  const act = useTranslations("atlasGit.act");
  const failureOf = useFailureLookup();
  const { files, moved, stagedApart, failures, isUnknown, bringsBack, ids, isHere, elsewhere } = said;
  const folders = elsewhere.join(", ");
  const lines = [
    ...(isUnknown ? [isHere || folders === "" ? t("said.unknown") : t("said.unknownThere", { folders })] : []),
    ...(moved.length > 0 ? [t("said.moved", { count: moved.length, names: moved.slice(0, 3).join(", ") })] : []),
    ...new Set(failures.map(({ code }) => failureOf(code) ?? t("ask.refusedBody"))),
    ...(files > 0 && isHere ? [t("said.notCommitted")] : []),
    ...(files > 0 && folders !== "" ? [t("said.notCommittedThere", { folders })] : []),
    ...(stagedApart.length > 0 ? [t("said.stagedApart", { count: stagedApart.length, names: stagedApart.slice(0, 3).join(", ") })] : []),
  ];
  return (
    <NoticeCard
      testId="git-take-back-said"
      title={files === 0 ? t("said.nothing") : t(bringsBack ? "said.broughtBack" : "said.takenBack", { count: files })}
      about={ids.join()}
      takesFocus
      presses={<>
        {onOpenWork === null ? null : <Button size="xs" variant="ghost" data-testid="git-open-work" onClick={onOpenWork}>{act("seeWork")}</Button>}
        {ids.length > 0 ? <Button size="xs" variant="ghost" onClick={onReturn}>{t(bringsBack ? "takeBack" : "bringBack")}</Button> : null}
      </>}
      onClose={onClose}
    >
      <div className={cn(NOTICE_LINES, "[overflow-wrap:anywhere]")}>{lines.map((line) => <p key={line}>{line}</p>)}</div>
    </NoticeCard>
  );
}
