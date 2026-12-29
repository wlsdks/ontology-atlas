import { useTranslations } from "use-intl";

import { FormSentence, SentencePress } from "@/features/commit-author";
import type { AbortDone } from "../../model/merge-acts";

/** The merge is gone. The edits it took with it can come back for as long as Atlas runs. */
export function MergeAborted({ done, onPutBack }: { done: AbortDone; onPutBack: (putBack: number, paths: readonly string[]) => void }) {
  const t = useTranslations("atlasGit");
  const { putBack, kept } = done;
  return (
    <div data-testid="git-merge-aborted" className="flex flex-col gap-1">
      <FormSentence ink="primary">{t("merge.aborted")}</FormSentence>
      {putBack === null ? null : (
        <>
          <p className="flex h-6 items-center">
            <SentencePress data-focus="result" title={kept.join("\n")} onClick={() => onPutBack(putBack, kept)}>{t("merge.putBackEdits", { count: kept.length })}</SentencePress>
          </p>
          <FormSentence ink="tertiary">{t("merge.putBackNote")}</FormSentence>
        </>
      )}
    </div>
  );
}
