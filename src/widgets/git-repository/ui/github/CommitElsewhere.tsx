import { useTranslations } from "use-intl";

import type { BranchChecks } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { CloseButton } from "@/shared/ui";
import { GIT_HEAD_LINE } from "@/shared/ui/tokens/git-frame";

import { CommitGithub } from "./CommitGithub";

/** A commit that only GitHub holds: its runs, without words and files this computer does not have. */
export function CommitElsewhere({ branch, onClose }: { branch: BranchChecks; onClose: () => void }) {
  const t = useTranslations("atlasGit");
  return (
    <div
      data-testid="git-commit-elsewhere"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
    >
      <header className={cn(GIT_HEAD_LINE, "flex items-start gap-3 px-5 pt-3 pb-3.5 @max-fold/page:px-(--git-edge)")}>
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 title={branch.hash} className="truncate font-mono text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{branch.shortHash}</h2>
          <p className="mt-1 text-body text-[color:var(--color-text-secondary)]">{t("github.row.notHere")}</p>
        </div>
        <CloseButton label={t("commit.close")} data-testid="git-commit-close" onClick={onClose} className="-mt-1 -mr-1.5 shrink-0" />
      </header>
      <CommitGithub hash={branch.hash} />
    </div>
  );
}
