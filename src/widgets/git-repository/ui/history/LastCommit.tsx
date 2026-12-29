import type { Ref } from "react";
import { useTranslations } from "use-intl";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { cn } from "@/shared/lib/cn";
import { RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";

import { readSubject } from "../../lib/read-subject";
import { Subject } from "./Subject";

/** The commit the page beside shows while there is nothing to commit. A press opens it in History. */
export function LastCommit({ ref, commit, room, onOpen }: { ref: Ref<HTMLButtonElement>; commit: GitPastCommit; room: number; onOpen: (hash: string) => void }) {
  const t = useTranslations("atlasGit");
  return (
    <section data-testid="git-last-commit" className="mt-6">
      <h2 className="text-label text-[color:var(--color-text-tertiary)]">{t("calm.lastCommit")}</h2>
      <RowButton ref={ref} aria-current="true" onClick={() => onOpen(commit.hash)} className={cn(GIT_ROW_OPEN, "mt-1.5 -ml-(--git-row-out) h-8 w-[calc(100%+var(--git-row-out)-0.375rem)] py-0 pr-3.5 pl-(--git-row-out)")}>
        <Subject text={readSubject(commit).title} found={null} room={room} className="text-[color:var(--color-text-primary)]" />
      </RowButton>
    </section>
  );
}
