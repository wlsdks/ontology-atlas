import { useTranslations } from "use-intl";

import type { BranchSaid } from "../../model/branch-acts";
import type { BranchActs } from "../../model/use-branch-acts";
import { AnswerPress } from "./AnswerPress";
import { useReturnedWords } from "./returned-words";

/** In the row over the changed files, in place of their number: a stash came back among them, and can go away again. */
export function PoppedWords({ said, acts }: { said: Extract<BranchSaid, { kind: "popped" }>; acts: BranchActs }) {
  const t = useTranslations("atlasGit.act");
  return (
    <>
      <p role="status" data-testid="git-popped" className="min-w-0 flex-1 truncate text-body text-[color:var(--color-text-primary)]">{t("popped", { count: said.files })}</p>
      {/* One that is still on the list would be there twice. */}
      {said.returned.kept ? null : <AnswerPress className="h-7 min-h-0" waiting={acts.waits !== null} busy={acts.running === "stash"} onClick={() => void acts.stash(said.message)}>{t("stashAgain")}</AnswerPress>}
    </>
  );
}

/** Under that row: why the stash is still listed, and which files may not be what they were. */
export function PoppedNotes({ said }: { said: Extract<BranchSaid, { kind: "popped" }> }) {
  const lines = useReturnedWords()(said.returned);
  if (lines.length === 0) return null;
  return (
    <div role="status" data-testid="git-popped-notes" className="pb-2 pl-6.5 text-body text-pretty text-[color:var(--color-text-secondary)]">
      {lines.map((words) => <p key={words} className="wrap-anywhere">{words}</p>)}
    </div>
  );
}
