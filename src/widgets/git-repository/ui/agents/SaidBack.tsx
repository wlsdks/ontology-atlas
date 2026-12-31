import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import { Button } from "@/shared/ui";

import type { SaidBack as Said } from "../../model/agents/use-take-back";
import { NOTICE_LINES, NoticeCard } from "../acts/NoticeCard";
import { useAgentsWords } from "./use-agents-words";

/** What the last press came to, with its way back. */
export function SaidBack({ said, onReturn, onClose }: { said: Said; onReturn: () => void; onClose: () => void }) {
  const { t } = useAgentsWords();
  const failureOf = useFailureLookup();
  const { files, moved, stagedApart, failures, isUnknown, bringsBack, ids } = said;
  const lines = [
    ...(isUnknown ? [t("said.unknown")] : []),
    ...(moved.length > 0 ? [t("said.moved", { count: moved.length, names: moved.slice(0, 3).join(", ") })] : []),
    ...new Set(failures.map(({ code }) => failureOf(code) ?? t("ask.refusedBody"))),
    ...(files > 0 ? [t("said.notCommitted")] : []),
    ...(stagedApart.length > 0 ? [t("said.stagedApart", { count: stagedApart.length, names: stagedApart.slice(0, 3).join(", ") })] : []),
  ];
  return (
    <NoticeCard
      testId="git-take-back-said"
      title={files === 0 ? t("said.nothing") : t(bringsBack ? "said.broughtBack" : "said.takenBack", { count: files })}
      about={ids.join()}
      takesFocus
      presses={ids.length > 0 ? <Button size="xs" variant="ghost" onClick={onReturn}>{t(bringsBack ? "takeBack" : "bringBack")}</Button> : null}
      onClose={onClose}
    >
      <div className={NOTICE_LINES}>{lines.map((line) => <p key={line}>{line}</p>)}</div>
    </NoticeCard>
  );
}
