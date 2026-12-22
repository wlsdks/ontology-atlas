import { useTranslations } from "use-intl";

import { shellQuote } from "@/entities/vault-session";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";

import { namesOf } from "../../lib/file-names";
import { FormSentence, SentencePress } from "./FormSentence";

/** How many files a sentence of the form names before it counts the rest. */
export const FILES_NAMED = 5;

/** Another Git held the index while Atlas tidied it: which files may look staged, and the command that ends it. */
export function StillStaged({ paths }: { paths: readonly string[] }) {
  const t = useTranslations("atlasGit");
  const { state, copy } = useCopyFeedback();
  if (paths.length === 0) return null;
  const { names, more } = namesOf(paths, FILES_NAMED);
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
      {t("commit.stillStaged", { names: `${names.join(", ")}${more > 0 ? ` ${t("moreSlugs", { count: more })}` : ""}` })}
    </FormSentence>
  );
}
