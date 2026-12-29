import { useTranslations } from "use-intl";

import { shellQuote } from "@/entities/vault-session";
import { FormSentence, SentencePress } from "@/features/commit-author";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";

import { useFileNames } from "../use-file-names";

/** Another Git held the index while Atlas tidied it: which files may look staged, and the command that ends it. */
export function StillStaged({ paths }: { paths: readonly string[] }) {
  const t = useTranslations("atlasGit");
  const { state, copy } = useCopyFeedback();
  const namesIn = useFileNames();
  if (paths.length === 0) return null;
  const command = `git reset -- ${paths.map(shellQuote).join(" ")}`;
  return (
    <FormSentence
      title={paths.join("\n")}
      press={
        <SentencePress title={command} onClick={() => void copy(command)}>
          {state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : t("commit.copyUnstage")}
        </SentencePress>
      }
    >
      {t("commit.stillStaged", { names: namesIn(paths) })}
    </FormSentence>
  );
}
