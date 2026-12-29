import { useTranslations } from "use-intl";

import { FormSentence } from "@/features/commit-author";
import type { GitNotBack } from "@/shared/lib/git/repository/merge";

import { GitsWords } from "../form/GitsWords";
import { useFileNames } from "../use-file-names";

/** An act came part of the way and not back: which files to look at, and why, in the system's words. */
export function NotBack({ came, isInPane }: { came: GitNotBack; isInPane?: boolean }) {
  const t = useTranslations("atlasGit");
  const namesIn = useFileNames();
  return (
    <div>
      <FormSentence ink="warning" title={came.paths.join("\n")}>{t("merge.notBack", { names: namesIn(came.paths) })}</FormSentence>
      {came.reason ? <GitsWords lines={[came.reason]} isInPane={isInPane} /> : null}
    </div>
  );
}
